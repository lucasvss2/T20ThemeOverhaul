import { MODULE_ID } from "@/constants";
import { warn } from "@/utils/logging";
import { minorDeities, minorDeity, type MinorDeity } from "@/divindades/minor-catalog";
import { normalizeMinorPower } from "@/divindades/minor-grants";
import { SWORD_GOD, SWORD_GOD_POWER, SWORD_GOD_DESCRIPTION } from "@/divindades/sword-god";
import { normalize } from "./rules";
import { uniqueRaceOptions } from "./race-options";
import { bookPrice } from "./equipment-prices";
import { originPowers, standardOrigins, type OriginDefinition } from "./origin-rules";
import { playerSpells } from "./spell-catalog";

export interface CatalogEntry {
    uuid: string;
    name: string;
    type: string;
    source: string;
    compendiumSource?: string;
    subtype: string;
    category: string;
    system: Record<string, any>;
    flags?: Record<string, any>;
    data?: ItemSource;
}

export interface ItemSource {
    _id?: string;
    name: string;
    type: string;
    img?: string;
    system: Record<string, any>;
    flags?: Record<string, any>;
    effects?: Record<string, unknown>[];
    _stats?: Record<string, unknown>;
    folder?: string | null;
}

interface ItemDocument extends FoundryItem {
    uuid: string;
    testUserPermission(user: unknown, level: string): boolean;
    toObject(): ItemSource;
}

interface PackIndex {
    _id: string;
    uuid?: string;
    name: string;
    type: string;
    system?: Record<string, any>;
    flags?: Record<string, any>;
    _stats?: Record<string, unknown>;
}

interface ItemPack {
    collection: string;
    documentName: string;
    metadata: { label: string };
    visible: boolean;
    testUserPermission(user: unknown, level: string): boolean;
    getIndex(options: { fields: string[] }): Promise<{ contents: PackIndex[] }>;
}

const fields = ["type", "system.tipo", "system.subtipo", "system.source", "system.pericias", "system.pvPorNivel", "system.pmPorNivel", "system.niveis", "system.circulo", "system.escola", "system.atributos", "system.atributosDinamicos", "system.grants", "system.proficiencia", "system.proposito", "system.propriedades", "system.preco", "system.espacos", "system.alcance", "system.alvo", "system.area", "system.rolls", "system.qtd", "system.upgrades", "system.description.value", "_stats.compendiumSource", "flags.core.sourceId", `flags.${MODULE_ID}.divindade`];
const relevant = new Set(["race", "classe", "origem", "poder", "magia", "arma", "equipamento", "consumivel", "tesouro"]);
export const CUSTOM_ORIGIN = "builder:personalizada";
const BESTIARY_VAMPIRE = `Compendium.${MODULE_ID}.racas-bestiario.Item.32f40e123f4e2882`;

const ageComplications: Array<[string, string, Record<string, number>?]> = [
    ["Abatido", "Reduz os PV máximos em 2 por nível."],
    ["Catarata", "Sofre −5 em Percepção e Pontaria.", { perc: -5, pont: -5 }],
    ["Dedos Trêmulos", "Sofre −2 em Luta e Pontaria. Ao usar um item empunhado, role 1d4 e derrube o item se tirar 1.", { luta: -2, pont: -2 }],
    ["Definhamento", "Sofre −5 em Fortitude e em testes de manobra.", { fort: -5 }],
    ["Desatento", "Na primeira rodada de uma cena de ação, role um dado. Resultado ímpar deixa você surpreendido, mesmo com proteção contra surpresa."],
    ["Devagar, Jovem!", "Reduz o deslocamento em 3m e impede corrida e investida."],
    ["Gota", "Um teste de Destreza ou de perícia baseada em Destreza custa 1d6 PV, recuperáveis apenas por descanso."],
    ["Juntas Duras", "Sofre −5 em Acrobacia e Reflexos.", { acro: -5, refl: -5 }],
    ["Melancólico", "Reduz os PM máximos em 1 por nível."],
    ["Memórias Tristes", "Um 1 natural em teste deixa você pasmo por uma rodada e frustrado até o fim do dia. O efeito é cumulativo."],
    ["No Meu Tempo...", "Sofre −5 em Intuição e Vontade.", { intu: -5, vont: -5 }],
    ["Pulmão Ruim", "Teste Fortitude já na primeira rodada de corrida ou apneia. Investidas deixam você fatigado até o fim da cena."],
    ["Rabugento", "Sofre −5 nos testes de Carisma e nas perícias baseadas nesse atributo, com exceção de Intimidação.", { atua: -5, ades: -5, dipl: -5, enga: -5 }],
    ["Recurvado", "Use uma categoria de tamanho menor para alcance natural, manobras e armas empunhadas."],
    ["Sono Ruim", "Recupera PV e PM uma categoria abaixo do descanso realizado. Descanso ruim rende 1 de cada, ou zero quando renderia 1."],
    ["Teimoso", "Quando falhar em um teste de atributo ou perícia que possa repetir, precisa tentar de novo pelo menos uma vez."],
    ["Tosse", "Em ação, um 1 em 1d6 no início da rodada deixa você atordoado por uma rodada. Em interpretação, um 1 em 1d6 num teste de perícia de Carisma impõe −5 ao teste."],
    ["Turrão", "Perícias sem treino deixam de receber metade do nível."],
    ["Velha Ferida", "Ao sofrer um acerto crítico, aumente em 1 o multiplicador recebido e aplique Fraco, de modo cumulativo."],
];

function makeEntry(uuid: string, name: string, subtype: string, category: string, source: string, description?: string, effects?: Record<string, unknown>[]): CatalogEntry {
    const system = { tipo: category, subtipo: subtype, source, description: { value: description ? `<p>${description}</p>` : "" } };
    return { uuid, name, type: "poder", source, category, subtype, system, data: { name, type: "poder", system, effects } };
}

function canonicalPackUuid(uuid: string): string {
    const match = /^Compendium\.(\w[\w-]*\.[\w-]+)\./.exec(uuid);
    if (!match) return uuid;
    const native = game as unknown as { packs?: { get?(key: string): Pick<ItemPack, "collection"> | undefined } };
    const collection = native.packs?.get?.(match[1])?.collection;
    return collection && collection !== match[1] ? `Compendium.${collection}.${uuid.slice(match[0].length)}` : uuid;
}

function catalogSystem(system: Record<string, any>): Record<string, any> {
    if (!Array.isArray(system.grants)) return system;
    return { ...system, grants: system.grants.map(grant => Array.isArray(grant.choices)
        ? { ...grant, choices: grant.choices.map((choice: { uuid?: string }) =>
            typeof choice.uuid === "string" ? { ...choice, uuid: canonicalPackUuid(choice.uuid) } : choice) }
        : grant) };
}

function fromIndex(item: PackIndex, uuid: string, label: string): CatalogEntry {
    const system = catalogSystem(item.system ?? {});
    const compendiumSource = item._stats?.compendiumSource ?? item.flags?.core?.sourceId;
    const subtype = String(system.subtipo ?? "");
    const complication = item.type === "poder" && system.tipo === "geral" ? subtype.match(/^complica[çc][ãa]o(?:\s+d[oa]\s+(.+))?$/i) : null;
    return { uuid, name: item.name, type: item.type, source: system.source || label,
        compendiumSource: typeof compendiumSource === "string" ? canonicalPackUuid(compendiumSource) : undefined,
        subtype: complication ? complication[1] ?? "" : subtype, category: complication ? "complicacao" : system.tipo ?? "", system, flags: item.flags };
}

export class CharacterCatalog {
    readonly entries = new Map<string, CatalogEntry>();
    readonly origins = new Map<string, OriginDefinition>();
    readonly deities = new Map<string, { name: string; source: string; powers: string[]; record?: string; minor?: MinorDeity }>();

    async load(): Promise<void> {
        const native = game as unknown as { items?: { contents: ItemDocument[] }; packs?: { contents: ItemPack[] } };
        const packs = (native.packs?.contents ?? []).filter(pack => pack.documentName === "Item" && pack.visible && pack.testUserPermission(game.user, "OBSERVER"));
        const results = await Promise.allSettled(packs.map(async pack => {
            const index = await pack.getIndex({ fields });
            return index.contents.filter(item => relevant.has(item.type)).map(item => fromIndex(item, item.uuid ?? `Compendium.${pack.collection}.Item.${item._id}`, pack.metadata.label));
        }));
        for (const result of results) {
            if (result.status === "fulfilled") for (const entry of result.value) this.entries.set(entry.uuid, entry);
            else warn("Criador: compêndio indisponível", result.reason);
        }
        for (const item of native.items?.contents ?? []) {
            if (!relevant.has(item.type) || !item.testUserPermission(game.user, "OBSERVER")) continue;
            this.entries.set(item.uuid, fromIndex({ ...item.toObject(), _id: item.id }, item.uuid, "Itens do mundo"));
        }
        const spellEntries = [...this.entries.values()].filter(entry => entry.type === "magia");
        for (const entry of spellEntries) this.entries.delete(entry.uuid);
        for (const entry of playerSpells(spellEntries)) this.entries.set(entry.uuid, entry);
        this.addRuleContent();
        this.buildOrigins();
        this.buildDeities();
    }

    list(filter: (entry: CatalogEntry) => boolean): CatalogEntry[] {
        return [...this.entries.values()].filter(filter).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    }

    async races(): Promise<CatalogEntry[]> {
        const groups = new Map<string, CatalogEntry[]>();
        for (const entry of this.list(item => item.type === "race")) {
            const key = normalize(entry.name);
            if (key === "vampiro" && entry.uuid !== BESTIARY_VAMPIRE) continue;
            const group = groups.get(key);
            if (group) group.push(entry);
            else groups.set(key, [entry]);
        }
        const races = await Promise.all([...groups.values()].map(async group => {
            if (group.length < 2) return group;
            const candidates = await Promise.all(group.map(async entry => {
                const item = await this.resolveItem(entry).then(doc => doc.toObject()).catch(() => undefined);
                if (item) item.system = catalogSystem(item.system);
                return { entry, item };
            }));
            return uniqueRaceOptions(candidates, this.entries);
        }));
        return races.flat();
    }

    async item(uuid: string): Promise<ItemSource> {
        const entry = this.entries.get(uuid);
        if (!entry) throw new Error("Uma das opções deixou de estar disponível no catálogo.");
        if (entry.data) return structuredClone(entry.data);
        const item = await this.resolveItem(entry);
        const source = item.toObject();
        source.system = catalogSystem(source.system);
        if (entry.type === "magia") {
            source.system.tipo = entry.category;
            source.system.escola = entry.system.escola;
        }
        if (entry.category === "complicacao") {
            source.system.tipo = entry.category;
            source.system.subtipo = entry.subtype;
        }
        const price = bookPrice(entry);
        if (price != null) source.system.preco = price;
        delete source._id;
        source.folder = null;
        source._stats = { ...source._stats, compendiumSource: uuid };
        source.flags = { ...source.flags, [MODULE_ID]: { ...source.flags?.[MODULE_ID], characterSource: uuid } };
        normalizeMinorPower(source);
        return source;
    }

    private async resolveItem(entry: CatalogEntry): Promise<ItemDocument> {
        const resolver = (globalThis as unknown as { fromUuid(uuid: string): Promise<ItemDocument | null> }).fromUuid;
        const item = await resolver(entry.uuid);
        if (!item || !item.testUserPermission(game.user, "OBSERVER")) throw new Error(`Sem acesso a ${entry.name}.`);
        return item;
    }

    private addRuleContent(): void {
        for (const [name, description, penalties] of ageComplications) {
            const changes = Object.entries(penalties ?? {}).map(([key, value]) => ({ key: `system.pericias.${key}.bonus`, mode: 2, value: String(value) }));
            if (name === "Melancólico") changes.push({ key: "system.attributes.pm.bonus.nivel", mode: 2, value: "-1" });
            if (name === "Abatido") changes.push({ key: "system.attributes.pv.bonus.nivel", mode: 2, value: "-2" });
            if (name === "Devagar, Jovem!") changes.push({ key: "system.attributes.movement.walk.bonus", mode: 2, value: "-3" });
            const effects = changes.length ? [{ name, type: "base", transfer: true, disabled: false, flags: { tormenta20: { onuse: false } }, changes }] : [];
            const entry = makeEntry(`age:${normalize(name)}`, name, "Idade", "complicacao", "Heróis de Arton, pp. 290–291", description, effects);
            this.entries.set(entry.uuid, entry);
        }
        const deserter = makeEntry("atlas:desertor", "Desertor da Supremacia", "Supremacia Purista", "origem", "Atlas de Arton, p. 473", "Treino em Guerra e proficiência com espada bastarda e escudos. +2 no ataque ao empunhar espada bastarda e escudo pesado juntos.");
        const wynlla = makeEntry("atlas:wynlla", "Presente de Wynlla", "Magia", "geral", "Atlas de Arton, p. 111", "Escolha uma magia arcana de 1º círculo que conheça. Reduza os aprimoramentos dela em 1 PM. Em Wynlla, use seu atributo-chave como desconto para aprimoramentos de magias arcanas.");
        for (const entry of [deserter, wynlla]) if (!this.list(item => normalize(item.name) === normalize(entry.name)).length) this.entries.set(entry.uuid, entry);
        const classFallbacks = [
            makeEntry("herois:facanha-atletica", "Façanha Atlética", "Atleta", "ability", "Heróis de Arton, p. 26",
                "Em um teste de perícia, você pode gastar até sua Força em PM para receber +2 no teste por PM gasto."),
            makeEntry("herois:rajada-de-flechas", "Rajada de Flechas", "Seteiro", "ability", "Heróis de Arton, pp. 40–41",
                "A partir do 10º nível, gaste uma ação completa, 2 PM e uma munição. Escolha um ponto ao alcance da arma. Compare um único ataque à distância com a Defesa de cada inimigo a até 3m do ponto. Role o dano uma vez, com +2 por inimigo acertado, e aplique o total a cada inimigo atingido."),
            makeEntry("herois:o-grande-golpe", "O Grande Golpe", "Ventanista", "ability", "Heróis de Arton, p. 46",
                "No início de cada aventura, escolha uma magia arcana ou divina por ponto de Inteligência e associe a cada escolha um tipo de cena. Pode repetir a mesma magia. Durante a aventura, cada escolha permite lançar aquela magia uma vez numa cena do tipo correspondente, sem gastar PM. Use Inteligência como atributo-chave e limite de 20 PM. A habilidade em si não é mágica."),
        ];
        const classes = new Set(this.list(item => item.type === "classe").map(item => normalize(item.name)));
        for (const feat of classFallbacks) {
            const klass = normalize(feat.subtype);
            if (classes.has(klass) && !this.list(item => item.category === "ability" && normalize(item.subtype) === klass
                && normalize(item.name) === normalize(feat.name)).length) this.entries.set(feat.uuid, feat);
        }
    }

    private buildOrigins(): void {
        this.origins.set(CUSTOM_ORIGIN, { name: "Personalizada", source: "Criador de personagens", skills: [], powers: [], regional: false });
        const powers = this.list(entry => entry.type === "poder" && ["origem", "geral"].includes(entry.category));
        for (const [name, rule] of Object.entries(standardOrigins)) {
            this.origins.set(`origin:${normalize(name)}`, {
                ...rule, name, source: "Jogo do Ano", powers: originPowers(name, rule.powers, powers), regional: false,
            });
        }
        for (const entry of this.list(item => item.type === "origem" || item.category === "origem")) {
            const regional = /atlas/i.test(entry.uuid + entry.source);
            const fixed = regional || entry.type === "origem" || normalize(entry.subtype) === "mundana";
            const key = fixed ? entry.uuid : `origin:${normalize(entry.subtype || entry.name)}`;
            if (this.origins.has(key)) continue;
            this.origins.set(key, { name: fixed ? entry.name : entry.subtype || entry.name, source: entry.source,
                powers: [entry.uuid], skills: [], regional, fixed });
        }
    }

    private buildDeities(): void {
        const granted = this.list(entry => entry.type === "poder" && entry.category === "concedido");
        for (const entry of this.list(item => Boolean(item.flags?.[MODULE_ID]?.divindade))) {
            const flag = entry.flags?.[MODULE_ID]?.divindade as { nome?: string; poderes?: string[] };
            const name = flag.nome ?? entry.name;
            const minor = minorDeity(name);
            this.deities.set(normalize(minor?.name ?? name), { name: minor?.name ?? name, source: entry.source, record: entry.uuid, minor, powers: granted.filter(power => flag.poderes?.some(name => normalize(name) === normalize(power.name))).map(power => power.uuid) });
        }
        for (const minor of minorDeities) {
            const key = normalize(minor.name);
            let power = this.entries.get(minor.powerUuid) ?? granted.find(power => power.compendiumSource === minor.powerUuid)
                ?? granted.find(power => minorDeity(power.subtype) === minor);
            const found = this.deities.get(key);
            if (minor.name === SWORD_GOD) {
                if (power) {
                    power.system = { ...power.system, description: { ...power.system.description, value: `<p>${SWORD_GOD_DESCRIPTION}</p>` } };
                } else {
                    power = makeEntry("minor:espadachim-divino", SWORD_GOD_POWER, SWORD_GOD, "concedido", minor.source, SWORD_GOD_DESCRIPTION);
                    power.data!.flags = { [MODULE_ID]: { characterSource: minor.powerUuid } };
                    this.entries.set(power.uuid, power);
                }
            }
            if (power && minor.name === "O Deus do Medo" && normalize(power.name) === "medo verdadeiro") power.name = "Domínio do Medo";
            this.deities.set(key, { name: minor.name, source: minor.source, record: found?.record, minor, powers: power ? [power.uuid] : [] });
        }
    }
}
