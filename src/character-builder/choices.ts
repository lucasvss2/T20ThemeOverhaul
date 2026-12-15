import { CharacterCatalog, type CatalogEntry } from "./catalog";
import { checkboxes, escapeHtml, select, step, walk, type Option, type Step } from "./dialog";
import { ATTRIBUTE_KEYS, ATTRIBUTES, CLASS_ABILITIES, classPowerGroup, normalize, spellAllowance } from "./rules";
import { canCastArcaneClass, isWynllaPower } from "@/atlas/wynlla-rules";
import { SCHOOLS, validSchools } from "./spell-schools";
import { cardPicker, descriptionText, entryCard, wireCardPickers } from "./cards";
import { classDecisionSteps, EMPTY_CLASS_DECISIONS, lineageName, type ClassDecisions } from "./class-decisions";

export const entryOptions = (entries: CatalogEntry[]): Option[] => entries.map(entry => ({ value: entry.uuid, label: entry.name, source: entry.source }));
export const value = (data: FormData, key: string): string => String(data.get(key) ?? "");
export const values = (data: FormData, key: string): string[] => data.getAll(key).map(String);

export interface LevelChoice extends ClassDecisions {
    classId: string;
    power: string;
    spells: string[];
    attribute: string;
    bonusSpell?: string;
    bonusPower?: string;
    automaticSpells?: string[];
}

export const classAbilities = (catalog: CharacterCatalog, className: string, level: number): string[] => {
    const required = CLASS_ABILITIES[normalize(className)]?.[level] ?? [];
    const candidates = catalog.list(entry => entry.category === "ability" && normalize(entry.subtype) === normalize(className));
    return required.map(name => candidates.find(entry => normalize(entry.name) === normalize(name))?.uuid).filter((id): id is string => Boolean(id));
};

export function powerMinimums(entry: CatalogEntry): string {
    const text = descriptionText(entry.system.description?.value);
    const match = text.match(/pr[eé][ -]requisitos?\s*[:.]\s*([^.!?]+)/i);
    return match?.[1].trim() ?? "";
}

const generalGroups = new Set(["combate", "destino", "magia", "tormenta", "grupo"]);

export function powerCandidates(catalog: CharacterCatalog, className: string, available: (entry: CatalogEntry) => boolean): CatalogEntry[] {
    return catalog.list(entry => {
        if (entry.type !== "poder" || entry.flags?.["t20-theme-overhaul"]?.divindade || /^linhagem .+ basica$/.test(normalize(entry.name)) || /\.(?:habilidades-ameacas|habilidades-de-criaturas|parceiros(?:-bestiario)?|distincoes|poderes-distincao)\.Item\./i.test(entry.uuid) || !available(entry)) return false;
        const group = normalize(entry.subtype);
        const isGeneral = entry.category === "geral" && (generalGroups.has(group) || entry.uuid.startsWith("Item.") && !["parceiros", "divindade", "complicacao"].includes(group));
        return isGeneral || entry.category === "classe" && [normalize(className), classPowerGroup(className)].includes(group);
    });
}

export function powerChoices(catalog: CharacterCatalog, className: string, classLevel: number, characterLevel: number, known: Set<string>, attrs: Record<string, number>, trained: Set<string>, available: (entry: CatalogEntry) => boolean = () => true): CatalogEntry[] {
    const names = new Set([...catalog.entries.values()].filter(item => item.type === "poder").map(item => normalize(item.name)));
    return powerCandidates(catalog, className, available).filter(entry => {
        const key = normalize(entry.name);
        const description = entry.system.description?.value ?? "";
        if (known.has(key) && !/pode escolher este poder (outras|mais) vezes|uma vez por patamar/i.test(description)) return false;
        const requirements = normalize(powerMinimums(entry));
        for (const match of requirements.matchAll(/\b(for|des|con|int|sab|car)\s+(\d+)\b/g)) {
            if ((attrs[match[1]] ?? 0) < Number(match[2])) return false;
        }
        const level = requirements.match(/(\d+)\s*(?:º|o|°)?\s+nivel(?:\s+de\s+(\w+))?/);
        if (level && Number(level[1]) > (level[2] ? classLevel : characterLevel)) return false;
        if (requirements && names.has(requirements) && !known.has(requirements) && !trained.has(requirements)) return false;
        return true;
    });
}

export function spellFitsClass(entry: CatalogEntry, type: "arc" | "div", circle: number, path: string, lineage: string, schools?: readonly string[]): boolean {
    const spellCircle = Number(entry.system.circulo);
    if (entry.type !== "magia" || !(spellCircle >= 1 && spellCircle <= circle)) return false;
    const school = String(entry.system.escola ?? "");
    if (schools && !schools.includes(school)) return false;
    if (path === "necromante" && school === "evo") return false;
    return [type, "uni"].includes(entry.category)
        || (path === "necromante" && entry.category === "div" && school === "nec")
        || (lineage === "linhagem abencoada basica" && entry.category === "div" && spellCircle === 1);
}

export function spellCards(entries: CatalogEntry[]) {
    return entries.map(entry => {
        const card = entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry);
        const school = SCHOOLS[entry.system.escola as keyof typeof SCHOOLS];
        return { ...card, description: [[entry.system.circulo + "º círculo", school].filter(Boolean).join(" · "), card.description].filter(Boolean).join("\n\n") };
    });
}

export function learnedSpells(choice: LevelChoice): string[] {
    return [...new Set([...choice.spells, ...(choice.automaticSpells ?? []), choice.bonusSpell].filter((id): id is string => Boolean(id)))];
}

export function learnedSpellTradition(choice: LevelChoice, catalog: CharacterCatalog, id: string, fallback: "arc" | "div"): "arc" | "div" {
    return choice.bonusSpell === id && catalog.entries.get(id)?.category === "div" ? "div" : fallback;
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
    decisions?: Readonly<Record<string, ClassDecisions>>;
    preselected?: LevelChoice;
    classAllowed?(name: string): boolean;
    lockPhysical?: boolean;
    draft?: LevelChoice;
    onSave?(choice: LevelChoice): void;
    close?: string;
}): Promise<LevelChoice | null> {
    const { catalog, title, level, classCounts, known, attrs } = args;
    const classes = args.classes.filter(option => !args.classAllowed || args.classAllowed(catalog.entries.get(option.value)?.name ?? ""));
    const choice: LevelChoice = args.preselected ? { ...args.preselected } : args.draft ?? { classId: "", power: "", spells: [], path: "", attribute: "" };
    const close = args.close ?? "Cancelar";
    const classDoc = () => catalog.entries.get(choice.classId);
    const className = () => classDoc()?.name ?? "";
    const classKey = () => normalize(className());
    const classLevel = () => (classCounts.get(choice.classId) ?? 0) + 1;
    const savedDecisions = () => args.decisions?.[classKey()];
    const existingSchools = (name: string) => validSchools(args.schools?.[normalize(name)]);
    const save = () => args.onSave?.(choice);
    const pathName = () => {
        const selected = catalog.entries.get(choice.path || savedDecisions()?.path || "");
        if (classKey() === "necromante") return "necromante";
        if (selected) return normalize(selected.name.split(":").at(-1)?.trim() ?? "");
        return classKey() === "arcanista" ? [...known].find(name => name.startsWith("caminho do arcanista:"))?.split(":").at(-1)?.trim() ?? "" : "";
    };
    const lineage = () => lineageName(catalog, { ...choice, lineage: choice.lineage ?? savedDecisions()?.lineage });
    const allowed = () => {
        const allowance = spellAllowance(className(), classLevel());
        if (!allowance) return;
        const circle = allowance.type === "div" ? Math.min(allowance.circle, args.divineCircle ?? 5) : allowance.circle;
        const picked = existingSchools(className());
        const schools = picked.length === 3 ? picked : validSchools(choice.schools);
        return { ...allowance, circle, schools: allowance.schools ? schools : undefined };
    };
    const spellList = (accept: (entry: CatalogEntry) => boolean, exclude: string[] = []) => {
        const blocked = new Set([...known, ...exclude.map(id => normalize(catalog.entries.get(id)?.name ?? ""))]);
        const options = new Map<string, CatalogEntry>();
        for (const entry of catalog.list(item => item.type === "magia" && accept(item))) {
            const name = normalize(entry.name);
            if (!blocked.has(name) && (!options.has(name) || choice.spells.includes(entry.uuid) || choice.bonusSpell === entry.uuid)) options.set(name, entry);
        }
        return [...options.values()];
    };
    const extraSpell = () => {
        if (classLevel() === 1 && lineage() === "linhagem feerica basica") return {
            label: "Magia da Linhagem Feérica", entries: spellList(entry => Number(entry.system.circulo) === 1
                && ["enc", "ilu"].includes(entry.system.escola) && ["arc", "div", "uni"].includes(entry.category), choice.spells),
        };
        if (classLevel() === 1 && lineage() === "linhagem abencoada basica") return {
            label: "Magia da Linhagem Abençoada", entries: spellList(entry => Number(entry.system.circulo) === 1 && ["div", "uni"].includes(entry.category), choice.spells),
        };
        const casting = allowed();
        if (casting && pathName() === "mago" && [5, 9, 13, 17].includes(classLevel())) return {
            label: "Magia adicional de Mago", entries: spellList(entry => Number(entry.system.circulo) === casting.circle && ["arc", "uni"].includes(entry.category), choice.spells),
        };
    };
    const extraPower = () => {
        const alreadyKnown = new Set([...known, normalize(catalog.entries.get(choice.power)?.name ?? "")]);
        const powers = (name: string, filter: (entry: CatalogEntry) => boolean) => powerChoices(catalog, name, classLevel(), level, alreadyKnown, attrs, args.trained, filter);
        if (classLevel() === 1 && lineage() === "linhagem rubra basica") return {
            label: "Poder da Linhagem Rubra", entries: powers(className(), entry => normalize(entry.subtype) === "tormenta"),
        };
        const patron = catalog.deities.get(choice.patron ?? savedDecisions()?.patron ?? "");
        if (classKey() === "arcanista" && classLevel() === 2 && patron && lineage() === "linhagem abencoada basica") return {
            label: "Poder concedido da Linhagem Abençoada",
            entries: patron.powers.map(id => catalog.entries.get(id)).filter((entry): entry is CatalogEntry => Boolean(entry && !alreadyKnown.has(normalize(entry.name)))),
        };
        if (classKey() === "vassalo" && classLevel() === 9 && choice.path) {
            const specialization = pathName().includes("governante") ? "Nobre" : "Guerreiro";
            return { label: "Poder de " + specialization, entries: powers(specialization, entry => entry.category === "classe" && normalize(entry.subtype) === normalize(specialization)) };
        }
    };

    const steps: Step[] = args.preselected ? [] : [
        { show: back => step({ title: title + " · Escolha de classe", back, close, content: cardPicker("class", "Classe", classes.map(option => entryCard(option, catalog.entries.get(option.value))), choice.classId),
            setup: wireCardPickers,
            save(data) {
                const id = value(data, "class");
                if (id !== choice.classId) Object.assign(choice, EMPTY_CLASS_DECISIONS(), { classId: id, power: "", spells: [], attribute: "", schools: [], lineage: undefined,
                    dragonElement: undefined, patron: undefined, affinity: undefined, bonusPower: undefined, bonusSpell: undefined, automaticSpells: undefined });
                save();
            },
            validate() { if (!classes.some(option => option.value === choice.classId)) return "Escolha a classe."; },
        }) },
        ...classDecisionSteps({ catalog, className, level: classLevel, choices: () => choice, title, close, existingSchools, onSave: save }),
        { show: back => {
            const hp = Math.max(1, Number(classDoc()?.system.pvPorNivel ?? 0) + (attrs.con ?? 0));
            const mana = Number(classDoc()?.system.pmPorNivel ?? 0);
            const abilities = classAbilities(catalog, className(), classLevel()).map(id => catalog.entries.get(id)?.name).filter(Boolean);
            return step({ title: title + " · Ganhos do nível", back, close,
                content: '<p><strong>' + escapeHtml(className()) + ' ' + classLevel() + '</strong></p><p>+' + hp + ' PV · +' + mana + ' PM</p>'
                    + (abilities.length ? '<p>' + escapeHtml(abilities.join(" · ")) + '</p>' : "") });
        } },
    ];
    steps.push(
        { show: back => {
            const casting = allowed();
            const automatic = classKey() === "mistico" && classLevel() === 1 ? spellList(entry => normalize(entry.name) === "criar elementos").slice(0, 1) : [];
            choice.automaticSpells = automatic.map(entry => entry.uuid);
            const count = (casting?.count ?? 0) + Number(pathName() === "mago" && classLevel() === 1);
            const spells = casting && count ? spellList(entry => spellFitsClass(entry, casting.type, casting.circle, pathName(), lineage(), casting.schools), choice.automaticSpells) : [];
            const eligibleForWynlla = args.canCastArcane || canCastArcaneClass(className()) && spells.some(spell => Number(spell.system.circulo) === 1);
            const powers = classLevel() > 1 ? powerChoices(catalog, className(), classLevel(), level, known, attrs, args.trained,
                entry => !isWynllaPower(entry) || Boolean(eligibleForWynlla)) : [];
            const attributeOptions = ATTRIBUTE_KEYS.filter(key => !args.lockPhysical || !["for", "des", "con"].includes(key)).map(key => ({ value: key, label: ATTRIBUTES[key] }));
            const raise = powers.find(power => normalize(power.name) === "aumento de atributo");
            const content = (classLevel() > 1 ? cardPicker("power", "Poder do nível", entryOptions(powers).map((option, index) => entryCard(option, powers[index])), choice.power) : "")
                + (raise ? '<div data-raise' + (choice.power === raise.uuid ? "" : " hidden") + '>' + select("attribute", "Atributo a aumentar", attributeOptions, choice.attribute) + '</div>' : "")
                + (count ? cardPicker("spell", "Magias", spellCards(spells), { selected: choice.spells, limit: count }) : "")
                + (automatic.length ? '<p>Magia automática · ' + escapeHtml(automatic[0].name) + '</p>' : "");
            return step({ title: title + " · Escolhas do nível", close, back, confirm: extraSpell() || extraPower()?.entries.length ? "Próximo" : "Concluir escolhas",
                content: content || "<p>As habilidades automáticas serão incluídas na ficha.</p>",
                setup(root) {
                    const reveal = root.querySelector<HTMLElement>("[data-raise]");
                    if (reveal) root.addEventListener("change", event => {
                        const input = event.target;
                        if (input instanceof HTMLInputElement && input.name === "power") reveal.hidden = input.value !== raise?.uuid;
                    });
                    return wireCardPickers(root);
                },
                save(data) { choice.power = value(data, "power"); choice.attribute = value(data, "attribute"); choice.spells = values(data, "spell"); save(); },
                validate() {
                    if (classLevel() > 1 && !powers.some(power => power.uuid === choice.power)) return "Escolha um poder elegível para este nível.";
                    if (raise && choice.power === raise.uuid && !attributeOptions.some(option => option.value === choice.attribute)) return "Escolha o atributo para Aumento de Atributo.";
                    if (count && (new Set(choice.spells).size !== count || choice.spells.some(id => !spells.some(spell => spell.uuid === id)))) {
                        return count === 1 ? "Escolha uma magia elegível." : `Escolha ${count} magias elegíveis.`;
                    }
                },
            });
        } },
        { show: async back => {
            const bonus = extraSpell();
            if (!bonus) { delete choice.bonusSpell; return "skip"; }
            return step({ title: title + " · " + bonus.label, back, close, confirm: extraPower()?.entries.length ? "Próximo" : "Concluir escolhas",
                content: cardPicker("bonusSpell", bonus.label, spellCards(bonus.entries), choice.bonusSpell ?? ""), setup: wireCardPickers,
                save(data) { choice.bonusSpell = value(data, "bonusSpell"); save(); },
                validate() { if (!bonus.entries.some(entry => entry.uuid === choice.bonusSpell)) return "Escolha uma magia elegível."; },
            });
        } },
        { show: async back => {
            const bonus = extraPower();
            if (!bonus || !bonus.entries.length) { delete choice.bonusPower; return "skip"; }
            return step({ title: title + " · " + bonus.label, back, close, confirm: "Concluir escolhas",
                content: cardPicker("bonusPower", bonus.label, bonus.entries.map(entry => entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry)), choice.bonusPower ?? ""),
                setup: wireCardPickers, save(data) { choice.bonusPower = value(data, "bonusPower"); save(); },
                validate() { if (!bonus.entries.some(entry => entry.uuid === choice.bonusPower)) return "Escolha um poder elegível."; },
            });
        } },
    );
    return await walk(steps) ? choice : null;
}

export function checklist(label: string, name: string, options: Option[], selected: string[], count: number): string {
    if (count < 1) return "";
    return `<fieldset><legend>${escapeHtml(label)} (${count})</legend>${checkboxes(name, options, selected, count)}</fieldset>`;
}
