import { CharacterCatalog, type CatalogEntry } from "./catalog";
import { checkboxes, escapeHtml, select, step, walk, type Option, type Step } from "./dialog";
import { ATTRIBUTE_KEYS, ATTRIBUTES, CLASS_ABILITIES, canAdvanceClass, classCanCastSpells, classPowerGroup, isPlayerClass, levelPowerGroups, normalize, spellAllowance, startingClassSkills } from "./rules";
import { isWynllaPower } from "@/atlas/wynlla-rules";
import { SCHOOLS, validSchools } from "./spell-schools";
import { cardPicker, descriptionText, entryCard, wireCardPickers, type CardOption } from "./cards";
import { classDecisionItems, classDecisionSteps, classDecisionTraining, EMPTY_CLASS_DECISIONS, lineageName, lineageUpgrade, recordedClassDecisions, type ClassDecisions } from "./class-decisions";
import { ABANDONED_KNIGHT_ABILITIES, ALMA_LIVRE, almaLivreLevel, CAVALEIRO_BANDIDO, classPowerGrant, KOBOLD_TALENTS, type AlmaLivre, type ClassPowerGrant, type PowerAccess } from "./class-power-access";
import { T20_SKILLS } from "@/hidden-test/skills";
import { tierAboveIniciante } from "@/tradicao-perdida/format";
import { attributeIncreaseVariant, availableAttributeIncreases, isAttributeIncrease, type AttributeIncrease } from "./attribute-increase";
import { chooseMasterSchool, chooseSpecialistSchool, isSchoolMaster, isSchoolSpecialist, schoolSpecialistPrerequisite, type School } from "@/especialista-em-escola";
import { spellDisplayName } from "./spell-catalog";
import { chooseSpellPowerTarget, eligibleSpellPowerTargets, spellPowerKind, type SpellPowerTarget } from "@/spell-powers";
import { isDivineClass } from "@/divindades/minor-catalog";
import { isFearEffect } from "@/divindades/minor-grants";
import { availableDevotions, chooseDevotion, chooseDevotionEnergy, chooseDevotionPowers, devotionPowerAccess, validateDevotion, type DevotionChoice, type DevotionContext } from "./devotion";
import { choosePowerOption, powerOptionKind, powerOptionTargets, type PowerOptionContext } from "./power-option";
import { acquisitionKind, acquisitionOptions, acquisitionSteps, catalogSpell, type AcquisitionContext, type AcquisitionSelections } from "./acquisition-choices";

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
    powerSpells?: string[];
    castingPath?: string;
    additionalAbilities?: string[];
    bonusAttributes?: string[];
    almaLivreDonor?: string;
    almaLivre?: AlmaLivre;
    grantedClassPowers?: string[];
    grantedDeityPower?: string;
    koboldTalentTier?: number;
    specialistSchool?: School;
    masterSchool?: School;
    spellPowerTarget?: string;
    powerOption?: string;
    acquisitions?: AcquisitionSelections;
    devotion?: DevotionChoice;
    chooseOptionalDevotion?: boolean;
}

export const playerClassEntries = (catalog: CharacterCatalog) => [...new Map(catalog.list(entry => entry.type === "classe" && isPlayerClass(entry.name))
    .map(entry => [normalize(entry.name), entry])).values()];

export const classAbilities = (catalog: CharacterCatalog, className: string, level: number): string[] => {
    const key = normalize(className);
    const required = CLASS_ABILITIES[key]?.[level] ?? [];
    if (!required.length) return [];
    const candidates = catalog.list(entry => {
        if (entry.category !== "ability") return false;
        const name = normalize(entry.name);
        const subtype = normalize(entry.subtype);
        return subtype === key || key === "necromante" && subtype === "arcanista" && name === "caminho do arcanista: necromante"
            || !subtype && (key === "mistico" && name === "magias" || key === "samurai" && name === "codigo do samurai");
    });
    return required.map(name => candidates.find(entry => normalize(entry.name) === normalize(name))?.uuid).filter((id): id is string => Boolean(id));
};

export function classCard(catalog: CharacterCatalog, option: Option, level = 1): CardOption {
    const entry = catalog.entries.get(option.value);
    const card = entryCard(option, entry);
    if (!entry) return card;
    const skills = startingClassSkills(entry.name, entry.system.pericias?.inatas ?? "", Number(entry.system.pericias?.numero ?? 0));
    const stats = { pv: Number(entry.system.pvPorNivel) || 0, pm: Number(entry.system.pmPorNivel) || 0,
        skills: skills.fixed.length + skills.alternatives.length + skills.count };
    const abilities = classAbilities(catalog, entry.name, level).flatMap(id => {
        const ability = catalog.entries.get(id);
        return ability ? [[ability.name, descriptionText(ability.system.description?.value)].filter(Boolean).join("\n")] : [];
    });
    return { ...card, stats, description: [
        `${stats.pv} PV · ${stats.pm} PM por nível · ${stats.skills} perícias iniciais`,
        ...abilities, descriptionText(entry.system.description?.value),
    ].filter(Boolean).join("\n\n") };
}

function automaticLevelItems(catalog: CharacterCatalog, className: string, classLevel: number, choice: LevelChoice, known: ReadonlySet<string>): string[] {
    const lord = normalize(className) === "vassalo" && classLevel === 9 && choice.milestones?.[9];
    const feudal = lord && ![...known].some(name => /^autoridade feudal(?: |$)/.test(name))
        ? catalog.list(entry => entry.type === "poder" && entry.category === "classe" && normalize(entry.subtype) === "cavaleiro"
            && /^autoridade feudal(?: |$)/.test(normalize(entry.name)))[0]?.uuid : undefined;
    const powers = [choice.power, ...(choice.grantedClassPowers ?? [])].map(id => normalize(catalog.entries.get(id)?.name ?? ""));
    const bandit = powers.includes(CAVALEIRO_BANDIDO) || known.has(CAVALEIRO_BANDIDO);
    const sneak = bandit ? classAbilities(catalog, "Ladino", 1).find(id => normalize(catalog.entries.get(id)?.name ?? "") === "ataque furtivo") : undefined;
    return [...classAbilities(catalog, className, classLevel), ...classDecisionItems(choice), ...(choice.additionalAbilities ?? []), ...(feudal ? [feudal] : []), ...(sneak ? [sneak] : [])]
        .filter(id => {
            const name = normalize(catalog.entries.get(id)?.name ?? "");
            return !known.has(name) && !(bandit && ABANDONED_KNIGHT_ABILITIES.includes(name));
        });
}

export function levelGrantedItems(catalog: CharacterCatalog, className: string, classLevel: number, choice: LevelChoice, known: ReadonlySet<string> = new Set()): string[] {
    const automatic = automaticLevelItems(catalog, className, classLevel, choice, known);
    const power = isAttributeIncrease(catalog.entries.get(choice.power)) ? "" : choice.power;
    return [...new Set([...automatic, power, choice.bonusPower, choice.grantedDeityPower, ...(choice.grantedClassPowers ?? []), ...learnedSpells(choice)]
        .filter((id): id is string => Boolean(id)))];
}

export function levelAcquisitionContext(catalog: CharacterCatalog, className: string, classLevel: number,
    choice: LevelChoice, base: AcquisitionContext): AcquisitionContext {
    const kind = powerOptionKind(catalog.entries.get(choice.power)?.name ?? "");
    return {
        ...base,
        intelligence: base.intelligence + Number(choice.bonusAttributes?.includes("int") ?? false),
        trained: new Set([...base.trained, ...classDecisionTraining(catalog, choice),
            ...(kind === "training" && choice.powerOption ? [choice.powerOption] : [])]),
        proficiencies: [...base.proficiencies, ...(kind === "proficiency" && choice.powerOption ? [choice.powerOption] : [])],
        powers: [...(base.powers ?? []), ...levelGrantedItems(catalog, className, classLevel, choice)
            .map(id => catalog.entries.get(id)?.name ?? "")],
        spells: [...base.spells, ...learnedSpells(choice).flatMap(id => {
            const entry = catalog.entries.get(id);
            return entry ? [catalogSpell(entry)] : [];
        })],
    };
}

export function powerMinimums(entry: CatalogEntry): string {
    const text = descriptionText(entry.system.description?.value);
    const match = text.match(/pr[eé][ -]requisitos?\s*[:.]\s*([^.!?]+)/i);
    return match?.[1].trim() ?? "";
}

const generalGroups = new Set(["combate", "destino", "magia", "tormenta", "grupo"]);

export function powerCandidates(catalog: CharacterCatalog, className: string, available: (entry: CatalogEntry) => boolean): CatalogEntry[] {
    const entries = catalog.list(entry => {
        if (entry.type !== "poder" || entry.flags?.["t20-theme-overhaul"]?.divindade || /^linhagem .+ (basica|aprimorada|superior)$/.test(normalize(entry.name)) || /\.(?:habilidades-ameacas|habilidades-de-criaturas|parceiros(?:-bestiario)?|distincoes|poderes-distincao)\.Item\./i.test(entry.uuid) || !available(entry)) return false;
        const group = normalize(entry.subtype);
        if (attributeIncreaseVariant(entry.name) || isWynllaPower(entry)) return false;
        if (isAttributeIncrease(entry)) return !!className && entry.category === "classe" && group === "geral";
        const isGeneral = entry.category === "geral" && (generalGroups.has(group) || entry.uuid.startsWith("Item.") && !["parceiros", "divindade", "complicacao"].includes(group));
        return isGeneral || entry.category === "classe" && [normalize(className), classPowerGroup(className)].includes(group);
    });
    const increases = entries.filter(isAttributeIncrease);
    const canonical = increases.find(entry => entry.uuid.startsWith("Compendium.tormenta20.poderes.")) ?? increases[0];
    return entries.filter(entry => !isAttributeIncrease(entry) || entry === canonical);
}

const skillNames = T20_SKILLS.map(skill => ({ ...skill, label: normalize(skill.label) }));
function powerNames(name: string): string[] {
    const key = normalize(name);
    return [key, key.replace(/\s+\([^()]+\)$/, ""), key.split(":").at(-1)!.trim()];
}

function capturedPrerequisite(entry: CatalogEntry, level: number, attrs: Record<string, number>, trained: ReadonlySet<string>,
    known: ReadonlySet<string>, canCast: boolean): boolean {
    return normalize(powerMinimums(entry)).split(/\s*[,;]\s*(?![^()]*\))/).every(requirement => {
        if (!requirement || /\bdevot[oa]\b/.test(requirement)) return true;
        if (/\b(?:lancar|conjurar) magias\b/.test(requirement)) return canCast;
        const attribute = requirement.match(/^(for|des|con|int|sab|car)\s+(\d+)\b/);
        if (attribute) return (attrs[attribute[1]] ?? 0) >= Number(attribute[2]);
        const minimum = requirement.match(/^(\d+)\s*[º°o]?\s+nivel\b/);
        if (minimum) return Number(minimum[1]) <= level;
        const skills = requirement.match(/^treinad[oa]\s+em\s+(.+)$/);
        if (skills) return skillNames.some(skill => skills[1].includes(skill.label) && trained.has(skill.key));
        return known.has(requirement);
    });
}

interface PowerOption {
    entry: CatalogEntry;
    restriction?: string;
}

export function powerOptions(catalog: CharacterCatalog, className: string, classLevel: number, characterLevel: number, known: Set<string>, attrs: Record<string, number>, trained: Set<string>, available: (entry: CatalogEntry) => boolean = () => true, access: PowerAccess = {}): PowerOption[] {
    const own = powerCandidates(catalog, className, available);
    const donor = access.almaLivre && !access.almaLivre.used && known.has(ALMA_LIVRE) ? access.almaLivre.donor : "";
    const borrowed = donor ? powerCandidates(catalog, donor, entry => entry.category === "classe" && available(entry)) : [];
    const fear = normalize(access.deity ?? "") === "o deus do medo" || known.has("dominio do medo") || known.has("medo verdadeiro");
    const fearPowers = fear && className ? catalog.list(entry => entry.type === "poder" && entry.category === "classe"
        && isFearEffect(entry.system.description?.value) && !isWynllaPower(entry)) : [];
    const candidates = new Map([...borrowed, ...own, ...fearPowers].map(entry => [entry.uuid, entry]));
    const ownIds = new Set(own.map(entry => entry.uuid));
    const borrowedIds = new Set(borrowed.map(entry => entry.uuid));
    const fearIds = new Set(fearPowers.map(entry => entry.uuid));
    const names = new Set([...catalog.entries.values()].filter(item => item.type === "poder").flatMap(item => powerNames(item.name)));
    const learnedNames = new Set([...known].flatMap(powerNames));
    return [...candidates.values()].flatMap((entry): PowerOption[] => {
        const key = normalize(entry.name);
        const description = entry.system.description?.value ?? "";
        if (known.has(key) && key !== "foco em arma" && !isAttributeIncrease(entry) && !/pode escolher este poder (outras|mais|várias) vezes|quantas vezes quiser|uma vez por patamar/i.test(description)) return [];
        const minimums = powerMinimums(entry);
        const requirements = normalize(minimums);
        const fearException = fear && isFearEffect(description);
        const qualifies = (owner: string, effectiveLevel: number) => requirements.split(/\s*[,;]\s*(?![^()]*\))/).every(requirement => {
            const alternatives = requirement.includes(" ou ");
            const attributes = [...requirement.matchAll(/\b(for|des|con|int|sab|car)\s+(\d+)\b/g)];
            const hasAttribute = ([, attr, min]: RegExpMatchArray) => (attrs[attr] ?? 0) >= Number(min);
            if (attributes.length && !(alternatives ? attributes.some(hasAttribute) : attributes.every(hasAttribute))) return false;
            const level = requirement.match(/(\d+)\s*(?:º|o|°)?\s+nivel(?:\s+de\s+([^.;]+))?/);
            const target = level?.[2]?.trim();
            const minimum = target ? ([normalize(owner), classPowerGroup(owner), normalize(entry.subtype)].includes(target) ? effectiveLevel : 0) : characterLevel;
            if (level && !(fearException && target) && Number(level[1]) > minimum) return false;
            const skillText = requirement.match(/treinad[oa]\s+em\s+(.+)/)?.[1];
            const skills = skillText ? skillNames.filter(skill => new RegExp(`\\b${skill.label}\\b`).test(skillText)) : [];
            if (skills.length && !(alternatives ? skills.some(skill => trained.has(skill.key)) : skills.every(skill => trained.has(skill.key)))) return false;
            if (names.has(requirement) && !learnedNames.has(requirement)) return false;
            if (access.shieldProficiency === false && /\bproficiencia com escudos\b/.test(requirement)) return false;
            if (!fearException && access.deity !== undefined && /\bdevoto de uma divindade\b/.test(requirement)
                && (!access.deity || /exceto vida e paz/.test(requirement) && ["lena", "marah"].includes(normalize(access.deity)))) return false;
            return access.canCast !== false || !/\b(?:lancar|conjurar) magias\b/.test(requirement);
        });
        const needsCasting = entry.category === "geral" && normalize(entry.subtype) === "magia";
        const special = needsCasting && !(access.canCast ?? classCanCastSpells(className, classLevel)) ? "Requer uma classe que permita lançar magias."
            : key === "paladino do reino" && !trained.has("nobr") ? "Requer treino em Nobreza."
            : key === "cavaleiro sagrado" && (!trained.has("reli") || !access.paladinDevotion) ? "Requer treino em Religião e devoção a uma divindade que aceite paladinos."
                : key === CAVALEIRO_BANDIDO && !ABANDONED_KNIGHT_ABILITIES.every(name => learnedNames.has(name)) ? "Requer Código de Honra e Duelo."
                    : isSchoolSpecialist(entry) && !schoolSpecialistPrerequisite(known) ? "Requer o caminho do Bruxo ou do Mago."
                        : isSchoolMaster(entry) && !access.specialistSchools?.length ? "Requer uma escola escolhida em Especialista em Escola." : undefined;
        const eligible = (ownIds.has(entry.uuid) || fearIds.has(entry.uuid)) && qualifies(className, classLevel)
            || borrowedIds.has(entry.uuid) && qualifies(donor, almaLivreLevel(characterLevel));
        return [{ entry, restriction: special ?? (eligible ? undefined : `Pré-requisitos: ${minimums}.`) }];
    }).sort((a, b) => a.entry.name.localeCompare(b.entry.name, "pt-BR"));
}

export function powerChoices(...args: Parameters<typeof powerOptions>): CatalogEntry[] {
    return powerOptions(...args).filter(option => !option.restriction).map(option => option.entry);
}

export function grantedClassPowerOptions(catalog: CharacterCatalog, grant: ClassPowerGrant, characterLevel: number, known: Set<string>,
    attrs: Record<string, number>, trained: Set<string>, access: PowerAccess = {}): PowerOption[] {
    const donors = grant.donor ? [grant.donor] : [...new Set(playerClassEntries(catalog).map(entry => classPowerGroup(entry.name)))]
        .filter(group => group !== grant.otherThan);
    const choices = donors.flatMap(donor => powerOptions(catalog, donor, grant.level, characterLevel, known, attrs, trained,
        entry => entry.category === "classe" && !isAttributeIncrease(entry) && (!grant.powerPrefix || normalize(entry.name).startsWith(grant.powerPrefix)),
        { ...access, almaLivre: undefined }));
    const options = new Map<string, PowerOption>();
    for (const option of choices) {
        if (access.canCast === false && normalize(option.entry.name).startsWith("conhecimento magico")) {
            option.restriction ??= "Requer a habilidade de lançar magias.";
        }
        if (!options.has(option.entry.uuid) || !option.restriction) options.set(option.entry.uuid, option);
    }
    return [...options.values()].sort((a, b) => a.entry.name.localeCompare(b.entry.name, "pt-BR"));
}

export function grantedClassPowerChoices(...args: Parameters<typeof grantedClassPowerOptions>): CatalogEntry[] {
    return grantedClassPowerOptions(...args).filter(option => !option.restriction).map(option => option.entry);
}

export function koboldTalents(catalog: CharacterCatalog, known: ReadonlySet<string>): CatalogEntry[] {
    const entries = catalog.list(entry => {
        if (entry.type !== "poder" || entry.category !== "racial" || normalize(entry.subtype) !== "kobolds") return false;
        const name = normalize(entry.name);
        return KOBOLD_TALENTS.has(name) && (!known.has(name) || name === "armadilha terrivel");
    });
    return [...new Map(entries.map(entry => [normalize(entry.name), entry])).values()];
}

export async function chooseAlmaLivreClass(catalog: CharacterCatalog, title: string, save: (donor: string) => void,
    selected = "", back = false, close?: string) {
    const classes = new Map<string, CatalogEntry>();
    for (const entry of playerClassEntries(catalog)) {
        const group = classPowerGroup(entry.name);
        if (!classes.has(group) || normalize(entry.name) === group) classes.set(group, entry);
    }
    const options = [...classes].map(([value, entry]) => entryCard({ value, label: entry.name, source: entry.source }, entry))
        .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
    return step({ title: title + " · Alma Livre", back, close,
        content: '<p>Escolha a classe. Em um avanço futuro, você poderá usar a escolha normal do nível para pegar um poder dela. Para os pré-requisitos dessa classe, use seu nível de personagem menos quatro, com mínimo de 1.</p>'
            + cardPicker("almaLivreClass", "Classe de Alma Livre", options, selected), setup: wireCardPickers,
        save(data) { save(value(data, "almaLivreClass")); },
        validate(data) { if (!options.some(option => option.value === value(data, "almaLivreClass"))) return "Escolha uma classe para Alma Livre."; },
    });
}

export async function chooseGrantedClassPower(title: string, label: string, options: PowerOption[], selected: string,
    save: (id: string) => void, back = false, close?: string) {
    return step({ title: title + " · " + label, back, close,
        content: cardPicker("grantedClassPower", label, options.map(({ entry, restriction }) => ({
            ...entryCard({ value: entry.uuid, label: entry.name, source: [entry.subtype, entry.source].filter(Boolean).join(" · ") }, entry),
            restriction,
        })), selected, true), setup: wireCardPickers,
        save(data) { save(value(data, "grantedClassPower")); },
        validate(data) { if (!options.some(option => !option.restriction && option.entry.uuid === value(data, "grantedClassPower"))) return "Escolha um poder elegível."; },
    });
}

export function spellFitsClass(entry: CatalogEntry, type: "arc" | "div", circle: number, path: string, lineage: string, schools?: readonly string[], blessedCircle = 1): boolean {
    const spellCircle = Number(entry.system.circulo);
    if (entry.type !== "magia" || !(spellCircle >= 1 && spellCircle <= circle)) return false;
    const school = String(entry.system.escola ?? "");
    if (schools && !schools.includes(school)) return false;
    if (path === "necromante" && school === "enc") return false;
    return [type, "uni"].includes(entry.category)
        || (path === "necromante" && entry.category === "div" && school === "nec")
        || (lineage === "linhagem abencoada basica" && entry.category === "div" && spellCircle <= blessedCircle);
}

export function spellCards(entries: CatalogEntry[]) {
    return entries.map(entry => {
        const label = spellDisplayName(entry.name);
        const card = entryCard({ value: entry.uuid, label, source: entry.source }, entry);
        const school = SCHOOLS[entry.system.escola as keyof typeof SCHOOLS];
        const name = normalize(label) === normalize(entry.name) ? entry.name : `${label} ${entry.name}`;
        return { ...card, name, description: [[entry.system.circulo + "º círculo", school].filter(Boolean).join(" · "), card.description].filter(Boolean).join("\n\n") };
    });
}

export function learnedSpells(choice: LevelChoice): string[] {
    return [...new Set([...choice.spells, ...(choice.automaticSpells ?? []), ...(choice.powerSpells ?? []), choice.bonusSpell].filter((id): id is string => Boolean(id)))];
}

export function learnedSpellTradition(choice: LevelChoice, catalog: CharacterCatalog, id: string, fallback: "arc" | "div"): "arc" | "div" {
    return (choice.bonusSpell === id || choice.castingPath === "feiticeiro") && catalog.entries.get(id)?.category === "div" ? "div" : fallback;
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
    divineCircle?: number;
    schools?: Readonly<Record<string, string[]>>;
    decisions?: Readonly<Record<string, ClassDecisions>>;
    powerAccess?: PowerAccess;
    koboldTalentTiers?: readonly number[];
    attributeIncreases?: readonly AttributeIncrease[];
    knownSpellOptions?: readonly CardOption[];
    relearnableSpells?: ReadonlySet<string>;
    spellPowerTargets?: readonly SpellPowerTarget[];
    powerOptionContext?: Omit<PowerOptionContext, "trained">;
    acquisitionContext?: Omit<AcquisitionContext, "trained" | "proficiencies">;
    requiredSpells?: readonly string[];
    necromancy?: { total: number; necromancy: number };
    preselected?: LevelChoice;
    devotion?: DevotionContext;
    lockPhysical?: boolean;
    draft?: LevelChoice;
    onSave?(choice: LevelChoice): void;
    review?(choice: LevelChoice, back: boolean): ReturnType<Step["show"]>;
    close?: string;
}): Promise<LevelChoice | null> {
    const { catalog, title, level, classCounts, attrs, devotion } = args;
    const known = new Set(args.known);
    const ownedNames = [...classCounts.keys()].map(id => catalog.entries.get(id)?.name ?? "");
    const eligibleClasses = new Map<string, Option>();
    for (const option of args.classes) {
        const name = catalog.entries.get(option.value)?.name ?? "";
        const key = normalize(name);
        if (!canAdvanceClass(name, ownedNames) || devotion && !availableDevotions(catalog, devotion, name).length) continue;
        if (!eligibleClasses.has(key) || classCounts.has(option.value)) eligibleClasses.set(key, option);
    }
    const classes = [...eligibleClasses.values()];
    const choice: LevelChoice = args.preselected ? { ...args.preselected } : args.draft ?? { classId: "", power: "", spells: [], path: "", attribute: "" };
    const close = args.close ?? "Cancelar";
    const classDoc = () => catalog.entries.get(choice.classId);
    const className = () => classDoc()?.name ?? "";
    const classKey = () => normalize(className());
    const classLevel = () => (classCounts.get(choice.classId) ?? 0) + 1;
    const devotionChoice = () => choice.devotion ?? { key: devotion?.key ?? "", granted: [...(devotion?.granted ?? [])], energy: devotion?.energy };
    const divineCircle = () => devotion ? catalog.deities.get(devotionChoice().key)?.minor?.status ?? 5 : args.divineCircle ?? 5;
    let priorGrants = [...(devotion?.granted ?? [])];
    const setDevotion = (plan: DevotionChoice) => {
        for (const id of priorGrants) known.delete(normalize(catalog.entries.get(id)?.name ?? ""));
        for (const id of plan.granted) known.add(normalize(catalog.entries.get(id)?.name ?? ""));
        priorGrants = plan.granted;
        choice.devotion = plan;
        save();
    };
    const ownedAlmaLivre = () => known.has(ALMA_LIVRE) ? args.powerAccess?.almaLivre : undefined;
    const almaLivre = (): AlmaLivre | undefined => ownedAlmaLivre()
        ?? (choice.almaLivreDonor ? { donor: choice.almaLivreDonor } : undefined);
    const recorded = new Map<string, ClassDecisions>();
    const savedDecisions = () => {
        const key = classKey();
        if (!recorded.has(key)) recorded.set(key, recordedClassDecisions(catalog, className(), args.decisions?.[key], known));
        return recorded.get(key)!;
    };
    const existingSchools = (name: string) => validSchools(args.schools?.[normalize(name)]);
    const save = () => args.onSave?.(choice);
    const acquisitionContext = () => levelAcquisitionContext(catalog, className(), classLevel(), choice, {
        ...args.acquisitionContext, intelligence: args.acquisitionContext?.intelligence ?? attrs.int ?? 0,
        trained: args.trained, proficiencies: args.powerOptionContext?.proficiencies ?? [],
        spells: args.acquisitionContext?.spells ?? [],
    });
    const pathName = () => {
        const pathId = classKey() === "vassalo" ? choice.milestones?.[9] ?? savedDecisions().milestones?.[9]
            : choice.path || savedDecisions().path;
        const selected = catalog.entries.get(pathId ?? "");
        if (classKey() === "necromante") return "necromante";
        if (selected) return normalize(selected.name.split(":").at(-1)?.trim() ?? "");
        return classKey() === "arcanista" ? [...known].find(name => name.startsWith("caminho do arcanista:"))?.split(":").at(-1)?.trim() ?? "" : "";
    };
    const lineage = () => lineageName(catalog, { ...choice, lineage: choice.lineage ?? savedDecisions().lineage });
    const allowed = () => {
        const allowance = spellAllowance(className(), classLevel(), pathName());
        if (!allowance) return;
        const circle = allowance.type === "div" ? Math.min(allowance.circle, divineCircle()) : allowance.circle;
        const picked = existingSchools(className());
        const current = validSchools(choice.schools);
        const schools = current.length >= 3 ? current : picked;
        return { ...allowance, circle, schools: allowance.fixedSchools ?? (allowance.schools ? schools : undefined) };
    };
    const spellList = (accept: (entry: CatalogEntry) => boolean, exclude: string[] = []) => {
        const blocked = new Set([...known].filter(name => !args.relearnableSpells?.has(name))
            .concat(exclude.map(id => normalize(catalog.entries.get(id)?.name ?? ""))));
        const options = new Map<string, CatalogEntry>();
        for (const entry of catalog.list(item => item.type === "magia" && accept(item))) {
            const name = normalize(entry.name);
            if (!blocked.has(name) && (!options.has(name) || choice.spells.includes(entry.uuid) || choice.bonusSpell === entry.uuid
                || choice.powerSpells?.includes(entry.uuid))) options.set(name, entry);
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
        if (casting?.bonusCircle) return {
            label: "Magia adicional de Mago", entries: spellList(entry => Number(entry.system.circulo) === casting.bonusCircle && ["arc", "uni"].includes(entry.category), choice.spells),
        };
        if (classKey() === "vassalo" && classLevel() === 20) return {
            label: "Magia de Imperador", entries: spellList(entry => spellFitsClass(entry, "div", divineCircle(), "", "")),
        };
    };
    const extraPower = () => {
        const alreadyKnown = new Set([...known, normalize(catalog.entries.get(choice.power)?.name ?? "")]);
        if (classLevel() === 1 && lineage() === "linhagem rubra basica") return {
            label: "Poder da Linhagem Rubra",
            options: powerOptions(catalog, className(), classLevel(), level, alreadyKnown, attrs, args.trained, entry => normalize(entry.subtype) === "tormenta"),
            filterRestricted: true,
        };
        const patron = catalog.deities.get(choice.patron ?? savedDecisions().patron ?? "");
        if (classKey() === "arcanista" && classLevel() === 2 && patron && lineage() === "linhagem abencoada basica") return {
            label: "Poder concedido da Linhagem Abençoada",
            options: patron.powers.flatMap((id): PowerOption[] => {
                const entry = catalog.entries.get(id);
                return entry && !alreadyKnown.has(normalize(entry.name)) ? [{ entry }] : [];
            }),
        };
    };
    const powerName = () => normalize(catalog.entries.get(choice.power)?.name ?? "");
    const optionContext = (): PowerOptionContext => ({ ...args.powerOptionContext,
        trained: new Set([...args.trained, ...classDecisionTraining(catalog, choice)]) });
    const knownSpellOptions = args.knownSpellOptions ?? [];
    const bindings = args.spellPowerTargets ?? [];
    const learnedOptions = () => spellCards(learnedSpells(choice).flatMap(id => {
        const entry = catalog.entries.get(id);
        return entry ? [entry] : [];
    }));
    const specialistStep = (picks: () => string[]): Step => ({
        show: async back => {
            if (!picks().some(id => isSchoolSpecialist(catalog.entries.get(id)))) return "skip";
            return chooseSpecialistSchool(title, school => { choice.specialistSchool = school; save(); }, choice.specialistSchool, back, close);
        },
    });
    const masterStep = (picks: () => string[]): Step => ({
        show: async back => {
            if (!picks().some(id => isSchoolMaster(catalog.entries.get(id)))) return "skip";
            return chooseMasterSchool(title, args.powerAccess?.specialistSchools ?? [],
                school => { choice.masterSchool = school; save(); }, choice.masterSchool, back, close);
        },
    });
    const magicPower = () => [choice.power, ...(choice.grantedClassPowers ?? [])]
        .some(id => normalize(catalog.entries.get(id)?.name ?? "").startsWith("conhecimento magico"));
    const powerAccess = (): PowerAccess => ({ ...args.powerAccess, ...(devotion ? devotionPowerAccess(catalog, devotionChoice().key) : {}),
        canCast: classCanCastSpells(className(), classLevel()) || args.powerAccess?.canCast === true, almaLivre: undefined });
    let almaLivrePower = "";
    const sourceLevel = () => almaLivrePower ? almaLivreLevel(level) : classLevel();
    const powerKnown = () => new Set([...known, pathName(), ...automaticLevelItems(catalog, className(), classLevel(),
        { ...choice, power: "", grantedClassPowers: [] }, known)
        .map(id => normalize(catalog.entries.get(id)?.name ?? ""))]);
    const grantOptions = (grant: ClassPowerGrant, taken: string[]) => {
        const learned = new Set([...powerKnown(), ...taken.map(id => normalize(catalog.entries.get(id)?.name ?? ""))]);
        const trained = new Set([...args.trained, ...classDecisionTraining(catalog, choice)]);
        return grantedClassPowerOptions(catalog, grant, level, learned, attrs, trained, powerAccess());
    };
    const canChooseGrant = (grant: ClassPowerGrant, taken: string[]) => grantOptions(grant, taken).some(option => !option.restriction);
    const matchesSpell = (entry: CatalogEntry, casting: NonNullable<ReturnType<typeof allowed>>) => {
        const blessedCircle = known.has("heranca superior") || powerName() === "heranca superior" || known.has("linhagem abencoada superior") ? 5
            : known.has("heranca aprimorada") || powerName() === "heranca aprimorada" || known.has("linhagem abencoada aprimorada") ? 3 : 1;
        const armadilheiro = known.has("dom de armadilheiro") || normalize(catalog.entries.get(choice.bonusPower ?? "")?.name ?? "") === "dom de armadilheiro";
        const fear = normalize(powerAccess().deity ?? "") === "o deus do medo" || known.has("dominio do medo") || known.has("medo verdadeiro");
        const inheritsDivine = casting.type === "div" && (armadilheiro && normalize(entry.name) === "conjurar armadilha"
            || fear && isFearEffect(entry.system.description?.value));
        return spellFitsClass(inheritsDivine ? { ...entry, category: "div" } : entry, casting.type, casting.circle, pathName(), lineage(), casting.schools, blessedCircle);
    };
    const necromancyError = (ids: string[], finalCount = ids.length) => {
        if (pathName() !== "necromante") return;
        const past = args.necromancy ?? { total: 0, necromancy: 0 };
        const necromancy = ids.filter(id => catalog.entries.get(id)?.system.escola === "nec").length + finalCount - ids.length;
        if (2 * (past.necromancy + necromancy) < past.total + finalCount) return "Pelo menos metade das magias aprendidas como Necromante deve ser de necromancia.";
    };

    const steps: Step[] = args.preselected ? [] : [
        { show: back => step({ title: title + " · Escolha de classe", back, close, content: cardPicker("class", "Classe", classes.map(option => classCard(catalog, option, (classCounts.get(option.value) ?? 0) + 1)), choice.classId)
            + (devotion && !devotion.key && !devotion.classes.some(name => isDivineClass(name) || normalize(name) === "usurpador")
                ? `<label class="builder-choice"><input type="checkbox" name="chooseOptionalDevotion" ${choice.chooseOptionalDevotion ? "checked" : ""}> Escolher devoção neste nível</label>` : ""),
            setup: wireCardPickers,
            save(data) {
                const id = value(data, "class");
                if (id !== choice.classId) Object.assign(choice, EMPTY_CLASS_DECISIONS(), { classId: id, power: "", spells: [], attribute: "", schools: [], lineage: undefined,
                    dragonElement: undefined, patron: undefined, affinity: undefined, secondaryAffinity: undefined, terrains: undefined, milestones: undefined, companionTricks: undefined, capturedPowers: undefined, stoneWeapon: undefined, stoneWeaponName: undefined, bonusPower: undefined, bonusSpell: undefined,
                    automaticSpells: undefined, powerSpells: undefined, castingPath: undefined, additionalAbilities: undefined, bonusAttributes: undefined,
                    grantedClassPowers: undefined, grantedDeityPower: undefined, almaLivreDonor: undefined, almaLivre: undefined, koboldTalentTier: undefined,
                    specialistSchool: undefined, masterSchool: undefined, spellPowerTarget: undefined, powerOption: undefined, acquisitions: undefined, devotion: undefined });
                choice.chooseOptionalDevotion = data.has("chooseOptionalDevotion");
                save();
            },
            validate() { if (!classes.some(option => option.value === choice.classId)) return "Escolha a classe."; },
        }) },
        { show: async back => {
            if (!devotion) return "skip";
            const options = availableDevotions(catalog, devotion, className());
            if (options.length === 1 && options[0] === devotion.key || options.includes("") && !choice.chooseOptionalDevotion) {
                setDevotion({ key: devotion.key, granted: devotion.granted, energy: devotion.energy ?? devotionChoice().energy });
                return "skip";
            }
            return chooseDevotion(catalog, options, title, devotionChoice().key, key => {
                if (key !== devotionChoice().key) setDevotion({ key, granted: key === devotion.key ? devotion.granted : [] });
            }, back, close);
        } },
        { show: async back => {
            if (!devotion) return "skip";
            const { key, granted } = devotionChoice();
            const kept = key === devotion.key ? devotion.granted : [];
            return chooseDevotionPowers(catalog, key, [...devotion.classes, className()], kept, granted, title,
                powers => setDevotion({ ...devotionChoice(), key, granted: powers }), back, close);
        } },
        { show: async back => {
            if (!devotion || devotion.key === devotionChoice().key && devotion.energy) return "skip";
            return chooseDevotionEnergy(catalog, devotionChoice().key, [...devotion.classes, className()], title, devotionChoice().energy,
                energy => setDevotion({ ...devotionChoice(), energy }), back, close);
        } },
        ...classDecisionSteps({ catalog, className, level: classLevel, choices: () => choice, title, close, existingSchools, recorded: savedDecisions, onSave: save,
            qualifiesCaptured: entry => capturedPrerequisite(entry, level, attrs, args.trained, known, args.powerAccess?.canCast === true) }),
        { show: back => {
            const hp = Math.max(1, Number(classDoc()?.system.pvPorNivel ?? 0) + (attrs.con ?? 0));
            const mana = Number(classDoc()?.system.pmPorNivel ?? 0);
            const abilities = automaticLevelItems(catalog, className(), classLevel(), choice, known).flatMap(id => {
                const ability = catalog.entries.get(id);
                if (!ability) return [];
                const description = descriptionText(ability.system.description?.value);
                return [`<li${description ? ` tabindex="0" data-tooltip-class="t20-builder-ability-tooltip" data-tooltip-text="${escapeHtml(description)}" aria-label="${escapeHtml(`${ability.name}. ${description}`)}"` : ""}>${escapeHtml(ability.name)}</li>`];
            });
            return step({ title: title + " · Ganhos do nível", back, close,
                content: '<p><strong>' + escapeHtml(className()) + ' ' + classLevel() + '</strong></p><p>+' + hp + ' PV · +' + mana + ' PM</p>'
                    + (abilities.length ? `<ul class="builder-level-abilities">${abilities.join("")}</ul>` : "") });
        } },
    ];
    steps.push(
        { show: async back => {
            if (!known.has(ALMA_LIVRE) || ownedAlmaLivre() || levelPowerGroups(className(), classLevel(), pathName())) return "skip";
            return chooseAlmaLivreClass(catalog, title, donor => { choice.almaLivreDonor = donor; save(); }, choice.almaLivreDonor, back, close);
        } },
        { show: back => {
            const casting = allowed();
            const automatic = classKey() === "mistico" && classLevel() === 1 ? spellList(entry => normalize(entry.name) === "criar elementos").slice(0, 1) : [];
            choice.automaticSpells = automatic.map(entry => entry.uuid);
            const count = casting?.count ?? 0;
            const spells = casting && count ? spellList(entry => matchesSpell(entry, casting), choice.automaticSpells) : [];
            const spellOptions = spellCards(spells);
            const required = (args.requiredSpells ?? []).filter(id => !choice.automaticSpells?.includes(id));
            const groups = levelPowerGroups(className(), classLevel(), pathName());
            const learned = powerKnown();
            const trained = new Set([...args.trained, ...classDecisionTraining(catalog, choice)]);
            const eligibleIncreases = availableAttributeIncreases(catalog, args.attributeIncreases ?? [], level, args.lockPhysical);
            const prerequisite = (entry: CatalogEntry): string | undefined => {
                if (isAttributeIncrease(entry) && !eligibleIncreases.length) return "Nenhum atributo disponível para aumentar neste patamar.";
                const option = powerOptionKind(entry.name);
                if (option && !powerOptionTargets(option, optionContext()).length) return "Nenhuma escolha válida para este poder.";
                if (acquisitionKind(entry.name, entry.subtype) === "weapon" && !acquisitionOptions("weapon", catalog, acquisitionContext()).options.length) return "Nenhuma arma com proficiência disponível para Foco.";
                const kind = spellPowerKind(entry);
                if (kind && !eligibleSpellPowerTargets(kind, [...knownSpellOptions, ...learnedOptions(), ...spellOptions], bindings).length) {
                    return kind === "focus" ? "Requer uma magia que ainda possa receber Foco." : "Requer Foco em uma magia conhecida.";
                }
                const name = normalize(entry.name);
                if (name.startsWith("conhecimento magico") && !casting) return "Requer que a classe deste nível conceda a habilidade de lançar magias.";
                if (name !== "heranca aprimorada" && name !== "heranca superior") return;
                if (pathName() !== "feiticeiro" || !lineageUpgrade(catalog, lineage(), name)) return "Requer uma linhagem de Feiticeiro compatível.";
                if (name === "heranca aprimorada" && classLevel() < 6) return "Requer 6º nível de Arcanista.";
                if (name === "heranca superior" && (classLevel() < 11
                    || !known.has("heranca aprimorada") && !known.has(lineage().replace(/ basica$/, " aprimorada")))) {
                    return "Requer Herança Aprimorada e 11º nível de Arcanista.";
                }
            };
            const belongsInPicker = (entry: CatalogEntry) => !(classKey() === "vassalo" && classLevel() === 9 && /^autoridade feudal(?: |$)/.test(normalize(entry.name)));
            if (known.has(lineage().replace(/ basica$/, " aprimorada"))) learned.add("heranca aprimorada");
            const candidates = groups ? groups.flatMap(group => powerOptions(catalog, group === "geral" ? className() : group, classLevel(), level, learned, attrs, trained,
                entry => belongsInPicker(entry) && (group === "geral" ? entry.category === "geral" : entry.category === "classe" && (normalize(entry.subtype) === group || isAttributeIncrease(entry))),
                powerAccess()))
                : powerOptions(catalog, className(), classLevel(), level, learned, attrs, trained, belongsInPicker, powerAccess());
            const normal = [...new Map(candidates.map(option => [option.entry.uuid, option])).values()];
            const standard = new Set(normal.filter(option => !option.restriction).map(option => option.entry.uuid));
            const normalIds = new Set(normal.map(option => option.entry.uuid));
            const access = { ...powerAccess(), almaLivre: known.has(ALMA_LIVRE) ? almaLivre() : undefined };
            const tier = tierAboveIniciante(level);
            const talents = !groups && args.koboldTalentTiers && !args.koboldTalentTiers.includes(tier)
                ? koboldTalents(catalog, learned).map(entry => {
                    const required = powerMinimums(entry);
                    return { entry, restriction: required && !learned.has(normalize(required)) ? `Pré-requisito: ${required}.` : undefined };
                }) : [];
            const talentIds = new Set(talents.map(option => option.entry.uuid));
            const available = groups || !access.almaLivre ? normal : powerOptions(catalog, className(), classLevel(), level, learned, attrs, trained, belongsInPicker, access);
            const options = [...available, ...talents].map(({ entry, restriction }) => {
                restriction = prerequisite(entry) ?? restriction;
                if (!restriction) {
                    const grant = classPowerGrant(entry.name, className(), standard.has(entry.uuid) ? classLevel() : almaLivreLevel(level), level);
                    if (grant && !canChooseGrant(grant, [entry.uuid])) restriction = "Nenhum poder elegível para a escolha concedida.";
                }
                return { entry, restriction };
            });
            const powers = options.filter(option => !option.restriction).map(option => option.entry);
            const needsPower = !groups || groups.length > 0;
            const attributeOptions = ATTRIBUTE_KEYS.filter(key => !args.lockPhysical || !["for", "des", "con"].includes(key)).map(key => ({ value: key, label: ATTRIBUTES[key] }));
            const raise = powers.find(isAttributeIncrease);
            const raiseOptions = attributeOptions.filter(option => eligibleIncreases.some(key => key === option.value));
            const emperor = classKey() === "vassalo" && classLevel() === 20;
            const donor = access.almaLivre && !access.almaLivre.used && !groups ? access.almaLivre.donor : "";
            const donorName = donor && (playerClassEntries(catalog).find(entry => normalize(entry.name) === donor)?.name ?? donor);
            const pending = donorName ? `<p><strong>Alma Livre · ${escapeHtml(donorName)}</strong> · Escolha um poder marcado ou guarde o direito para outro nível.</p>` : "";
            const content = pending + (needsPower ? cardPicker("power", "Poder do nível", options.map(({ entry, restriction }) => ({
                ...entryCard({ value: entry.uuid, label: entry.name, source: talentIds.has(entry.uuid) ? "Talentos do Bando"
                    : standard.has(entry.uuid) || restriction && normalIds.has(entry.uuid) ? entry.source : `Alma Livre · ${entry.subtype}` }, entry),
                restriction,
            })), choice.power, true) : "")
                + (raise ? '<div data-raise' + (choice.power === raise.uuid ? "" : " hidden") + '>' + select("attribute", "Atributo a aumentar", raiseOptions, choice.attribute) + '</div>' : "")
                + (required.length ? '<p>Inclua as magias escolhidas para Foco em Magia entre as magias aprendidas.</p>' : "")
                + (count ? cardPicker("spell", "Magias", spellOptions, { selected: [...required, ...choice.spells], limit: count }) : "")
                + (emperor ? checklist("Atributos de Imperador", "emperorAttribute", attributeOptions, choice.bonusAttributes ?? [], 2) : "")
                + (automatic.length ? '<p>Magia automática · ' + escapeHtml(automatic[0].name) + '</p>' : "");
            return step({ title: title + " · Escolhas do nível", close, back,
                confirm: extraSpell() || extraPower()?.options.some(option => !option.restriction) || powers.some(power =>
                    normalize(power.name).startsWith("conhecimento magico") || normalize(power.name) === ALMA_LIVRE
                    || args.review || isSchoolSpecialist(power) || isSchoolMaster(power) || spellPowerKind(power) || powerOptionKind(power.name) || acquisitionKind(power.name, power.subtype)
                    || classPowerGrant(power.name, className(), classLevel(), level)) ? "Próximo" : "Concluir escolhas",
                content: content || "<p>As habilidades automáticas serão incluídas na ficha.</p>",
                setup(root) {
                    const reveal = root.querySelector<HTMLElement>("[data-raise]");
                    if (reveal) root.addEventListener("change", event => {
                        const input = event.target;
                        if (input instanceof HTMLInputElement && input.name === "power") reveal.hidden = input.value !== raise?.uuid;
                    });
                    return wireCardPickers(root);
                },
                save(data) {
                    const power = value(data, "power");
                    if (choice.power !== power) {
                        delete choice.powerSpells;
                        delete choice.grantedClassPowers;
                        delete choice.specialistSchool;
                        delete choice.masterSchool;
                        delete choice.spellPowerTarget;
                        delete choice.powerOption;
                        if (!known.has(ALMA_LIVRE)) delete choice.almaLivreDonor;
                    }
                    choice.power = power;
                    choice.koboldTalentTier = talentIds.has(power) ? tier : undefined;
                    almaLivrePower = !standard.has(power) && !talentIds.has(power) && powers.some(entry => entry.uuid === power) ? power : "";
                    choice.attribute = value(data, "attribute");
                    choice.spells = values(data, "spell");
                    choice.bonusAttributes = values(data, "emperorAttribute");
                    save();
                },
                validate() {
                    if (needsPower && !powers.some(power => power.uuid === choice.power)) return "Escolha um poder elegível para este nível.";
                    if (raise && choice.power === raise.uuid && !raiseOptions.some(option => option.value === choice.attribute)) return "Escolha o atributo para Aumento de Atributo.";
                    if (emperor && (new Set(choice.bonusAttributes).size !== 2 || choice.bonusAttributes?.some(key => !attributeOptions.some(option => option.value === key)))) return "Escolha dois atributos diferentes.";
                    if (count && (new Set(choice.spells).size !== count || choice.spells.some(id => !spells.some(spell => spell.uuid === id)))) {
                        return count === 1 ? "Escolha uma magia elegível." : `Escolha ${count} magias elegíveis.`;
                    }
                    if (required.some(id => !choice.spells.includes(id))) return "Inclua as magias escolhidas para Foco em Magia.";
                    const kind = spellPowerKind(catalog.entries.get(choice.power));
                    if (kind && !eligibleSpellPowerTargets(kind, [...knownSpellOptions, ...learnedOptions()], bindings).length) {
                        return kind === "focus" ? "Escolha uma magia que possa receber Foco." : "Especialização exige Foco em uma magia conhecida.";
                    }
                    return necromancyError(choice.spells, choice.spells.length + (magicPower() ? 2 : 0));
                },
            });
        } },
        { show: back => choosePowerOption(title, catalog.entries.get(choice.power)?.name ?? "", optionContext(),
            choice.powerOption, target => { choice.powerOption = target; save(); }, back, close) },
        specialistStep(() => [choice.power]),
        masterStep(() => [choice.power]),
        { show: async back => {
            const kind = spellPowerKind(catalog.entries.get(choice.power));
            if (!kind) return "skip";
            const options = eligibleSpellPowerTargets(kind, [...knownSpellOptions, ...learnedOptions()], bindings);
            return chooseSpellPowerTarget(kind, options, title, spell => { choice.spellPowerTarget = spell; save(); }, choice.spellPowerTarget, back, close);
        } },
        { show: async back => {
            if (powerName() !== ALMA_LIVRE) return "skip";
            return chooseAlmaLivreClass(catalog, title, donor => { choice.almaLivreDonor = donor; save(); }, choice.almaLivreDonor, back, close);
        } },
        ...[0, 1].map(index => ({ show: async (back: boolean) => {
            const previous = (choice.grantedClassPowers ?? []).slice(0, index);
            const parent = catalog.entries.get(index === 0 ? choice.power : previous[index - 1]);
            const grant = parent && classPowerGrant(parent.name, parent.category === "racial" ? className() : parent.subtype, sourceLevel(), level);
            if (!parent || !grant) return "skip" as const;
            const taken = [choice.power, ...previous];
            const options = grantOptions(grant, taken).map(option => {
                if (option.restriction) return option;
                const { entry } = option;
                const next = classPowerGrant(entry.name, entry.subtype, grant.level, level);
                return next && !canChooseGrant(next, [...taken, entry.uuid])
                    ? { entry, restriction: "Nenhum poder elegível para a escolha concedida." } : option;
            });
            return chooseGrantedClassPower(title, parent.name, options, choice.grantedClassPowers?.[index] ?? "", id => {
                if (choice.grantedClassPowers?.[index] !== id) {
                    delete choice.powerSpells;
                    delete choice.specialistSchool;
                    delete choice.masterSchool;
                }
                choice.grantedClassPowers = [...previous, id];
                save();
            }, back, close);
        } })),
        specialistStep(() => choice.grantedClassPowers ?? []),
        masterStep(() => choice.grantedClassPowers ?? []),
        { show: async back => {
            const bonus = extraSpell();
            if (!bonus) { delete choice.bonusSpell; return "skip"; }
            return step({ title: title + " · " + bonus.label, back, close, confirm: args.review || extraPower()?.options.some(option => !option.restriction) || magicPower() ? "Próximo" : "Concluir escolhas",
                content: cardPicker("bonusSpell", bonus.label, spellCards(bonus.entries), choice.bonusSpell ?? ""), setup: wireCardPickers,
                save(data) { choice.bonusSpell = value(data, "bonusSpell"); save(); },
                validate() { if (!bonus.entries.some(entry => entry.uuid === choice.bonusSpell)) return "Escolha uma magia elegível."; },
            });
        } },
        { show: async back => {
            const bonus = extraPower();
            if (!bonus) { delete choice.bonusPower; return "skip"; }
            const eligible = bonus.options.filter(option => !option.restriction);
            if (!eligible.length) { delete choice.bonusPower; return "skip"; }
            return step({ title: title + " · " + bonus.label, back, close,
                confirm: args.review || magicPower() || eligible.some(({ entry }) => classPowerGrant(entry.name, className(), classLevel(), level)) ? "Próximo" : "Concluir escolhas",
                content: cardPicker("bonusPower", bonus.label, bonus.options.map(({ entry, restriction }) => ({
                    ...entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry),
                    restriction,
                })), choice.bonusPower ?? "", bonus.filterRestricted),
                setup: wireCardPickers,
                save(data) {
                    const selected = value(data, "bonusPower");
                    if (choice.bonusPower !== selected) delete choice.grantedDeityPower;
                    choice.bonusPower = selected;
                    save();
                },
                validate() { if (!eligible.some(({ entry }) => entry.uuid === choice.bonusPower)) return "Escolha um poder elegível."; },
            });
        } },
        { show: async back => {
            const power = catalog.entries.get(choice.bonusPower ?? "");
            const grant = power && classPowerGrant(power.name, className(), classLevel(), level);
            if (!power || !grant) { delete choice.grantedDeityPower; return "skip"; }
            const options = grantOptions(grant, [choice.power, ...(choice.grantedClassPowers ?? [])]);
            if (!options.some(option => !option.restriction)) { delete choice.grantedDeityPower; return "skip"; }
            return chooseGrantedClassPower(title, power.name, options, choice.grantedDeityPower ?? "", id => {
                choice.grantedDeityPower = id;
                save();
            }, back, close);
        } },
        { show: async back => {
            const casting = allowed();
            if (!magicPower() || !casting) { delete choice.powerSpells; return "skip"; }
            const exclude = [...choice.spells, ...(choice.automaticSpells ?? []), ...(choice.bonusSpell ? [choice.bonusSpell] : [])];
            const spells = spellList(entry => matchesSpell(entry, casting), exclude);
            return step({ title: title + " · Conhecimento Mágico", back, close, confirm: args.review ? "Próximo" : "Concluir escolhas",
                content: cardPicker("powerSpell", "Magias de Conhecimento Mágico", spellCards(spells), { selected: choice.powerSpells ?? [], limit: 2 }), setup: wireCardPickers,
                save(data) { choice.powerSpells = values(data, "powerSpell"); save(); },
                validate() {
                    if (new Set(choice.powerSpells).size !== 2 || choice.powerSpells?.some(id => !spells.some(spell => spell.uuid === id))) return "Escolha duas magias elegíveis.";
                    return necromancyError([...choice.spells, ...(choice.powerSpells ?? [])]);
                },
            });
        } },
        ...acquisitionSteps(catalog, title, () => {
            const earned = levelGrantedItems(catalog, className(), classLevel(), choice, args.preselected ? known : args.known);
            const devotion = devotionChoice().granted.filter(id => !args.devotion?.granted.includes(id));
            return args.preselected ? earned.filter(id => id === choice.bonusPower || id === choice.grantedDeityPower)
                : [...earned, ...devotion];
        }, acquisitionContext, () => choice.acquisitions ??= {}, save, close),
    );
    const finalize = () => {
        if (devotion && !validateDevotion(catalog, devotion, devotionChoice(), className())) throw new Error("Revise a devoção e os poderes concedidos deste nível.");
        const access = almaLivre();
        choice.almaLivre = access && almaLivrePower ? { ...access, used: almaLivrePower } : access;
        choice.castingPath = pathName();
        const heritage = lineageUpgrade(catalog, lineage(), powerName());
        const school = catalog.entries.get(choice.milestones?.[2] ?? savedDecisions().milestones?.[2] ?? "");
        const technique = classKey() === "duelista" && classLevel() === 10 && school
            ? catalog.list(entry => normalize(entry.subtype) === "duelista" && normalize(entry.name).startsWith("tecnica avancada: escola")
                && normalize(entry.name).endsWith(normalize(school.name.split(":").at(-1)?.trim() ?? "")))[0] : undefined;
        choice.additionalAbilities = [heritage?.uuid, technique?.uuid].filter((id): id is string => Boolean(id));
        return choice;
    };
    if (args.review) {
        const review = args.review;
        steps.push({ show: back => review(finalize(), back) });
    }
    if (!await walk(steps)) return null;
    finalize();
    return choice;
}

export function checklist(label: string, name: string, options: Option[], selected: string[], count: number): string {
    if (count < 1) return "";
    return checkboxes(name, label, options, selected, count);
}
