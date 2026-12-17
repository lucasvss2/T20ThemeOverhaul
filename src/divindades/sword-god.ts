import { normalize } from "@/character-builder/rules";

export const SWORD_GOD = "A Espada-Deus";
export const SWORD_GOD_POWER = "Espadachim Divino";
export const SWORD_GOD_POWER_KEY = "espadachim divino";
export const SWORD_GOD_DESCRIPTION = "Com espadas, some +1 ao dano e ao multiplicador de crítico. Para você, espadas marciais são armas simples.";

export function isDivineSword(item: { type?: string; name?: string; system?: { proficiencia?: string } }): boolean {
    return item.type === "arma" && item.system?.proficiencia !== "natural"
        && /\b(?:espada|cimitarra|florete|rapieira|katana|wakizashi|montante|alfange|sabre|gladio|vingadora sagrada)\b/.test(normalize(item.name ?? ""));
}
