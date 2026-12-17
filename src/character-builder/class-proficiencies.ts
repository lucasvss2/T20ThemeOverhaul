import { normalize } from "./rules";
import { MODULE_ID } from "@/constants";

interface ClassItem {
    name?: string;
    type?: string;
    system?: { inicial?: boolean; niveis?: number };
}

export function initialClass(items: Iterable<ClassItem>): ClassItem | undefined {
    const classes = [...items].filter(item => item.type === "classe");
    return classes.find(item => item.system?.inicial === true) ?? classes[0];
}

export const STONE_WEAPONS = ["Adaga", "Azagaia", "Clava", "Funda", "Lança", "Machadinha", "Tacape"];

export function stoneWeaponBonus(actor: Pick<FoundryActor, "flags"> & { items?: { contents: readonly { name?: string; type?: string }[] } },
    item: { name?: string; type?: string; system?: { proficiencia?: unknown }; _stats?: { compendiumSource?: string } }): number {
    if (item.type !== "arma" || !actor.items?.contents.some(power => power.type === "poder" && normalize(power.name ?? "") === "machado de pedra")) return 0;
    const name = normalize(item.name ?? "");
    const decisions = actor.flags?.[MODULE_ID]?.characterClassDecisions as Record<string, { stoneWeapon?: string; stoneWeaponName?: string }> | undefined;
    const decision = decisions?.["machado de pedra"];
    return Number(item.system?.proficiencia === "natural" || name === "ataque desarmado" || STONE_WEAPONS.map(normalize).includes(name)
        || Boolean(decision?.stoneWeaponName && normalize(decision.stoneWeaponName) === name)
        || Boolean(decision?.stoneWeapon && decision.stoneWeapon === item._stats?.compendiumSource));
}

// Jogo do Ano, pp. 32–82, Heróis de Arton, pp. 24–46, Deuses de Arton (Frade),
// e Dragão Brasil 199, 223 e 231 para as classes respectivas do catálogo.
const martial = new Set(["barbaro", "bardo", "bucaneiro", "cacador", "cavaleiro", "guerreiro", "nobre", "paladino",
    "cruzado", "duelista", "inovador", "magimarcialista", "miragem", "mistico", "samurai", "santo", "seteiro", "vassalo"]);
const heavy = new Set(["cavaleiro", "clerigo", "guerreiro", "nobre", "paladino", "cruzado", "inovador", "samurai", "santo"]);
const shield = new Set([...Array.from(heavy).filter(name => name !== "samurai"), "barbaro", "cacador", "druida", "machado de pedra", "miragem", "vassalo"]);

export function classProficiencies(className: string) {
    const key = normalize(className);
    const stone = key === "machado de pedra";
    return {
        weapons: [...(stone ? [] : ["simples"]), ...(martial.has(key) ? ["marcial"] : [])],
        armor: [...(stone ? [] : ["lev"]), ...(heavy.has(key) ? ["pes"] : []), ...(shield.has(key) ? ["esc"] : [])],
        namedWeapons: stone ? STONE_WEAPONS : [],
        receivesArmor: !["arcanista", "necromante"].includes(key),
    };
}

// Proficiências de habilidades obtidas por nível também valem na multiclasse (Jogo do Ano, p. 35).
export function abilityProficiencies(names: Iterable<string>) {
    const powers = [...names].map(normalize);
    const has = (name: string) => powers.includes(name);
    const lightFirearms = powers.some(name => /^(?:escola de tiro|escola de duelo: (?:escola de )?tiro)$/.test(name));
    return {
        weapons: has("pistoleiro") || has("polvora sagrada") ? ["fogo"] : [],
        armor: [...(has("escudeiro aprendiz") || has("couraceiro") ? ["pes"] : []), ...(has("couraceiro") ? ["esc"] : [])],
        namedWeapons: [...(has("machado de pedra") ? STONE_WEAPONS : []), ...(has("arma ancestral") ? ["Katana"] : []), ...(has("daisho") ? ["Wakizashi"] : []),
            ...(lightFirearms ? ["Pistola"] : [])],
        lightFirearms,
    };
}

interface ProficiencyTrait { value?: string[] | string; custom?: string }
export interface ProficiencyTraits { profArmas?: ProficiencyTrait; profArmaduras?: ProficiencyTrait }
type Proficiencies = Pick<ReturnType<typeof classProficiencies>, "weapons" | "armor" | "namedWeapons">;

function traitValues(value?: string[] | string): string[] {
    return Array.isArray(value) ? value : value ? [value] : [];
}

export function hasShieldProficiency(traits: ProficiencyTraits | undefined, powers: Iterable<string>): boolean {
    return traitValues(traits?.profArmaduras?.value).includes("esc") || abilityProficiencies(powers).armor.includes("esc");
}

export function proficiencyUpdates(traits: ProficiencyTraits | undefined, grants: Proficiencies): Record<string, string[] | string> {
    const updates: Record<string, string[] | string> = {};
    for (const [key, gained] of [["profArmas", grants.weapons], ["profArmaduras", grants.armor]] as const) {
        const prior = traitValues(traits?.[key]?.value);
        const next = [...new Set([...prior, ...gained])];
        if (next.length > prior.length) updates[`system.tracos.${key}.value`] = next;
    }
    const custom = traits?.profArmas?.custom?.split(/[,;]/).map(name => name.trim()).filter(Boolean) ?? [];
    const known = new Set(custom.map(normalize));
    const names = grants.namedWeapons.filter(name => !known.has(normalize(name)));
    if (names.length) updates["system.tracos.profArmas.custom"] = [...custom, ...names].join("; ");
    return updates;
}
