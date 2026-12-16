import { getTokenCenterPx } from "@/_shared/canvas-geometry";
import { registerSpellDiscount } from "@/_shared/spell-upgrade-discounts";
import { MODULE_ID } from "@/constants";
import { getActiveActor } from "@/hud/active-actor";
import { registerSkillAction } from "@/ui/skills-menu";
import { escapeHtml } from "./dialog";
import { GOLDEN_CHASSIS_FLAG } from "./golem-rules";
import { GOLEM_SACRED_SPELL } from "./golem-builder";
import { normalize } from "./rules";

const MARK = "goldenChassisMark";
type Mark = { scene: string; token: string; lastRound?: string };
type MarkEffect = FoundryItemEffect & { flags?: FoundryItem["flags"]; update(data: Record<string, unknown>): Promise<unknown> };
type GoldenActor = FoundryActor & { isOwner: boolean; spendMana(amount: number): Promise<unknown> };
type GoldenItem = Omit<FoundryItem, "actor"> & { actor?: GoldenActor; img?: string };
type DamagePart = string[];
type AttackRoll = { total?: number; terms?: { total?: number }[]; _fumble?: boolean };
type AttackItem = GoldenItem & { system: { rolls?: { name: string; type: string; parts: DamagePart[] }[]; rolled?: Record<string, AttackRoll> } };

function markedEffect(actor: FoundryActor | null | undefined): MarkEffect | undefined {
    return actor?.effects?.contents.find(effect => !effect.disabled && effect.flags?.[MODULE_ID]?.[MARK]) as MarkEffect | undefined;
}

const marking = new Set<string>();
async function markTarget(item: GoldenItem): Promise<void> {
    const actor = item.actor;
    const scene = canvas?.scene;
    if (!actor?.isOwner || !scene?.id || marking.has(actor.uuid)) return;
    const source = canvas?.tokens?.controlled?.find(token => token.actor?.uuid === actor.uuid)
        ?? canvas?.tokens?.placeables?.find(token => token.actor?.uuid === actor.uuid);
    const targets = [...(game.user?.targets ?? [])];
    const target = targets[0];
    if (!source || targets.length !== 1 || !target?.actor || target.id === source.id) {
        ui.notifications.warn("Chassi Dourado exige um token do golem e uma única criatura como alvo.");
        return;
    }
    const [from, to] = [getTokenCenterPx(source), getTokenCenterPx(target)];
    const grid = (canvas as { grid?: { measurePath(points: { x: number; y: number }[]): { distance: number } } } | undefined)?.grid;
    const units = (scene.grid as { units?: string } | undefined)?.units;
    const shortRange = units === "ft" ? 30 : 9;
    if (grid && grid.measurePath([from, to]).distance > shortRange) { ui.notifications.warn("A criatura está fora do alcance curto."); return; }
    const pm = actor.system?.attributes?.pm;
    if (Number(pm?.value ?? 0) + Number(pm?.temp ?? 0) < 1) { ui.notifications.warn("Chassi Dourado exige 1 PM."); return; }
    marking.add(actor.uuid);
    try {
        const previous = markedEffect(actor);
        const mark: Mark = { scene: scene.id, token: target.id };
        const name = `Chassi Dourado · ${target.name}`;
        if (previous) {
            const last = previous.flags?.[MODULE_ID]?.[MARK] as Mark;
            await previous.update({ name, [`flags.${MODULE_ID}.${MARK}`]: { ...mark, lastRound: last.lastRound ?? null } });
        } else await actor.createEmbeddedDocuments("ActiveEffect", [{ name, img: item.img, origin: item.uuid, type: "base", transfer: false,
            flags: { [MODULE_ID]: { [MARK]: mark, dur: { managed: true, kind: "scene", source: "power", label: "Chassi Dourado" } } } }]);
        await actor.spendMana(1);
        await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<p>Chassi Dourado marcou ${escapeHtml(target.name)} como culpado.</p>` });
    } finally { marking.delete(actor.uuid); }
}

function hitMarkedCreature(item: AttackItem, mark: Mark): boolean {
    if (canvas?.scene?.id !== mark.scene || game.user?.targets.size !== 1) return false;
    const [target] = game.user.targets;
    if (target.id !== mark.token) return false;
    const attack = item.system.rolls?.find(roll => roll.type === "ataque");
    const rolled = attack && item.system.rolled?.[attack.name];
    const defense = target.actor?.system?.attributes?.defesa?.value;
    return Boolean(rolled && !rolled._fumble && (rolled.terms?.[0]?.total === 20 || defense != null && Number(rolled.total) >= defense));
}

export function setupGolemRuntime(): void {
    registerSpellDiscount("Fonte Sagrada", spell => {
        const actor = spell.actor as FoundryActor | undefined;
        if (spell.flags?.[MODULE_ID]?.[GOLEM_SACRED_SPELL] === true) return 0;
        return actor?.items?.contents.some(item => typeof item.flags?.[MODULE_ID]?.[GOLEM_SACRED_SPELL] === "string"
            && normalize(String(item.flags[MODULE_ID][GOLEM_SACRED_SPELL])) === normalize(spell.name ?? "")) ? 1 : 0;
    });
    registerSkillAction({ id: "t20-golem-locate-mark", label: "Localizar criatura marcada", icon: "fa-solid fa-location-crosshairs",
        isVisible: () => Boolean(markedEffect(getActiveActor() as FoundryActor | undefined)),
        onClick: () => {
            const mark = markedEffect(getActiveActor() as FoundryActor | undefined)?.flags?.[MODULE_ID]?.[MARK] as Mark | undefined;
            const token = mark && mark.scene === canvas?.scene?.id ? canvas?.tokens?.get(mark.token) : undefined;
            if (!token) { ui.notifications.info("A criatura marcada não está nesta cena."); return; }
            (canvas as { animatePan?(position: { x: number; y: number }): void } | undefined)?.animatePan?.(getTokenCenterPx(token));
        },
    });
    Hooks.once("ready", () => {
        const prototype = (CONFIG as unknown as { Item: { documentClass: { prototype: {
            roll(this: GoldenItem, ...args: unknown[]): unknown;
            rollDamage(this: AttackItem, ...args: unknown[]): Promise<unknown>;
        } } } }).Item.documentClass.prototype;
        const roll = prototype.roll;
        prototype.roll = function (...args) {
            return this.flags?.[MODULE_ID]?.[GOLDEN_CHASSIS_FLAG] && this.actor ? markTarget(this) : roll.apply(this, args);
        };
        const damage = prototype.rollDamage;
        const resolving = new Set<string>();
        prototype.rollDamage = async function (...args) {
            const effect = markedEffect(this.actor);
            const mark = effect?.flags?.[MODULE_ID]?.[MARK] as Mark | undefined;
            const part = this.system.rolls?.find(roll => roll.type === "dano" && roll.parts.length);
            const encounter = game.combat as { id?: string; round?: number; started?: boolean } | undefined;
            const round = encounter?.started ? `${encounter.id}:${encounter.round}` : `scene:${Math.floor((game.time?.worldTime ?? 0) / 6)}`;
            const power = this.actor?.items?.contents.some(item => item.flags?.[MODULE_ID]?.[GOLDEN_CHASSIS_FLAG]);
            if (!power || !effect || !mark || !part || mark.lastRound === round || resolving.has(effect.id) || !hitMarkedCreature(this, mark)) return damage.apply(this, args);
            resolving.add(effect.id);
            const original = part.parts;
            part.parts = [...original, ["1d6", "luz", ""]];
            try {
                const result = await damage.apply(this, args);
                if (this.system.rolled?.[part.name]) await effect.update({ [`flags.${MODULE_ID}.${MARK}.lastRound`]: round });
                return result;
            } finally { part.parts = original; resolving.delete(effect.id); }
        };
    });
}
