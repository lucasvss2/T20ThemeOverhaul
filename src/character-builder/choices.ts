import { CharacterCatalog, type CatalogEntry } from "./catalog";
import { checkboxes, escapeHtml, select, step, type Option } from "./dialog";
import { ATTRIBUTE_KEYS, ATTRIBUTES, CLASS_ABILITIES, classPowerGroup, normalize, spellAllowance } from "./rules";
import { canCastArcaneClass, isWynllaPower } from "@/atlas/wynlla-rules";
import { SCHOOLS, validSchools } from "./spell-schools";
import { cardPicker, entryCard, wireCardPickers } from "./cards";

export const entryOptions = (entries: CatalogEntry[]): Option[] => entries.map(entry => ({ value: entry.uuid, label: entry.name, source: entry.source }));
export const value = (data: FormData, key: string): string => String(data.get(key) ?? "");
export const values = (data: FormData, key: string): string[] => data.getAll(key).map(String);

export interface LevelChoice {
    classId: string;
    power: string;
    spells: string[];
    path: string;
    attribute: string;
    schools?: string[];
}

export const classAbilities = (catalog: CharacterCatalog, className: string, level: number): string[] => {
    const required = CLASS_ABILITIES[normalize(className)]?.[level] ?? [];
    const candidates = catalog.list(entry => entry.category === "ability" && normalize(entry.subtype) === normalize(className));
    return required.map(name => candidates.find(entry => normalize(entry.name) === normalize(name))?.uuid).filter((id): id is string => Boolean(id));
};

function minimums(entry: CatalogEntry): string {
    const doc = new DOMParser().parseFromString(entry.system.description?.value ?? "", "text/html");
    const text = doc.body.textContent ?? "";
    const match = text.match(/pr[eé][ -]requisitos?\s*[:.]\s*([^.!?]+)/i);
    return match?.[1].trim() ?? "";
}

const generalGroups = new Set(["combate", "destino", "magia", "tormenta", "grupo"]);

export function powerChoices(catalog: CharacterCatalog, className: string, classLevel: number, characterLevel: number, known: Set<string>, attrs: Record<string, number>, trained: Set<string>, available: (entry: CatalogEntry) => boolean = () => true): CatalogEntry[] {
    const names = new Set([...catalog.entries.values()].filter(item => item.type === "poder").map(item => normalize(item.name)));
    return catalog.list(entry => {
        if (entry.type !== "poder" || entry.flags?.["t20-theme-overhaul"]?.divindade || /\.(?:habilidades-ameacas|habilidades-de-criaturas|parceiros(?:-bestiario)?|distincoes|poderes-distincao)\.Item\./i.test(entry.uuid) || !available(entry)) return false;
        const group = normalize(entry.subtype);
        const isGeneral = entry.category === "geral" && (generalGroups.has(group) || entry.uuid.startsWith("Item.") && !["parceiros", "divindade", "complicacao"].includes(group));
        if (!isGeneral && !(entry.category === "classe" && [normalize(className), classPowerGroup(className)].includes(group))) return false;
        const key = normalize(entry.name);
        const description = entry.system.description?.value ?? "";
        if (known.has(key) && !/pode escolher este poder (outras|mais) vezes|uma vez por patamar/i.test(description)) return false;
        const requirements = normalize(minimums(entry));
        for (const match of requirements.matchAll(/\b(for|des|con|int|sab|car)\s+(\d+)\b/g)) {
            if ((attrs[match[1]] ?? 0) < Number(match[2])) return false;
        }
        const level = requirements.match(/(\d+)\s*(?:º|o|°)?\s+nivel(?:\s+de\s+(\w+))?/);
        if (level && Number(level[1]) > (level[2] ? classLevel : characterLevel)) return false;
        if (requirements && names.has(requirements) && !known.has(requirements) && !trained.has(requirements)) return false;
        return true;
    });
}

export async function chooseLevel(args: {
    catalog: CharacterCatalog;
    classes: Option[];
    classCounts: ReadonlyMap<string, number>;
    level: number;
    known: Set<string>;
    attrs: Record<string, number>;
    trained: Set<string>;
    title: string;
    canCastArcane?: boolean;
    divineCircle?: number;
    schools?: Readonly<Record<string, string[]>>;
    classAllowed?(name: string): boolean;
    lockPhysical?: boolean;
    draft?: LevelChoice;
    onSave?(choice: LevelChoice): void;
    close?: string;
}): Promise<LevelChoice | null> {
    const { catalog, title, level, classCounts, known, attrs } = args;
    const classes = args.classes.filter(option => !args.classAllowed || args.classAllowed(catalog.entries.get(option.value)?.name ?? ""));
    const choice = args.draft ?? { classId: "", power: "", spells: [], path: "", attribute: "" };
    const close = args.close ?? "Cancelar";
    let pane = 0;
    while (pane < 4) {
        const classDoc = catalog.entries.get(choice.classId);
        const className = classDoc?.name ?? "";
        const classLevel = (classCounts.get(choice.classId) ?? 0) + 1;
        if (pane > 0 && !classDoc) { pane = 0; continue; }
        const hp = Math.max(1, Number(classDoc?.system.pvPorNivel ?? 0) + (attrs.con ?? 0));
        const mana = Number(classDoc?.system.pmPorNivel ?? 0);
        const abilities = classAbilities(catalog, className, classLevel).map(id => catalog.entries.get(id)?.name).filter(Boolean);
        const allowance = spellAllowance(className, classLevel);
        const circle = allowance?.type === "div" ? Math.min(allowance.circle, args.divineCircle ?? 5) : allowance?.circle ?? 0;
        const priorSchools = validSchools(args.schools?.[normalize(className)]);
        const pickedSchools = priorSchools.length === 3 ? priorSchools : validSchools(choice.schools);
        const chooseSchools = allowance?.schools && priorSchools.length !== 3;
        const spells = allowance?.count ? catalog.list(entry => entry.type === "magia" && Number(entry.system.circulo) <= circle
            && [allowance.type, "uni"].includes(entry.category) && !known.has(normalize(entry.name))
            && (!allowance.schools || pickedSchools.includes(entry.system.escola))) : [];
        const eligibleForWynlla = args.canCastArcane || canCastArcaneClass(className) && spells.some(spell => Number(spell.system.circulo) === 1);
        const powers = pane === 3 && classLevel > 1 ? powerChoices(catalog, className, classLevel, level, known, attrs, args.trained,
            entry => !isWynllaPower(entry) || Boolean(eligibleForWynlla)) : [];
        const pathOptions = classLevel === 1 && normalize(className) === "arcanista" ? catalog.list(entry => entry.category === "ability" && /^caminho do arcanista:/.test(normalize(entry.name)))
            : classLevel === 5 && normalize(className) === "cavaleiro" ? catalog.list(entry => entry.category === "ability" && /^caminho do cavaleiro:/.test(normalize(entry.name)))
            : classLevel === 5 && normalize(className) === "paladino" ? catalog.list(entry => entry.category === "ability" && /^bencao da justica:/.test(normalize(entry.name))) : [];
        const attributeOptions = ATTRIBUTE_KEYS.filter(key => !args.lockPhysical || !["for", "des", "con"].includes(key)).map(key => ({ value: key, label: ATTRIBUTES[key] }));
        const raise = powers.find(power => normalize(power.name) === "aumento de atributo");
        const subtitle = ["Escolha de classe", "Ganhos do nível", "Escolas de magia", "Escolhas do nível"][pane];
        const content = pane === 0 ? cardPicker("class", "Classe", classes.map(option => entryCard(option, catalog.entries.get(option.value))), choice.classId)
            : pane === 1 ? `<p><strong>${escapeHtml(className)} ${classLevel}</strong></p><p>+${hp} PV · +${mana} PM</p>${abilities.length ? `<p>${escapeHtml(abilities.join(" · "))}</p>` : ""}`
            : pane === 2 ? checklist("Escolas de magia permanentes", "school", Object.entries(SCHOOLS).map(([value, label]) => ({ value, label })), pickedSchools, 3)
            : `${classLevel > 1 ? cardPicker("power", "Poder do nível", entryOptions(powers).map((option, index) => entryCard(option, powers[index])), choice.power) : ""}
                ${raise ? `<div data-raise${choice.power === raise.uuid ? "" : " hidden"}>${select("attribute", "Atributo a aumentar", attributeOptions, choice.attribute)}</div>` : ""}
                ${pathOptions.length ? select("path", "Escolha da habilidade de classe", entryOptions(pathOptions), choice.path, { required: true }) : ""}
                ${allowance?.count ? `<fieldset><legend>Magias (${allowance.count})</legend>${Array.from({ length: allowance.count }, (_, i) => select(`spell${i}`, `Magia ${i + 1}`, entryOptions(spells), choice.spells[i] ?? "", { search: true, required: true })).join("")}</fieldset>` : ""}
                ${classLevel === 1 && !allowance?.count && !pathOptions.length ? "<p>As habilidades automáticas serão incluídas na ficha.</p>" : ""}`;
        const action = await step({ title: `${title} · ${subtitle}`, close, back: pane > 0, confirm: pane === 3 ? "Concluir escolhas" : "Próximo", content,
            setup(root) {
                const reveal = root.querySelector<HTMLElement>("[data-raise]");
                if (reveal) root.addEventListener("change", event => {
                    const field = event.target;
                    if (field instanceof HTMLInputElement && field.name === "power") reveal.hidden = field.value !== raise?.uuid;
                });
                return wireCardPickers(root);
            },
            save(data) {
                if (pane === 0) {
                    const next = value(data, "class");
                    if (next !== choice.classId) Object.assign(choice, { classId: next, power: "", path: "", spells: [], attribute: "", schools: [] });
                }
                if (pane === 2) choice.schools = validSchools(values(data, "school"));
                if (pane === 3) {
                    choice.power = value(data, "power");
                    choice.path = value(data, "path");
                    choice.attribute = value(data, "attribute");
                    choice.spells = Array.from({ length: allowance?.count ?? 0 }, (_, i) => value(data, `spell${i}`)).filter(Boolean);
                }
                args.onSave?.(choice);
            },
            validate() {
                if (pane === 0 && !classes.some(option => option.value === choice.classId)) return "Escolha a classe.";
                if (pane === 2 && choice.schools?.length !== 3) return "Escolha três escolas diferentes.";
                if (pane !== 3) return;
                if (classLevel > 1 && !powers.some(power => power.uuid === choice.power)) return "Escolha um poder elegível para este nível.";
                if (raise && choice.power === raise.uuid && !attributeOptions.some(option => option.value === choice.attribute)) return "Escolha o atributo para Aumento de Atributo.";
                if (pathOptions.length && !pathOptions.some(path => path.uuid === choice.path)) return "Escolha a opção de classe.";
                if (allowance?.count && (choice.spells.length !== allowance.count || new Set(choice.spells).size !== allowance.count
                    || choice.spells.some(id => !spells.some(spell => spell.uuid === id)))) return `Escolha ${allowance.count} ${allowance.count === 1 ? "magia elegível" : "magias elegíveis diferentes"}.`;
            },
        });
        if (action === "closed") return null;
        pane += action === "back" ? (pane === 3 && !chooseSchools ? -2 : -1) : (pane === 1 && !chooseSchools ? 2 : 1);
    }
    return choice;
}

export function checklist(label: string, name: string, options: Option[], selected: string[], count: number): string {
    if (count < 1) return "";
    return `<fieldset><legend>${escapeHtml(label)} (${count})</legend>${checkboxes(name, options, selected, count)}</fieldset>`;
}
