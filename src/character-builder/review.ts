import { escapeHtml } from "./dialog";
import { ATTRIBUTE_KEYS, ATTRIBUTES } from "./rules";
import type { CharacterActor } from "./create";
import type { ItemSource } from "./catalog";
import { MODULE_ID } from "@/constants";
import { SCHOOLS, validSchools } from "./spell-schools";
import { WYNLLA_SPELL_FLAG } from "@/atlas/wynlla-rules";
import { powerOptionLabel } from "./power-option";

export interface ReviewStat { key: string; label: string; value: string | number | undefined }
export interface ReviewGroup { label: string; items: readonly string[] }

export function reviewStats(stats: readonly ReviewStat[], attributes = false): string {
    return `<dl class="builder-review-stats${attributes ? " builder-review-attributes" : ""}">${stats.map(({ key, label, value }) =>
        `<div><dt>${escapeHtml(label)}</dt><dd data-review="${escapeHtml(key)}"${key === "defense" ? " data-predicted-defense" : ""}>${escapeHtml(value ?? "Indisponível")}</dd></div>`).join("")}</dl>`;
}

export function reviewGroups(groups: readonly ReviewGroup[]): string {
    return `<div class="builder-review-groups">${groups.filter(group => group.items.length).map(group =>
        `<section><h3>${escapeHtml(group.label)}</h3><ul>${group.items.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul></section>`).join("")}</div>`;
}

export function reviewAttributes(actor: CharacterActor | undefined): string {
    return reviewStats(ATTRIBUTE_KEYS.map(key => {
        const value = actor?.system?.atributos?.[key]?.value;
        return { key, label: ATTRIBUTES[key], value: value != null && value > 0 ? `+${value}` : value };
    }), true);
}

export function reviewPower(item: ItemSource, findSpell: (id: string) => string | undefined): string {
    const flags = item.flags?.[MODULE_ID];
    const spell = flags?.spellPowerTarget ?? flags?.[WYNLLA_SPELL_FLAG];
    const details = typeof spell === "string" ? findSpell(spell) : powerOptionLabel(item) ?? reviewSchools([flags?.spellSpecialistSchool ?? flags?.spellMasterSchool]);
    return [item.name, details].filter(Boolean).join(" · ");
}

export function reviewSchools(schools: unknown): string {
    return validSchools(schools).map(key => SCHOOLS[key as keyof typeof SCHOOLS]).join(", ");
}
