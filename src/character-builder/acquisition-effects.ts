import { MODULE_ID } from "@/constants";
import { classFamily, normalize, spellAllowance } from "./rules";

export const ACQUIRED_SKILL_EFFECT = "acquiredSkillEffect";
export const WEAPON_FOCUS = "weaponFocus";
export const POWER_SPELL_SOURCE = "powerSpellSource";
export const BEAR_TOTEM = "bearTotem";
export const MASTERY_EFFECT = "Maestria em Perícia";

export function bearTotemCircle(items: readonly { type: string; name: string; system: Record<string, unknown> }[]): number {
    const barbarian = items.find(item => item.type === "classe" && classFamily(item.name) === "barbaro");
    return spellAllowance("Druida", Number(barbarian?.system.niveis ?? 1))?.circle ?? 1;
}

export function bearTotemEffectAllowed(effect: { name?: string; description?: string; flags?: Record<string, Record<string, unknown>> }, circle: number): boolean {
    const required = normalize(`${effect.name ?? ""} ${effect.description ?? ""}`).match(/requer\s+(\d+)\s*[º°o]?\s*circulo/);
    const minimum = required ? Number(required[1]) : Number(effect.flags?.tormenta20?.custo) === 5 ? 2 : 1;
    return circle >= minimum;
}

interface WeaponReference {
    name?: string;
    uuid?: string;
    flags?: Record<string, any>;
    _stats?: { compendiumSource?: string | null };
}

export function matchesWeaponFocus(focus: { id: string; name: string }, weapon: WeaponReference): boolean {
    const source = weapon.flags?.[MODULE_ID]?.characterSource ?? weapon._stats?.compendiumSource ?? weapon.uuid;
    return source === focus.id || normalize(weapon.name ?? "") === focus.name;
}

export function skillEffectApplies(keys: readonly string[], id: string | undefined, trained: boolean): boolean {
    return Boolean(id && trained && !["luta", "pont"].includes(id) && keys.includes(id));
}

export function applySkillMastery(item: { parts?: unknown[] }, result: unknown): void {
    const use = result as { onUseEffects?: { description?: string }[]; rollKeep?: string } | undefined;
    if (!item.parts?.length || !use?.onUseEffects?.some(effect => effect.description === MASTERY_EFFECT)) return;
    item.parts[0] = "10";
    delete use.rollKeep;
}
