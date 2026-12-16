import { MODULE_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";

export const FEY_LINEAGE = "linhagem feerica aprimorada";
export const BLESSED_LINEAGE = "linhagem abencoada aprimorada";
export const RUBY_LINEAGE = "linhagem rubra aprimorada";
export const MYSTIC_TATTOO = "tatuagem mistica";

export function replacedLineageEffect(name: string): boolean {
    const key = normalize(name);
    return [FEY_LINEAGE, BLESSED_LINEAGE, RUBY_LINEAGE, MYSTIC_TATTOO].some(power => key.startsWith(power))
        || /^feiticeiro abencoado\s*\(aprimorada\)/.test(key);
}

export function feyLineageSchool(school: string | undefined): boolean {
    return school === "enc" || school === "ilu";
}

export function blessedLineageSpell(type: string | undefined, tradition: unknown, circle: number | undefined, wisdom: number): boolean {
    const divine = tradition === "div" || tradition !== "arc" && type === "div";
    return divine && Number(circle) >= 1 && Number(circle) <= wisdom;
}

export function spellIdentity(item: { name?: string; flags?: FoundryItem["flags"]; _stats?: { compendiumSource?: string } }): string {
    const id = item.flags?.[MODULE_ID]?.characterSource ?? item._stats?.compendiumSource ?? item.flags?.core?.sourceId;
    return typeof id === "string" && id.startsWith("Compendium.") ? id : normalize(item.name ?? "");
}
