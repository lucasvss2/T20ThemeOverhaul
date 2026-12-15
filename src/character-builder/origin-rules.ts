import type { CatalogEntry } from "./catalog";
import { normalize } from "./rules";

interface StandardOrigin {
    skills: string[];
    powers: string[];
    group?: "combate" | "tormenta";
    assigned?: boolean;
}

// Jogo do Ano, tabela 1-19 e descrições das origens (pp. 85–95).
export const standardOrigins: Record<string, StandardOrigin> = {
    "Acólito": { skills: ["cura", "reli", "vont"], powers: ["Medicina", "Membro da Igreja", "Vontade de Ferro"] },
    "Amigo dos Animais": { skills: ["ades", "cava"], powers: ["Amigo Especial"] },
    "Amnésico": { skills: [], powers: ["Lembranças Graduais"], assigned: true },
    Aristocrata: { skills: ["dipl", "enga", "nobr"], powers: ["Comandar", "Sangue Azul"] },
    "Artesão": { skills: ["ofic", "vont"], powers: ["Frutos do Trabalho", "Sortudo"] },
    Artista: { skills: ["atua", "enga"], powers: ["Atraente", "Dom Artístico", "Sortudo", "Torcida"] },
    "Assistente de Laboratório": { skills: ["ofic", "mist"], powers: ["Esse Cheiro...", "Venefício"], group: "tormenta" },
    Batedor: { skills: ["furt", "perc", "sobr"], powers: ["À Prova de Tudo", "Estilo de Disparo", "Sentidos Aguçados"] },
    Capanga: { skills: ["luta", "inti"], powers: ["Confissão"], group: "combate" },
    "Charlatão": { skills: ["enga", "joga"], powers: ["Alpinista Social", "Aparência Inofensiva", "Sortudo"] },
    Circense: { skills: ["acro", "atua", "refl"], powers: ["Acrobático", "Torcida", "Truque de Mágica"] },
    Criminoso: { skills: ["enga", "furt", "ladi"], powers: ["Punguista", "Venefício"] },
    Curandeiro: { skills: ["cura", "vont"], powers: ["Medicina", "Médico de Campo", "Venefício"] },
    Eremita: { skills: ["mist", "reli", "sobr"], powers: ["Busca Interior", "Lobo Solitário"] },
    Escravo: { skills: ["atle", "fort", "furt"], powers: ["Desejo de Liberdade", "Vitalidade"] },
    Estudioso: { skills: ["conh", "guer", "mist"], powers: ["Aparência Inofensiva", "Palpite Fundamentado"] },
    Fazendeiro: { skills: ["ades", "cava", "ofic", "sobr"], powers: ["Água no Feijão", "Ginete"] },
    Forasteiro: { skills: ["cava", "pilo", "sobr"], powers: ["Cultura Exótica", "Lobo Solitário"] },
    Gladiador: { skills: ["atua", "luta"], powers: ["Atraente", "Pão e Circo", "Torcida"], group: "combate" },
    Guarda: { skills: ["inve", "luta", "perc"], powers: ["Detetive", "Investigador"], group: "combate" },
    Herdeiro: { skills: ["mist", "nobr", "ofic"], powers: ["Comandar", "Herança"] },
    "Herói Camponês": { skills: ["ades", "ofic"], powers: ["Coração Heroico", "Sortudo", "Surto Heroico", "Torcida"] },
    Marujo: { skills: ["atle", "joga", "pilo"], powers: ["Acrobático", "Passagem de Navio"] },
    Mateiro: { skills: ["atle", "furt", "sobr"], powers: ["Lobo Solitário", "Sentidos Aguçados", "Vendedor de Carcaças"] },
    "Membro de Guilda": { skills: ["dipl", "enga", "mist", "ofic"], powers: ["Foco em Perícia", "Rede de Contatos"] },
    Mercador: { skills: ["dipl", "intu", "ofic"], powers: ["Negociação", "Proficiência", "Sortudo"] },
    Minerador: { skills: ["atle", "fort", "ofic"], powers: ["Ataque Poderoso", "Escavador", "Sentidos Aguçados"] },
    "Nômade": { skills: ["cava", "pilo", "sobr"], powers: ["Lobo Solitário", "Mochileiro", "Sentidos Aguçados"] },
    Pivete: { skills: ["furt", "inic", "ladi"], powers: ["Acrobático", "Aparência Inofensiva", "Quebra-Galho"] },
    Refugiado: { skills: ["fort", "refl", "vont"], powers: ["Estoico", "Vontade de Ferro"] },
    Seguidor: { skills: ["ades", "ofic"], powers: ["Antigo Mestre", "Proficiência", "Surto Heroico"] },
    Selvagem: { skills: ["perc", "refl", "sobr"], powers: ["Lobo Solitário", "Vida Rústica", "Vitalidade"] },
    Soldado: { skills: ["fort", "guer", "luta", "pont"], powers: ["Influência Militar"], group: "combate" },
    Taverneiro: { skills: ["dipl", "joga", "ofic"], powers: ["Gororoba", "Proficiência", "Vitalidade"] },
    Trabalhador: { skills: ["atle", "fort"], powers: ["Atlético", "Esforçado"] },
};

export interface OriginDefinition {
    name: string;
    source: string;
    skills: string[];
    powers: string[];
    regional: boolean;
    fixed?: boolean;
    group?: StandardOrigin["group"];
    assigned?: boolean;
}

export const originTrades = [
    { value: "alfa", label: "Ofício (alfaiate)" },
    { value: "alqu", label: "Ofício (alquimista)" },
    { value: "arme", label: "Ofício (armeiro)" },
    { value: "arte", label: "Ofício (artesão)" },
    { value: "cozi", label: "Ofício (cozinheiro)" },
    { value: "enge", label: "Ofício (engenhoqueiro)" },
];

export const specifiedOriginTrade: Record<string, string> = {
    "assistente de laboratorio": "alqu",
    fazendeiro: "trade:fazendeiro",
    minerador: "trade:minerador",
    taverneiro: "cozi",
};

export function tradeSkill(specialty: string): string {
    const normalized = normalize(specialty);
    return originTrades.find(option => normalize(option.label) === `oficio (${normalized})`)?.value ?? `trade:${normalized}`;
}

const powerName = (name: string) => normalize(name).replace(/[^a-z\d]+/g, " ").trim();

export function originPowers(origin: string, names: string[], entries: CatalogEntry[]): string[] {
    const powers = entries.filter(entry => entry.type === "poder");
    return names.flatMap(name => {
        const matching = powers.filter(entry => powerName(entry.name) === powerName(name));
        const exact = matching.find(entry => entry.category === "origem" && normalize(entry.subtype) === normalize(origin));
        const general = matching.filter(entry => entry.category === "geral");
        const candidate = exact ?? general.find(entry => entry.uuid.startsWith("Compendium.tormenta20.")) ?? general[0];
        return candidate ? [candidate.uuid] : [];
    });
}

export function fixedOriginSkills(text: string, skills: readonly { value: string; label: string }[]): string[] {
    const choices = skills.map(skill => ({ key: skill.value, name: normalize(skill.label) }));
    const found = new Set<string>();
    for (const match of normalize(text).matchAll(/\be treinad[oa] em ([^.!?;]+)/g)) {
        let list = match[1].replace(/\b(?:um|uma) oficio\b/g, "oficio").trim();
        while (list) {
            const skill = choices.find(({ name }) => list === name || list.startsWith(`${name} `) || list.startsWith(`${name},`));
            if (!skill) break;
            list = list.slice(skill.name.length).trim();
            const specialty = list.match(/^\(([^)]+)\)/);
            found.add(skill.key === "ofic" && specialty ? tradeSkill(specialty[1]) : skill.key);
            if (specialty) list = list.slice(specialty[0].length).trim();
            list = list.replace(/^(?:,\s*(?:e\s+)?|e\s+)/, "");
        }
    }
    return [...found];
}
