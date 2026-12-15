import type { CatalogEntry, ItemSource } from "./catalog";
import { normalize } from "./rules";

const SYSTEM_DWARF = "Compendium.tormenta20.racas.Item.VZd0kqQaLQzoISfB";
const MODULE_DWARF = "Compendium.t20-theme-overhaul.racas.Item.d58ae3d35d250be1";

// The module republishes the same dwarf with automated versions of its four racial powers.
const dwarfPowers = new Map([
    ["Compendium.tormenta20.poderes.Item.726XcodKEzHaBYI7", "Compendium.t20-theme-overhaul.poderes.Item.2ccb4d991483aa38"],
    ["Compendium.tormenta20.poderes.Item.SEoIE7cAzTVXn00n", "Compendium.t20-theme-overhaul.poderes.Item.c1932fe7ce5dfb86"],
    ["Compendium.tormenta20.poderes.Item.xWWtgcHqV6PvElXX", "Compendium.t20-theme-overhaul.poderes.Item.ccca8077df0a0385"],
    ["Compendium.tormenta20.poderes.Item.ZfvrgyuDZB7CAptc", "Compendium.t20-theme-overhaul.poderes.Item.1cf575d9a0c7cbbc"],
]);

interface RaceGrant {
    title?: string;
    choices?: { uuid: string }[];
}

export function raceGrants(race: Pick<CatalogEntry, "system">): string[] {
    const grants: RaceGrant[] = race.system.grants ?? [];
    return grants.flatMap(grant => (grant.choices ?? []).map(choice => choice.uuid));
}

const attributeCounts: Record<string, number> = { um: 1, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6 };

export function racialAttributeChoiceCount(race: string, description: string, eligible: number): number {
    const quantity = normalize(description).match(/^(?:distribua\s+)?\+\s*1\s+em\s+(?:exatamente\s+)?(um|dois|tres|quatro|cinco|seis|[1-6])\s+atributos?\b/)?.[1];
    const count = quantity ? (attributeCounts[quantity] ?? Number(quantity)) : (normalize(race) === "humano" ? 3 : 1);
    return Math.min(count, eligible);
}

function raceRules(item: ItemSource, compareDwarves = false): string {
    const { source: _source, ...system } = item.system;
    const dynamic = system.atributosDinamicos;
    if (dynamic && !Array.from(dynamic.value ?? []).length) system.atributosDinamicos = { ...dynamic, description: "" };
    if (compareDwarves) {
        delete system.description;
        system.grants = (system.grants as RaceGrant[] ?? []).map(({ title: _title, ...grant }) => ({
            ...grant,
            choices: grant.choices?.map(choice => ({ ...choice, uuid: dwarfPowers.get(choice.uuid) ?? choice.uuid })),
        }));
    }
    return JSON.stringify({ system, flags: item.flags ?? {}, effects: item.effects ?? [] }, (_key, value: unknown) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return value;
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, (value as Record<string, unknown>)[key]]));
    });
}

interface RaceCandidate { entry: CatalogEntry; item?: ItemSource }

/** Select from a group of races with the same name, preserving distinct rules and unreadable documents. */
export function uniqueRaceOptions(candidates: RaceCandidate[], available: ReadonlyMap<string, CatalogEntry>): CatalogEntry[] {
    const original = candidates.find(({ entry }) => entry.uuid === SYSTEM_DWARF)?.item;
    const automated = candidates.find(({ entry }) => entry.uuid === MODULE_DWARF)?.item;
    const sameDwarf = original && automated && raceRules(original, true) === raceRules(automated, true);
    const originalRules = sameDwarf ? raceRules(original) : undefined;
    const automatedRules = sameDwarf ? raceRules(automated) : undefined;
    const preferred = new Map<string, { entry: CatalogEntry; priority: number }>();
    for (const { entry, item } of candidates) {
        const rules = item ? raceRules(item) : entry.uuid;
        const key = rules === originalRules && automatedRules ? automatedRules : rules;
        const usable = raceGrants(item ?? entry).every(uuid => available.has(uuid));
        const priority = (usable ? 4 : 0) + (sameDwarf && entry.uuid === MODULE_DWARF ? 2 : 0) + Number(Boolean(item?.system.source));
        const previous = preferred.get(key);
        if (!previous || priority > previous.priority) preferred.set(key, { entry, priority });
    }
    return [...preferred.values()].map(({ entry }) => entry);
}
