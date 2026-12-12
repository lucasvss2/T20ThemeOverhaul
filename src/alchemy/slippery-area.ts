import { isActiveGM } from "@/_shared";
import { MODULE_ID } from "@/constants";
import { getKeptD20Natural } from "@/grito-kiai";
import { registerExpectedCondition } from "@/duration-manager/index";
import { warn } from "@/utils/logging";

export const SLIPPERY_AREA_FLAG = "granadaAreaEscorregadia";
type Point = { x: number; y: number; elevation?: number; action?: string };
export type SlipperyBounds = { x: number; y: number; width: number; height: number };
type Terrain = { bounds?: SlipperyBounds; combatId?: string; firstRound?: number; elevation?: number };
type Movement = { origin: Point & { width?: number; height?: number }; destination: Point; passed?: { waypoints?: Point[]; distance?: number }; method?: string };
type MovementActor = FoundryActor & { rollPericia?(key: string, options: object): Promise<ChatMessage | undefined> };
type MovingToken = { parent?: FoundryScene; actor?: MovementActor; _preUpdateMovement(movement: Movement, operation: Record<string, unknown>): Promise<boolean | void> };
type Combat = { id?: string; round?: number; started?: boolean };

function combatState(): Combat | undefined { return game.combat as Combat | undefined; }

export function slipperyAreaFlag(bounds: SlipperyBounds | undefined, elevation: number | undefined): Terrain {
    const combat = combatState();
    return { bounds, elevation, ...(combat?.started && combat.id ? { combatId: combat.id, firstRound: combat.round ?? 0 } : {}) };
}

export function crossesSlipperyArea(start: Point, end: Point, box: SlipperyBounds): boolean {
    let enter = 0;
    let exit = 1;
    for (const [begin, finish, min, max] of [[start.x, end.x, box.x, box.x + box.width], [start.y, end.y, box.y, box.y + box.height]] as const) {
        const delta = finish - begin;
        if (!delta) {
            if (begin <= min || begin >= max) return false;
            continue;
        }
        const low = (min - begin) / delta;
        const high = (max - begin) / delta;
        enter = Math.max(enter, Math.min(low, high));
        exit = Math.min(exit, Math.max(low, high));
    }
    return enter < exit;
}

function terrainTriggered(scene: FoundryScene, movement: Movement): boolean {
    const size = scene.grid?.size ?? 100;
    const span = 3 * size / (scene.grid?.distance ?? 1.5);
    const points = [movement.origin, ...(movement.passed?.waypoints ?? []), movement.destination];
    const offset = { x: (movement.origin.width ?? 1) * size / 2, y: (movement.origin.height ?? 1) * size / 2 };
    const combat = combatState();
    return (scene.templates?.contents ?? []).some(template => {
        const terrain = template.flags?.[MODULE_ID]?.[SLIPPERY_AREA_FLAG] as Terrain | undefined;
        if (!terrain || (combat?.id && terrain.combatId === combat.id && terrain.firstRound === combat.round)) return false;
        const bounds = terrain.bounds ?? { x: 0, y: 0, width: span, height: span };
        const area = { ...bounds, x: bounds.x + template.x, y: bounds.y + template.y };
        return points.slice(1).some((point, index) => {
            const previous = points[index]!;
            if (["fly", "hover", "teleport", "blink", "burrow"].includes(point.action ?? "")) return false;
            if ((point.elevation ?? 0) !== (terrain.elevation ?? 0) || (previous.elevation ?? 0) !== (terrain.elevation ?? 0)) return false;
            if (point.x === previous.x && point.y === previous.y) return false;
            return crossesSlipperyArea({ x: previous.x + offset.x, y: previous.y + offset.y }, { x: point.x + offset.x, y: point.y + offset.y }, area);
        });
    });
}

const checking = new WeakSet<MovingToken>();

async function balance(token: MovingToken, movement: Movement, operation: Record<string, unknown>): Promise<boolean> {
    const { actor, parent: scene } = token;
    if (!actor?.rollPericia || !actor.system?.pericias?.["acro"] || !scene || scene !== canvas?.scene
        || movement.method === "undo" || movement.method === "paste" || operation["teleport"] || !terrainTriggered(scene, movement)) return true;
    if (checking.has(token)) return false;
    checking.add(token);
    try {
        const walk = (actor.system.attributes?.["movement"] as { walk?: { value?: number } } | undefined)?.walk?.value;
        const penalty = walk && (movement.passed?.distance ?? 0) > walk / 2 ? 5 : 0;
        const cd = 10 + penalty;
        ui.notifications.info(`Área Escorregadia: ${actor.name} testa Acrobacia CD ${cd}${penalty ? " (deslocamento inteiro)" : ""}.`);
        const message = await actor.rollPericia("acro", { message: true });
        const roll = message?.rolls?.[0];
        if (roll?.total == null) return false;
        const d20 = getKeptD20Natural(roll);
        if (d20 === 20 || (d20 !== 1 && roll.total >= cd)) return true;
        if (roll.total <= cd - 5) {
            registerExpectedCondition(actor.id, "caido", { managed: true, kind: "indeterminate", label: "Caído — Área Escorregadia", source: "power" });
            await actor.toggleStatusEffect("caido", { active: true });
            ui.notifications.warn(`${actor.name} caiu na Área Escorregadia.`);
        } else ui.notifications.warn(`${actor.name} perdeu o movimento na Área Escorregadia.`);
        return false;
    } catch (error) {
        warn("Área Escorregadia: falha no teste de equilíbrio", error);
        return false;
    } finally { checking.delete(token); }
}

export function setupSlipperyArea(): void {
    const prototype = (CONFIG as unknown as { Token?: { documentClass?: { prototype: MovingToken } } }).Token?.documentClass?.prototype;
    const original = prototype?._preUpdateMovement;
    if (prototype && original) {
        prototype._preUpdateMovement = async function (movement, operation) {
            if (await original.call(this, movement, operation) === false) return false;
            return balance(this, movement, operation);
        };
    }
    Hooks.on("deleteCombat", (...args) => {
        const combat = args[0] as Combat & { scene?: FoundryScene };
        if (!isActiveGM() || !combat.id || !combat.scene) return;
        const expired = combat.scene.templates?.contents?.filter(template =>
            (template.flags?.[MODULE_ID]?.[SLIPPERY_AREA_FLAG] as Terrain | undefined)?.combatId === combat.id) ?? [];
        if (expired.length) void combat.scene.deleteEmbeddedDocuments("MeasuredTemplate", expired.map(template => template.id));
    });
}
