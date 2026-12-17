import { MODULE_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";
import { isDivineClass, minorDeity, minorDevotionMana } from "./minor-catalog";
import { friendshipLoss } from "./minor-actions";
import { activeCapturedDevotion, effectiveDevotionName, permanentDevotionName } from "./effective-devotion";

interface DevotionItem {
    type?: string;
    name?: string;
    system?: { tipo?: string; circulo?: number; resistencia?: { atributo?: string } };
    flags?: Record<string, Record<string, unknown> | undefined>;
}

export interface DevotionActor {
    type?: string;
    nivel?: number;
    items?: { contents: DevotionItem[] };
    system?: Record<string, unknown>;
    flags?: Record<string, Record<string, unknown> | undefined>;
}

export function hasClass(actor: DevotionActor | undefined, name: string): boolean {
    return actor?.items?.contents.some(item => item.type === "classe" && normalize(item.name ?? "") === name) ?? false;
}

export function worshipedMinorDeity(actor: DevotionActor | undefined) {
    if (actor?.type !== "character") return undefined;
    return minorDeity(permanentDevotionName(actor));
}

export function divineSpellOf(actor: DevotionActor, spell: DevotionItem): boolean {
    if (spell.type !== "magia") return false;
    if (spell.system?.tipo === "div") return true;
    if (spell.system?.tipo !== "uni") return false;
    const tradition = spell.flags?.[MODULE_ID]?.spellTradition;
    if (tradition === "arc" || tradition === "div") return tradition === "div";
    const classes = actor.items?.contents.filter(item => item.type === "classe").map(item => normalize(item.name ?? "")) ?? [];
    return classes.some(isDivineClass) && !classes.some(name => ["arcanista", "bardo", "magimarcialista", "necromante"].includes(name));
}

export function spellAllowedByDevotion(actor: DevotionActor | undefined, spell: DevotionItem): boolean {
    const deity = worshipedMinorDeity(actor);
    return !deity || !actor || !divineSpellOf(actor, spell) || Number(spell.system?.circulo ?? 0) <= deity.status;
}

interface CharacterData {
    parent: DevotionActor;
    detalhes?: { divindade?: string };
    attributes?: { pm?: { bonus?: { total?: string[] }; atributos?: Record<string, boolean> } };
}

export function setupMinorDevotion(): void {
    Hooks.once("ready", () => {
        const config = CONFIG as unknown as {
            Actor?: { dataModels?: { character?: { prototype: { prepareDerivedData?(this: CharacterData): void } } } };
            Item?: { documentClass?: { prototype: { roll?(this: DevotionItem & { actor?: DevotionActor }, ...args: unknown[]): unknown } } };
        };
        const data = config.Actor?.dataModels?.character?.prototype;
        const prepare = data?.prepareDerivedData;
        if (data && prepare) data.prepareDerivedData = function () {
            const pm = this.attributes?.pm;
            const bonus = pm?.bonus;
            const actor = this.parent;
            const extra = minorDevotionMana(worshipedMinorDeity(actor), actor.nivel ?? 0,
                actor.items?.contents.some(item => item.type === "classe" && isDivineClass(item.name ?? "")) ?? false)
                - friendshipLoss(actor as FoundryActor);
            const prior = bonus?.total;
            const attributes = pm?.atributos;
            const oldCharisma = attributes?.car;
            if (attributes && hasClass(actor, "magimarcialista")) attributes.car = true;
            if (bonus && prior && extra) bonus.total = [...prior, String(extra)];
            if (this.detalhes && activeCapturedDevotion(actor)) this.detalhes.divindade = effectiveDevotionName(actor);
            try { return prepare.call(this); }
            finally {
                if (bonus && prior && extra) bonus.total = prior;
                if (attributes && oldCharisma !== undefined) attributes.car = oldCharisma;
            }
        };
        const item = config.Item?.documentClass?.prototype;
        const roll = item?.roll;
        if (item && roll) item.roll = function (...args) {
            if (!spellAllowedByDevotion(this.actor, this)) {
                const deity = worshipedMinorDeity(this.actor)!;
                ui.notifications?.warn(`${deity.name} concede magias divinas até o ${deity.status}º círculo.`);
                return Promise.resolve(undefined);
            }
            return roll.apply(this, args);
        };
        for (const actor of game.actors?.contents ?? []) {
            if (worshipedMinorDeity(actor) || activeCapturedDevotion(actor) || hasClass(actor, "magimarcialista")) {
                (actor as FoundryActor & { reset?(): void }).reset?.();
            }
        }
    });
}
