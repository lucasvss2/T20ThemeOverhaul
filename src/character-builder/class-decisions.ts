import { LINHAGEM_ELEMENTS, type LinhagemElement } from "@/linhagem-draconica/format";
import type { CatalogEntry, CharacterCatalog } from "./catalog";
import { cardPicker, entryCard, wireCardPickers, type CardOption } from "./cards";
import { step, type Step } from "./dialog";
import { normalize, spellAllowance } from "./rules";
import { SCHOOLS, validSchools } from "./spell-schools";
import { STONE_WEAPONS } from "./class-proficiencies";

export const CLASS_DECISIONS_FLAG = "characterClassDecisions";

export interface ClassDecisions {
    path: string;
    lineage?: string;
    dragonElement?: LinhagemElement;
    patron?: string;
    affinity?: string;
    secondaryAffinity?: string;
    terrains?: Record<number, string>;
    schools?: string[];
    milestones?: Record<number, string>;
    companionTricks?: Record<number, string[]>;
    capturedPowers?: Record<number, { deity: string; power?: string }>;
    stoneWeapon?: string;
    stoneWeaponName?: string;
}

const dragons: Record<LinhagemElement, string> = { acido: "Ácido", eletricidade: "Eletricidade", fogo: "Fogo", frio: "Frio" };
const affinities: Record<string, { label: string; school: string; skill: string }> = {
    agua: { label: "Água", school: "enc", skill: "dipl" }, ar: { label: "Ar", school: "ilu", skill: "enga" },
    fogo: { label: "Fogo", school: "tra", skill: "acro" }, luz: { label: "Luz", school: "abj", skill: "cura" },
    terra: { label: "Terra", school: "con", skill: "inve" }, trevas: { label: "Trevas", school: "nec", skill: "inti" },
};

const pathRules: Record<string, { level: number; label: string; names: RegExp }> = {
    arcanista: { level: 1, label: "Caminho do Arcanista", names: /^caminho do arcanista:\s*(bruxo|feiticeiro|mago)$/ },
    cavaleiro: { level: 5, label: "Caminho do Cavaleiro", names: /^caminho do cavaleiro:\s*(bastiao|montaria)$/ },
    duelista: { level: 2, label: "Escola de Duelo", names: /^escola de duelo:/ },
    frade: { level: 5, label: "Dádiva da Fé", names: /^dadiva da fe:/ },
    mistico: { level: 6, label: "Afinidade Evoluída", names: /^afinidade (concentrada|expandida)$/ },
    paladino: { level: 5, label: "Bênção da Justiça", names: /^(bencao da justica:\s*)?(egide sagrada|montaria sagrada)$/ },
    treinador: { level: 1, label: "Tipo do melhor amigo", names: /^tipo:\s*(animal|monstro|espirito|construto|morto-vivo)$/ },
    vassalo: { level: 9, label: "Caminho de Lorde", names: /^lorde:\s*caminho do (soldado|governante)$/ },
};

export function classPath(catalog: CharacterCatalog, className: string, level: number) {
    const key = normalize(className);
    const rule = key === "treinador" && level === 5
        ? { level: 5, label: "Treino Especializado", names: /^(conquistar pelos numeros|treino intensivo \(treinador\))$/ }
        : pathRules[key];
    if (rule?.level !== level) return;
    const candidates = catalog.list(entry => entry.type === "poder" && entry.category === "ability"
        && normalize(entry.subtype) === key && rule.names.test(normalize(entry.name)));
    const entries = [...new Map(candidates.map(entry => [normalize(entry.name).split(":").at(-1)?.trim(), entry])).values()];
    if (entries.length) return { label: rule.label, entries };
}

export const EMPTY_CLASS_DECISIONS = (): ClassDecisions => ({ path: "" });
const asCard = (entry: CatalogEntry, label = entry.name) => entryCard({ value: entry.uuid, label, source: entry.source }, entry);
const shortName = (entry: CatalogEntry) => entry.name.split(":").at(-1)?.trim() ?? entry.name;
export const lineageName = (catalog: CharacterCatalog, choice: ClassDecisions) => normalize(catalog.entries.get(choice.lineage ?? "")?.name ?? "");

export function classDecisionTraining(catalog: CharacterCatalog, choice: ClassDecisions): string[] {
    return [affinities[choice.affinity ?? ""]?.skill, affinities[choice.secondaryAffinity ?? ""]?.skill,
        lineageName(catalog, choice) === "linhagem feerica basica" ? "enga" : undefined].filter((skill): skill is string => Boolean(skill));
}

export function classDecisionItems(choice: ClassDecisions): string[] {
    return [choice.path, choice.lineage, ...Object.values(choice.milestones ?? {}), ...Object.values(choice.companionTricks ?? {}).flat()]
        .filter((value): value is string => Boolean(value));
}

export function decisionData(choice: ClassDecisions): Partial<ClassDecisions> {
    const { path, lineage, dragonElement, affinity, secondaryAffinity, patron, milestones, terrains, companionTricks, capturedPowers, stoneWeapon, stoneWeaponName } = choice;
    return { ...(path ? { path } : {}), ...(lineage ? { lineage } : {}), ...(dragonElement ? { dragonElement } : {}),
        ...(affinity ? { affinity } : {}), ...(secondaryAffinity ? { secondaryAffinity } : {}), ...(patron ? { patron } : {}),
        ...(milestones ? { milestones } : {}), ...(terrains ? { terrains } : {}), ...(companionTricks ? { companionTricks } : {}),
        ...(capturedPowers ? { capturedPowers } : {}), ...(stoneWeapon ? { stoneWeapon, stoneWeaponName } : {}) };
}

export function recordedClassDecisions(catalog: CharacterCatalog, className: string, saved: ClassDecisions | undefined, known: ReadonlySet<string>): ClassDecisions {
    const key = normalize(className);
    const decisions = { ...saved, path: saved?.path ?? "", milestones: { ...saved?.milestones } };
    const owned = (entries: CatalogEntry[]) => entries.find(entry => known.has(normalize(entry.name)))?.uuid;
    if (key === "arcanista") {
        const previousPath = catalog.list(entry => /^caminho do arcanista:/.test(normalize(entry.name)) && entry.category === "ability");
        if (!catalog.entries.has(decisions.path)) decisions.path = owned(previousPath) ?? "";
        if (!catalog.entries.has(decisions.lineage ?? "")) {
            decisions.lineage = lineageOptions(catalog).find(entry => {
                const name = normalize(entry.name);
                return known.has(name) || known.has(name.replace(/ basica$/, ""));
            })?.uuid;
        }
    }
    if (key === "treinador" && !decisions.path) decisions.path = owned(classPath(catalog, key, 1)?.entries ?? []) ?? "";
    const rule = pathRules[key];
    if (rule && rule.level > 1 && !catalog.entries.has(decisions.milestones[rule.level] ?? "")) {
        const entries = classPath(catalog, key, rule.level)?.entries ?? [];
        const past = entries.some(entry => entry.uuid === decisions.path) ? decisions.path : owned(entries);
        if (past) decisions.milestones[rule.level] = past;
    }
    return decisions;
}

export function lineageUpgrade(catalog: CharacterCatalog, lineage: string, powerName: string): CatalogEntry | undefined {
    const tier = normalize(powerName).match(/^heranca (aprimorada|superior)$/)?.[1];
    if (!tier || !lineage) return;
    const target = lineage.replace(/ basica$/, ` ${tier}`);
    return catalog.list(entry => entry.type === "poder" && normalize(entry.subtype) === "arcanista" && normalize(entry.name) === target)[0];
}

export function lineageOptions(catalog: CharacterCatalog): CatalogEntry[] {
    const options = catalog.list(entry => entry.type === "poder" && normalize(entry.subtype) === "arcanista"
        && /^linhagem .+ basica$/.test(normalize(entry.name)) && ["ability", "classe"].includes(entry.category));
    return [...new Map(options.map(entry => [normalize(entry.name), entry])).values()];
}

export function classDecisionSteps(args: {
    catalog: CharacterCatalog;
    className(): string;
    level(): number;
    choices(): ClassDecisions;
    title: string;
    close?: string;
    existingSchools?(name: string): string[];
    recorded?(): ClassDecisions;
    onSave?(): void;
    qualifiesCaptured?(entry: CatalogEntry): boolean;
}): Step[] {
    const { catalog } = args;
    const select = (back: boolean, key: string, label: string, options: CardOption[], selected: string, save: (value: string) => void) => step({
        title: `${args.title} · ${label}`, back, close: args.close, content: cardPicker(key, label, options, selected), setup: wireCardPickers,
        save(data) { save(String(data.get(key) ?? "")); args.onSave?.(); },
        validate(data) { if (!options.some(option => option.value === data.get(key))) return "Escolha uma opção para continuar."; },
    });
    return [
        { show: async back => {
            const klass = args.className();
            const level = args.level();
            const current = args.choices();
            const recovered = args.recorded?.();
            const repairArcanist = normalize(klass) === "arcanista" && !recovered?.path;
            const repairDuelist = normalize(klass) === "duelista" && level >= 10 && !recovered?.milestones?.[2];
            const pathLevel = repairArcanist ? 1 : repairDuelist ? 2 : level;
            const path = classPath(catalog, klass, pathLevel);
            if (!path) return "skip";
            const chosen = pathLevel === 1 ? current.path || recovered?.path : current.milestones?.[pathLevel] ?? recovered?.milestones?.[pathLevel];
            return select(back, "path", path.label, path.entries.map(entry => asCard(entry, shortName(entry))), chosen ?? "", id => {
                if (pathLevel > 1) current.milestones = { ...current.milestones, [pathLevel]: id };
                else if (current.path !== id) {
                    current.path = id;
                    current.lineage = id === recovered?.path ? recovered.lineage : undefined;
                    delete current.dragonElement;
                    delete current.patron;
                }
            });
        } },
        { show: async back => {
            const level = args.level();
            if (normalize(args.className()) !== "treinador" || (level - 1) % 3 !== 0) return "skip";
            const current = args.choices();
            const past = args.recorded?.();
            const type = normalize(catalog.entries.get(current.path || past?.path || "")?.name.split(":").at(-1)?.trim() ?? "");
            const known = new Set(Object.values(past?.companionTricks ?? {}).flat());
            const options = catalog.list(entry => normalize(entry.subtype) === "melhor amigo" && entry.category === "classe"
                && !known.has(entry.uuid) && companionTrickFits(entry, type, level)).map(entry => asCard(entry));
            const count = level === 1 ? 2 : 1;
            let selected = current.companionTricks?.[level] ?? [];
            return step({ title: `${args.title} · Truques do Melhor Amigo`, back, close: args.close,
                content: cardPicker("companionTrick", "Truques", options, { selected, limit: count }), setup: wireCardPickers,
                save(data) {
                    selected = data.getAll("companionTrick").map(String);
                    current.companionTricks = { [level]: selected };
                    args.onSave?.();
                },
                validate() {
                    if (new Set(selected).size !== count || selected.some(id => !options.some(option => option.value === id))) {
                        return `Escolha ${count} ${count === 1 ? "truque elegível" : "truques elegíveis"}.`;
                    }
                },
            });
        } },
        { show: async back => {
            const level = args.level();
            if (normalize(args.className()) !== "machado de pedra" || level !== 9) return "skip";
            const current = args.choices();
            const options = stoneWeaponOptions(catalog);
            return select(back, "stoneWeapon", "Arma de Machado de Pedra", options.map(entry => asCard(entry)),
                current.stoneWeapon ?? "", id => {
                    current.stoneWeapon = id;
                    current.stoneWeaponName = catalog.entries.get(id)?.name;
                });
        } },
        { show: async back => {
            const level = args.level();
            if (normalize(args.className()) !== "usurpador" || level < 4) return "skip";
            const current = args.choices();
            const known = Object.values(args.recorded?.()?.capturedPowers ?? {}).map(pick => pick.deity);
            const options = [...catalog.deities].filter(([key, deity]) => !deity.minor && !known.includes(key)
                && capturedOptions(catalog, key, args.qualifiesCaptured).length > 0)
                .map(([value, deity]) => ({ value, label: deity.name, source: deity.source }));
            return select(back, "capturedDeity", "Divindade de Poder Capturado", options, current.capturedPowers?.[level]?.deity ?? "", deity => {
                if (current.capturedPowers?.[level]?.deity !== deity) current.capturedPowers = { [level]: { deity } };
            });
        } },
        { show: async back => {
            const level = args.level();
            const current = args.choices().capturedPowers?.[level];
            if (normalize(args.className()) !== "usurpador" || level < 4 || !current?.deity) return "skip";
            return select(back, "capturedPower", "Poder Capturado", capturedOptions(catalog, current.deity, args.qualifiesCaptured)
                .map(entry => asCard(entry)), current.power ?? "", power => { current.power = power; });
        } },
        { show: async back => {
            const choice = args.choices();
            const recovered = args.recorded?.();
            if (normalize(catalog.entries.get(choice.path || recovered?.path || "")?.name ?? "") !== "caminho do arcanista: feiticeiro"
                || args.level() !== 1 && !!recovered?.lineage && !choice.path) return "skip";
            const options = lineageOptions(catalog).map(entry => asCard(entry, entry.name.replace(/\s+Básica$/i, "")));
            return select(back, "lineage", "Herança do Feiticeiro", options, choice.lineage ?? "", id => {
                if (choice.lineage === id) return;
                choice.lineage = id;
                delete choice.dragonElement;
                delete choice.patron;
            });
        } },
        { show: async back => {
            const choice = args.choices();
            if (lineageName(catalog, choice) !== "linhagem draconica basica") return "skip";
            const options = LINHAGEM_ELEMENTS.map(value => ({ value, label: dragons[value] }));
            return select(back, "dragonElement", "Elemento da Linhagem Dracônica", options, choice.dragonElement ?? "", id => {
                choice.dragonElement = options.find(option => option.value === id)?.value;
            });
        } },
        { show: async back => {
            const choice = args.choices();
            const past = args.recorded?.();
            if (lineageName(catalog, choice) !== "linhagem abencoada basica" && (past?.patron || lineageName(catalog, past ?? EMPTY_CLASS_DECISIONS()) !== "linhagem abencoada basica")) return "skip";
            const options = [...catalog.deities].filter(([, deity]) => !deity.minor && normalize(deity.name) !== "panteao")
                .map(([value, deity]) => entryCard({ value, label: deity.name, source: deity.source }, catalog.entries.get(deity.record ?? "")));
            return select(back, "patron", "Divindade da Linhagem Abençoada", options, choice.patron ?? "", id => { choice.patron = id; });
        } },
        { show: async back => {
            if (normalize(args.className()) !== "mistico" || args.level() !== 1) return "skip";
            const choice = args.choices();
            const options = Object.entries(affinities).map(([value, affinity]) => ({ value, label: affinity.label,
                description: `Escola de magia · ${SCHOOLS[affinity.school as keyof typeof SCHOOLS]}` }));
            return select(back, "affinity", "Afinidade do Místico", options, choice.affinity ?? "", id => {
                if (choice.affinity !== id) delete choice.schools;
                choice.affinity = id;
            });
        } },
        { show: async back => {
            const choice = args.choices();
            if (normalize(args.className()) !== "mistico" || args.level() !== 6
                || normalize(catalog.entries.get(choice.milestones?.[6] ?? "")?.name ?? "") !== "afinidade expandida") {
                if (choice.secondaryAffinity) delete choice.schools;
                delete choice.secondaryAffinity;
                return "skip";
            }
            const primary = args.recorded?.()?.affinity;
            const options = Object.entries(affinities).filter(([value]) => value !== primary)
                .map(([value, affinity]) => ({ value, label: affinity.label, description: `Escola de magia · ${SCHOOLS[affinity.school as keyof typeof SCHOOLS]}` }));
            return select(back, "secondAffinity", "Segunda afinidade do Místico", options, choice.secondaryAffinity ?? "", id => {
                choice.secondaryAffinity = id;
                const saved = args.existingSchools?.("Místico") ?? [];
                if (saved.length >= 3) choice.schools = validSchools([...saved, affinities[id].school]);
            });
        } },
        { show: async back => {
            const level = args.level();
            if (normalize(args.className()) !== "cacador" || ![3, 7, 11, 15, 19].includes(level)) return "skip";
            const current = args.choices();
            const known = Object.values(args.recorded?.()?.terrains ?? {});
            const terrains = ["Aquático", "Ártico", "Colina", "Deserto", "Floresta", "Montanha", "Pântano", "Planície", "Subterrâneo", "Urbano"];
            if (level >= 11) terrains.push("Área de Tormenta");
            return select(back, "terrain", "Terreno de Explorador", terrains.map(value => ({
                value, label: value, description: known.includes(value) ? "Aumenta em +2 o bônus neste terreno." : "Passa a receber os benefícios de Explorador neste terreno.",
            })), current.terrains?.[level] ?? "", id => { current.terrains = { [level]: id }; });
        } },
        { show: async back => {
            const name = args.className();
            const choice = args.choices();
            if (!spellAllowance(name, args.level())?.schools || (args.existingSchools?.(name).length ?? 0) >= 3) return "skip";
            const options = Object.entries(SCHOOLS).map(([value, label]) => ({ value, label }));
            const affinity = affinities[choice.affinity ?? ""];
            if (normalize(name) === "mistico" && affinity) {
                const fixed = ["evo", affinity.school];
                return select(back, "school", "Terceira escola de magia", options.filter(option => !fixed.includes(option.value)),
                    validSchools(choice.schools).find(school => !fixed.includes(school)) ?? "", id => { choice.schools = [...fixed, id]; });
            }
            return step({ title: `${args.title} · Escolas de magia`, back, close: args.close,
                content: cardPicker("school", "Escolas de magia", options, { selected: validSchools(choice.schools), limit: 3 }), setup: wireCardPickers,
                save(data) { choice.schools = validSchools(data.getAll("school")); args.onSave?.(); },
                validate() { if (choice.schools?.length !== 3) return "Escolha três escolas diferentes."; },
            });
        } },
    ];
}

export function stoneWeaponOptions(catalog: CharacterCatalog): CatalogEntry[] {
    const known = STONE_WEAPONS.map(normalize);
    return [...new Map(catalog.list(entry => entry.type === "arma" && ["simples", "marcial"].includes(entry.system.proficiencia)
        && !known.includes(normalize(entry.name)) && !Object.values(entry.system.upgrades ?? {}).some(Boolean)
        && !/\.equipamentos-magicos\.Item\./.test(entry.compendiumSource ?? entry.uuid))
        .map(entry => [normalize(entry.name), entry])).values()];
}

function companionTrickFits(entry: CatalogEntry, type: string, level: number): boolean {
    const rule = normalize((entry.system.description?.value ?? "").replace(/<[^>]*>/g, " ")).match(/pre-requisitos?\s*:\s*([^.!?]+)/)?.[1];
    if (!rule) return true;
    const types = ["animal", "monstro", "espirito", "construto", "morto-vivo"].filter(kind => rule.includes(kind));
    const minimum = Number(rule.match(/(\d+)\s*[º°o]?\s*nivel/)?.[1] ?? 1);
    return level >= minimum && (!types.length || types.includes(type));
}

function capturedOptions(catalog: CharacterCatalog, key: string, qualifies = (_entry: CatalogEntry) => true): CatalogEntry[] {
    const deity = catalog.deities.get(key);
    if (!deity || deity.minor) return [];
    const options = deity.powers.flatMap(id => {
        const entry = catalog.entries.get(id);
        if (!entry || !qualifies(entry)) return [];
        const rule = normalize((entry.system.description?.value ?? "").replace(/<[^>]*>/g, " ")).match(/pre-requisitos?\s*:\s*([^.!?]+)/)?.[1] ?? "";
        return /(?:nivel de |ser |classe |apenas )(?:clerigo|druida|paladino|frade|arcanista|bardo)/.test(rule) ? [] : [entry];
    });
    return [...new Map(options.map(entry => [normalize(entry.name), entry])).values()];
}
