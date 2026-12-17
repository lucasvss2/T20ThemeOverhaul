import { MODULE_ID } from "@/constants";
import { classFamily, normalize } from "@/character-builder/rules";
import { minorObligations } from "./minor-obligations";

// Guia de Deuses Menores, pp. 5–51 e 54–55. Entradas sem ID do Guia vêm de Deuses de Arton.
// O ID do poder distingue homônimos e corrige o subtipo inválido de Revoada de Texugos.
const entries: Array<[name: string, status: number, page: number, devotees: string, powerId?: string]> = [
    ["A Espada-Deus", 1, 5, "anao,elfo,minotauro,barbaro,cacador,cavaleiro,guerreiro", "sf83BrPJoQSvqpBT"],
    ["Akok", 3, 5, "centauro,dahllan,elfo,gnoll,goblin,kobold,barbaro,cacador,druida,guerreiro,ladino,lutador,treinador", "OHMMYJBv3EPoYG6e"],
    ["Altair", 2, 6, "anao,minotauro,naidora,trog,barbaro,cacador,druida,guerreiro,lutador", "R5NyKO1zNuf8OJNo"],
    ["Anilatir", 3, 7, "*", "xIZ9OZ7pzBO5SSy1"],
    ["Apis", 3, 8, "dahllan,hobgoblin,kobold,silfide,trog,barbaro,cacador,druida", "IO7PLUGWSCHpNb9r"],
    ["Artaphan", 2, 8, "gnoll,goblin,hynne,qareen,silfide,bardo,cavaleiro,nobre,treinador,paladino", "66mD56QoSyx6vH76"],
    ["Ayllana", 3, 9, "qareen,sereia/tritao,arcanista,bardo,bucaneiro", "BDP1edzu0gRHB0r9"],
    ["Beluhga", 4, 10, "anao,hynne,galokk,golem,kallyanach,minotauro,ogro,barbaro,cacador,druida,guerreiro,paladino", "SsosgzmonXoYLXfR"],
    ["Benthos", 4, 11, "elfo-do-mar,kallyanach,sereia/tritao,tabrachi,bucaneiro,cacador,druida,guerreiro,ladino", "1H70xrFbNss6BIBQ"],
    ["Betsumial", 1, 11, "anao,elfo,hynne,kliren,naidora,barbaro,bucaneiro,cacador,cavaleiro,guerreiro,ladino,paladino", "pDsQwjFs0cdJ5GV7"],
    ["Blinar", 2, 12, "goblin,hynne,medusa,osteon,silfide,sulfure,bardo,bucaneiro,ladino,nobre", "tBIR1shZiZa8Ni7E"],
    ["Caerdellach", 3, 13, "aggelus,centauro,dahllan,eiradaan,elfo,meio-elfo,silfide,cavaleiro,druida,treinador,paladino", "xhbwjCSQdh5SfYWm"],
    ["Canastra", 2, 13, "finntroll,gnoll,goblin,harpia,hynne,kliren,kobold,nezumi,silfide,trog,bardo,cacador,inventor,ladino", "G5FdM8gX7ZaxWVBt"],
    ["Canora", 2, 14, "anao,elfo,harpia,hynne,qareen,satiro,sereia/tritao,silfide,arcanista,bardo,bucaneiro,nobre,paladino", "4bJ8qepE0rRw2RCl"],
    ["Cette", 3, 14, "elfo,medusa,naidora,cacador,inventor,guerreiro,nobre,paladino", "tkRKSxbzrIQLkFlW"],
    ["Champarr", 3, 15, "anao,elfo,hynne,satiro,silfide,bardo,bucaneiro,guerreiro,ladino,lutador,nobre", "G2j57PaduF94HxL4"],
    ["Dahriol", 1, 16, "anao,elfo,qareen,arcanista,bardo,cavaleiro,guerreiro,nobre,paladino", "p6OYfiU5sQqYLeFu"],
    ["Drumak", 1, 16, "*", "3RMGA6wHETw3kln9"],
    ["Dunsark", 2, 17, "gnoll,goblin,kobold,lefou,nezumi,orc,osteon,suraggel,trog,barbaro,bucaneiro,cacador,guerreiro,ladino,lutador,nobre", "P1tSo9Jg4bgbQOqu"],
    ["Elrophin", 3, 18, "elfo,goblin,medusa,minauro,minotauro,naidora,qareen,suraggel,tabrachi,bardo,bucaneiro,cavaleiro,guerreiro,lutador,nobre", "LJ0c4t0xXpOeAEDY"],
    ["Escamandra", 1, 19, "anao,centauro,elfo,golem,medusa,osteon,arcanista,barbaro,cacador,cavaleiro,druida,nobre", "26mqgcptz6gDRESE"],
    ["Esmeralda", 2, 19, "anao,elfo,qareen,silfide,arcanista,bardo,bucaneiro,inventor,ladino,nobre", "DtF5FUgmBKzhffqb"],
    ["Garanaam", 2, 20, "goblin,kliren,qareen,arcanista,bardo,bucaneiro,inventor,ladino", "M1Y8VW4Hjoy8HT5Z"],
    ["Garth", 2, 20, "anao,goblin,hobgoblin,kliren,meio-orc,minauro,osteon,sulfure,bucaneiro,cacador,inventor,ladino", "74v3e83VqrsMIWth"],
    ["Goharom", 4, 21, "anao,galokk,trog,barbaro,cacador,cavaleiro,guerreiro,inventor", "uWeau7E5tI9Bd6zz"],
    ["Granto", 4, 22, "anao,golem,kliren,qareen,barbaro,cavaleiro,guerreiro,inventor,lutador,nobre", "Sfjpj2qMCtLlRmXG"],
    ["Gratissa", 2, 23, "anao,centauro,elfo,hynne,minotauro,qareen,bardo,bucaneiro,cacador,druida,nobre,paladino", "1oaEthIV83vYGQD4"],
    ["Gwendolynn", 3, 231, "dahllan,duende,elfo,elfo-do-mar,eiradaan,galokk,goblin,lefou,minotauro,qareen,kliren,satiro,silfide,velocis,bardo,bucaneiro,inventor,ladino,paladino"],
    ["Hippion", 4, 24, "aggelus,centauro,eiradaan,barbaro,cacador,cavaleiro,druida,guerreiro,nobre,treinador,paladino", "CutkE1YnR1v2iUha"],
    ["Hurlaagh", 3, 25, "goblin,hobgoblin,minotauro,orc,barbaro,cacador,cavaleiro,guerreiro", "vv5OsT85Qhkaym62"],
    ["Hydora", 4, 26, "elfo,kallyanach,kliren,naidora,qareen,silfide,suraggel,tengu,arcanista,bardo,cacador,cavaleiro,guerreiro,inventor", "Leeuvo4iYsawMLfv"],
    ["Inghlblhpholstgt", 3, 27, "dahllan,goblin,lefou,sereia/tritao,tabrachi,trog,arcanista,barbaro,cacador,druida,ladino,treinador", "PMF06GWlGDeaoIl6"],
    ["Irione", 3, 28, "elfo,harpia,medusa,nagah,naidora,sereia/tritao,silfide,suraggel,arcanista,bardo,bucaneiro,ladino,lutador,nobre", "mBBQlkya7X7Y8exj"],
    ["Jandra", 2, 29, "aggelus,anao,elfo,golem,hynne,minotauro,bardo,cavaleiro,nobre", "GiC6H1pYg8k8BTPA"],
    ["Klangor", 4, 29, "aggelus,anao,cavaleiro,guerreiro,inventor,paladino", "t8bGOAuWy7EiVbil"],
    ["Kurur Lianth", 1, 30, "qareen,suraggel,trog,barbaro,bardo,druida,guerreiro,lutador", "lS30DwM9z1W3eVIo"],
    ["Laan", 3, 31, "goblin,golem,kliren,lefou,naidora,bardo,bucaneiro,cacador,guerreiro,paladino", "ov8jAp6BrzJ5BlFW"],
    ["Lamashtu", 4, 32, "medusa,minotauro,osteon,sulfure,trog,barbaro,bucaneiro,guerreiro,ladino,lutador,nobre", "Tq9LUq9uBqtCV2OA"],
    ["Lupan", 2, 33, "dahllan,elfo,medusa,sereia/tritao,trog,barbaro,cacador,druida,ladino,treinador", "iaXU0COme6cV9NRt"],
    ["Luvithy", 2, 33, "dahllan,kobold,nezumi,orc,osteon,sulfure,trog,arcanista,barbaro,cacador,druida,guerreiro,ladino", "Uqtir8L7D6CAjPxJ"],
    ["Marina", 3, 34, "elfo,elfo-do-mar,hynne,kappa,minotauro,qareen,sereia/tritao,arcanista,barbaro,bucaneiro,cacador,druida,ladino", "TZLyjBGRppyWZjEh"],
    ["Mauziell", 4, 231, "anao,centauro,duende,elfo,gnoll,lefou,qareen,hynne,satiro,tengu,arcanista,bardo,cacador,cavaleiro,guerreiro,nobre,paladino"],
    ["Mzzileyn", 3, 34, "finntroll,gnoll,goblin,kallyanach,nagah,tengu,arcanista,bardo,bucaneiro,ladino", "tXws4Ao5eqpDoYiF"],
    ["Nerelim", 2, 35, "elfo,elfo-do-mar,hynne,kappa,minotauro,qareen,sereia/tritao,barbaro,bucaneiro,cacador,druida,treinador", "amUFXgMmxgWafaUA"],
    ["Neruíte", 2, 36, "aggelus,elfo,qareen,sereia/tritao,silfide,arcanista,bardo,cacador,nobre", "WALuAk4MlJOfVkgN"],
    ["O Deus Cristal de Urielka", 1, 37, "aggelus,elfo,hynne,qareen,bardo,cacador,cavaleiro,nobre,paladino", "RRhwJoCb3NRQOwMj"],
    ["O Deus das Cidades", 4, 37, "anao,elfo,goblin,hynne,kliren,minotauro,arcanista,bardo,inventor,ladino,lutador,nobre", "8DpCpe5k7U2P8aZd"],
    ["O Deus do Medo", 4, 38, "bugbear,lefou,minotauro,medusa,osteon,sulfure,trog,voracis,arcanista,barbaro,bardo,bucaneiro,guerreiro,ladino,lutador", "6lj7RtlumygX1Ug9"],
    ["Piscigeros", 1, 39, "dahllan,elfo-do-mar,hynne,kappa,minotauro,sereia/tritao,barbaro,bucaneiro,cacador,druida,treinador", "dcbqDuFosFqBqf9z"],
    ["Rhond", 3, 39, "anao,elfo,golem,minotauro,barbaro,bucaneiro,cacador,cavaleiro,guerreiro,inventor,nobre", "YetrR97eB7caWX2e"],
    ["Sartan", 4, 41, "-", "zPSHi0xtrp5WWYiU"],
    ["Sckhar", 5, 42, "elfo,kallyanach,meio-elfo,arcanista,bardo,cavaleiro,nobre,treinador", "GwLaZXPEyuGCIrDX"],
    ["Sunnary", 2, 43, "aggelus,anao,elfo,hynne,qareen,bardo,druida,nobre,paladino", "E2lal1M6y9KBaHN0"],
    ["Tamagrah", 3, 44, "anao,dahllan,elfo,hynne,silfide,barbaro,bucaneiro,cacador,druida,treinador", "bqvhcBiTLXp0DSo7"],
    ["Teldiskan", 1, 44, "dahllan,gnoll,harpia,hynne,kallyanach,medusa,ogro,trog,barbaro,cacador,druida,lutador", "hCNje4sTfNDb3bHF"],
    ["Tessalus", 3, 46, "elfo-do-mar,qareen,barbaro,bucaneiro,cacador", "oxBbtdPIxqQ0ZSxm"],
    ["Tibar", 5, 233, "anao,elfo,golem,hynne,kallyanach,kliren,minotauro,nagah,qareen,arcanista,bardo,bucaneiro,cacador,guerreiro,inventor,nobre"],
    ["Toris", 1, 46, "cacador,cavaleiro,guerreiro,ladino,nobre,paladino", "LPQWyhOoLNGOootM"],
    ["Tukala", 1, 47, "duende,goblin,kobold,silfide,barbaro,bardo,cacador,druida,inventor,treinador", "ut0KX9Q2RX78E58t"],
    ["Ur", 3, 48, "anao,dahllan,eiradaan,elfo,silfide,barbaro,cacador,druida", "O8dtiS6nm6flNnZv"],
    ["Yasshara", 3, 49, "anao,elfo,finntroll,minotauro,cavaleiro,guerreiro,nobre", "eOQyv7YbKmctT0cy"],
    ["Zadbblein", 4, 50, "centauro,dahllan,eiradaan,elfo,kallyanach,satiro,tabrachi,trog,arcanista,barbaro,cacador,druida,guerreiro,treinador", "8YAkSXbaV3Fg2x4U"],
    ["Zakharov", 4, 51, "anao,centauro,golem,minotauro,trog,barbaro,cavaleiro,guerreiro,lutador,paladino", "coIIPoIbe2EaGnUA"],
];

export interface MinorDeity {
    name: string;
    status: number;
    source: string;
    devotees: readonly string[];
    powerUuid: string;
    obligations: string;
    energy?: "positiva" | "negativa" | "qualquer";
}

const additionalPowers: Record<string, string> = {
    Gwendolynn: "Compendium.suplementos-de-arton.guia-de-npcs-and-dbs.Item.GGvHrhs4iCFrJbsO",
    Mauziell: "Compendium.suplementos-de-arton.deuses-de-arton.Item.Wa3FuReDwKmIUtkW",
    Tibar: "Compendium.suplementos-de-arton.deuses-de-arton.Item.yGFPij0bwYdAgTE0",
};

const positiva = new Set(["Akok", "Artaphan", "Ayllana", "Beluhga", "Caerdellach", "Gratissa", "Hippion", "Klangor", "Laan", "Lupan", "O Deus Cristal de Urielka", "Sunnary", "Ur"]);
const negativa = new Set(["Garth", "Hurlaagh", "Kurur Lianth", "Lamashtu", "Luvithy", "Mzzileyn", "O Deus do Medo", "Piscigeros", "Sartan", "Sckhar", "Yasshara", "Zadbblein"]);

export const DRUMAK_CLASSES = "minorDevotion.drumakClasses";
export const DEFAULT_DRUMAK_CLASSES = "Bárbaro, Bucaneiro, Caçador, Cavaleiro, Guerreiro, Lutador, Paladino";

export const minorDeities = entries.map(([name, status, page, devotees, powerId]): MinorDeity => ({
    name, status, devotees: devotees.split(","),
    source: `${powerId ? "Guia de Deuses Menores" : "Deuses de Arton"}, p. ${page}`,
    powerUuid: powerId ? `Compendium.suplementos-de-arton.guia-de-deuses-menores.Item.${powerId}` : additionalPowers[name],
    obligations: minorObligations[name],
    energy: !powerId ? undefined : positiva.has(name) ? "positiva" : negativa.has(name) ? "negativa" : "qualquer",
}));

const deityNameKey = (name: string) => normalize(name).replace(/\p{Pd}+/gu, " ").replace(/\s+/g, " ").replace(/^a espada deus$/, "espada deus");
const byName = new Map(minorDeities.map(entry => [deityNameKey(entry.name), entry]));

export function minorDeity(name: string | undefined): MinorDeity | undefined {
    return name ? byName.get(deityNameKey(name.split(",")[0])) : undefined;
}

const divineClasses = new Set(["clerigo", "druida", "frade", "paladino", "cruzado", "ermitao", "santo"]);

export function isDivineClass(name: string): boolean {
    return divineClasses.has(normalize(name));
}

export function allowsMinorDevotee(deity: MinorDeity, ancestry: string, className: string): boolean {
    const race = normalize(ancestry).split(" - ")[0].split(" (")[0].replace(/^kobolds$/, "kobold");
    const role = normalize(className);
    if (deity.devotees.includes("-")) return false;
    if (role === "clerigo" || role === "frade") return true;
    if (deity.name === "Drumak") {
        const allowed = typeof game === "undefined" ? DEFAULT_DRUMAK_CLASSES : game.settings?.get(MODULE_ID, DRUMAK_CLASSES) ?? DEFAULT_DRUMAK_CLASSES;
        return String(allowed).split(",").map(normalize).includes(classFamily(role));
    }
    if (role === "paladino" || role === "druida") return deity.devotees.includes(role);
    return deity.devotees.includes("*") || deity.devotees.includes(race)
        || (["sereia", "tritao"].includes(race) && deity.devotees.includes("sereia/tritao"))
        || deity.devotees.includes(role === "magimarcialista" ? "bardo" : role);
}

export function minorDevotionMana(deity: MinorDeity | undefined, level: number, hasDivineClass: boolean): number {
    return deity && hasDivineClass ? Math.max(0, Math.min(level, deity.status + 1)) : 0;
}

export const CETTE_OBLIGATIONS = minorObligations.Cette;
