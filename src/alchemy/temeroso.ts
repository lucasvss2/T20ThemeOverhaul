import { getTokenPosPx, isActiveGM } from "@/_shared";
import { MODULE_ID } from "@/constants";
import { warn } from "@/utils/logging";
import { alchemyName } from "./rules";

type Actor = FoundryActor & { statuses?: Set<string> };
type TokenData = FoundryTokenDocument & { parent?: FoundryScene; actor?: Actor; elevation?: number };
type Footprint = { x: number; y: number; widthSq: number; heightSq: number; disposition: number; elevation: number; actorUuid: string };
const FEAR_FLAG = "temerosoProximidade";

export function adjacentEnemy(source: Footprint, target: Footprint, gridSize: number): boolean {
    if (source.actorUuid === target.actorUuid || !source.disposition || !target.disposition
        || Math.sign(source.disposition) === Math.sign(target.disposition) || source.elevation !== target.elevation) return false;
    const xGap = Math.max(source.x - target.x - target.widthSq * gridSize, target.x - source.x - source.widthSq * gridSize);
    const yGap = Math.max(source.y - target.y - target.heightSq * gridSize, target.y - source.y - source.heightSq * gridSize);
    return xGap <= 0.01 && yGap <= 0.01;
}

function ownFearEffects(actor: Actor): FoundryItemEffect[] {
    return actor.effects?.contents?.filter(effect => effect.flags?.[MODULE_ID]?.[FEAR_FLAG] === true) ?? [];
}

function hasTemeroso(actor: Actor): boolean {
    return actor.items?.contents?.some(item => item.type === "poder" && alchemyName(item.name) === "temeroso") ?? false;
}

async function synchronizeFear(actor: Actor, frightened: boolean): Promise<void> {
    const own = ownFearEffects(actor);
    const removable = frightened ? own.slice(1) : own;
    if (removable.length) await actor.deleteEmbeddedDocuments("ActiveEffect", removable.map(effect => effect.id));
    if (!frightened || own.length || actor.statuses?.has("abalado")) return;
    const effectClass = (CONFIG as unknown as { ActiveEffect?: { documentClass?: { fromStatusEffect(id: string, options: { parent: Actor }): Promise<{ toObject(): Record<string, unknown> }> } } }).ActiveEffect?.documentClass;
    if (!effectClass) return;
    const effect = (await effectClass.fromStatusEffect("abalado", { parent: actor })).toObject();
    const flags = (effect["flags"] ?? {}) as Record<string, unknown>;
    flags[MODULE_ID] = {
        [FEAR_FLAG]: true,
        dur: { managed: true, kind: "indeterminate", label: "Abalado — Temeroso", source: "power" },
    };
    await actor.createEmbeddedDocuments("ActiveEffect", [{ ...effect, flags }]);
}

const coordinates = new Map<string, { x?: number; y?: number }>();
const changedActors = new Map<string, Actor>();
let syncing = false;
let dirty = false;

function scheduleFearCheck(actor?: Actor) {
    if (!isActiveGM()) return;
    if (actor) changedActors.set(actor.uuid, actor);
    dirty = true;
    if (syncing) return;
    syncing = true;
    queueMicrotask(() => void synchronizeScene().finally(() => {
        syncing = false;
        if (dirty) scheduleFearCheck();
    }));
}

async function synchronizeScene() {
    while (dirty && isActiveGM()) {
        dirty = false;
        const scene = canvas?.scene;
        const size = scene?.grid?.size ?? 100;
        const tokens = (canvas?.tokens?.placeables ?? []).flatMap(token => {
            const actor = token.actor as Actor | null;
            if (!actor) return [];
            const document = token.document as TokenData | undefined;
            const position = { ...getTokenPosPx(token, coordinates.get(token.id)), actorUuid: actor.uuid,
                disposition: document?.disposition ?? 0, elevation: document?.elevation ?? 0 };
            return [{ actor, position }];
        });
        coordinates.clear();
        const affected = new Map([...changedActors, ...tokens.map(({ actor }) => [actor.uuid, actor] as const)]);
        changedActors.clear();
        for (const actor of affected.values()) {
            if (canvas?.scene !== scene) break;
            const own = ownFearEffects(actor);
            const hasPower = hasTemeroso(actor);
            if (!hasPower && !own.length) continue;
            const adjacent = hasPower && tokens.some(source => source.actor.uuid === actor.uuid && tokens.some(other =>
                !other.actor.statuses?.has("morto") && !other.actor.statuses?.has("dead") && adjacentEnemy(source.position, other.position, size)));
            try { await synchronizeFear(actor, adjacent); }
            catch (error) { warn("Temeroso: falha ao atualizar Abalado", error); }
        }
    }
}

export function setupTemeroso() {
    Hooks.on("canvasReady", () => scheduleFearCheck());
    Hooks.on("canvasTearDown", () => {
        for (const token of canvas?.tokens?.placeables ?? []) if (token.actor && ownFearEffects(token.actor).length) changedActors.set(token.actor.uuid, token.actor);
    });
    Hooks.on("updateToken", (...args) => {
        const [token, changes] = args as [TokenData, Record<string, unknown>];
        if (!isActiveGM() || token.parent !== canvas?.scene || !["x", "y", "width", "height", "elevation", "disposition"].some(key => key in changes)) return;
        if (token.id) coordinates.set(token.id, { x: typeof changes["x"] === "number" ? changes["x"] : undefined, y: typeof changes["y"] === "number" ? changes["y"] : undefined });
        scheduleFearCheck(token.actor);
    });
    for (const hook of ["createToken", "deleteToken"]) Hooks.on(hook, (...args) => {
        const token = args[0] as TokenData;
        if (token.parent === canvas?.scene) scheduleFearCheck(token.actor);
    });
    for (const hook of ["createItem", "deleteItem"]) Hooks.on(hook, (...args) => {
        const item = args[0] as FoundryItem;
        if (item.type === "poder" && alchemyName(item.name) === "temeroso" && item.actor) scheduleFearCheck(item.actor);
    });
    for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(hook, (...args) => {
        const effect = args[0] as FoundryItemEffect & { statuses?: Set<string> };
        if (!effect.statuses?.has("abalado") && !effect.statuses?.has("morto") && !effect.statuses?.has("dead")) return;
        const actor = effect.parent as Actor | undefined;
        if (actor?.uuid && (hasTemeroso(actor) || !effect.statuses.has("abalado"))) scheduleFearCheck(actor);
    });
}
