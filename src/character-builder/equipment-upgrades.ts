import type { CatalogEntry, ItemSource } from "./catalog";
import type { Option } from "./dialog";
import { normalize } from "./rules";

export interface EquipmentUpgrades { modifiers: string[]; material: string }
export const emptyUpgrades = (): EquipmentUpgrades => ({ modifiers: [], material: "" });

type UpgradeTemplate = Record<string, unknown> & { name: string; description?: string; flags?: { tormenta20?: { items?: string } } };
type Templates = Record<string, UpgradeTemplate>;
type Labels = Record<string, string>;
interface UpgradeConfig {
    specialMaterials?: Labels;
    weaponUpgrades?: Labels;
    armorUpgrades?: Labels;
    shieldUpgrades?: Labels;
    esotericUpgrades?: Labels;
    toolUpgrades?: Labels;
    itemUpgrades?: Labels;
    upgrades?: { general?: Templates; weapon?: Templates; ammo?: Templates; esoteric?: Templates; tools?: Templates; armor?: Record<string, Templates> };
}

function config(): UpgradeConfig {
    return (CONFIG as unknown as { T20?: UpgradeConfig }).T20 ?? {};
}

export function equipmentUpgradeLabels(item: ItemSource): string[] {
    const cfg = config();
    const names = { ...cfg.itemUpgrades, ...cfg.weaponUpgrades, ...cfg.armorUpgrades, ...cfg.shieldUpgrades,
        ...cfg.esotericUpgrades, ...cfg.toolUpgrades, ...cfg.specialMaterials };
    return Object.values(item.system.upgrades ?? {}).filter((key): key is string => typeof key === "string" && Boolean(names[key]))
        .map(key => game.i18n.localize(names[key]));
}

// Jogo do Ano, tabelas 3-7 e 3-9. Materiais contam como uma melhoria.
const improvementPrices = [0, 300, 3000, 9000, 18000];
const materials = ["ruby-steel", "adamant", "everlasting-ice", "dark-wood", "red-matter", "mithril"];
const materialPrices: Record<string, number[]> = {
    arma: [6000, 3000, 600, 1500, 1500, 1500], leve: [3000, 6000, 1500, 0, 6000, 1500],
    pesada: [6000, 18000, 3000, 0, 18000, 12000], escudo: [3000, 6000, 1500, 1500, 6000, 1500],
    esoterico: [6000, 3000, 3000, 1500, 3000, 3000],
};

function materialPrice(entry: CatalogEntry, key: string): number {
    return materialPrices[entry.type === "arma" ? "arma" : entry.category]?.[materials.indexOf(key)] ?? 0;
}

export function upgradeCost(entry: CatalogEntry, upgrades: EquipmentUpgrades): number {
    const count = upgrades.modifiers.length + Number(Boolean(upgrades.material));
    return ((improvementPrices[count] ?? 0) + materialPrice(entry, upgrades.material)) * 100;
}

export function upgradeOptions(entry: CatalogEntry): { modifiers: Option[]; materials: Option[] } {
    const cfg = config();
    const category = entry.category;
    const categoryLabels = entry.type === "arma" ? cfg.weaponUpgrades : category === "escudo" ? cfg.shieldUpgrades
        : ["leve", "pesada"].includes(category) ? cfg.armorUpgrades : category === "esoterico" ? cfg.esotericUpgrades
        : ["ferramenta", "traje"].includes(category) ? cfg.toolUpgrades : undefined;
    if (!categoryLabels || Object.values(entry.system.upgrades ?? {}).some(Boolean)) return { modifiers: [], materials: [] };
    const labels = (entries: Labels) => Object.entries(entries).map(([value, label]) => ({ value, label: game.i18n.localize(label) }));
    const modifiers = labels({ ...cfg.itemUpgrades, ...categoryLabels }).filter(option => option.value !== "specialmaterial");
    const wood = category === "esoterico" || (category === "escudo" && normalize(entry.name).includes("leve"))
        || (entry.type === "arma" && /\b(arco|bordao|clava|lanca|pique|tacape)\b/.test(normalize(entry.name)));
    return { modifiers, materials: labels(cfg.specialMaterials ?? {}).filter(option => materialPrice(entry, option.value) > 0 && (option.value !== "dark-wood" || wood)) };
}

export function upgradeConflict(upgrades: EquipmentUpgrades): string | undefined {
    const keys = new Set(upgrades.modifiers);
    if (keys.size + Number(Boolean(upgrades.material)) > 4) return "Escolha até quatro melhorias, incluindo o material especial.";
    if (keys.has("pungent") && !keys.has("accurate")) return "Pungente exige Certeira.";
    if (keys.has("atrocious") && !keys.has("cruel")) return "Atroz exige Cruel.";
    if (keys.has("undermeasure") && !keys.has("adjusted")) return "Sob medida exige Ajustada.";
    if (keys.has("massive") && keys.has("precise")) return "Escolha entre Maciça e Precisa.";
    if (keys.has("delicate") && keys.has("reinforced")) return "Escolha entre Delicada e Reforçada.";
}

export function applyEquipmentUpgrades(item: ItemSource, entry: CatalogEntry, upgrades: EquipmentUpgrades): void {
    if (!upgrades.modifiers.length && !upgrades.material) return;
    item.system.upgrades = { ...item.system.upgrades, material: upgrades.material };
    upgrades.modifiers.forEach((key, index) => { item.system.upgrades[`melhoria${index + 1}`] = key; });
    item.system.preco = Number(item.system.preco ?? 0) + upgradeCost(entry, upgrades) / 100;
    const cfg = config().upgrades;
    const specific = entry.type === "arma" ? cfg?.weapon : entry.category === "esoterico" ? cfg?.esoteric
        : ["ferramenta", "traje"].includes(entry.category) ? cfg?.tools : { ...cfg?.armor?.general, ...cfg?.armor?.[entry.category] };
    const templates = { ...cfg?.general, ...specific };
    item.effects ??= [];
    for (const key of [...upgrades.modifiers, upgrades.material].filter(Boolean)) {
        const template = templates[key];
        if (!template) continue;
        const effect = structuredClone(template);
        const tags = effect.flags?.tormenta20;
        if (tags?.items) tags.items = tags.items.split(";").map(tag => game.i18n.localize(tag.trim())).join(";");
        item.effects.push({ ...effect, name: game.i18n.localize(effect.name), description: game.i18n.localize(effect.description ?? ""), img: item.img });
    }
}
