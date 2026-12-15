import { T20_SKILLS } from "@/hidden-test/skills";

export const ATTRIBUTES = { for: "Força", des: "Destreza", con: "Constituição", int: "Inteligência", sab: "Sabedoria", car: "Carisma" } as const;
export type Attribute = keyof typeof ATTRIBUTES;
export const ATTRIBUTE_KEYS = Object.keys(ATTRIBUTES) as Attribute[];
export const ATTRIBUTE_COST = new Map([[-1, -1], [0, 0], [1, 1], [2, 2], [3, 4], [4, 7]]);
export const ATTRIBUTE_POINT_BUDGET = 10;
export const MAX_LEVEL = 20;

export const zeroAttributes = (): Record<Attribute, number> => ({ for: 0, des: 0, con: 0, int: 0, sab: 0, car: 0 });

export function attributePointsRemaining(values: readonly number[]): number | undefined {
    const costs = values.map(value => ATTRIBUTE_COST.get(value));
    if (costs.length !== ATTRIBUTE_KEYS.length || costs.some(cost => cost === undefined)) return undefined;
    return costs.reduce<number>((remaining, cost) => remaining - (cost ?? 0), ATTRIBUTE_POINT_BUDGET);
}

export interface AttributeRoll {
    dice: readonly { result: number; active: boolean }[];
    total: number;
}

export const attributeFromRoll = (total: number): number => Math.max(-2, Math.floor((total - 10) / 2));

export interface AttributeRollSet {
    results: AttributeRoll[];
    sum: number;
}

export async function generateAttributeRolls(roll: () => Promise<AttributeRoll>): Promise<AttributeRollSet> {
    const results: AttributeRoll[] = [];
    for (const _attribute of ATTRIBUTE_KEYS) results.push(await roll());
    return { results, sum: results.reduce((total, result) => total + attributeFromRoll(result.total), 0) };
}

export function usesRolledAttributes(values: readonly number[], rolls: AttributeRollSet): boolean {
    const compare = (a: number, b: number) => a - b;
    const available = rolls.results.map(result => attributeFromRoll(result.total)).sort(compare);
    return values.length === available.length && [...values].sort(compare).every((value, index) => value === available[index]);
}

export function normalize(value: string): string {
    return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
}

interface AgeBand {
    name: string;
    min: number;
    levels: number;
    complications: number;
    attributes?: Partial<Record<Attribute, number>>;
    originLimit?: number;
    mana?: number;
    defense?: number;
    resistance?: number;
    smaller?: boolean;
    lockPhysical?: boolean;
}

// Heróis de Arton, pp. 288–291. Adulto pode adquirir o pacote à parte.
const ageBands: AgeBand[] = [
    { name: "Criança", min: 9, levels: 0, complications: 0, attributes: { for: -2, con: -1, sab: -1 }, originLimit: 0, defense: 2, resistance: 5, smaller: true },
    { name: "Adolescente", min: 13, levels: 0, complications: 0, attributes: { sab: -1 }, originLimit: 1, mana: 3 },
    { name: "Jovem", min: 18, levels: 0, complications: 0 },
    { name: "Adulto", min: 25, levels: 0, complications: 0 },
    { name: "Maduro", min: 40, levels: 1, complications: 2 },
    { name: "Velho", min: 60, levels: 2, complications: 3, attributes: { for: -1, des: -1, con: -1 }, lockPhysical: true },
    { name: "Ancião", min: 80, levels: 3, complications: 4, attributes: { for: -2, des: -2, con: -2 }, lockPhysical: true },
];
const doubleAge = new Set(["anao", "meio-elfo", "qareen"]);
const fivefoldAge = new Set(["dahllan", "duende", "eiradaan", "elfo", "golem", "osteon", "satiro", "silfide"]);

export function ageBand(years: number, race: string): AgeBand | undefined {
    if (!Number.isSafeInteger(years) || years < 0) return undefined;
    const ancestry = normalize(race).split(" - ")[0];
    const short = ancestry === "goblin" || ancestry === "trog";
    const adultScale = doubleAge.has(ancestry) ? 2 : fivefoldAge.has(ancestry) ? 5 : 1;
    return ageBands.filter(band => years >= Math.round(band.min * (short ? .7 : band.min >= 25 ? adultScale : 1))).pop();
}

export function ageSummary(band: AgeBand): string {
    const effects = [
        band.levels ? `+${band.levels} ${band.levels === 1 ? "nível inicial" : "níveis iniciais"}` : "",
        ...ATTRIBUTE_KEYS.filter(key => band.attributes?.[key]).map(key => `${ATTRIBUTES[key]} ${band.attributes?.[key]}`),
        band.mana ? `+${band.mana} PM` : "",
        band.defense ? `+${band.defense} Defesa` : "",
        band.resistance ? `+${band.resistance} em testes de resistência` : "",
        band.smaller ? "Uma categoria de tamanho menor" : "",
        band.originLimit === 0 ? "Origem sem benefícios" : band.originLimit === 1 ? "Até um benefício de origem" : "",
        band.complications ? `${band.complications} complicações de idade` : "",
        band.lockPhysical ? "Aumento de Atributo indisponível para Força, Destreza e Constituição" : "",
    ];
    return effects.filter(Boolean).join(" · ");
}

const skillAliases = new Map([...T20_SKILLS, { key: "ofic", label: "Ofício" }].map(skill => [normalize(skill.label), skill.key]));
const parseSkill = (value: string) => skillAliases.get(normalize(value.replace(/\([^)]*\)/g, "").replace(/[^\p{L}\s]+/gu, "")));

export function classSkills(text: string, count: number) {
    const [base = "", optional = ""] = text.split(/\s*,?\s*mais\s+\d+\s+a\s+sua\s+escolha\s+entre\s+/i);
    const groups = base.split(/,|\s+e\s+/).map(group => group.split(/\s+ou\s+/).map(parseSkill).filter((key): key is string => Boolean(key))).filter(group => group.length);
    const choices = optional.split(/,|\s+e\s+/).map(parseSkill).filter((key): key is string => Boolean(key));
    return { fixed: groups.filter(group => group.length === 1).map(([key]) => key), alternatives: groups.filter(group => group.length > 1), choices, count };
}

export const CLASS_ABILITIES: Record<string, Record<number, string[]>> = {
    arcanista: { 1: ["Magias (Arcanista)"], 20: ["Alta Arcana"] },
    barbaro: { 1: ["Fúria"], 3: ["Instinto Selvagem"], 5: ["Redução de Dano"], 20: ["Fúria Titânica"] },
    bardo: { 1: ["Inspiração", "Magias (Bardo)"], 2: ["Eclético"], 20: ["Artista Completo"] },
    bucaneiro: { 1: ["Audácia", "Insolência"], 2: ["Esquiva Sagaz"], 4: ["Evasão (Bucaneiro)"], 8: ["Panache"], 10: ["Evasão Aprimorada (Bucaneiro)"], 20: ["Sorte do Louco"] },
    cacador: { 1: ["Marca da Presa", "Rastreador"], 3: ["Explorador"], 5: ["Caminho do Explorador"], 20: ["Mestre Caçador"] },
    cavaleiro: { 1: ["Baluarte", "Código de Honra"], 2: ["Duelo"], 11: ["Resoluto"], 20: ["Bravura Final"] },
    clerigo: { 1: ["Devoto Fiel (Clérigo)", "Magias (Clérigo)"], 20: ["Mão da Divindade"] },
    druida: { 1: ["Devoto Fiel (Druida)", "Empatia Selvagem (Druida)", "Magias (Druida)"], 2: ["Caminho dos Ermos"], 20: ["Força da Natureza"] },
    frade: { 1: ["Devoto Fiel (Frade)", "Erudição", "Magias (Frade)"], 2: ["Versiculário"], 5: ["Dádiva da Fé"], 20: ["Solo Santificado"] },
    guerreiro: { 1: ["Ataque Especial"], 3: ["Durão"], 6: ["Ataque Extra"], 20: ["Campeão"] },
    inventor: { 1: ["Engenhosidade (Inventor)", "Protótipo"], 2: ["Fabricar Item Superior"], 3: ["Comerciante"], 7: ["Fabricar Item Mágico"], 20: ["Obra-Prima"] },
    ladino: { 1: ["Ataque Furtivo", "Especialista"], 2: ["Evasão (Ladino)"], 4: ["Esquiva Sobrenatural (Ladino)"], 8: ["Olhos nas Costas"], 10: ["Evasão Aprimorada (Ladino)"], 20: ["A Pessoa Certa para o Trabalho"] },
    lutador: { 1: ["Briga", "Golpe Relâmpago"], 3: ["Casca Grossa"], 5: ["Golpe Cruel"], 10: ["Golpe Violento"], 20: ["Dono da Rua"] },
    magimarcialista: { 1: ["Cadência Magimarcial", "Magificação", "Magias (Magimarcialista)"], 2: ["Bravado Magimarcial"], 3: ["Dança Defensiva"], 7: ["Arte Sublime"], 20: ["Crescendo Vitorioso"] },
    mistico: { 1: ["Afinidade", "Ataque Elemental", "Magias"], 2: ["Língua Primordial"], 3: ["Tradição Oral"], 4: ["Sexto Sentido"], 20: ["Comunhão Suprema"] },
    necromante: { 1: ["Falar com Mortos", "Magias (Necromante)"], 2: ["Animar Cadáver"], 3: ["Necrologia"], 4: ["Distorção Necrótica"], 5: ["Necropotência"], 20: ["Domínio Sobre a Morte"] },
    nobre: { 1: ["Autoconfiança", "Espólio", "Orgulho"], 2: ["Riqueza"], 3: ["Gritar Ordens"], 5: ["Presença Aristocrática"], 7: ["Palavras Afiadas"], 20: ["Realeza"] },
    paladino: { 1: ["Abençoado", "Código do Herói", "Golpe Divino"], 2: ["Cura pelas Mãos"], 3: ["Aura Sagrada"], 20: ["Vingador Sagrado"] },
    treinador: { 1: ["Direcionar", "Melhor Amigo"], 2: ["Domar Criatura"], 5: ["Treino Especializado"], 6: ["Sincronia de Combate"], 20: ["Sincronia Perfeita"] },
};

export const MARTIAL_CLASSES = new Set(["barbaro", "cacador", "cavaleiro", "clerigo", "guerreiro", "paladino"]);
export const HEAVY_CLASSES = new Set(["cavaleiro", "clerigo", "guerreiro", "paladino"]);

export function classPowerGroup(name: string): string {
    const key = normalize(name);
    return key === "magimarcialista" ? "bardo" : key === "necromante" ? "arcanista" : key;
}

export function spellAllowance(name: string, level: number): { type: "arc" | "div"; circle: number; count: number; schools?: boolean } | undefined {
    const caster = normalize(name);
    if (["arcanista", "necromante", "clerigo", "frade"].includes(caster)) {
        return { type: ["arcanista", "necromante"].includes(caster) ? "arc" : "div", circle: Math.min(5, 1 + Math.floor((level - 1) / 4)), count: level === 1 ? 3 : 1 };
    }
    if (["bardo", "magimarcialista", "druida", "mistico"].includes(caster)) {
        const circle = level < 6 ? 1 : level < 10 ? 2 : level < 14 ? 3 : 4;
        return { type: caster === "druida" ? "div" : "arc", circle, count: level === 1 ? 2 : level % 2 === 0 ? 1 : 0, schools: true };
    }
    return undefined;
}

export function resourceAfterAdvance(current: number, oldMax: number, newMax: number): number {
    return Math.min(newMax, current + newMax - oldMax);
}
