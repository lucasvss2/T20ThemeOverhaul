import { normalize as normalizeName } from "@/character-builder/rules";

interface Equipment {
    name?: string;
    type?: string;
    system?: { tipo?: string; equipado?: unknown; equipado2?: { slot?: number } };
    _stats?: { compendiumSource?: string | null };
}

export function isDesertor(item: Equipment | undefined): boolean {
    return !!item && (item.type === "poder" && item.system?.tipo === "origem" || item.type === "origem")
        && normalizeName(item.name ?? "") === "desertor da supremacia";
}

export function isBastardSword(item: Equipment): boolean {
    return item.type === "arma" && (item._stats?.compendiumSource === "Compendium.tormenta20.equipamentos.Item.Vl8EoLKtzI7wyT1V"
        || /\bespada bastarda\b/.test(normalizeName(item.name ?? "")));
}

function isHeavyShield(item: Equipment): boolean {
    return item.type === "equipamento" && item.system?.tipo === "escudo"
        && (item._stats?.compendiumSource === "Compendium.tormenta20.equipamentos.Item.1yGTB9tyXXSaN1wS"
            || /\bescudo pesado\b/.test(normalizeName(item.name ?? "")));
}

/** Os slots nativos de mão são 1.1 e 2.1. O 12.1 ocupa ambas as mãos. */
export function desertorAttackBonus(items: readonly Equipment[], equipmentSlots: boolean): number {
    if (!items.some(isDesertor)) return 0;
    if (!equipmentSlots) {
        return items.some(item => isBastardSword(item) && (item.system?.equipado === 1 || item.system?.equipado === true))
            && items.some(item => isHeavyShield(item) && Boolean(item.system?.equipado)) ? 2 : 0;
    }
    const hands = new Set(items.filter(isBastardSword).map(item => Number(item.system?.equipado2?.slot)));
    return items.some(item => {
        if (!isHeavyShield(item)) return false;
        const hand = Number(item.system?.equipado2?.slot);
        return hand === 1.1 && hands.has(2.1) || hand === 2.1 && hands.has(1.1);
    }) ? 2 : 0;
}
