import { MODULE_ID } from "@/constants";
import { tierAboveIniciante } from "@/tradicao-perdida/format";
import type { CatalogEntry, CharacterCatalog, ItemSource } from "./catalog";
import { ATTRIBUTE_KEYS, ATTRIBUTES, MAX_LEVEL, normalize, type Attribute } from "./rules";

export const ATTRIBUTE_INCREASE = "aumento de atributo";
const INCREASE_FLAG = "characterAttributeIncrease";
export const LEGACY_INCREASE_LEVELS_FLAG = "legacyCharacterAttributeIncreaseLevels";

export interface AttributeIncrease { attribute: Attribute; level: number }

export function isAttributeIncrease(entry?: CatalogEntry): boolean {
    return entry?.type === "poder" && normalize(entry.name) === ATTRIBUTE_INCREASE;
}

export function attributeIncreaseVariant(name: string): Attribute | undefined {
    const label = normalize(name).match(/^aumento de atributo\s*(?:\(([^)]+)\)|-\s*(.+))$/);
    return label ? ATTRIBUTE_KEYS.find(key => normalize(ATTRIBUTES[key]) === (label[1] ?? label[2]).trim()) : undefined;
}

function validLevel(level: unknown): level is number {
    return typeof level === "number" && Number.isInteger(level) && level >= 1 && level <= MAX_LEVEL;
}

function variantEntry(catalog: CharacterCatalog, attribute: Attribute): CatalogEntry | undefined {
    const matches = catalog.list(entry => entry.type === "poder" && entry.category === "classe" && attributeIncreaseVariant(entry.name) === attribute);
    return matches.find(entry => entry.uuid.startsWith("Compendium.tormenta20.poderes.")) ?? matches[0];
}

export function availableAttributeIncreases(catalog: CharacterCatalog, history: readonly AttributeIncrease[], level: number, lockPhysical = false): Attribute[] {
    const tier = tierAboveIniciante(level);
    const used = new Set(history.filter(increase => tierAboveIniciante(increase.level) === tier).map(increase => increase.attribute));
    return ATTRIBUTE_KEYS.filter(key => !used.has(key) && (!lockPhysical || !["for", "des", "con"].includes(key)) && variantEntry(catalog, key));
}

export function actorAttributeIncreases(actor: FoundryActor, currentLevel: number) {
    const stored = actor.flags?.[MODULE_ID]?.[LEGACY_INCREASE_LEVELS_FLAG] as Record<string, unknown> | undefined;
    const legacyLevels: Record<string, number> = {};
    const history: AttributeIncrease[] = [];
    for (const item of actor.items?.contents ?? []) {
        if (item.type !== "poder") continue;
        const flagged = item.flags?.[MODULE_ID]?.[INCREASE_FLAG] as Partial<AttributeIncrease> | undefined;
        if (flagged?.attribute && ATTRIBUTE_KEYS.includes(flagged.attribute) && validLevel(flagged.level)) {
            history.push({ attribute: flagged.attribute, level: flagged.level });
            continue;
        }
        const attribute = attributeIncreaseVariant(item.name);
        if (!attribute) continue;
        // Os itens antigos não têm o nível de aquisição. Registra o patamar atual na primeira subida.
        const saved = stored?.[item.id];
        const level = validLevel(saved) ? saved : currentLevel;
        legacyLevels[item.id] = level;
        history.push({ attribute, level });
    }
    return { history, legacyLevels };
}

export async function attributeIncreaseItem(catalog: CharacterCatalog, increase: AttributeIncrease): Promise<ItemSource> {
    const entry = variantEntry(catalog, increase.attribute);
    if (!entry) throw new Error("O compêndio não disponibiliza o aumento do atributo escolhido.");
    const item = await catalog.item(entry.uuid);
    for (const effect of item.effects ?? []) effect._id = randomID();
    item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], [INCREASE_FLAG]: increase } };
    return item;
}
