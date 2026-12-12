import type { MappedCondition } from "@/spell-resistance/conditions-map";
import type { ResistOutcome, ResistSkill } from "@/spell-resistance/types";

export const SLIPPERY_GRENADE = "Granada de Área Escorregadia";

export function alchemyName(value: string): string {
    return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export interface ThrowRule {
    skill: ResistSkill | null;
    outcome: ResistOutcome;
    area?: string;
    condition?: MappedCondition;
    powder?: boolean;
    slipperyArea?: boolean;
    gunpowder?: boolean;
    resistanceBonus?: number;
    resistanceAttribute?: string;
    note?: string;
}

const thrownItems: Record<string, ThrowRule> = {
    bomba: { skill: "refl", outcome: "metade", area: "Explosão 3m", gunpowder: true },
    "extrato de gelo eterno": { skill: "refl", outcome: "parcial", condition: { statusId: "lento", applyOn: "fail", durKind: "rounds", rounds: 1 } },
    "visco persistente": { skill: "fort", outcome: "parcial", condition: { statusId: "enredado", applyOn: "fail", durKind: "indeterminate" },
        note: "Para se soltar, gaste uma ação padrão e passe em Atletismo contra a CD do visco." },
    acido: { skill: "refl", outcome: "metade" },
    "acido concentrado": { skill: "refl", outcome: "parcial", condition: { statusId: "vulneravel", applyOn: "fail", durKind: "scene" } },
    "po do aparecimento": { skill: null, outcome: "none", area: "Explosão 3m", powder: true },
};

export function getThrow(item: { name: string; type: string; system: Record<string, unknown>; flags?: FoundryItem["flags"] }): ThrowRule | null {
    if (item.type !== "consumivel") return null;
    const name = alchemyName(item.name);
    const type = item.system["tipo"];
    if ((type === "potion" || item.system["subtipo"] === "potion") && name === alchemyName(SLIPPERY_GRENADE)) {
        return { skill: "refl", outcome: "anula", area: "Quadrado de 3m", slipperyArea: true, condition: { statusId: "caido", applyOn: "fail", durKind: "indeterminate" },
            note: "Nas rodadas seguintes, mover-se pela área exige Acrobacia CD 10." };
    }
    if (type !== "alchemy") return null;
    const save = item.system["resistencia"] as { bonus?: number; txt?: string; atributo?: string } | undefined;
    const resistanceBonus = Number(save?.bonus) || 0;
    if (Object.hasOwn(thrownItems, name)) return { ...thrownItems[name]!, resistanceBonus };
    const text = alchemyName(save?.txt ?? "");
    const skill = text.includes("reflexos") ? "refl" : text.includes("fortitude") ? "fort" : text.includes("vontade") ? "vont" : null;
    const area = String(item.system["area"] ?? "").trim() || undefined;
    if (!skill && !area) return null;
    const outcome = !skill ? "none" : text.includes("metade") ? "metade" : text.includes("anula") ? "anula" : text.includes("parcial") ? "parcial" : "texto";
    return { skill, outcome, area, resistanceBonus, resistanceAttribute: save?.atributo || undefined };
}

export interface AlchemyActor {
    level: number;
    intelligence: number;
    dexterity: number;
    powers: ReadonlySet<string>;
}

export function hasPower(actor: AlchemyActor, name: string): boolean {
    const key = alchemyName(name);
    return [...actor.powers].some(power => {
        const normalized = alchemyName(power);
        return normalized === key || normalized.startsWith(`${key} (`);
    });
}

export function throwRange(actor: AlchemyActor): number {
    return hasPower(actor, "Granadeiro") ? 30 : 9;
}

export function throwDifficulty(actor: AlchemyActor, rule: ThrowRule): number {
    const attribute = hasPower(actor, "Granadeiro") ? Math.max(actor.dexterity, actor.intelligence) : actor.dexterity;
    return 10 + Math.floor(actor.level / 2) + attribute + (rule.resistanceBonus ?? 0) + (hasPower(actor, "Alquimista Exímio") ? 2 : 0);
}

export function throwTargets<T extends { id: string }>(rule: ThrowRule, marked: readonly T[], inside: readonly T[]): T[] {
    if (!rule.area) return marked.length === 1 ? [marked[0]!] : [];
    return [...new Map(inside.map(target => [target.id, target])).values()];
}

export function alchemyBonuses(actor: AlchemyActor, formula: string, kind: "damage" | "heal", gunpowder: boolean): number {
    const dice = [...formula.matchAll(/(?<![\w.])(\d*)d\d+/gi)].reduce((sum, match) => sum + Number(match[1] || 1), 0);
    const perDie = Number(hasPower(actor, "Alquimista Exímio")) + Number(kind === "damage" && gunpowder && hasPower(actor, "Atração pela Pólvora"));
    return dice * perDie + (kind === "damage" && hasPower(actor, "Alquimista de Batalha") ? actor.intelligence : 0);
}

export function medicineDice(total: number): number {
    return total < 15 ? 0 : 1 + Math.floor((total - 15) / 5);
}

type ImpactDie = { number?: number; results?: readonly unknown[]; options?: { flavor?: string } };

export function fragileBonesDamage(actor: Pick<FoundryActor, "items"> | null | undefined, rolls: readonly { dice: readonly ImpactDie[] }[], damageType?: string | null): number {
    if (!actor?.items?.contents.some(item => item.type === "poder" && alchemyName(item.name) === "ossos frageis")) return 0;
    return rolls.reduce((sum, { dice }) => {
        const typed = dice.some(die => die.options?.flavor);
        const impact = typed ? dice.filter(die => alchemyName(die.options?.flavor ?? "") === "impacto") : damageType === "impacto" ? dice : [];
        return sum + impact.reduce((count, die) => count + (die.number ?? die.results?.length ?? 0), 0);
    }, 0);
}
