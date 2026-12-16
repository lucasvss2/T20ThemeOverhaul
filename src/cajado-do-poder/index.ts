import { registerSpellDiscount, type UpgradeSpell } from "@/_shared/spell-upgrade-discounts";
import { isArcaneSpell } from "@/atlas/wynlla-rules";
import { normalize } from "@/character-builder/rules";
import { MODULE_ID } from "@/constants";

const STAFF_NAME = "Cajado do Poder";
const STAFF_SOURCE = "Compendium.tormenta20.equipamentos-magicos.Item.LtG3azBFsLf4OkV1";

interface StaffOwner {
    items?: { contents: Array<Pick<FoundryItem, "name" | "type"> & {
        areEffectsSuppressed?: boolean;
        _stats?: { compendiumSource?: string | null };
    }> };
}

export function staffOfPowerDiscount(spell: UpgradeSpell): number {
    const items = (spell.actor as StaffOwner | undefined)?.items?.contents ?? [];
    if (spell.flags?.[MODULE_ID]?.builderSpellClass === "ventanista") return 0;
    if (!isArcaneSpell(spell, items.filter(item => item.type === "classe").map(item => item.name))) return 0;
    return Number(items.some(item => (item.type === "arma" || item.type === "equipamento")
        && item.areEffectsSuppressed === false
        && (item._stats?.compendiumSource === STAFF_SOURCE || normalize(item.name) === normalize(STAFF_NAME))));
}

export function setupStaffOfPower(): void {
    registerSpellDiscount(STAFF_NAME, staffOfPowerDiscount, { source: "staffOfPower" });
}
