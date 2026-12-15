import { LINHAGEM_ELEMENTS, type LinhagemElement } from "@/linhagem-draconica/format";
import type { CatalogEntry, CharacterCatalog } from "./catalog";
import { cardPicker, entryCard, wireCardPickers, type CardOption } from "./cards";
import { step, type Step } from "./dialog";
import { normalize, spellAllowance } from "./rules";
import { SCHOOLS, validSchools } from "./spell-schools";

export const CLASS_DECISIONS_FLAG = "characterClassDecisions";

export interface ClassDecisions {
    path: string;
    lineage?: string;
    dragonElement?: LinhagemElement;
    patron?: string;
    affinity?: string;
    schools?: string[];
}

const dragons: Record<LinhagemElement, string> = { acido: "Ácido", eletricidade: "Eletricidade", fogo: "Fogo", frio: "Frio" };
const affinities: Record<string, { label: string; school: string; skill: string }> = {
    agua: { label: "Água", school: "enc", skill: "dipl" }, ar: { label: "Ar", school: "ilu", skill: "enga" },
    fogo: { label: "Fogo", school: "tra", skill: "acro" }, luz: { label: "Luz", school: "abj", skill: "cura" },
    terra: { label: "Terra", school: "con", skill: "inve" }, trevas: { label: "Trevas", school: "nec", skill: "inti" },
};

const pathRules: Record<string, { level: number; label: string; names: RegExp }> = {
    arcanista: { level: 1, label: "Caminho do Arcanista", names: /^caminho do arcanista:/ },
    cavaleiro: { level: 5, label: "Caminho do Cavaleiro", names: /^caminho do cavaleiro:\s*(bastiao|montaria)$/ },
    paladino: { level: 5, label: "Bênção da Justiça", names: /^(bencao da justica:\s*)?(egide sagrada|montaria sagrada)$/ },
    treinador: { level: 1, label: "Tipo do melhor amigo", names: /^tipo:\s*(animal|monstro|espirito|construto|morto-vivo)$/ },
    vassalo: { level: 9, label: "Caminho de Lorde", names: /^lorde:\s*caminho do (soldado|governante)$/ },
};

export function classPath(catalog: CharacterCatalog, className: string, level: number) {
    const key = normalize(className);
    const rule = pathRules[key];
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
    const affinity = affinities[choice.affinity ?? ""];
    if (affinity) return [affinity.skill];
    return lineageName(catalog, choice) === "linhagem feerica basica" ? ["enga"] : [];
}

export function classDecisionItems(choice: ClassDecisions): string[] {
    return [choice.path, choice.lineage].filter((value): value is string => Boolean(value));
}

export function decisionData(choice: ClassDecisions): Partial<ClassDecisions> {
    const { path, lineage, dragonElement, affinity, patron } = choice;
    return { ...(path ? { path } : {}), ...(lineage ? { lineage } : {}), ...(dragonElement ? { dragonElement } : {}),
        ...(affinity ? { affinity } : {}), ...(patron ? { patron } : {}) };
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
    onSave?(): void;
}): Step[] {
    const { catalog } = args;
    const select = (back: boolean, key: string, label: string, options: CardOption[], selected: string, save: (value: string) => void) => step({
        title: `${args.title} · ${label}`, back, close: args.close, content: cardPicker(key, label, options, selected), setup: wireCardPickers,
        save(data) { save(String(data.get(key) ?? "")); args.onSave?.(); },
        validate(data) { if (!options.some(option => option.value === data.get(key))) return "Escolha uma opção para continuar."; },
    });
    return [
        { show: async back => {
            const path = classPath(catalog, args.className(), args.level());
            if (!path) return "skip";
            const choice = args.choices();
            return select(back, "path", path.label, path.entries.map(entry => asCard(entry, shortName(entry))), choice.path, id => {
                if (choice.path === id) return;
                choice.path = id;
                delete choice.lineage;
                delete choice.dragonElement;
                delete choice.patron;
            });
        } },
        { show: async back => {
            const choice = args.choices();
            if (args.level() !== 1 || normalize(catalog.entries.get(choice.path)?.name ?? "") !== "caminho do arcanista: feiticeiro") return "skip";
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
            if (args.level() !== 1 || lineageName(catalog, choice) !== "linhagem draconica basica") return "skip";
            const options = LINHAGEM_ELEMENTS.map(value => ({ value, label: dragons[value] }));
            return select(back, "dragonElement", "Elemento da Linhagem Dracônica", options, choice.dragonElement ?? "", id => {
                choice.dragonElement = options.find(option => option.value === id)?.value;
            });
        } },
        { show: async back => {
            const choice = args.choices();
            if (args.level() !== 1 || lineageName(catalog, choice) !== "linhagem abencoada basica") return "skip";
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
            const name = args.className();
            const choice = args.choices();
            if (!spellAllowance(name, args.level())?.schools || args.existingSchools?.(name).length === 3) return "skip";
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
