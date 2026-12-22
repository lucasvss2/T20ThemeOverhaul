import { MODULE_ID } from "@/constants";
import { allowsMinorDevotee, isDivineClass, minorDeity } from "@/divindades/minor-catalog";
import { permanentDevotionName } from "@/divindades/effective-devotion";
import { entryCard, cardPicker, wireCardPickers } from "./cards";
import { type CharacterCatalog, type ItemSource } from "./catalog";
import { acceptsPaladins } from "./class-power-access";
import { escapeHtml, select, step } from "./dialog";
import { classFamily, normalize } from "./rules";

export const SERVE_GOOD = "bem";
export const PANTHEON = "panteao";
export const DEVOTION_GRANT = "grantedByDevotion";
export const DEVOTION_ENERGY = "pantheonEnergy";

// Jogo do Ano, pp. 96–105. Thwor aceita quem adere à cultura duyshidakk.
const majorDevotees: Record<string, string> = {
    aharadak: "*", allihanna: "dahllan elfo silfide barbaro cacador druida", arsenal: "anao minotauro barbaro cavaleiro guerreiro lutador",
    azgher: "aggelus qareen arcanista barbaro cacador cavaleiro guerreiro nobre paladino", hyninn: "hynne goblin silfide bardo bucaneiro ladino inventor nobre",
    kallyadranoch: "elfo medusa sulfure arcanista cavaleiro guerreiro lutador nobre", khalmyr: "aggelus anao cavaleiro guerreiro nobre paladino",
    lena: "dahllan qareen nobre paladino", "lin-wu": "anao cavaleiro guerreiro nobre paladino", marah: "aggelus elfo hynne qareen bardo nobre paladino",
    megalokk: "goblin medusa minotauro sulfure trog barbaro cacador druida lutador", nimb: "goblin qareen silfide arcanista barbaro bardo bucaneiro inventor ladino",
    oceano: "dahllan hynne minotauro sereia tritao barbaro bucaneiro cacador druida", sszzaas: "medusa arcanista bardo bucaneiro inventor ladino nobre",
    "tanna-toh": "golem kliren arcanista bardo inventor nobre paladino", tenebra: "anao medusa qareen osteon sulfure trog arcanista bardo ladino",
    thwor: "*", thyatis: "aggelus cavaleiro guerreiro inventor lutador paladino", valkaria: "*", wynna: "elfo golem qareen silfide arcanista bardo",
};

const druidPatrons = new Set(["allihanna", "megalokk", "oceano"]);
const faithRole = (name: string) => normalize(name) === "frade" ? "clerigo" : classFamily(name);
const isPaladin = (name: string) => classFamily(name) === "paladino";
const isUsurper = (name: string) => normalize(name) === "usurpador";

export type DevotionEnergy = "positiva" | "negativa";
export interface DevotionChoice { key: string; granted: string[]; energy?: DevotionEnergy }
export interface DevotionContext extends DevotionChoice { race: string; classes: readonly string[]; actorId?: string; freeDevotion?: boolean }

export function devotionKey(value: string): string {
    const key = normalize(value);
    if (["o bem", "paladino do bem", "servir ao bem"].includes(key)) return SERVE_GOOD;
    return normalize(minorDeity(value)?.name ?? key).replace(/^(lin|tanna)\s+(?=wu$|toh$)/, "$1-");
}

export function devotionLabel(catalog: CharacterCatalog, key: string): string {
    if (key === SERVE_GOOD) return "Bem";
    if (key === PANTHEON) return "Panteão";
    return catalog.deities.get(key)?.name ?? "";
}

export function devotionPowerAccess(catalog: CharacterCatalog, key: string) {
    const deity = catalog.deities.get(key);
    return { deity: deity?.name ?? "", paladinDevotion: acceptsPaladins(deity?.name ?? "", deity?.minor) };
}

export function devotionRecord(actor: Pick<FoundryActor, "items">): FoundryItem | undefined {
    return actor.items?.contents.find(item => Boolean(item.flags?.[MODULE_ID]?.divindade));
}

export function actorDevotionKey(actor: Pick<FoundryActor, "items">, details?: { divindade?: string }): string {
    return devotionKey(permanentDevotionName(actor, details));
}

function minorPaladinTaken(key: string, actorId?: string): boolean {
    return (game.actors?.contents ?? []).some(actor => actor.id !== actorId && actor.type === "character"
        && actor.items?.contents.some(item => item.type === "classe" && isPaladin(item.name))
        && actorDevotionKey(actor, actor.system?.detalhes as { divindade?: string } | undefined) === key);
}

function devotionFits(catalog: CharacterCatalog, key: string, context: DevotionContext, classes: readonly string[]): boolean {
    const faithful = classes.filter(isDivineClass);
    if (!key) return !faithful.length;
    if (!context.freeDevotion && classes.some(isUsurper)) return false;
    if (key === SERVE_GOOD) return faithful.length > 0 && faithful.every(name => normalize(name) === "paladino");
    if (key === PANTHEON) return faithful.length > 0 && faithful.every(name => faithRole(name) === "clerigo");
    const deity = catalog.deities.get(key);
    if (!deity) return false;
    if (context.freeDevotion) return true;
    const ancestry = normalize(context.race).split(/\s+-\s+|\s*\(/)[0];
    const halfElf = ancestry === "meio-elfo";
    if (deity.minor) {
        const canFollow = (name: string) => allowsMinorDevotee(deity.minor!, context.race, faithRole(name))
            || halfElf && allowsMinorDevotee(deity.minor!, "Elfo", faithRole(name));
        const eligible = faithful.length ? faithful.every(canFollow) : classes.some(canFollow);
        return eligible && (!faithful.some(isPaladin) || !minorPaladinTaken(key, context.actorId));
    }
    if (faithful.length) return faithful.every(name => {
        const role = faithRole(name);
        if (role === "druida") return druidPatrons.has(key);
        if (role === "paladino") return acceptsPaladins(deity.name);
        return true;
    });
    const allowed = (majorDevotees[key] ?? "*").split(" ");
    return ancestry === "humano" || halfElf || allowed.includes("*") || allowed.includes(ancestry)
        || classes.some(name => allowed.includes(faithRole(name)));
}

export function availableDevotions(catalog: CharacterCatalog, context: DevotionContext, nextClass?: string): string[] {
    const classes = [...context.classes, ...(nextClass ? [nextClass] : [])];
    if (!context.freeDevotion && classes.some(isUsurper) && (context.key || classes.some(isDivineClass))) return [];
    if (context.key && (!classes.some(isDivineClass) || devotionFits(catalog, context.key, context, classes))) return [context.key];
    return ["", SERVE_GOOD, PANTHEON, ...catalog.deities.keys()].filter(key => {
        const deity = catalog.deities.get(key);
        return (context.freeDevotion || !deity?.minor || deity.powers.length > 0) && devotionFits(catalog, key, context, classes);
    });
}

function devotionPowers(catalog: CharacterCatalog, key: string): string[] {
    const byName = new Map<string, string>();
    const deity = catalog.deities.get(key);
    for (const id of deity?.powers ?? []) {
        const entry = catalog.entries.get(id);
        if (!entry) continue;
        const name = normalize(entry.name);
        if (!byName.has(name) || devotionKey(entry.subtype) === key) byName.set(name, id);
    }
    return [...byName.values()];
}

function grantedLimit(catalog: CharacterCatalog, key: string, classes: readonly string[]): number {
    return Math.min(devotionPowers(catalog, key).length, catalog.deities.get(key)?.minor || !classes.some(isDivineClass) ? 1 : 2);
}

export function actorDevotionGrants(catalog: CharacterCatalog, key: string, items: readonly FoundryItem[]): Map<string, FoundryItem> {
    const powers = devotionPowers(catalog, key);
    const owned = new Map<string, FoundryItem>();
    for (const item of items) {
        const marked = item.flags?.[MODULE_ID]?.[DEVOTION_GRANT];
        if (marked === key || !marked && item.system.tipo === "concedido" && devotionKey(String(item.system.subtipo ?? "")) === key) {
            const id = powers.find(id => normalize(catalog.entries.get(id)!.name) === normalize(item.name)
                || key === "o deus do medo" && normalize(item.name) === "medo verdadeiro");
            if (id) owned.set(id, item);
        }
    }
    return owned;
}

export function validateDevotion(catalog: CharacterCatalog, context: DevotionContext, choice: DevotionChoice, nextClass?: string): boolean {
    if (!availableDevotions(catalog, context, nextClass).includes(choice.key)) return false;
    const classes = [...context.classes, ...(nextClass ? [nextClass] : [])];
    const energies = devotionEnergies(catalog, choice.key, classes);
    if (energies.length ? !choice.energy || !energies.includes(choice.energy) : choice.energy !== undefined) return false;
    if (energies.length === 2 && context.key === choice.key && context.energy && choice.energy !== context.energy) return false;
    const limit = grantedLimit(catalog, choice.key, classes);
    const powers = devotionPowers(catalog, choice.key);
    const prior = choice.key === context.key ? context.granted.filter(id => powers.includes(id)) : [];
    return new Set(choice.granted).size === Math.max(limit, prior.length) && choice.granted.length === new Set(choice.granted).size
        && prior.every(id => choice.granted.includes(id)) && choice.granted.every(id => powers.includes(id));
}

export function validDevotionEnergy(value: unknown): value is DevotionEnergy {
    return value === "positiva" || value === "negativa";
}

export function devotionEnergies(catalog: CharacterCatalog, key: string, classes: readonly string[]): DevotionEnergy[] {
    if (key === PANTHEON) return ["positiva", "negativa"];
    const energy = catalog.deities.get(key)?.minor?.energy;
    if (!energy || !classes.some(name => faithRole(name) === "clerigo")) return [];
    return energy === "qualquer" ? ["positiva", "negativa"] : [energy];
}

export async function chooseDevotionEnergy(catalog: CharacterCatalog, key: string, classes: readonly string[], title: string, selected: DevotionEnergy | undefined,
    save: (energy?: DevotionEnergy) => void, back = false, close?: string) {
    const options = devotionEnergies(catalog, key, classes);
    if (options.length < 2) { save(options[0]); return "skip" as const; }
    let energy: FormDataEntryValue | null;
    return step({ title: `${title} · Canalizar Energia`, back, close,
        content: select("devotionEnergy", devotionLabel(catalog, key), [{ value: "positiva", label: "Positiva" }, { value: "negativa", label: "Negativa" }], selected ?? "", { required: true }),
        save(data) { energy = data.get("devotionEnergy"); if (validDevotionEnergy(energy)) save(energy); },
        validate() { if (!validDevotionEnergy(energy)) return "Escolha energia positiva ou negativa."; },
    });
}

export function chooseDevotion(catalog: CharacterCatalog, available: readonly string[], title: string, selected: string,
    save: (key: string) => void, back = false, close?: string) {
    const allowed = new Set(available);
    const options = [...new Set([...available, ...catalog.deities.keys()])].map(value => {
        const deity = catalog.deities.get(value);
        if (!value) return { value, label: "Sem divindade" };
        if (value === SERVE_GOOD) return { value, label: "Servir ao Bem", description: "Sua devoção segue o Código do Herói. Você não recebe poderes concedidos." };
        if (value === PANTHEON) return { value, label: "Panteão", description: "Você cultua o Panteão e usa armas que não derramam sangue. Não recebe poderes concedidos." };
        const card = entryCard({ value, label: deity?.name ?? value, source: deity?.source }, catalog.entries.get(deity?.record ?? ""));
        const minor = deity?.minor;
        const restriction = allowed.has(value) ? undefined
            : minor?.devotees.includes("-") ? "O Guia não permite escolher esta divindade."
            : minor && !deity?.powers.length ? "Poder concedido indisponível nos compêndios acessíveis."
            : "Esta divindade não está disponível para as escolhas atuais do personagem.";
        if (!minor) return { ...card, restriction };
        return { ...card, restriction, description: `Status divino ${minor.status}${minor.energy ? ` · Canalização ${minor.energy}` : ""}\n\nObrigações e Restrições\n${minor.obligations}` };
    });
    let picked = "";
    return step({ title: `${title} · Divindade`, back, close, content: cardPicker("deity", "Divindade", options, selected, "Ocultar divindades indisponíveis"), setup: wireCardPickers,
        save(data) { picked = String(data.get("deity") ?? ""); if (available.includes(picked)) save(picked); },
        validate(data) { if (!data.has("deity") || !available.includes(picked)) return "Escolha uma devoção compatível com as classes escolhidas."; },
    });
}

export async function chooseDevotionPowers(catalog: CharacterCatalog, key: string, classes: readonly string[], known: readonly string[], picked: readonly string[],
    title: string, save: (granted: string[]) => void, back = false, close?: string) {
    const powers = devotionPowers(catalog, key);
    const kept = known.filter(id => powers.includes(id));
    const count = grantedLimit(catalog, key, classes) - kept.length;
    if (count <= 0) { save(kept); return "skip" as const; }
    const options = powers.filter(id => !kept.includes(id)).map(id => {
        const entry = catalog.entries.get(id)!;
        return entryCard({ value: id, label: entry.name, source: entry.source }, entry);
    });
    const minor = catalog.deities.get(key)?.minor;
    const retained = kept.map(id => catalog.entries.get(id)!.name);
    let choices: string[] = [];
    return step({ title: `${title} · Devoção a ${devotionLabel(catalog, key)}`, back, close,
        content: `${minor ? `<p>Status divino ${minor.status} · Magias divinas até o ${minor.status}º círculo</p>
            ${classes.some(isDivineClass) ? `<p>${minor.status + 1} PM adicionais, limitados pelo nível do personagem.</p>` : ""}
            <p><strong>Obrigações e Restrições</strong> · ${escapeHtml(minor.obligations)}</p>` : ""}
            ${retained.length ? `<p>Poder concedido mantido · ${retained.map(escapeHtml).join(", ")}</p>` : ""}
            ${cardPicker("granted", "Poderes concedidos", options, { selected: picked.filter(id => !kept.includes(id)), limit: count })}`,
        setup: wireCardPickers,
        save(data) { choices = data.getAll("granted").map(String); if (choices.length === count) save([...kept, ...choices]); },
        validate() {
            if (choices.length !== count || new Set(choices).size !== count || choices.some(id => !options.some(option => option.value === id))) return `Escolha ${count} ${count === 1 ? "poder concedido" : "poderes concedidos"}.`;
        },
    });
}

export async function devotionItemSource(catalog: CharacterCatalog, key: string, energy?: DevotionEnergy): Promise<ItemSource | undefined> {
    const deity = catalog.deities.get(key);
    if (!deity && key !== PANTHEON) return;
    if (deity?.record && !deity.minor) return catalog.item(deity.record);
    const name = devotionLabel(catalog, key);
    const source = deity?.source ?? "Tormenta20 — Edição Jogo do Ano, p. 57";
    const item: ItemSource = deity?.record ? await catalog.item(deity.record) : { name, type: "poder", system: { tipo: "geral", subtipo: "Divindade", source } };
    const minor = deity?.minor;
    item.name = name;
    item.system.description = { value: minor ? `<p>Status divino ${minor.status}. ${deity.powers.length ? "Um poder concedido." : "Nenhum poder concedido disponível."} Magias divinas até o ${minor.status}º círculo.</p>
        <p><strong>Obrigações e Restrições.</strong> ${escapeHtml(minor.obligations)}</p>
        ${minor.energy ? `<p>Canalização · ${energy ?? minor.energy}.</p>` : ""}
        ${key === "cette" ? "<p>Símbolo sagrado. Flecha com folhas verdes. Arma preferida. Arco longo.</p>" : ""}`
        : `<p>Obrigações e Restrições. Não use armas de corte ou perfuração. A arma preferida é a maça. Energia canalizada · ${energy ?? "a escolher"}.</p>` };
    item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], divindade: {
        nome: name, poderes: deity?.powers.map(id => catalog.entries.get(id)?.name).filter(Boolean) ?? [], powerUuids: deity?.powers ?? [], automacao: null,
    }, ...(minor ? { minorDeity: true } : {}), ...(energy ? { [DEVOTION_ENERGY]: energy } : {}) } };
    return item;
}
