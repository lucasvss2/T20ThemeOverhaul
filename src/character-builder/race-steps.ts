import { MODULE_ID } from "@/constants";
import type { CatalogEntry, CharacterCatalog, ItemSource } from "./catalog";
import { cardPicker, descriptionText, entryCard, wireCardPickers, type CardOption } from "./cards";
import { KOBOLD_TALENTS } from "./class-power-access";
import { escapeHtml, select, step, type Option, type Step } from "./dialog";
import { ATTRIBUTE_KEYS, ATTRIBUTES, normalize, type Attribute } from "./rules";
import { raceGrants } from "./race-options";
import { warn } from "@/utils/logging";

const NATURES = ["Natureza Animal", "Natureza Vegetal", "Natureza Mineral"];
const SIZES = ["Duende Minúsculo", "Duende Pequeno", "Duende Médio", "Duende Grande"];
const SIZE_KEYS: Record<string, string> = { "Duende Minúsculo": "min", "Duende Pequeno": "peq", "Duende Médio": "med", "Duende Grande": "gra" };
const PRESENTS = ["Afinidade Elemental", "Encantar Objetos", "Enfeitiçar", "Invisibilidade", "Língua da Natureza", "Maldição",
    "Mais Lá do que Aqui", "Metamorfose Animal", "Sonhos Proféticos", "Velocidade do Pensamento", "Visão Feérica", "Voo"];
const BLESSINGS = ["Armamento Kallyanach", "Asas Dracônicas", "Escamas Elementais", "Prática Arcana", "Sentidos Dracônicos", "Sopro de Dragão"];
const ELEMENTS: Option[] = ["Ácido", "Eletricidade", "Fogo", "Frio", "Luz", "Trevas"].map(label => ({ label, value: normalize(label) }));
const AFFINITIES = ["Afinidade Elemental (Água)", "Afinidade Elemental (Fogo)", "Afinidade Elemental (Vegetação)"];
const TABOO_SKILLS = [
    { value: "dipl", label: "Diplomacia" }, { value: "inic", label: "Iniciativa" },
    { value: "luta", label: "Luta" }, { value: "perc", label: "Percepção" },
];
const CURSES = ["Apatia Profunda", "Coração de Geleia", "Envelhecimento Súbito", "Loucura do Verão", "Mil Verrugas", "Ruína do Corpo"];
const FORMS = ["Ágil", "Feroz", "Resistente", "Sorrateira", "Veloz"];
const VELOZ_MOVEMENTS = ["Deslocamento 15m", "Escalada 9m", "Natação 9m"];
const FAMILIARS = ["Borboleta", "Coruja", "Corvo", "Falcão", "Gato", "Lagarto", "Morcego", "Rato", "Sapo"];
const NATURAL_WEAPONS = ["Cauda", "Chifres", "Mordida"];
const VAMPIRE_BLESSINGS = ["Cura Acelerada", "Dominação Vampírica", "Forma de Lobo", "Forma de Morcego", "Garras",
    "Manto das Sombras", "Passo Vampírico", "Predador Sorrateiro", "Presença Majestosa", "Resiliência Sombria"];
const ARMOR_ELEMENT = "Herança Dracônica";
const RACE_CREATION_FLAG = "racialCreation";
const REPEAT = "::segunda";

export interface RaceSelection {
    nature?: string;
    size?: string;
    animal?: string;
    dons?: string[];
    random?: boolean;
    randomId?: string;
    presents?: string[];
    affinity?: string;
    curse?: string;
    curseSave?: string;
    form?: string;
    formMovement?: string;
    taboo?: string;
    tabooSkill?: string;
    element?: string;
    blessings?: string[];
    naturalWeapon?: string;
    practice?: string[];
    talents?: string[];
    traps?: string[];
    familiar?: string;
    vampire?: string;
}

const tokens = (names: readonly string[]) => names.map(label => ({ value: label, label }));
const keys = (names: readonly string[]) => names.map(normalize);
const raceKey = (race: CatalogEntry) => normalize(race.name).replace(/^kobold$/, "kobolds");
const powerKey = (name: string) => normalize(name).replace(/\)+$/, ")");

function racialPower(catalog: CharacterCatalog, race: CatalogEntry, name: string): CatalogEntry | undefined {
    const book = race.uuid.split(".").slice(0, -2).join(".");
    const entries = catalog.list(entry => entry.type === "poder" && entry.category === "racial"
        && powerKey(entry.name) === powerKey(name)
        && (normalize(entry.subtype) === raceKey(race) || entry.uuid.startsWith(`${book}.Item.`)));
    return entries.find(entry => entry.uuid.startsWith(`${book}.Item.`)) ?? entries[0];
}

function racialCards(catalog: CharacterCatalog, race: CatalogEntry, names: readonly string[]): CardOption[] {
    return names.map(name => {
        const entry = racialPower(catalog, race, name);
        return entryCard({ value: name, label: name, source: entry?.source ?? race.source }, entry);
    });
}

const spellParts = (entry: CatalogEntry): string[][] => (entry.system.rolls ?? [])
    .filter((roll: { type?: string }) => roll.type === "dano").flatMap((roll: { parts?: string[][] }) => roll.parts ?? []);

export function dragonPracticeMatches(entry: CatalogEntry, element: string): boolean {
    return entry.type === "magia" && Number(entry.system.circulo) === 1 && ["arc", "uni"].includes(entry.category)
        && spellParts(entry).some(part => part.some(field => normalize(String(field ?? "")) === element));
}

function trapSpell(entry: CatalogEntry): boolean {
    const system = entry.system;
    const target = normalize(descriptionText(String(system.alvo?.txt ?? system.alvo ?? "")));
    const area = normalize(descriptionText(String(system.area?.txt ?? system.area ?? "")));
    const text = normalize(descriptionText(system.description?.value));
    return entry.type === "magia" && Number(system.circulo) === 1
        && (/\b(?:criatura|humanoide)\b/.test(target) || /\b(?:cone|esfera|cubo|linha|cilindro|area|circulo|quadrado)\b/.test(area))
        && (spellParts(entry).some(part => !part.some(field => /cura/.test(field))) || /penalidade|desprevenid|vulneravel|lent[oa]|caid[oa]|ofuscad|frustrad|abalad|adormec|fascinad|enjoa|surdo|ceg[oa]|atordo|imovel|enredad/.test(text));
}

function chooseCards(title: string, name: string, label: string, choices: CardOption[],
    selected: string | { selected: string[]; limit: number }, save: (ids: string[]) => void, back: boolean,
    validate?: (ids: string[]) => string | undefined) {
    const multiple = typeof selected !== "string";
    return step({ title: `Criar personagem · ${title}`, back, content: cardPicker(name, label, choices, selected), setup: wireCardPickers,
        save(data) { save(data.getAll(name).map(String)); },
        validate(data) {
            const ids = data.getAll(name).map(String);
            const count = multiple ? selected.limit : 1;
            if (ids.length !== count || new Set(ids).size !== count || ids.some(id => !choices.some(option => option.value === id))) {
                return count === 1 ? "Escolha uma opção." : `Escolha ${count} opções.`;
            }
            return validate?.(ids);
        },
    });
}

function subchoice(title: string, label: string, options: Option[], current: string | undefined, save: (value: string) => void, back: boolean) {
    return step({ title: `Criar personagem · ${title}`, back, content: select("raceDetail", label, options, current ?? "", { required: true }),
        save(data) { save(String(data.get("raceDetail") ?? "")); },
        validate(data) { if (!options.some(option => option.value === data.get("raceDetail"))) return "Escolha uma opção."; },
    });
}

async function distinctRoll(sides: number, amount: number): Promise<number[]> {
    const results = new Set<number>();
    while (results.size < amount) results.add((await new Roll(`1d${sides}`).evaluate()).total! - 1);
    return [...results];
}

const DUENDE_ROLL = "pendingDuendeRoll";
type DuendeRoll = { randomId: string; nature: string; size: string; dons: Attribute[]; presents: string[] };
type RollUser = FoundryUser & {
    getFlag(scope: string, key: string): unknown;
    setFlag(scope: string, key: string, value: unknown): Promise<unknown>;
    unsetFlag(scope: string, key: string): Promise<unknown>;
};
const rollUser = () => game.user as RollUser | null;

function pendingDuendeRoll(user = rollUser()): DuendeRoll | undefined {
    const roll = user?.getFlag(MODULE_ID, DUENDE_ROLL) as DuendeRoll | undefined;
    if (!roll) return;
    const used = game.actors?.contents?.some(actor => {
        const creation = actor.flags?.[MODULE_ID]?.characterCreation as { duendeRollId?: string; ready?: boolean } | undefined;
        return creation?.ready && creation.duendeRollId === roll.randomId;
    });
    if (!used) return roll;
}

const duendeRollLock = (userId = game.user?.id) => `${MODULE_ID}:duende-roll:${userId}`;
let drawingDuende: Promise<DuendeRoll> | undefined;
function drawDuende(): Promise<DuendeRoll> {
    if (drawingDuende) return drawingDuende;
    const draw = async () => {
        const pending = pendingDuendeRoll();
        if (pending) return pending;
        const [[nature], [size], dons, presents] = await Promise.all([distinctRoll(3, 1), distinctRoll(4, 1), distinctRoll(6, 2), distinctRoll(12, 3)]);
        const outcome = { randomId: randomID(), nature: NATURES[nature], size: SIZES[size], dons: dons.map(i => ATTRIBUTE_KEYS[i]), presents: presents.map(i => PRESENTS[i]) };
        await rollUser()?.setFlag(MODULE_ID, DUENDE_ROLL, outcome);
        return outcome;
    };
    drawingDuende = Promise.resolve(navigator.locks ? navigator.locks.request(duendeRollLock(), draw) : draw()).finally(() => { drawingDuende = undefined; });
    return drawingDuende;
}

let finishingDuende = false;
export async function finishDuendeRoll(id: string, create: () => Promise<void>): Promise<void> {
    const finish = async () => {
        if (finishingDuende || pendingDuendeRoll()?.randomId !== id) throw new Error("O resultado de Sonhos Malucos já foi usado. Abra o criador novamente.");
        finishingDuende = true;
        try {
            await create();
            await rollUser()?.unsetFlag(MODULE_ID, DUENDE_ROLL).catch(error => warn("Não foi possível limpar o sorteio de Sonhos Malucos já usado", error));
        } finally { finishingDuende = false; }
    };
    await (navigator.locks ? navigator.locks.request(duendeRollLock(), finish) : finish());
}

export async function resetDuendeRoll(): Promise<void> {
    if (!game.user?.isGM) return;
    const players = (game.users?.contents as RollUser[] | undefined ?? []).filter(player => !player.isGM && pendingDuendeRoll(player));
    if (!players.length) { ui.notifications.info("Nenhum jogador tem um sorteio de Sonhos Malucos pendente."); return; }
    let selected = "";
    const action = await step({ title: "Resetar Sonhos Malucos", confirm: "Resetar sorteio",
        content: select("duendePlayer", "Jogador", players.map(player => ({ value: player.id, label: player.name })), "", { required: true }),
        save(data) { selected = String(data.get("duendePlayer") ?? ""); },
        validate() { if (!players.some(player => player.id === selected)) return "Selecione um jogador."; },
    });
    if (action !== "next" || !game.user?.isGM) return;
    const player = players.find(player => player.id === selected)!;
    const reset = async () => {
        if (!pendingDuendeRoll(player)) return;
        await player.unsetFlag(MODULE_ID, DUENDE_ROLL);
        ui.notifications.info(`Sonhos Malucos de ${player.name} foi liberado para um novo sorteio.`);
    };
    await (navigator.locks ? navigator.locks.request(duendeRollLock(player.id), reset) : reset());
}

function lockedDuendeCards(field: string, label: string, options: CardOption[], sorted: string[]) {
    return `<p data-duende-locked>Resultado de Sonhos Malucos</p>${cardPicker(field, label,
        options.filter(option => sorted.includes(option.value)), { selected: sorted, limit: sorted.length }, false, true)}`;
}

function duendeRollError(draft: RaceSelection): string | undefined {
    if (draft.random && draft.randomId !== pendingDuendeRoll()?.randomId) return "O sorteio foi resetado pelo mestre. Reabra o criador para sortear novamente.";
}

function duendeNatureStep(entry: CatalogEntry, draft: RaceSelection, options: CardOption[], back: boolean) {
    const pending = pendingDuendeRoll();
    if (pending) Object.assign(draft, pending, { random: true });
    const summary = () => [draft.nature, draft.size, draft.dons?.map(key => ATTRIBUTES[key as Attribute]).join(" e "), draft.presents?.join(", ")].filter(Boolean).join(" · ");
    let drawing = false;
    return step({ title: "Criar personagem · Natureza do Duende", back,
        content: `${draft.random ? lockedDuendeCards("natureLocked", "Natureza", options, [draft.nature!]) : ""}
            <div data-duende-choice${draft.random ? " hidden" : ""}>${cardPicker("nature", "Natureza", options, draft.nature ?? "")}
            <button type="button" data-duende-random>Sortear Sonhos Malucos (+2 PM)</button></div>
            <p role="status" data-duende-result>${draft.random ? escapeHtml(summary()) : ""}</p>`,
        setup(root) {
            const cleanup = wireCardPickers(root);
            const button = root.querySelector<HTMLButtonElement>("[data-duende-random]")!;
            const result = root.querySelector<HTMLElement>("[data-duende-result]")!;
            button.addEventListener("click", async () => {
                if (draft.random || drawing) return;
                drawing = true;
                button.disabled = true;
                try {
                    Object.assign(draft, await drawDuende(), { random: true });
                    if (!root.isConnected) return;
                    const focused = button === document.activeElement;
                    root.querySelector<HTMLElement>("[data-duende-choice]")!.hidden = true;
                    result.textContent = summary();
                    if (focused) root.querySelector<HTMLElement>("[data-builder-action=next]")?.focus();
                } catch (error) {
                    warn("Falha ao sortear Sonhos Malucos", entry.name, error);
                    result.textContent = "O sorteio falhou. Tente novamente.";
                } finally {
                    drawing = false;
                    button.disabled = Boolean(draft.random);
                }
            });
            return cleanup;
        },
        save(data) { if (!draft.random && !drawing) draft.nature = String(data.get("nature") ?? ""); },
        validate() {
            if (drawing) return "Aguarde o resultado de Sonhos Malucos.";
            const reset = duendeRollError(draft);
            if (reset) return reset;
            if (!NATURES.includes(draft.nature ?? "")) return "Escolha a natureza do duende.";
        },
    });
}

export function raceSteps(catalog: CharacterCatalog, race: () => CatalogEntry, state: () => RaceSelection): Step[] {
    const when = (name: string, show: (back: boolean, selection: RaceSelection, entry: CatalogEntry) => ReturnType<Step["show"]>): Step => ({
        show: back => raceKey(race()) === name ? show(back, state(), race()) : Promise.resolve("skip"),
    });
    const powers = (entry: CatalogEntry, names: readonly string[]) => racialCards(catalog, entry, names);
    const spells = (predicate: (entry: CatalogEntry) => boolean): CardOption[] => [...new Map(catalog.list(predicate)
        .map(entry => [normalize(entry.name), entry])).values()].map(entry => entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry));
    return [
        when("duende", (back, draft, entry) => duendeNatureStep(entry, draft, powers(entry, NATURES), back)),
        when("duende", (back, draft, entry) => draft.random ? step({ title: "Criar personagem · Tamanho do Duende", back, setup: wireCardPickers,
            content: lockedDuendeCards("size", "Tamanho", powers(entry, SIZES), [draft.size!]), validate: () => duendeRollError(draft),
        }) : chooseCards("Tamanho do Duende", "size", "Tamanho", powers(entry, SIZES), draft.size ?? "", ([size]) => { draft.size = size; }, back)),
        when("duende", (back, draft) => {
            const animal = draft.nature === NATURES[0];
            const attributes = ATTRIBUTE_KEYS.map(value => ({ value, label: ATTRIBUTES[value] }));
            return step({ title: "Criar personagem · Dons do Duende", back,
                content: (draft.random ? lockedDuendeCards("dons", "Dons de +1", attributes, draft.dons ?? [])
                    : cardPicker("dons", "Dons de +1", attributes, { selected: draft.dons ?? [], limit: 2 }))
                    + (animal ? select("animal", "Bônus de Natureza Animal (+1)", attributes, draft.animal ?? "", { required: true }) : ""),
                setup: wireCardPickers,
                save(data) { if (!draft.random) draft.dons = data.getAll("dons").map(String); draft.animal = animal ? String(data.get("animal") ?? "") : ""; },
                validate() {
                    if (new Set(draft.dons).size !== 2) return "Escolha dois Dons em atributos diferentes.";
                    if (animal && !attributes.some(option => option.value === draft.animal)) return "Escolha o bônus de Natureza Animal.";
                    return duendeRollError(draft);
                },
            });
        }),
        when("duende", (back, draft, entry) => draft.random ? step({ title: "Criar personagem · Presentes de Magia e de Caos", back, setup: wireCardPickers,
            content: lockedDuendeCards("presents", "Presentes", powers(entry, PRESENTS), draft.presents ?? []), validate: () => duendeRollError(draft),
        }) : chooseCards("Presentes de Magia e de Caos", "presents", "Presentes", powers(entry, PRESENTS),
            { selected: draft.presents ?? [], limit: 3 }, ids => { draft.presents = ids; }, back)),
        when("duende", (back, draft, entry) => !draft.presents?.includes(PRESENTS[0]) ? Promise.resolve("skip")
            : chooseCards("Afinidade Elemental", "affinity", "Afinidade", powers(entry, AFFINITIES), draft.affinity ?? "", ([id]) => { draft.affinity = id; }, back)),
        when("duende", (back, draft) => !draft.presents?.includes("Maldição") ? Promise.resolve("skip") : step({
            title: "Criar personagem · Maldição do Duende", back,
            content: select("curseSave", "Resistência", [{ value: "fort", label: "Fortitude" }, { value: "vont", label: "Vontade" }], draft.curseSave ?? "", { required: true })
                + select("curse", "Efeito da maldição", tokens(CURSES), draft.curse ?? "", { required: true }),
            save(data) { draft.curse = String(data.get("curse") ?? ""); draft.curseSave = String(data.get("curseSave") ?? ""); },
            validate() { if (!CURSES.includes(draft.curse ?? "") || !["fort", "vont"].includes(draft.curseSave ?? "")) return "Escolha a resistência e o efeito."; },
        })),
        when("duende", (back, draft) => !draft.presents?.includes("Metamorfose Animal") ? Promise.resolve("skip")
            : subchoice("Metamorfose Animal", "Forma selvagem básica", tokens(FORMS), draft.form, value => { draft.form = value; }, back)),
        when("duende", (back, draft) => !draft.presents?.includes("Metamorfose Animal") || draft.form !== "Veloz" ? Promise.resolve("skip")
            : subchoice("Metamorfose Animal · Veloz", "Deslocamento da forma", tokens(VELOZ_MOVEMENTS), draft.formMovement, value => { draft.formMovement = value; }, back)),
        when("duende", (back, draft) => step({
            title: "Criar personagem · Limitações do Duende", back,
            content: `<p>Aversão a Ferro, Aversão a Sinos e Tabu são habilidades da raça.</p>
                <label>Tabu combinado com o mestre<textarea name="taboo" maxlength="350" rows="3">${escapeHtml(draft.taboo)}</textarea></label>`
                + select("tabooSkill", "Perícia que sofre −5", TABOO_SKILLS, draft.tabooSkill ?? "", { required: true }),
            save(data) { draft.taboo = String(data.get("taboo") ?? "").trim(); draft.tabooSkill = String(data.get("tabooSkill") ?? ""); },
            validate() { if (!draft.taboo || !TABOO_SKILLS.some(option => option.value === draft.tabooSkill)) return "Defina o tabu e a perícia afetada."; },
        })),
        when("kallyanach", (back, draft) => subchoice(ARMOR_ELEMENT, "Tipo de dano da Herança Dracônica", ELEMENTS, draft.element, value => { draft.element = value; }, back)),
        when("kallyanach", (back, draft, entry) => chooseCards("Bênçãos de Kallyadranoch", "blessings", "Bênçãos", [
            ...powers(entry, BLESSINGS), ...powers(entry, ["Prática Arcana"]).map(card => ({ ...card, value: card.value + REPEAT, label: "Prática Arcana (segunda magia)" })),
        ], { selected: draft.blessings ?? [], limit: 2 }, ids => { draft.blessings = ids; }, back, ids =>
            ids.includes("Prática Arcana" + REPEAT) && !ids.includes("Prática Arcana") ? "Escolha Prática Arcana antes da segunda magia." : undefined)),
        when("kallyanach", (back, draft) => !draft.blessings?.includes(BLESSINGS[0]) ? Promise.resolve("skip")
            : subchoice(BLESSINGS[0], "Arma natural", tokens(NATURAL_WEAPONS), draft.naturalWeapon, value => { draft.naturalWeapon = value; }, back)),
        when("kallyanach", (back, draft) => {
            const count = draft.blessings?.filter(name => name.startsWith("Prática Arcana")).length ?? 0;
            if (!count) return Promise.resolve("skip");
            return chooseCards("Prática Arcana", "practice", "Magias da Herança Dracônica", spells(entry => dragonPracticeMatches(entry, draft.element ?? "")),
                { limit: count, selected: draft.practice ?? [] }, ids => { draft.practice = ids; }, back);
        }),
        when("kobolds", (back, draft, entry) => chooseCards("Talentos do Bando", "talents", "Talentos do Bando", [
            ...powers(entry, [...KOBOLD_TALENTS].map(key => catalog.list(power => power.category === "racial" && normalize(power.subtype) === "kobolds"
                && normalize(power.name) === key)[0]?.name ?? key)),
            ...powers(entry, ["Armadilha Terrível"]).map(card => ({ ...card, value: card.value + REPEAT, label: "Armadilha Terrível (segunda magia)" })),
        ], { selected: draft.talents ?? [], limit: 2 }, ids => { draft.talents = ids; }, back, ids => {
            const names = keys(ids);
            if (names.includes("os do fundo") && !names.includes("organizadinhos")) return "Os do Fundo exige Organizadinhos.";
            if (names.includes("tatica de enxame") && !names.includes("amontoados")) return "Tática de Enxame exige Amontoados.";
            if (ids.includes("Armadilha Terrível" + REPEAT) && !ids.includes("Armadilha Terrível")) return "Escolha Armadilha Terrível antes da segunda magia.";
        })),
        when("kobolds", (back, draft) => {
            const count = draft.talents?.filter(name => name.startsWith("Armadilha Terrível")).length ?? 0;
            return count ? chooseCards("Armadilha Terrível", "traps", "Magias das armadilhas", spells(trapSpell),
                { limit: count, selected: draft.traps ?? [] }, ids => { draft.traps = ids; }, back) : Promise.resolve("skip");
        }),
        when("kobolds", (back, draft) => !draft.talents?.includes("Ex-Familiar") ? Promise.resolve("skip")
            : subchoice("Ex-Familiar", "Familiar", tokens(FAMILIARS), draft.familiar, value => { draft.familiar = value; }, back)),
        when("vampiro", (back, draft, race) => {
            const book = race.uuid.split(".").slice(0, -2).join(".");
            const choices = catalog.list(entry => entry.uuid.startsWith(`${book}.Item.`) && entry.type === "poder"
                && normalize(entry.subtype) === "vampiro" && keys(VAMPIRE_BLESSINGS).includes(normalize(entry.name)));
            if (!choices.length) return Promise.resolve("skip");
            return chooseCards("Bênção Vampírica", "vampire", "Bênçãos", choices.map(entry => entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry)),
                draft.vampire ?? "", ([id]) => { draft.vampire = id; }, back);
        }),
    ];
}

export function selectedRaceGrants(catalog: CharacterCatalog, race: CatalogEntry, selection: RaceSelection): string[] {
    const name = raceKey(race);
    const base = raceGrants(race).filter(id => name !== "duende" || !["dons", "presente"].includes(normalize(catalog.entries.get(id)?.name ?? "")));
    const extras = name === "duende" ? [selection.nature, selection.size, ...(selection.presents ?? []).map(value => value === PRESENTS[0] ? selection.affinity : value)]
        : name === "kallyanach" ? selection.blessings : name === "kobolds" ? selection.talents : [];
    return [...new Set([...base, ...(extras ?? []).flatMap(name => {
        const entry = name && racialPower(catalog, race, name.replace(REPEAT, ""));
        return entry ? [entry.uuid] : [];
    }), ...(selection.vampire ? [selection.vampire] : [])])];
}

export function extraRaceAttribute(race: CatalogEntry, selection: RaceSelection, attribute: Attribute): number {
    if (raceKey(race) !== "duende") return 0;
    return Number(selection.dons?.includes(attribute) ?? false) + Number(selection.nature === NATURES[0] && selection.animal === attribute)
        - Number(selection.size === SIZES[0] && attribute === "for" || selection.size === SIZES[3] && attribute === "des");
}

export const duendeSize = (race: CatalogEntry, selection: RaceSelection): string | undefined => raceKey(race) === "duende" ? SIZE_KEYS[selection.size ?? ""] : undefined;
export const duendeMovement = (size: string | undefined): number | undefined => size ? ["min", "peq"].includes(size) ? 6 : 9 : undefined;

function addEffect(item: ItemSource, name: string, changes: { key: string; value: string; mode: number }[]) {
    (item.effects ??= []).push({ name, type: "base", transfer: true, disabled: false, flags: { tormenta20: { onuse: false } }, changes });
}

export function configureRacialItem(item: ItemSource, selection: RaceSelection, catalog: CharacterCatalog, race: CatalogEntry): void {
    const key = normalize(item.name);
    const raceName = raceKey(race);
    if (item.type !== "poder") return;
    let detail = "";
    if (raceName === "duende") {
        if (SIZES.some(name => normalize(name) === key)) {
            // O tamanho, a penalidade e o deslocamento já são gravados na ficha.
            const fields = new Set(["system.tracos.tamanho", "system.attributes.movement.walk", "system.attributes.movement.walk.base",
                "system.atributos.for.value", "system.atributos.des.value"]);
            item.effects = item.effects?.map(effect => {
                const changes = (effect.changes as { key: string }[] | undefined)?.filter(change => !fields.has(change.key));
                return { ...effect, changes };
            }).filter(effect => effect.changes?.length);
        }
        if (key === "tabu" && selection.tabooSkill) {
            detail = `${selection.taboo} · −5 em ${TABOO_SKILLS.find(option => option.value === selection.tabooSkill)?.label}`;
            addEffect(item, "Tabu", [{ key: `system.pericias.${selection.tabooSkill}.bonus`, value: "-5", mode: 2 }]);
        }
        if (key === "maldicao" && selection.curse) detail = `${selection.curseSave === "fort" ? "Fortitude" : "Vontade"} · ${selection.curse}`;
        if (key === "metamorfose animal" && selection.form) {
            detail = [`Forma básica ${selection.form}`, selection.form === "Veloz" ? selection.formMovement : ""].filter(Boolean).join(" · ");
        }
    }
    if (raceName === "kallyanach" && selection.element) {
        const element = ELEMENTS.find(option => option.value === selection.element);
        if (key === "heranca draconica" && element) {
            detail = `Redução de ${element.label} 5`;
            addEffect(item, ARMOR_ELEMENT, [{ key: `system.tracos.resistencias.${element.value}.bonus`, value: "5", mode: 2 }]);
        }
        if (key === "escamas elementais" && element) {
            addEffect(item, "Escamas Elementais · Herança Dracônica", [
                { key: `system.tracos.resistencias.${element.value}.bonus`, value: "5", mode: 2 },
            ]);
        }
        if (key === "sopro de dragao" && element) {
            detail = `Tipo de dano · ${element.label}`;
            for (const roll of item.system.rolls ?? []) if (roll.type === "dano") for (const part of roll.parts ?? []) if (part[0]) part[1] = element.value;
            for (const effect of item.effects ?? []) for (const change of (effect.changes ?? []) as { key: string; value: string }[]) {
                if (change.key === "dano" && change.value === "1d6") change.value = "1d12";
            }
        }
        if (key === "armamento kallyanach" && selection.naturalWeapon) {
            detail = selection.naturalWeapon;
            for (const roll of item.system.rolls ?? []) if (roll.type === "dano") for (const part of roll.parts ?? []) {
                if (part[0]) part[1] = selection.naturalWeapon === "Cauda" ? "impacto" : "perfuracao";
            }
        }
        if (key === "pratica arcana") detail = (selection.practice ?? []).map(id => catalog.entries.get(id)?.name).filter(Boolean).join(", ");
    }
    if (raceName === "kobolds" && key === "armadilha terrivel") detail = (selection.traps ?? []).map(id => catalog.entries.get(id)?.name).filter(Boolean).join(", ");
    if (raceName === "kobolds" && key === "ex-familiar") detail = selection.familiar ?? "";
    if (detail) item.system.description = { ...item.system.description, value: `<p><strong>Escolha da criação</strong> · ${escapeHtml(detail)}</p>${item.system.description?.value ?? ""}` };
}

export function configureRaceItem(race: ItemSource, selection: RaceSelection) {
    if (!Object.keys(selection).length) return;
    (race.flags ??= {})[MODULE_ID] = { ...race.flags[MODULE_ID], [RACE_CREATION_FLAG]: selection };
}

export async function racialSpells(catalog: CharacterCatalog, race: CatalogEntry, selection: RaceSelection, known: ItemSource[]): Promise<ItemSource[]> {
    const names: string[] = [];
    if (raceKey(race) === "duende") {
        for (const gift of ["Enfeitiçar", "Invisibilidade"]) if (selection.presents?.includes(gift)) names.push(gift);
        if (selection.presents?.includes(PRESENTS[0])) {
            if (selection.affinity === AFFINITIES[0]) names.push("Criar Elementos", "Névoa");
            if (selection.affinity === AFFINITIES[1]) names.push("Criar Elementos", "Explosão de Chamas");
            if (selection.affinity === AFFINITIES[2]) names.push("Armamento da Natureza", "Controlar Plantas");
        }
    }
    const ids = [...(raceKey(race) === "kallyanach" && selection.blessings?.includes("Prática Arcana") ? selection.practice ?? [] : []),
        ...names.flatMap(name => {
            const entry = catalog.list(entry => entry.type === "magia" && normalize(entry.name) === normalize(name))[0];
            return entry ? [entry.uuid] : [];
        })];
    const learned = new Set(known.filter(item => item.type === "magia").map(item => normalize(item.name)));
    const items: ItemSource[] = [];
    for (const id of ids) {
        const item = await catalog.item(id);
        const name = normalize(item.name);
        if (learned.has(name)) continue;
        learned.add(name);
        item._id = randomID();
        if (item.system.resistencia) item.system.resistencia.atributo = raceKey(race) === "duende" ? "car" : "int";
        if (raceKey(race) === "duende" && name === "criar elementos") {
            const element = selection.affinity === AFFINITIES[0] ? "água" : "fogo";
            item.system.description = { ...item.system.description, value: `<p>A Afinidade Elemental permite criar apenas ${element}.</p>${item.system.description?.value ?? ""}` };
        }
        items.push(item);
    }
    return items;
}
