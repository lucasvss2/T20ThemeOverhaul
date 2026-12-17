import { MODULE_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";
import { getSocket, onSocketReady } from "@/socket";
import { warn } from "@/utils/logging";
import { MINOR_SPELL } from "./minor-grants";

const VOYAGE = "marinaVoyage";
export const MARINA_VESSEL_TARGET = "marinaVesselTarget";
const SOCKET_VOYAGE = "applyMarinaVoyage";
const DAY = 86400;
const appliedVoyages = new Set<string>();
const pendingTargets = new Map<string, string>();

interface Speed { base?: number; bonus?: string[]; value?: number }
type WaterSpeed = "swim" | "walk";
interface BoatToken extends FoundryTokenDocument {
    uuid?: string;
    parent?: { id?: string };
    actor?: FoundryActor | null;
}
interface Voyage { mode: WaterSpeed; speed: number; expires: number }
interface VoyageRequest { messageId: string; vesselUuid: string; spellId: string }

const movement = (actor?: FoundryActor | null) => actor?.system?.attributes?.movement as Partial<Record<WaterSpeed, Speed>> | undefined;
const now = () => Number(game.time?.worldTime ?? 0);

function voyageMode(actor?: FoundryActor | null): WaterSpeed | undefined {
    const speeds = movement(actor);
    if ((speeds?.swim?.base ?? 0) > 0) return "swim";
    if ((speeds?.walk?.base ?? 0) > 0) return "walk";
}

export function marinaVessels(caster: FoundryActor): Array<{ value: string; label: string; source: string }> {
    return (canvas?.tokens?.placeables ?? []).flatMap(token => {
        const doc = token.document as BoatToken | undefined;
        const mode = voyageMode(token.actor);
        if (!doc?.uuid || !token.actor || token.actor.id === caster.id || !mode || !["bases", "npc", "simple"].includes(token.actor.type ?? "")) return [];
        if ((doc as { hidden?: boolean }).hidden && !game.user?.isGM) return [];
        return [{ value: doc.uuid, label: token.name, source: mode === "swim" ? "Deslocamento aquático" : "Deslocamento da ficha" }];
    });
}

export function marAbertoSpell(actor: FoundryActor, item: Pick<FoundryItem, "name" | "type">): FoundryItem | undefined {
    if (item.type !== "magia" || normalize(item.name) !== "caminhos da natureza") return;
    return actor.items?.contents.find(spell => spell.type === "magia" && normalize(spell.name) === "caminhos da natureza"
        && (spell.flags?.[MODULE_ID]?.[MINOR_SPELL] as { power?: string } | undefined)?.power === "mar aberto");
}

export function marinaSpeed(effects: unknown): number {
    if (!Array.isArray(effects)) return 3;
    let bonus = 3;
    for (const effect of effects) {
        const label = normalize(String(effect?.description ?? ""));
        if (effect?.cost === "Truque" || /em vez do normal.*sobrevivencia.*orientar/.test(label)) return 0;
        if (/aumenta o bonus de deslocamento em \+?3\s*m\b/.test(label)) bonus += 3 * Math.max(1, Math.floor(Number(effect.qty) || 1));
    }
    return bonus;
}

function castSpeed(message: ChatMessage): number {
    const used = message.getFlag("tormenta20", "itemData") as { alvo?: string; alcance?: string } | undefined;
    if (normalize(used?.alvo ?? "") === "voce" || normalize(used?.alcance ?? "") === "pessoal") return 0;
    return marinaSpeed(message.getFlag("tormenta20", "onUseEffects"));
}

function messageSpell(caster: FoundryActor, message: ChatMessage, spellId: string) {
    const fromCard = message.content?.match(/data-item-id="([^"]+)"/)?.[1];
    const item = caster.items?.get(spellId);
    return fromCard === spellId && item && marAbertoSpell(caster, item) ? item : undefined;
}

type PermissionActor = FoundryActor & { isOwner?: boolean; testUserPermission?(user: FoundryUser, level: string): boolean };

async function applyVoyage(request: VoyageRequest, authorId: string): Promise<boolean> {
    if (appliedVoyages.has(request.messageId)) return false;
    const message = game.messages?.get(request.messageId);
    const author = game.users?.get(authorId);
    const token = fromUuidSync(request.vesselUuid) as unknown as BoatToken | null;
    const vessel = token?.actor as PermissionActor | undefined;
    const speaker = message?.speaker;
    const casterToken = speaker?.scene && speaker.token ? fromUuidSync(`Scene.${speaker.scene}.Token.${speaker.token}`) as unknown as BoatToken : undefined;
    const caster = (casterToken?.actor ?? (speaker?.actor ? game.actors?.get(speaker.actor) : undefined)) as PermissionActor | undefined;
    const messageAuthor = message?.author?.id ?? (typeof message?.user === "string" ? message.user : message?.user?.id);
    if (!author || !message || authorId !== messageAuthor || !caster?.testUserPermission?.(author, "OWNER") || !speaker?.scene
        || speaker.scene !== token?.parent?.id || !vessel?.isOwner || vessel.uuid === caster.uuid
        || !["bases", "npc", "simple"].includes(vessel.type ?? "") || !messageSpell(caster, message, request.spellId)) return false;
    if ((token as { hidden?: boolean }).hidden && !author.isGM || message.getFlag(MODULE_ID, VOYAGE)
        || message.getFlag(MODULE_ID, MARINA_VESSEL_TARGET) !== request.vesselUuid) return false;
    const mode = voyageMode(vessel);
    const speed = castSpeed(message);
    if (!mode || !speed) return false;
    appliedVoyages.add(request.messageId);
    try {
        const worldTime = now();
        // A marca na mensagem vincula uma única embarcação à conjuração.
        await message.setFlag(MODULE_ID, VOYAGE, { vesselUuid: request.vesselUuid, speed });
        try {
            await vessel.createEmbeddedDocuments("ActiveEffect", [{
                name: `Mar Aberto · +${speed} m`, type: "base", origin: caster.items?.get(request.spellId)?.uuid, transfer: false,
                flags: { [MODULE_ID]: { [VOYAGE]: { mode, speed, expires: worldTime + DAY },
                    dur: { managed: true, kind: "day", startWorldTime: worldTime, label: "Mar Aberto", source: "spell" } } },
                duration: { seconds: DAY, startTime: worldTime },
            }]);
        } catch (error) {
            await message.unsetFlag(MODULE_ID, VOYAGE);
            throw error;
        }
        return true;
    } finally { appliedVoyages.delete(request.messageId); }
}

async function applyMarinaCast(result: unknown, spell: FoundryItem, vesselUuid: string): Promise<void> {
    if (!vesselUuid || !(result instanceof ChatMessage) || !game.user || !castSpeed(result)) return;
    const request = { messageId: result.id, spellId: spell.id, vesselUuid };
    const target = fromUuidSync(vesselUuid) as unknown as BoatToken | null;
    try {
        const applied = (target?.actor as PermissionActor | undefined)?.isOwner
            ? await applyVoyage(request, game.user.id)
            : await getSocket()?.executeAsGM(SOCKET_VOYAGE, request);
        if (!applied) ui.notifications.warn("Mar Aberto · não foi possível aplicar o bônus à embarcação. Verifique se há um mestre conectado.");
    } catch (error) {
        warn("Mar Aberto", error);
        ui.notifications.warn("Mar Aberto · falha ao registrar o deslocamento da embarcação.");
    }
}

export async function castMarinaOnVessel(spell: FoundryItem, vesselUuid: string, roll: () => Promise<unknown>): Promise<unknown> {
    const key = `${spell.actor?.id}:${spell.id}`;
    if (pendingTargets.has(key)) return;
    pendingTargets.set(key, vesselUuid);
    try {
        const result = await roll();
        await applyMarinaCast(result, spell, vesselUuid);
        return result;
    } finally { pendingTargets.delete(key); }
}

function prepareVoyageMovement(actor: FoundryActor) {
    const speeds = movement(actor);
    if (!speeds) return;
    const effects = (actor.effects?.contents ?? []).flatMap(effect => {
        const voyage = effect.flags?.[MODULE_ID]?.[VOYAGE] as Voyage | undefined;
        return !effect.disabled && voyage && voyage.expires > now() ? [voyage] : [];
    });
    for (const mode of ["swim", "walk"] as const) {
        const move = speeds[mode];
        if (!move?.base) continue;
        const bonus = Math.max(0, ...effects.filter(effect => effect.mode === mode).map(effect => effect.speed));
        if (!bonus) continue;
        move.bonus = [...(move.bonus ?? []).filter(value => !String(value).endsWith("[Mar Aberto]")), `${bonus}[Mar Aberto]`];
        // Fichas de base expõem o deslocamento bruto e não executam o cálculo das criaturas.
        if (actor.type === "bases") move.value = move.base + move.bonus.reduce((total, value) => total + (Number.parseFloat(value) || 0), 0);
    }
}

export function setupMarina(): void {
    Hooks.on("preCreateChatMessage", (document, _data, _options, userId) => {
        if (userId !== game.user?.id) return;
        const message = document as ChatMessage;
        const itemId = message.content?.match(/data-item-id="([^"]+)"/)?.[1];
        const target = pendingTargets.get(`${message.speaker?.actor}:${itemId}`);
        if (target) message.updateSource({ [`flags.${MODULE_ID}.${MARINA_VESSEL_TARGET}`]: target });
    });
    onSocketReady(socket => {
        socket.register(SOCKET_VOYAGE, function (this: { socketdata: { userId: string } }, data) {
            if (!game.user?.isGM || !data || typeof data !== "object") return false;
            const request = data as Partial<VoyageRequest>;
            if (![request.messageId, request.vesselUuid, request.spellId].every(value => typeof value === "string")) return false;
            return applyVoyage(request as VoyageRequest, this.socketdata.userId);
        });
    });
    Hooks.once("ready", () => {
        const proto = (CONFIG as unknown as { Actor?: { documentClass?: { prototype?: { applyActiveEffects(this: FoundryActor): unknown } } } }).Actor?.documentClass?.prototype;
        if (!proto?.applyActiveEffects) return;
        const original = proto.applyActiveEffects;
        proto.applyActiveEffects = function () {
            const result = original.call(this);
            prepareVoyageMovement(this);
            return result;
        };
    });
}
