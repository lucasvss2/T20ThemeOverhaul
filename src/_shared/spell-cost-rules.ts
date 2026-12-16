import { normalize } from "@/character-builder/rules";
import { damageMatchesElement, isLinhagemElement, linhagemKindOf } from "@/linhagem-draconica/format";

export interface SpellDamageRoll {
    type?: string;
    parts?: readonly (readonly (string | number | null | undefined)[])[];
}

export function spellCostEffectApplies(name: string, circle?: number, element?: unknown, rolls: readonly SpellDamageRoll[] = []): boolean {
    const power = normalize(name);
    if (/^adepto mestre\b/.test(power)) return Number(circle) === 1 || Number(circle) === 2;
    if (linhagemKindOf(power) !== "aprimorada") return true;
    if (typeof element !== "string" || !isLinhagemElement(element)) return false;
    return rolls.some(roll => roll.type === "dano" && roll.parts?.some(([formula, type]) => {
        if (!formula) return false;
        const damageType = typeof type === "string" && normalize(type);
        return damageMatchesElement(element, damageType || undefined, damageType ? undefined : String(formula));
    }));
}

// Jogo do Ano, pp. 160–161. O compêndio prefixa o nome de vários efeitos com o nome do item.
const catalysts: Readonly<Record<string, { school?: string; discount?: true }>> = {
    "baga de fogo": {},
    "dente de dragao": {},
    "essencia abissal": {},
    "liquen lilas": {},
    "musgo purpura": { school: "ilu" },
    "ossos de monstro": { school: "nec" },
    "po de cristal": { school: "enc", discount: true },
    "po de giz": { school: "con", discount: true },
    "ramo verdejante": {},
    "saco de sal": { school: "abj" },
    "seixo de ambar": { school: "tra", discount: true },
    "terra de cemiterio": {},
};

export function spellCatalyst(name: string) {
    const source = normalize(name.split(":", 1)[0]).replace(/[-‐‑–—]/g, " ");
    return Object.hasOwn(catalysts, source) ? catalysts[source] : undefined;
}

export function halfSpellCost(cost: number): number {
    return cost > 0 ? Math.max(1, Math.floor(cost / 2)) : 0;
}

export function spellUpgradeFunding(name: string): "exclusive" | "stackable" | undefined {
    const label = normalize(name);
    // Heróis de Arton, p. 12: Magia Instintiva disputa somente com outras reservas de PM.
    if (/^magia instintiva(?:$|:)/.test(label)) return "exclusive";
    if (/^oraculo da natureza(?:$|:)/.test(label) || /\bpm para (?:gastar|usar) em (?:seus )?aprimoramentos\b/.test(label)) return "stackable";
}

export function isBolsaMarker(name: string): boolean {
    return /^bolsa de po(?:$|:)/.test(normalize(name));
}
