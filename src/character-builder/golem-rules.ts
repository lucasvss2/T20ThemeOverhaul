import type { CatalogEntry } from "./catalog";
import { ATTRIBUTE_KEYS, ATTRIBUTES, normalize, type Attribute } from "./rules";

export const GOLEM_PURPOSE = "builder:golem-purpose";
export const GOLEM_SELECTION_FLAG = "golemCreation";
export const GOLDEN_CHASSIS_FLAG = "goldenChassis";
export const AWAKENED_GOLEM_SOURCE = "Ameaças de Arton, pp. 134–135";
export const MASHIN_SOURCE = "Ameaças de Arton, pp. 160–161";
export const GOLDEN_SOURCE = "Deuses de Arton, p. 279";

const THREATS_PACK = "suplementos-de-arton.ameacas-de-arton";
const GOLEM_ID = `Compendium.${THREATS_PACK}.Item.7XzSioDqKjWNjbmX`;
const MASHIN_ID = `Compendium.${THREATS_PACK}.Item.LdoE0CWpNcQhbTf1`;

export const GOLEM_CHASSIS = {
    barro: { name: "Barro", attrs: { con: 2 }, description: "Ignora terreno difícil e passa em Acrobacia para atravessar espaços apertados. Após um dia sem contato com água, só volta a recuperar PM descansando depois de voltar à água." },
    bronze: { name: "Bronze", attrs: {}, description: "Escolha dois atributos diferentes para receber +1. Armadura pesada e excesso de carga não reduzem seu deslocamento. A armadura é vestida normalmente e conta no limite de itens vestidos." },
    carne: { name: "Carne", attrs: { con: 2, for: 1, car: -1 }, description: "Deslocamento 6m, sem redução por armadura ou carga. Imunidade a metamorfose e trevas. Dano mágico de fogo ou frio deixa você lento por 1d4 rodadas. Fontes de água, fogo e vapor são incompatíveis." },
    espelhos: { name: "Espelhos", attrs: { car: 2, sab: 1, con: -1 }, description: "Por 1 PM, copie uma habilidade de classe que veja uma criatura em alcance curto usar. Pode usá-la como habilidade racial com Carisma até o fim do seu turno seguinte. Copiar outra habilidade substitui a anterior." },
    ferro: { name: "Ferro", attrs: { for: 1, con: 1 }, description: "Deslocamento 6m, sem redução por armadura ou carga. Defesa +2 e penalidade de armadura −2." },
    gelo: { name: "Gelo Eterno", attrs: { con: 2 }, description: "Deslocamento 6m, sem redução por armadura ou carga. Imunidade a frio e redução de fogo 10. Fontes de fogo e vapor são incompatíveis." },
    pedra: { name: "Pedra", attrs: { con: 2 }, description: "Deslocamento 6m, sem redução por armadura ou carga. Redução de corte, fogo e perfuração 5. Você não pode correr." },
    sucata: { name: "Sucata", attrs: { for: 1, con: 1 }, description: "Deslocamento 6m, sem redução por armadura ou carga. Cuidados prolongados com Ofício (artesão) acrescentam +2 PV por nível à recuperação do dia." },
    mashin: { name: "Mashin", attrs: {}, description: "Sempre Médio. Escolha dois atributos diferentes para receber +1. Escolha duas perícias, ou uma perícia e uma Maravilha Mecânica." },
    dourado: { name: "Dourado", attrs: { car: 2, for: 1 }, description: "Por 1 PM, marque uma criatura em alcance curto. Até o fim da cena ou até trocar o alvo, você sabe onde ela está e pode causar +1d6 de luz em um ataque contra ela por rodada." },
} as const;

export type GolemChassis = keyof typeof GOLEM_CHASSIS;
export type GolemSize = "peq" | "med" | "gra";
export const GOLEM_ENERGIES = {
    alquimica: { name: "Alquímica", description: "Pode ingerir um item alquímico como ação padrão para recuperar 1 PM." },
    frio: { name: "Elemental · Água", description: "Imunidade a frio. Dano mágico de frio cura metade do valor que causaria." },
    eletricidade: { name: "Elemental · Ar", description: "Imunidade a eletricidade. Dano mágico de eletricidade cura metade do valor que causaria." },
    fogo: { name: "Elemental · Fogo", description: "Imunidade a fogo. Dano mágico de fogo cura metade do valor que causaria." },
    acido: { name: "Elemental · Terra", description: "Imunidade a ácido. Dano mágico de ácido cura metade do valor que causaria." },
    sagrada: { name: "Sagrada", description: "Escolha uma magia divina de 1º círculo. Lança com Sabedoria e recebe −1 PM no custo se aprender a mesma magia novamente." },
    vapor: { name: "Vapor", description: "Imunidade a fogo. Dano de fogo aumenta seu deslocamento em 4,5m por uma rodada; dano de frio deixa você lento por uma rodada. Pode gastar PM para soprar vapor em cone de 4,5m." },
} as const;
export type GolemEnergy = keyof typeof GOLEM_ENERGIES;

export interface GolemSelection {
    chassis?: GolemChassis;
    size?: GolemSize;
    attributes?: Attribute[];
    energy?: GolemEnergy;
    spell?: string;
    skills?: string[];
    wonder?: string;
    wonderSkill?: string;
}

export function awakenGolemKind(race: CatalogEntry | undefined): "golem" | "mashin" | undefined {
    if (!race) return;
    const uuids = [race.uuid, race.compendiumSource];
    if (uuids.includes(MASHIN_ID)) return "mashin";
    if (uuids.includes(GOLEM_ID)) return "golem";
    if (!normalize(race.source).includes("ameacas de arton")) return;
    const name = normalize(race.name);
    if (name === "golem" || name === "mashin") return name;
}

export function chassisSource(chassis: GolemChassis): string {
    return chassis === "dourado" ? GOLDEN_SOURCE : chassis === "mashin" ? MASHIN_SOURCE : AWAKENED_GOLEM_SOURCE;
}

export const flexibleChassis = (chassis: GolemChassis | undefined): boolean => chassis === "bronze" || chassis === "mashin";
export const elementalEnergy = (energy: GolemEnergy | undefined): energy is "frio" | "eletricidade" | "fogo" | "acido" =>
    energy === "frio" || energy === "eletricidade" || energy === "fogo" || energy === "acido";

export function allowedGolemEnergy(chassis: GolemChassis | undefined, energy: GolemEnergy): boolean {
    if (chassis === "carne" && energy === "frio") return false;
    return !((chassis === "carne" || chassis === "gelo") && (energy === "fogo" || energy === "vapor"));
}

export function golemAttribute(selection: GolemSelection, key: Attribute): number {
    const attrs: Partial<Record<Attribute, number>> = selection.chassis ? GOLEM_CHASSIS[selection.chassis].attrs : {};
    const base = key === "for" ? 1 : key === "car" ? -1 : 0;
    const size = key === "des" && selection.chassis !== "mashin" ? selection.size === "peq" ? 1 : selection.size === "gra" ? -1 : 0 : 0;
    return base + (attrs[key] ?? 0) + Number(flexibleChassis(selection.chassis) && selection.attributes?.includes(key)) + size;
}

export const golemSize = (selection: GolemSelection): GolemSize => selection.chassis === "mashin" ? "med" : selection.size ?? "med";

export function golemMovement(chassis: GolemChassis | undefined): { base: number; ignoreEquipment: boolean } {
    const slow = chassis != null && ["carne", "ferro", "gelo", "pedra", "sucata"].includes(chassis);
    return { base: slow ? 6 : 9, ignoreEquipment: slow || chassis === "bronze" };
}

export function chassisAttributeText(chassis: GolemChassis): string {
    if (flexibleChassis(chassis)) return "+1 em dois atributos diferentes";
    const attrs: Partial<Record<Attribute, number>> = GOLEM_CHASSIS[chassis].attrs;
    return ATTRIBUTE_KEYS.filter(key => attrs[key]).map(key => {
        const value = attrs[key]!;
        return `${ATTRIBUTES[key]} ${value > 0 ? "+" : "−"}${Math.abs(value)}`;
    }).join(" · ");
}
