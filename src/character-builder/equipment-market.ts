import type { CatalogEntry } from "./catalog";
import { normalize } from "./rules";
import { classProficiencies } from "./class-proficiencies";
import { emptyUpgrades, upgradeCost, type EquipmentUpgrades } from "./equipment-upgrades";
import type { StartingMoneyRoll } from "./equipment-roll";
import { bookPrice } from "./equipment-prices";

// Jogo do Ano, tabela 3-1 (p. 140). Valores em tibares de prata.
const STARTING_MONEY = [0, 0, 300, 600, 1000, 2000, 3000, 5000, 7000, 10000, 13000, 19000, 27000, 36000, 49000, 66000, 88000, 110000, 150000, 200000, 260000];
const currency = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
export const startingFunds = (level: number, roll: number, multiplier: number) => Math.round((level === 1 ? roll : STARTING_MONEY[level]) * multiplier * 100);
export const startingCoins = (cents: number) => ({ tp: Math.floor(cents / 100), tc: (cents % 100) / 10 });

export function tibar(cents: number): string {
    const { tp, tc } = startingCoins(Math.abs(cents));
    const silver = tp || !tc ? `T$ ${currency.format(tp)}` : "";
    const copper = tc ? `${currency.format(tc)} TC` : "";
    const amount = [silver, copper].filter(Boolean).join(" e ");
    if (cents >= 0) return amount;
    return silver && copper ? `−(${amount})` : `−${amount}`;
}

export interface EquipmentLine {
    key: string;
    entry: CatalogEntry;
    quantity: number;
    initial: boolean;
    label?: string;
    includedUpgrades?: EquipmentUpgrades;
}

export interface EquipmentDraft {
    picks: Record<string, string>;
    excluded: Set<string>;
    upgrades: Map<string, EquipmentUpgrades>;
    purchases: Map<string, EquipmentLine>;
    startingRoll?: StartingMoneyRoll;
    classKit?: { owner: string; alchemy?: Record<string, number>; item?: string; modifier?: string };
}

export function emptyEquipment(): EquipmentDraft {
    return { picks: {}, excluded: new Set(), upgrades: new Map(), purchases: new Map() };
}

export function itemPrice(entry: CatalogEntry): number | undefined {
    const published = bookPrice(entry);
    const raw = published === undefined ? entry.system.preco : published;
    if (raw == null || raw === "") return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : undefined;
}

export function sourceBook(entry: CatalogEntry): string {
    return entry.source.split(/\s*\(p[áa]g\.|,\s*p\./i)[0].trim();
}

const magicEquipmentPack = "Compendium.tormenta20.equipamentos-magicos.";

// Jogo do Ano, tabelas 3-3 e 3-5. O compêndio também guarda documentos de ataque e esotéricos do tipo arma.
const simpleMelee = ["Adaga", "Espada curta", "Foice", "Clava", "Lança", "Maça", "Bordão", "Pique", "Tacape"];
const standardWeapons = {
    simples: [...simpleMelee, "Azagaia", "Besta leve", "Funda", "Arco curto"],
    marcial: ["Machadinha", "Cimitarra", "Espada longa", "Florete", "Machado de batalha", "Mangual", "Martelo de guerra", "Picareta", "Tridente",
        "Alabarda", "Alfange", "Gadanho", "Lança montada", "Machado de guerra", "Marreta", "Montante", "Arco longo", "Besta pesada"],
    exotica: ["Chicote", "Espada bastarda", "Katana", "Machado anão", "Corrente de espinhos", "Machado táurico", "Rede"],
    fogo: ["Pistola", "Mosquete"],
};
const weaponTable = new Map(Object.entries(standardWeapons).flatMap(([proficiency, names]) => names.map(name => [normalize(name), proficiency] as const)));
const meleeTable = new Set(simpleMelee.map(normalize));
const armorTable = new Set(["Armadura acolchoada", "Armadura de couro", "Couro batido", "Gibão de peles", "Couraça", "Brunea",
    "Cota de malha", "Loriga segmentada", "Meia armadura", "Armadura completa", "Escudo leve", "Escudo pesado"].map(normalize));
const armorCategories = new Set(["leve", "pesada", "escudo"]);

const weaponProficiency = (entry: CatalogEntry) => entry.type === "arma" ? weaponTable.get(normalize(entry.name)) : undefined;
const isArcaneStaff = (entry: CatalogEntry) => normalize(entry.name) === "cajado arcano";

export function isStartingEquipment(entry: CatalogEntry): boolean {
    const core = normalize(entry.source).includes("jogo do ano")
        || (entry.uuid.startsWith("Compendium.tormenta20.equipamentos.Item.") && entry.source === "Equipamentos");
    return core && ![entry.uuid, entry.compendiumSource].some(uuid => uuid?.startsWith(magicEquipmentPack))
        && !Object.values(entry.system.upgrades ?? {}).some(Boolean)
        && (entry.type !== "arma" || weaponProficiency(entry) != null)
        && (entry.type !== "equipamento" || !armorCategories.has(entry.category) || armorTable.has(normalize(entry.name)));
}

export function equipmentCategory(entry: CatalogEntry): string {
    if (isArcaneStaff(entry)) return "Esotéricos";
    if (entry.type === "arma") return "Armas";
    switch (entry.category) {
        case "leve": case "pesada": return "Armaduras";
        case "escudo": return "Escudos";
        case "ammo": return "Munições";
        case "esoterico": return "Esotéricos";
        case "acessorio": return "Acessórios";
        case "traje": return "Vestuário";
        case "ferramenta": return "Ferramentas";
        case "alchemy": case "material": return "Alquimia";
        case "food": return "Alimentação";
        case "potion": case "scroll": return "Poções e pergaminhos";
        default: return "Itens gerais";
    }
}

export function equipmentSummary(entry: CatalogEntry): string {
    const stats: string[] = [];
    const damage = entry.system.rolls?.find((roll: { type: string }) => roll.type === "dano")?.parts?.[0]?.[0];
    if (entry.type === "arma" && damage) stats.push(`Dano ${damage}`);
    if (entry.system.proficiencia && !isArcaneStaff(entry)) stats.push(String(entry.system.proficiencia));
    if (Number(entry.system.qtd) > 1) stats.push(`${entry.system.qtd} por lote`);
    if (entry.system.espacos != null) stats.push(`${entry.system.espacos} esp.`);
    return stats.join(" · ");
}

export interface StartingSlot { key: string; label: string; entries: CatalogEntry[] }

const originItems: Record<string, Array<string | [string, number]>> = {
    acolito: ["Símbolo Sagrado", "Traje de sacerdote"], artesao: ["Instrumentos de Ofício"], "assistente de laboratorio": ["Instrumentos de Ofício"],
    batedor: ["Barraca", "Equipamento de Viagem"], capanga: ["Tatuagem"], charlatao: ["Estojo de Disfarces", "Joia falsificada"],
    circense: ["Três bolas coloridas para malabarismo"], curandeiro: [["Bálsamo restaurador", 2], "Maleta de Medicamentos"],
    eremita: ["Barraca", "Equipamento de Viagem"], escravo: ["Algemas", "Maça"], estudioso: ["Coleção de Livros"],
    fazendeiro: ["Carroça", "Lança", ["Ração de viagem", 10], "Animal Comum"], aristocrata: ["Traje da corte"],
    forasteiro: ["Equipamento de Viagem", "Instrumento musical exótico", "Traje estrangeiro"], gladiador: ["Item Admirador"],
    guarda: ["Apito", "Insígnia de milícia"], herdeiro: ["Anel de sinete"],
    "heroi campones": ["Carroça", "Lança", ["Ração de viagem", 10], "Animal Comum"], marujo: ["Corda (10m)"],
    mateiro: ["Arco curto", "Barraca", "Equipamento de Viagem", "Flechas"], mercador: ["Carroça"], minerador: ["Gemas preciosas", "Picareta"],
    nomade: ["Bordão", "Equipamento de Viagem"], pivete: ["Gazua", "Animal Urbano"], refugiado: ["Item estrangeiro"], selvagem: ["Animal de Estimação"],
    soldado: ["Uniforme militar", "Insígnia do exército"], taverneiro: ["Clava", "Panela", "Avental", "Caneca", "Pano sujo"],
};

export function equipmentForClass(stock: CatalogEntry[], className: string, extraShield: boolean, originName: string): { slots: StartingSlot[]; defaults: EquipmentLine[] } {
    const core = stock.filter(isStartingEquipment);
    const origin = normalize(originName);
    const proficiency = classProficiencies(className);
    const heavy = proficiency.armor.includes("pes");
    const simple = core.filter(entry => weaponProficiency(entry) === "simples");
    const martial = core.filter(entry => weaponProficiency(entry) === "marcial");
    const armor = new Set(["armadura de couro", "couro batido", "gibao de peles", ...(heavy ? ["brunea"] : [])]);
    const named = (...names: string[]) => core.filter(entry => names.some(name => normalize(name) === normalize(entry.name)));
    const originChoices: Record<string, CatalogEntry[]> = {
        "amigo dos animais": named("Cão de caça", "Cavalo", "Pônei", "Trobo"), artista: named("Estojo de Disfarces", "Instrumento Musical"),
        capanga: simple.filter(entry => meleeTable.has(normalize(entry.name))), criminoso: named("Estojo de Disfarces", "Gazua"),
        gladiador: [...martial, ...core.filter(entry => weaponProficiency(entry) === "exotica")],
        guarda: martial, "membro de guilda": named("Gazua", "Instrumentos de Ofício"),
        selvagem: simple, soldado: martial, trabalhador: named("Maça", "Lança"),
    };
    const slots = [
        { key: "simple", label: "Arma simples", entries: simple },
        { key: "martial", label: "Arma marcial", entries: proficiency.weapons.includes("marcial") ? martial : [] },
        { key: "armor", label: "Armadura", entries: proficiency.receivesArmor ? core.filter(entry => entry.type === "equipamento" && armor.has(normalize(entry.name))) : [] },
        { key: "origin", label: "Item da origem", entries: originChoices[origin] ?? [] },
    ].filter(slot => slot.entries.length > 0);
    const fixed = ["Mochila", "Saco de dormir", "Traje de viajante", ...(proficiency.armor.includes("esc") || extraShield ? ["Escudo leve"] : []), ...(originItems[origin] ?? [])];
    const defaults = fixed.flatMap(item => {
        const [name, quantity] = typeof item === "string" ? [item, 1] : item;
        const entry = core.find(item => normalize(item.name) === normalize(name));
        return entry ? [{ key: `kit:${entry.uuid}`, entry, quantity, initial: true }] : [];
    });
    return { slots, defaults };
}

export function selectedKit(slots: StartingSlot[], fixed: EquipmentLine[], draft: EquipmentDraft): EquipmentLine[] {
    return [...fixed, ...slots.map(slot => {
        const entry = slot.entries.find(entry => entry.uuid === draft.picks[slot.key]) ?? slot.entries[0];
        return { key: `kit:${slot.key}:${entry.uuid}`, entry, quantity: 1, initial: true };
    })];
}

export function equipmentLineUpgrades(line: EquipmentLine, draft: EquipmentDraft): EquipmentUpgrades {
    return draft.upgrades.get(line.key) ?? line.includedUpgrades ?? emptyUpgrades();
}

export function equipmentLineUpgradeCost(line: EquipmentLine, upgrades: EquipmentUpgrades): number {
    return upgradeCost(line.entry, upgrades) - (line.includedUpgrades ? upgradeCost(line.entry, line.includedUpgrades) : 0);
}

export function kitResale(line: EquipmentLine): number {
    return Math.round(((itemPrice(line.entry) ?? 0) + (line.includedUpgrades ? upgradeCost(line.entry, line.includedUpgrades) : 0)) * line.quantity / 2);
}

export function equipmentAccount(funds: number, kit: EquipmentLine[], draft: EquipmentDraft,
    cost = (line: EquipmentLine) => equipmentLineUpgradeCost(line, equipmentLineUpgrades(line, draft))) {
    const kept = kit.filter(line => !draft.excluded.has(line.key));
    const sold = kit.filter(line => draft.excluded.has(line.key));
    const purchases = [...draft.purchases.values()];
    const refund = sold.reduce((total, line) => total + kitResale(line), 0);
    const costs = kept.reduce((total, line) => total + cost(line) * line.quantity, 0)
        + purchases.reduce((total, line) => total + ((itemPrice(line.entry) ?? 0) + cost(line)) * line.quantity, 0);
    return { kept, sold, purchases, refund, costs, balance: funds + refund - costs };
}
