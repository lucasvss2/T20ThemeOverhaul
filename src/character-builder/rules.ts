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
    const cleaned = text.replace(/(\p{L})-\s+(?=\p{L})/gu, "$1").replace(/\)\s+(?=\p{Lu})/gu, "), ");
    const [base = "", optional = ""] = cleaned.split(/\s*,?\s*mais\s+\d+\s+a\s+sua\s+escolha\s+entre\s+/i);
    const groups = base.split(/,|\s+e\s+/).map(group => group.split(/\s+ou\s+/).map(parseSkill).filter((key): key is string => Boolean(key))).filter(group => group.length);
    const choices = optional.split(/,|\s+e\s+/).map(parseSkill).filter((key): key is string => Boolean(key));
    return { fixed: groups.filter(group => group.length === 1).map(([key]) => key), alternatives: groups.filter(group => group.length > 1), choices, count };
}

export const CLASS_ABILITIES: Record<string, Record<number, string[]>> = {
    arcanista: { 1: ["Magias (Arcanista)"], 20: ["Alta Arcana"] },
    barbaro: { 1: ["Fúria"], 3: ["Instinto Selvagem"], 5: ["Redução de Dano"], 20: ["Fúria Titânica"] },
    bardo: { 1: ["Inspiração", "Magias (Bardo)"], 2: ["Eclético"], 20: ["Artista Completo"] },
    bucaneiro: { 1: ["Audácia", "Insolência"], 2: ["Evasão (Bucaneiro)"], 3: ["Esquiva Sagaz"], 5: ["Panache"], 10: ["Evasão Aprimorada (Bucaneiro)"], 20: ["Sorte do Louco"] },
    cacador: { 1: ["Marca da Presa", "Rastreador"], 3: ["Explorador"], 5: ["Caminho do Explorador"], 20: ["Mestre Caçador"] },
    cavaleiro: { 1: ["Baluarte", "Código de Honra"], 2: ["Duelo"], 11: ["Resoluto"], 20: ["Bravura Final"] },
    clerigo: { 1: ["Devoto Fiel (Clérigo)", "Magias (Clérigo)"], 20: ["Mão da Divindade"] },
    druida: { 1: ["Devoto Fiel (Druida)", "Empatia Selvagem (Druida)", "Magias (Druida)"], 2: ["Caminho dos Ermos"], 20: ["Força da Natureza"] },
    frade: { 1: ["Devoto Fiel (Frade)", "Erudição", "Magias (Frade)"], 2: ["Versiculário"], 20: ["Solo Santificado"] },
    guerreiro: { 1: ["Ataque Especial"], 3: ["Durão"], 6: ["Ataque Extra"], 20: ["Campeão"] },
    inventor: { 1: ["Engenhosidade (Inventor)", "Protótipo"], 2: ["Fabricar Item Superior"], 3: ["Comerciante"], 7: ["Encontrar Fraqueza"],
        9: ["Fabricar Item Mágico"], 10: ["Olho de Dragão"], 20: ["Obra-Prima"] },
    ladino: { 1: ["Ataque Furtivo", "Especialista"], 2: ["Evasão (Ladino)"], 4: ["Esquiva Sobrenatural (Ladino)"], 8: ["Olhos nas Costas"], 10: ["Evasão Aprimorada (Ladino)"], 20: ["A Pessoa Certa para o Trabalho"] },
    lutador: { 1: ["Briga", "Golpe Relâmpago"], 3: ["Casca Grossa"], 5: ["Golpe Cruel"], 9: ["Golpe Violento"], 20: ["Dono da Rua"] },
    magimarcialista: { 1: ["Cadência Magimarcial", "Magificação", "Magias (Magimarcialista)"], 2: ["Bravado Magimarcial"], 3: ["Dança Defensiva"], 7: ["Arte Sublime"], 20: ["Crescendo Vitorioso"] },
    mistico: { 1: ["Afinidade", "Ataque Elemental", "Magias"], 2: ["Língua Primordial"], 3: ["Tradição Oral"], 4: ["Sexto Sentido"], 20: ["Comunhão Suprema"] },
    necromante: { 1: ["Caminho do Arcanista: Necromante", "Falar com Mortos", "Magias (Necromante)"], 2: ["Animar Cadáver"], 3: ["Necrologia"],
        4: ["Distorção Necrótica"], 5: ["Necropotência"], 20: ["Domínio Sobre a Morte"] },
    nobre: { 1: ["Autoconfiança", "Espólio", "Orgulho"], 2: ["Palavras Afiadas"], 3: ["Riqueza"], 4: ["Gritar Ordens"], 5: ["Presença Aristocrática"], 20: ["Realeza"] },
    paladino: { 1: ["Abençoado", "Código do Herói", "Golpe Divino"], 2: ["Cura pelas Mãos"], 3: ["Aura Sagrada"], 20: ["Vingador Sagrado"] },
    treinador: { 1: ["Direcionar", "Melhor Amigo"], 2: ["Domar Criatura"], 6: ["Sincronia de Combate"], 20: ["Sincronia Perfeita"] },
    alquimista: { 1: ["Engenhosidade", "Laboratório Pessoal"], 2: ["Alquimista Iniciado"], 3: ["Mistura Básica"], 5: ["Aplicação Rápida"],
        7: ["Magia Engarrafada"], 8: ["Odores Alquímicos"], 9: ["Fabricar Emulsão"], 10: ["Mestre Alquimista"], 11: ["Bombardeio Eficiente"], 20: ["Pedra Filosofal"] },
    atleta: { 1: ["Briga", "Façanha Atlética"], 2: ["Arremesso Atlético", "Poderio Muscular"], 3: ["Casca Grossa"], 5: ["Mais Alto e Mais Rápido"], 9: ["Disciplina Atlética"], 20: ["Corpo Ideal"] },
    burgues: { 1: ["Meios de Produção", "Orgulho", "Poder Monetário"], 2: ["Desmoralizar"], 3: ["Negociante Nato"], 4: ["Suborno"], 5: ["Ostentação"], 9: ["Novo Rico"], 20: ["Magnata"] },
    capanga: { 1: ["Ataque Furtivo Brutal"], 2: ["Evasão", "Poder de Ladino"], 3: ["Rápido e Rasteiro"], 4: ["Cara Feia"], 6: ["Flanquear Aprimorado"],
        8: ["Olhos nas Costas"], 10: ["Evasão Aprimorada"], 20: ["Debulhar Inimigos"] },
    cruzado: { 1: ["Devoto Fiel", "Magias (Cruzado)", "Presente dos Deuses"], 2: ["Alma Guerreira"], 3: ["Fé Inabalável"], 10: ["Oração Marcial"], 20: ["Guerreiro Santificado"] },
    duelista: { 1: ["Duelo", "Insolência"], 3: ["Esquiva Sagaz"], 4: ["Truques de Capa"], 20: ["Duelista Lendário"] },
    ermitao: { 1: ["Devoto Fiel", "Empatia Selvagem", "Magias (Ermitão)"], 3: ["Sítio Sagrado"], 5: ["Vínculo com a Terra"], 11: ["Temperado pelo Clima"], 20: ["Eixo de Pedras"] },
    inovador: { 1: ["Do Bom e do Melhor", "Sequência Especial"], 2: ["Bombardeio Sequencial"], 3: ["Acrobacia Defensiva"], 4: ["Domínio Excêntrico"], 7: ["Técnica Revolucionária"], 20: ["Estilo Único"] },
    "machado de pedra": { 1: ["Fúria", "Grunhidos", "Machado de Pedra", "Tanga de Peles"], 2: ["Fúria Primitiva"], 3: ["Instinto Selvagem"],
        5: ["Resiliência Primal"], 20: ["Fúria Rústica"] },
    miragem: { 1: ["Dança da Areia", "Movimento Furtivo"], 3: ["Investida Acrobática"], 5: ["Cortina de Poeira"], 7: ["Guerrilheiro das Dunas"], 9: ["Mergulho Terrestre"], 20: ["Corpo de Areia"] },
    samurai: { 1: ["Arma Ancestral", "Código do Samurai", "Grito de Kiai"], 3: ["Olhar Assustador"], 10: ["Arma Espiritual"], 20: ["Shogun"] },
    santo: { 1: ["Abençoado", "Código do Herói", "Ladainha de Combate"], 2: ["Santo Curandeiro"], 3: ["Vaso do Espírito"], 6: ["Mártir"], 8: ["Pira Santa"], 20: ["Vingador Santificado"] },
    seteiro: { 1: ["Caminho do Atirador", "Marca da Presa", "Tiro de Supressão"], 3: ["Evasão"], 5: ["Disparo Constritor"], 10: ["Rajada de Flechas"],
        13: ["Evasão Aprimorada"], 15: ["Sentinela"], 20: ["Mestre do Disparo"] },
    usurpador: { 1: ["Inimigo dos Deuses", "Magias (Usurpador)", "Usurpar"], 2: ["Canalização Falsa"], 3: ["Discrição Divina"], 4: ["Poder Capturado"], 20: ["Roubo Divino"] },
    vassalo: { 1: ["Baluarte", "Código de Honra", "Jovem Pajem", "Suserano"], 2: ["Valete"], 3: ["Escudeiro Aprendiz"], 4: ["Guarda do Castelo"],
        5: ["Vigilante de Estradas"], 6: ["Cavaleiro do Reino"], 7: ["Sargento do Reino"], 8: ["Capitão do Reino"], 10: ["Barão"], 11: ["Visconde"],
        12: ["Conde"], 13: ["Marquês"], 14: ["Duque"], 15: ["Arquiduque"], 16: ["Conselheiro Real"], 17: ["Rei Mercenário"],
        18: ["Rei"], 19: ["Alto Rei"], 20: ["Imperador"] },
    ventanista: { 1: ["Charme", "Truques do Ofício"], 2: ["Evasão"], 3: ["Disfarce Elaborado"], 4: ["Esquiva Sobrenatural"], 7: ["Virar a Casaca"],
        8: ["Olhos nas Costas"], 10: ["Evasão Aprimorada"], 11: ["Provocação Ousada"], 20: ["O Grande Golpe"] },
};

export const MARTIAL_CLASSES = new Set(["barbaro", "cacador", "cavaleiro", "clerigo", "guerreiro", "paladino"]);
export const HEAVY_CLASSES = new Set(["cavaleiro", "clerigo", "guerreiro", "paladino"]);

// Some compendia supply the class document with an empty skill list.
const supplementalSkills: Record<string, ReturnType<typeof classSkills>> = {
    alquimista: { fixed: ["alqu", "vont"], alternatives: [], count: 4, choices: ["conh", "cura", "dipl", "fort", "inic", "inve", "luta", "mist", "ofic", "pilo", "perc", "pont"] },
    atleta: { fixed: ["atle", "luta"], alternatives: [], count: 4, choices: ["acro", "ades", "cava", "cura", "fort", "inic", "inti", "ofic", "perc", "pilo", "pont", "refl"] },
    burgues: { fixed: ["dipl", "vont"], alternatives: [], count: 6, choices: ["ades", "atua", "cava", "conh", "enga", "fort", "guer", "inic", "inti", "intu", "inve", "joga", "luta", "nobr", "ofic", "perc", "pont"] },
    duelista: { fixed: ["refl"], alternatives: [["luta", "pont"]], count: 2, choices: ["acro", "atle", "atua", "dipl", "fort", "inic", "inti", "luta", "ofic", "perc", "pilo", "pont"] },
    ermitao: { fixed: ["sobr", "vont"], alternatives: [], count: 2, choices: ["ades", "atle", "cava", "conh", "cura", "fort", "inic", "intu", "luta", "mist", "ofic", "perc", "reli"] },
    frade: { fixed: ["reli", "vont"], alternatives: [], count: 4, choices: ["ades", "atua", "conh", "cura", "dipl", "fort", "guer", "inic", "inti", "intu", "inve", "mist", "ofic", "perc", "nobr"] },
    inovador: { fixed: ["acro"], alternatives: [["luta", "pont"]], count: 2, choices: ["ades", "atle", "conh", "fort", "guer", "inic", "inti", "inve", "luta", "ofic", "pont", "refl"] },
    "machado de pedra": { fixed: ["fort", "luta"], alternatives: [], count: 2, choices: ["ades", "atle", "cava", "inic", "inti", "ofic", "perc", "pont", "sobr", "vont"] },
    magimarcialista: { fixed: ["atua", "luta"], alternatives: [], count: 6, choices: ["acro", "atle", "cava", "conh", "dipl", "enga", "fort", "guer", "inic", "joga", "mist", "refl"] },
    miragem: { fixed: ["refl"], alternatives: [["luta", "pont"]], count: 2, choices: ["acro", "ades", "atle", "fort", "furt", "guer", "inic", "inti", "luta", "ofic", "perc", "pont", "sobr"] },
    mistico: { fixed: ["mist", "vont"], alternatives: [], count: 4, choices: ["acro", "atle", "conh", "cura", "dipl", "fort", "inic", "luta", "ofic", "perc", "pont", "refl"] },
    necromante: { fixed: ["mist", "vont"], alternatives: [], count: 2, choices: ["conh", "cura", "dipl", "enga", "fort", "inic", "inti", "intu", "inve", "nobr", "ofic", "perc"] },
    samurai: { fixed: ["luta", "vont"], alternatives: [], count: 2, choices: ["acro", "ades", "atle", "cava", "conh", "dipl", "fort", "guer", "inic", "inti", "intu", "nobr", "ofic", "perc", "pont"] },
    santo: { fixed: ["reli", "vont"], alternatives: [], count: 2, choices: ["ades", "atle", "conh", "cura", "dipl", "fort", "guer", "inic", "intu", "luta", "ofic", "perc"] },
    seteiro: { fixed: ["pont", "sobr"], alternatives: [], count: 6, choices: ["ades", "atle", "cava", "cura", "fort", "furt", "inic", "inve", "luta", "ofic", "perc", "refl"] },
    treinador: { fixed: ["ades", "vont"], alternatives: [], count: 4, choices: ["atle", "cava", "dipl", "guer", "inic", "inti", "intu", "luta", "ofic", "perc", "pont", "refl", "reli", "sobr"] },
    usurpador: { fixed: ["enga", "vont"], alternatives: [], count: 2, choices: ["atua", "conh", "cura", "dipl", "furt", "inic", "inti", "intu", "mist", "nobr", "ofic", "perc", "refl", "reli"] },
    vassalo: { fixed: ["fort", "luta"], alternatives: [], count: 2, choices: ["ades", "atle", "cava", "dipl", "guer", "inic", "inti", "nobr", "perc", "vont"] },
    ventanista: { fixed: ["ladi", "refl"], alternatives: [], count: 8, choices: ["acro", "atle", "atua", "cava", "conh", "dipl", "enga", "furt", "inic", "inti", "intu", "inve", "joga", "nobr", "ofic", "perc", "pilo"] },
};

export function startingClassSkills(name: string, text: string, count: number): ReturnType<typeof classSkills> {
    return (!text.trim() ? supplementalSkills[normalize(name)] : undefined) ?? classSkills(text, count);
}

const variantClasses: Record<string, string> = {
    alquimista: "inventor", atleta: "lutador", burgues: "nobre", duelista: "bucaneiro", ermitao: "druida",
    inovador: "guerreiro", "machado de pedra": "barbaro", magimarcialista: "bardo", necromante: "arcanista",
    santo: "paladino", seteiro: "cacador", usurpador: "clerigo", vassalo: "cavaleiro", ventanista: "ladino", capanga: "ladino", cruzado: "clerigo",
};

export function classFamily(name: string): string {
    const key = normalize(name);
    return variantClasses[key] ?? key;
}

export function classPowerGroup(name: string): string {
    return classFamily(name);
}

export const isPlayerClass = (name: string): boolean => normalize(name) !== "melhor amigo";

export function canAdvanceClass(name: string, owned: readonly string[]): boolean {
    const key = normalize(name);
    return isPlayerClass(name) && (owned.some(current => normalize(current) === key) ||
        !owned.some(current => classFamily(current) === classFamily(name)));
}

export function levelPowerGroups(name: string, level: number, path = ""): string[] | undefined {
    if (level < 2) return [];
    const key = normalize(name);
    if (key === "capanga") return ["ladino"];
    if (key === "burgues" && level === 20) return [];
    if (key !== "vassalo") return;
    if (level === 7) return ["cavaleiro", "guerreiro"];
    if (level === 9) return path.includes("governante") ? ["nobre"] : ["guerreiro"];
    if (level === 12) return ["cavaleiro", "geral"];
    return [2, 4, 6, 14, 16, 18].includes(level) ? ["cavaleiro"] : [];
}

export function spellAllowance(name: string, level: number, path = ""): {
    type: "arc" | "div"; circle: number; count: number; schools?: boolean; bonusCircle?: number; fixedSchools?: string[];
} | undefined {
    const caster = normalize(name);
    if (["arcanista", "necromante", "clerigo", "cruzado", "frade", "usurpador"].includes(caster)) {
        const circle = Math.min(5, 1 + Math.floor((level - 1) / 4));
        const count = caster === "usurpador" ? 0 : level === 1 ? (path === "mago" && caster === "arcanista" ? 4 : 3)
            : Number(!(path === "feiticeiro" && caster === "arcanista" && level % 2 === 0));
        const mageCircle = caster === "arcanista" && path === "mago" && [5, 9, 13, 17].includes(level);
        return { type: ["arcanista", "necromante"].includes(caster) ? "arc" : "div", circle, count, ...(mageCircle ? { bonusCircle: circle } : {}) };
    }
    if (["bardo", "magimarcialista", "druida", "ermitao", "mistico", "ventanista"].includes(caster)) {
        const circle = level < 6 ? 1 : level < 10 ? 2 : level < 14 ? 3 : 4;
        const group = caster === "ventanista" ? { fixedSchools: ["enc", "ilu"] } : { schools: true };
        return { type: ["druida", "ermitao"].includes(caster) ? "div" : "arc", circle, count: level === 1 ? 2 : Number(level % 2 === 0), ...group };
    }
    return undefined;
}

export function spellcastingAttribute(name: string, path = ""): Attribute {
    const key = normalize(name);
    if (key === "arcanista" && path === "feiticeiro" || ["bardo", "magimarcialista", "usurpador", "vassalo"].includes(key)) return "car";
    return ["clerigo", "cruzado", "druida", "ermitao", "frade", "mistico"].includes(key) ? "sab" : "int";
}

export function resourceAfterAdvance(current: number, oldMax: number, newMax: number): number {
    return Math.min(newMax, current + newMax - oldMax);
}
