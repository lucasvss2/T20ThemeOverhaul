import { MODULE_ID } from "@/constants";
import { bindSchoolMaster, bindSchoolSpecialist, chooseMasterSchool, chooseSpecialistSchool, isSchoolMaster, isSchoolSpecialist, type School } from "@/especialista-em-escola";
import { isDesertor } from "@/atlas/desertor";
import { chooseWynllaSpell } from "@/atlas/wynlla";
import { canCastArcaneClass, isWynllaPower, isWynllaSpellChoice, WYNLLA_ORIGINS, WYNLLA_SPELL_FLAG } from "@/atlas/wynlla-rules";
import { T20_SKILLS } from "@/hidden-test/skills";
import { warn } from "@/utils/logging";
import { CharacterCatalog, CUSTOM_ORIGIN, type CatalogEntry, type ItemSource } from "./catalog";
import { ageBand, ageSummary, ATTRIBUTE_KEYS, ATTRIBUTES, classCanCastSpells, classFamily, classPowerGroup, MAX_LEVEL, normalize, spellAllowance, spellcastingAttribute, startingClassSkills, zeroAttributes, type Attribute } from "./rules";
import { abilityProficiencies, classProficiencies } from "./class-proficiencies";
import { checklist, classAbilities, classCard, chooseAlmaLivreClass, chooseGrantedClassPower, chooseLevel, entryOptions, grantedClassPowerOptions, learnedSpells, learnedSpellTradition, levelAcquisitionContext, levelGrantedItems, playerClassEntries, powerCandidates, powerChoices, spellCards, spellFitsClass, value, values, type LevelChoice } from "./choices";
import { ABANDONED_KNIGHT_ABILITIES, ALMA_LIVRE, ALMA_LIVRE_FLAG, CAVALEIRO_BANDIDO, classPowerGrant, KOBOLD_TALENTS_FLAG, type AlmaLivre } from "./class-power-access";
import { attributeIncreaseItem, availableAttributeIncreases, isAttributeIncrease, type AttributeIncrease } from "./attribute-increase";
import { cardPicker, descriptionText, entryCard, wireCardPickers, type CardOption } from "./cards";
import { BESTIARY_RACE_STATS, raceGrants, raceAttributeSummary, racialAllocationValid, racialAttributeRule } from "./race-options";
import { configureRaceItem, configureRacialItem, duendeMovement, duendeSize, extraRaceAttribute, finishDuendeRoll, racialSpells, raceSteps, selectedRaceGrants, type RaceSelection } from "./race-steps";
import { chooseAttributes, initialAttributeSelection, type AttributeMethod } from "./attribute-step";
import { ancestryBenefitName, ancestryBenefitPower, ancestryBenefitSkill, ancestryBenefitStep, ancestryDonorPowerStep,
    ancestryDonorStep, describeAncestryBenefit, inheritedSize, type AncestryBenefit } from "./ancestry-benefit";
import { finishCreationWithRoll } from "./attribute-rolls";
import { escapeHtml, numberField, select, step, walk, type Option, type Step } from "./dialog";
import { CHARACTER_SCHOOLS_FLAG, MAGIMARCIAL_SCHOOLS_FLAG } from "./spell-schools";
import { availableDevotions, chooseDevotion, chooseDevotionEnergy, chooseDevotionPowers, DEVOTION_ENERGY, DEVOTION_GRANT, devotionItemSource, devotionLabel, devotionPowerAccess, devotionRecord, validateDevotion, type DevotionEnergy } from "./devotion";
import { nimbDevotionEffect } from "@/divindades";
import { applyAspirante, ASPIRANTE_ATTRIBUTE_FLAG, buildAspiranteAE, isAspiranteHeroiPoder } from "@/aspirante-heroi";
import { COMPLICATION_POWER_FLAG, qualifiesForClassComplicationPower } from "./complications";
import { emptyEquipment, equipmentAccount, equipmentForClass, equipmentLineUpgrades, isStartingEquipment, itemPrice, selectedKit, startingCoins, startingFunds, tibar, type EquipmentDraft } from "./equipment-market";
import { marketStep, startingEquipmentStep } from "./equipment-step";
import { applyEquipmentUpgrades, equipmentUpgradeLabels } from "./equipment-upgrades";
import { classEquipmentLines, classEquipmentStep, configureStartingGift } from "./class-equipment";
import { finishStartingMoneyRoll } from "./equipment-roll";
import { CLASS_DECISIONS_FLAG, classDecisionItems, classDecisionSteps, classDecisionTraining, decisionData, EMPTY_CLASS_DECISIONS, lineageName, type ClassDecisions } from "./class-decisions";
import { bindSpellPower, chooseSpellPowerTarget, eligibleSpellPowerTargets, spellPowerKind, type SpellPowerTarget } from "@/spell-powers";
import { LINHAGEM_DRACONICA_ELEMENT_FLAG, readLinhagemElement, syncLinhagem } from "@/linhagem-draconica";
import { applyDuploAbility, duploAbilities, duploSpells, isDuploFeerico, type DuploAbility } from "./duplo-feerico";
import { benefitRestriction, type BenefitContext } from "./benefit-restrictions";
import { fixedOriginSkills, originTrades, specifiedOriginTrade, standardOrigins, tradeSkill } from "./origin-rules";
import { fixedOriginGrants, specialOriginStep, specialOriginSummary, type SpecialOriginChoice } from "./special-origin-choices";
import { addGolemCreationOptions, appendGolemSpell, configureGolemGrant, golemGrants, golemMashinStep, golemReview, golemSteps, golemWonderStep, storeGolemSelection } from "./golem-builder";
import { AWAKENED_GOLEM_SOURCE, awakenGolemKind, GOLEM_PURPOSE, golemAttribute, golemMovement, golemSize, type GolemSelection } from "./golem-rules";
import { reviewAttributes, reviewGroups, reviewPower, reviewSchools, reviewStats } from "./review";
import { requestAmnesiacAssignment, validAmnesiacSelection } from "./amnesiac";
import { draconicHeritageEffect, isEscamasElementais, isHerancaDraconica, syncDraconico } from "@/heranca-draconica";
import { bindPowerOption, choosePowerOption, powerOptionKind, powerOptionTargets, type PowerOptionContext } from "./power-option";
import { acquisitionKind, acquisitionSteps, catalogSpell, configureAcquisition, type AcquisitionContext, type AcquisitionSelections } from "./acquisition-choices";
import { appendMinorSpells } from "@/divindades/minor-grants";

export const CREATION_SETTING = "characterCreation";
export interface CreationSettings { maxBase: number; variedAges: boolean; complications: boolean; freeDevotion: boolean; attributeMethod: AttributeMethod; startingMoneyMultiplier: number }
export const CREATION_DEFAULTS: CreationSettings = { maxBase: 1, variedAges: false, complications: false, freeDevotion: false, attributeMethod: "points", startingMoneyMultiplier: 1 };
const skills: Option[] = [...T20_SKILLS, { key: "ofic", label: "Ofício" }].map(skill => ({ value: skill.key, label: skill.label }));
const attributes = ATTRIBUTE_KEYS.map(key => ({ value: key, label: ATTRIBUTES[key] }));
const HERANCA_EXTRA = "builder:heranca-extra";
const skillLabel = (key: string): string => [...skills, ...originTrades].find(skill => skill.value === key)?.label
    ?? (key.startsWith("trade:") ? `Ofício (${key.slice(6)})` : key);

export interface CharacterActor extends FoundryActor {
    nivel: number;
    reset(): void;
    updateSource(data: Record<string, unknown>): unknown;
    toObject(): { items: ItemSource[]; effects: Record<string, unknown>[]; system: Record<string, unknown> } & Record<string, unknown>;
    sheet?: { render(force?: boolean): unknown; element?: HTMLElement | JQuery };
    testUserPermission(user: unknown, level: string): boolean;
    delete(): Promise<unknown>;
    getLevelExp?(level: number): number;
    updateEmbeddedDocuments(type: string, data: Record<string, unknown>[]): Promise<unknown[]>;
}

function actorClass() {
    return (globalThis as unknown as { Actor: { implementation: {
        new(data: Record<string, unknown>, context?: { temporary: boolean }): CharacterActor;
        canUserCreate(user: unknown): boolean;
        create(data: Record<string, unknown>): Promise<CharacterActor | undefined>;
    } } }).Actor.implementation;
}

export function canCreateCharacter(): boolean {
    return Boolean(game.user && actorClass().canUserCreate(game.user));
}

export function creationSettings(): CreationSettings {
    const stored = game.settings.get(MODULE_ID, CREATION_SETTING) as Partial<CreationSettings> | undefined;
    const multiplier = stored?.startingMoneyMultiplier ?? CREATION_DEFAULTS.startingMoneyMultiplier;
    return { ...CREATION_DEFAULTS, ...stored, freeDevotion: stored?.freeDevotion === true, attributeMethod: stored?.attributeMethod === "rolls" ? "rolls" : "points",
        startingMoneyMultiplier: multiplier >= 0 && Number.isSafeInteger(startingFunds(MAX_LEVEL, 0, multiplier)) ? multiplier : CREATION_DEFAULTS.startingMoneyMultiplier };
}

export async function embedCharacterItems(actor: CharacterActor, items: ItemSource[], options: {
    t20BuilderLinhagem?: boolean; t20BuilderDeity?: boolean; t20BuilderHeritage?: boolean;
} = {}): Promise<void> {
    if (!items.length) return;
    const legacy = (CONFIG as unknown as { ActiveEffect?: { legacyTransferral?: boolean } }).ActiveEffect?.legacyTransferral;
    const transferred = new Set<string>();
    if (legacy) for (const item of items) {
        for (const effect of item.effects ?? []) {
            if (effect.transfer !== true) continue;
            effect._id ??= randomID();
            transferred.add(String(effect._id));
        }
    }
    await actor.createEmbeddedDocuments("Item", items.map(item => ({ ...item })), { keepId: true, keepEmbeddedIds: true, t20CharacterBuilder: true, ...options });
    const ready = () => [...transferred].every(id => actor.effects?.contents.some(effect => effect.id === id));
    if (ready()) return;
    // The v13 legacy transfer writes Actor effects just after embedded Item creation.
    await new Promise<void>(resolve => {
        const finish = () => { Hooks.off("createActiveEffect", hook); clearTimeout(timeout); resolve(); };
        const hook = Hooks.on("createActiveEffect", () => { if (ready()) finish(); });
        const timeout = setTimeout(finish, 2500);
        if (ready()) finish();
    });
}

const STARTING_SPELL_POWER_SLOTS = ["ambition", "ancestry", "versatile", "originFocus", "adult", "complication", "originSpecialization"] as const;
type StartingSpellPowerSlot = typeof STARTING_SPELL_POWER_SLOTS[number];
interface SpellPowerPick extends SpellPowerTarget { powerId: string; slot?: StartingSpellPowerSlot | "cosmopolitan" }

interface Draft {
    race: string;
    initial: string;
    initialDecisions: ClassDecisions;
    origin: string;
    deity: string;
    devotionEnergy?: DevotionEnergy;
    base: number;
    name: string;
    age: string;
    traits: Record<Attribute, number>;
    attributeSelection: ReturnType<typeof initialAttributeSelection>;
    attributeIncreases: AttributeIncrease[];
    racial: string[];
    raceSelection: RaceSelection;
    golem: GolemSelection;
    ancestry: AncestryBenefit;
    ambition: string;
    alternatives: string[];
    classSkills: string[];
    extraSkills: string[];
    versatile: string[];
    versatilePower: string;
    almaLivreDonor: string;
    specialistSchool?: School;
    masterSchool?: School;
    startingSpellTargets: Partial<Record<StartingSpellPowerSlot, string>>;
    spellPowers: SpellPowerPick[];
    startingPowerOptions: Record<string, string>;
    boundPowerOptions: { id: string; target: string }[];
    startingAcquisitions: AcquisitionSelections;
    acquisitions: { id: string; targets: string[] | undefined; context: AcquisitionContext; devotion?: boolean }[];
    originBenefits: string[];
    amnesiacAssignment?: "assigned" | "player";
    originPowers: string[];
    originTrained: string[];
    trade?: string;
    specialOrigin?: SpecialOriginChoice;
    duploAbility?: DuploAbility;
    duploSpell?: string;
    cosmopolitanPower: string;
    cosmopolitanIncrease?: AttributeIncrease;
    aspiranteAttribute: string;
    nativeWynlla: boolean;
    adultChoice: boolean;
    ageComplications: string[];
    adultPower: string;
    complication: string;
    complicationPower: string;
    granted: string[];
    equipment: EquipmentDraft;
    image: string;
    token: string;
}

const initialDraft = (method: AttributeMethod): Draft => ({
    race: "", initial: "", initialDecisions: EMPTY_CLASS_DECISIONS(), origin: "", deity: "", base: 1, name: "", age: "", traits: zeroAttributes(), attributeSelection: initialAttributeSelection(method), attributeIncreases: [], racial: [], raceSelection: {}, golem: {}, ancestry: {}, ambition: "",
    alternatives: [], classSkills: [], extraSkills: [], versatile: [], versatilePower: "", almaLivreDonor: "", originBenefits: [], originPowers: [], originTrained: [], cosmopolitanPower: "", aspiranteAttribute: "", nativeWynlla: false, adultChoice: false, ageComplications: [], adultPower: "",
    startingSpellTargets: {}, spellPowers: [], startingPowerOptions: {}, boundPowerOptions: [], startingAcquisitions: {}, acquisitions: [],
    complication: "", complicationPower: "", granted: [], equipment: emptyEquipment(), image: "", token: "",
});

function startingSpellPowerIds(catalog: CharacterCatalog, draft: Draft): Record<StartingSpellPowerSlot, string> {
    return {
        ambition: draft.ambition,
        ancestry: ancestryBenefitPower(draft.ancestry) ?? "",
        versatile: draft.versatilePower,
        originFocus: draft.originPowers.find(id => spellPowerKind(catalog.entries.get(id)) === "focus") ?? "",
        adult: draft.adultPower,
        complication: draft.complicationPower,
        originSpecialization: draft.originPowers.find(id => spellPowerKind(catalog.entries.get(id)) === "specialization") ?? "",
    };
}

function startingSpellPowers(catalog: CharacterCatalog, draft: Draft, slots: readonly StartingSpellPowerSlot[]): SpellPowerPick[] {
    const ids = startingSpellPowerIds(catalog, draft);
    return slots.flatMap(slot => {
        const powerId = ids[slot];
        const kind = spellPowerKind(catalog.entries.get(powerId));
        const spellId = draft.startingSpellTargets[slot];
        return kind && spellId ? [{ kind, powerId, spellId, slot }] : [];
    });
}

const matching = (options: Option[], allowed: string[]) => options.filter(option => allowed.includes(option.value));
const excluding = (options: Option[], excluded: Iterable<string>) => {
    const used = new Set(excluded);
    return options.filter(option => !used.has(option.value));
};
const unique = (entries: string[]) => new Set(entries).size === entries.length;
const isCosmopolitan = (entry: CatalogEntry | undefined) => entry?.category === "origem" && normalize(entry.name) === "cosmopolita";
function initialClassSkills(entry: CatalogEntry) {
    return startingClassSkills(entry.name, entry.system.pericias?.inatas ?? "", Number(entry.system.pericias?.numero ?? 0));
}

function racialBonus(race: CatalogEntry, draft: Draft, key: Attribute): number {
    if (awakenGolemKind(race)) return golemAttribute(draft.golem, key);
    return (Number(race.system.atributos?.[key]) || 0) + draft.racial.filter(value => value === key).length
        + extraRaceAttribute(race, draft.raceSelection, key);
}

function creationRaceGrants(catalog: CharacterCatalog, race: CatalogEntry, draft: Draft): string[] {
    const ancestry = ancestryBenefitPower(draft.ancestry);
    return [...new Set([...selectedRaceGrants(catalog, race, draft.raceSelection), ...golemGrants(catalog, draft.golem), ancestry, draft.ambition].filter((id): id is string => Boolean(id)))];
}

function fileField(name: string, label: string, path: string): string {
    return `<label>${label}<input type="text" name="${name}" value="${escapeHtml(path)}" placeholder="Caminho no Foundry ou URL HTTPS" autocomplete="off"></label><button type="button" data-builder-file="${name}">Selecionar arquivo</button>`;
}

function wireFilePicker(root: HTMLElement): void {
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-builder-file]")) button.addEventListener("click", () => {
        const input = root.querySelector<HTMLInputElement>(`[name="${button.dataset.builderFile}"]`);
        const foundryApps = foundry.applications as unknown as { apps?: { FilePicker?: { implementation?: new (options: object) => { render(force: boolean): unknown } } } };
        const Picker = foundryApps.apps?.FilePicker?.implementation;
        if (Picker && input) new Picker({ type: "image", current: input.value, callback: (path: string) => { input.value = path; } }).render(true);
    });
}

function validImage(path: string): boolean {
    return !path || !/^[a-z][a-z\d+.-]*:/i.test(path) || /^https?:\/\//i.test(path);
}

function initialSteps(catalog: CharacterCatalog, draft: Draft, settings: CreationSettings): Step[] {
    const raceOptions = catalog.races();
    const race = () => catalog.entries.get(draft.race)!;
    const klass = () => catalog.entries.get(draft.initial)!;
    const origin = () => catalog.origins.get(draft.origin)!;
    const variedAge = () => settings.variedAges;
    const band = () => variedAge() && draft.age !== "" ? ageBand(Number(draft.age), race().name) : undefined;
    const aspirante = () => band()?.originLimit !== 0 && origin().powers.some(id => isAspiranteHeroiPoder(catalog.entries.get(id)));
    const stats = () => Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, draft.traits[key] + racialBonus(race(), draft, key)
        + (band()?.attributes?.[key] ?? 0) + Number(aspirante() && draft.aspiranteAttribute === key)]));
    const classPlan = () => {
        const plan = initialClassSkills(klass());
        return { ...plan, fixed: [...new Set([...plan.fixed, ...classDecisionTraining(catalog, draft.initialDecisions)])] };
    };
    const classTrained = () => [...classPlan().fixed, ...draft.alternatives, ...draft.classSkills];
    const guaranteedTrained = () => [...classTrained(), ...draft.extraSkills, ...draft.versatile, ...(draft.golem.skills ?? []), ...ancestryBenefitSkill(draft.ancestry)];
    const generalCandidates = () => powerCandidates(catalog, klass().name, entry => entry.category === "geral");
    const startingSpells = () => {
        const className = klass().name;
        const path = normalize(catalog.entries.get(draft.initialDecisions.path)?.name.split(":").at(-1) ?? "");
        const casting = spellAllowance(className, 1, path);
        const spells = catalog.list(entry => entry.type === "magia" && (entry.uuid === draft.duploSpell
            || normalize(className) === "mistico" && normalize(entry.name) === "criar elementos"
            || Boolean(casting?.count && spellFitsClass(entry, casting.type, casting.circle, path, lineageName(catalog, draft.initialDecisions),
                casting.fixedSchools ?? (casting.schools ? draft.initialDecisions.schools : undefined)))));
        const slots = (casting?.count ?? 0) + Number(normalize(className) === "mistico") + Number(!!draft.duploSpell);
        return { options: spellCards(spells), slots };
    };
    const spellAvailability = (picks: SpellPowerPick[]) => {
        const { options, slots } = startingSpells();
        return {
            focus: picks.filter(pick => pick.kind === "focus").length < slots && eligibleSpellPowerTargets("focus", options, picks).length > 0,
            specialization: !picks.some(pick => pick.kind === "specialization") && eligibleSpellPowerTargets("specialization", options, picks).length > 0,
            focusLimit: slots,
        };
    };
    const startingBindingSteps = (slots: readonly StartingSpellPowerSlot[]): Step[] => slots.map(slot => ({
        show: async () => {
            const kind = spellPowerKind(catalog.entries.get(startingSpellPowerIds(catalog, draft)[slot]));
            if (!kind) return "skip";
            const previous = startingSpellPowers(catalog, draft, STARTING_SPELL_POWER_SLOTS.slice(0, STARTING_SPELL_POWER_SLOTS.indexOf(slot)));
            if (!spellAvailability(previous)[kind]) {
                ui.notifications.warn(kind === "focus" ? "Nenhuma magia inicial pode receber outro Foco." : "Escolha Foco em Magia antes de Especialização.");
                return "back";
            }
            const options = eligibleSpellPowerTargets(kind, startingSpells().options, previous);
            return chooseSpellPowerTarget(kind, options, "Criar personagem", spell => { draft.startingSpellTargets[slot] = spell; },
                draft.startingSpellTargets[slot], true);
        },
    }));
    const powerNames = new Set(catalog.list(entry => entry.type === "poder").map(entry => normalize(entry.name)));
    const benefitContext = (trained: string[], includeVersatile = true): BenefitContext => ({
        trained, skills, names: powerNames, attrs: stats(), className: klass().name,
        canCast: classCanCastSpells(klass().name, 1),
        spellPowerAvailability: spellAvailability(startingSpellPowers(catalog, draft, includeVersatile ? ["ambition", "ancestry", "versatile"] : ["ambition", "ancestry"])),
        known: new Set([...creationRaceGrants(catalog, race(), draft), ...classAbilities(catalog, klass().name, 1), ...classDecisionItems(draft.initialDecisions),
            ...(includeVersatile ? [draft.versatilePower] : [])].map(id => normalize(catalog.entries.get(id)?.name ?? ""))),
    });
    const names = (ids: string[]) => ids.map(id => catalog.entries.get(id)?.name).filter(Boolean).join(", ");
    const racialPowers = () => creationRaceGrants(catalog, race(), draft);
    const versatilePowers = () => [...racialPowers(), draft.versatilePower];
    const originPowers = () => [...versatilePowers(), ...draft.originPowers, draft.adultPower, draft.complicationPower];
    const specialOriginPowers = () => [...originPowers(), ...(draft.specialOrigin?.picks ?? [])];
    const optionPowers = () => [...specialOriginPowers(), ...draft.granted, draft.duploAbility?.id ?? ""];
    const optionContext = (except: string): PowerOptionContext => {
        const profile = classProficiencies(klass().name);
        const powers = optionPowers();
        const abilities = abilityProficiencies([...powers, ...classAbilities(catalog, klass().name, 1)].map(id => catalog.entries.get(id)?.name ?? ""));
        const picked = (kind: NonNullable<ReturnType<typeof powerOptionKind>>) => powers.flatMap(id => {
            const target = draft.startingPowerOptions[id];
            return id !== except && target && powerOptionKind(catalog.entries.get(id)?.name ?? "") === kind ? [target] : [];
        });
        return {
            trained: new Set([...guaranteedTrained(), ...draft.originTrained, ...(draft.trade ? [draft.trade] : []), ...picked("training")]),
            proficiencies: [...profile.weapons, ...profile.armor, ...abilities.weapons, ...abilities.armor, ...picked("proficiency"),
                ...(draft.originPowers.some(id => isDesertor(catalog.entries.get(id)!)) ? ["esc"] : [])],
            focused: picked("focus"),
        };
    };
    const hasAlmaLivre = (picks: string[]) => picks.some(id => normalize(catalog.entries.get(id)?.name ?? "") === ALMA_LIVRE);
    const almaLivreStep = (picks: () => string[], earlier: () => string[] = () => []): Step => ({
        show: async back => {
            if (hasAlmaLivre(earlier()) || !hasAlmaLivre(picks())) return "skip";
            return chooseAlmaLivreClass(catalog, "Criar personagem", donor => { draft.almaLivreDonor = donor; }, draft.almaLivreDonor, back);
        },
    });
    const catalogCards = (entries: CatalogEntry[]) => entries.map(entry => {
        const card = entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry);
        if (entry.type === "classe") return classCard(catalog, card);
        if (entry.type !== "race") return card;
        const golem = awakenGolemKind(entry);
        if (golem) return { ...card, label: golem === "golem" ? "Golem Desperto" : entry.name,
            source: AWAKENED_GOLEM_SOURCE, description: ["Força +1 · Carisma −1, antes dos ajustes do chassi e do tamanho.",
                golem === "mashin" ? "Chassi Mashin, tamanho Médio e fonte de energia." : "Escolha chassi, tamanho e fonte de energia.",
                "Propósito de Criação concede um poder geral.", card.description].filter(Boolean).join("\n\n") };
        const powers = raceGrants(entry).flatMap(id => {
            const power = catalog.entries.get(id);
            if (!power) return [];
            return [[power.name, descriptionText(power.system.description?.value)].filter(Boolean).join("\n")];
        });
        const notes = normalize(entry.name) === "kallyanach" ? "Escolha o tipo de dano da Herança Dracônica e duas Bênçãos de Kallyadranoch."
            : ["kobold", "kobolds"].includes(normalize(entry.name)) ? "Escolha dois Talentos do Bando."
            : normalize(entry.name) === "duende" ? "Escolha natureza, tamanho, Dons, três Presentes e o Tabu com suas limitações."
                : ancestryBenefitName(entry) ? `${ancestryBenefitName(entry)} concede uma perícia, um poder geral ou uma habilidade de outra raça humanoide.` : "";
        const bestiary = entry.uuid.startsWith(`Compendium.${MODULE_ID}.racas-bestiario.`) ? BESTIARY_RACE_STATS[normalize(entry.name)] : undefined;
        return { ...card, description: [raceAttributeSummary(entry), bestiary, notes, card.description, ...powers].filter(Boolean).join("\n\n") };
    });
    const choose = (key: "race" | "initial" | "origin", label: string, options: CardOption[], back: boolean) => step({
        title: `Criar personagem · ${label}`, back,
        content: cardPicker(key, label, options, options.some(option => option.value === draft[key]) ? draft[key] : ""),
        setup: wireCardPickers,
        save(data) {
            const selected = value(data, key);
            if (key === "initial" && draft.initial !== selected) draft.initialDecisions = EMPTY_CLASS_DECISIONS();
            if (key === "race" && draft.race !== selected) { draft.racial = []; draft.raceSelection = {}; draft.golem = {}; draft.ancestry = {}; draft.ambition = ""; }
            if (key === "origin" && draft.origin !== selected) { draft.amnesiacAssignment = undefined; draft.originBenefits = []; }
            draft[key] = selected;
        },
        validate() { if (!options.some(option => option.value === draft[key])) return `Selecione uma opção em ${label}.`; },
    });

    return [
        { show: async back => choose("race", "Raça", catalogCards(await raceOptions), back) },
        ...raceSteps(catalog, race, () => draft.raceSelection),
        ...golemSteps(catalog, race, () => draft.golem),
        almaLivreStep(() => selectedRaceGrants(catalog, race(), draft.raceSelection)),
        { show: back => choose("initial", "Classe inicial", catalogCards(playerClassEntries(catalog)), back) },
        ...classDecisionSteps({ catalog, className: () => klass()?.name ?? "", level: () => 1, choices: () => draft.initialDecisions, title: "Criar personagem" }),
        { show: back => {
            if (awakenGolemKind(race())) { draft.origin = GOLEM_PURPOSE; return Promise.resolve("skip" as const); }
            return choose("origin", "Origem", [...catalog.origins].filter(([id]) => id !== GOLEM_PURPOSE)
                .sort(([, a], [, b]) => a.name.localeCompare(b.name, "pt-BR")).map(([id, entry]) => {
            const trained = entry.skills.map(key => skills.find(skill => skill.value === key)?.label ?? key).join(", ");
            const powers = names(entry.powers);
            const description = id === CUSTOM_ORIGIN ? "Escolha dois poderes ou um poder e uma perícia."
                : [descriptionText(catalog.entries.get(id)?.system.description?.value), trained && `Perícias: ${trained}.`, powers && `Poderes: ${powers}.`].filter(Boolean).join("\n\n");
            return { value: id, label: entry.name, source: entry.source, description };
            }), back);
        } },
        { show: back => chooseDevotion(catalog,
            availableDevotions(catalog, { key: "", granted: [], race: race().name, classes: [klass().name], freeDevotion: settings.freeDevotion }),
            "Criar personagem", draft.deity, key => {
                if (key !== draft.deity) { draft.granted = []; draft.devotionEnergy = undefined; }
                draft.deity = key;
            }, back) },
        { show: back => step({ title: "Criar personagem · Nível-base", back,
            content: numberField("base", "Nível-base", draft.base, 1, settings.maxBase),
            save(data) { draft.base = Number(value(data, "base")); },
            validate() {
                if (!Number.isInteger(draft.base) || draft.base < 1 || draft.base > settings.maxBase) return `Escolha um nível-base de 1 a ${settings.maxBase}.`;
            },
        }) },
        { show: back => step({ title: "Criar personagem · Identidade", back,
            content: `<label>Nome do personagem<input name="name" type="text" maxlength="100" value="${escapeHtml(draft.name)}" autocomplete="off"></label>
                ${numberField("age", "Idade em anos", draft.age, 0)}${variedAge() ? '<div role="status" data-age-preview></div>' : ""}`,
            setup(root) {
                const age = root.querySelector<HTMLInputElement>("[name=age]");
                const output = root.querySelector<HTMLElement>("[data-age-preview]");
                if (!age || !output) return;
                const update = () => {
                    const result = age.value ? ageBand(Number(age.value), race().name) : undefined;
                    output.textContent = result ? `${result.name}${ageSummary(result) ? ` · ${ageSummary(result)}` : ""} · Nível inicial ${draft.base + result.levels}` : "Informe uma idade prevista para a raça.";
                };
                age.addEventListener("input", update);
                update();
            },
            save(data) { draft.name = value(data, "name").trim(); draft.age = value(data, "age"); },
            validate() {
                if (!draft.name) return "Preencha o nome do personagem.";
                if (draft.age && (!Number.isSafeInteger(Number(draft.age)) || Number(draft.age) < 0)) return "Informe a idade em anos completos.";
                if (variedAge() && !band()) return "Informe uma idade prevista para a raça.";
                if (draft.base + (band()?.levels ?? 0) > MAX_LEVEL) return "O nível final ultrapassa o limite de 20 do sistema. Ajuste a idade ou o nível-base.";
            },
        }) },
        { show: back => {
            const selectedRace = race();
            const rule = awakenGolemKind(selectedRace) ? { eligible: [] as Attribute[], total: 0, perAttribute: 1, description: "" } : racialAttributeRule(selectedRace);
            const options = matching(attributes, rule.eligible)
                .map(option => ({ ...option, fullLabel: option.label, label: option.label.slice(0, 3) }));
            const description = rule.description || "Bônus racial de +1";
            const stacked = rule.perAttribute > 1;
            const racialFields = stacked ? `<fieldset class="builder-choice-limit" data-allocation-limit="${rule.total}">
                <legend>${escapeHtml(description)} <output class="builder-selection-count" aria-label="Pontos raciais distribuídos">${draft.racial.length}/${rule.total}</output></legend>
                <div class="builder-grid">${options.map(option =>
                select(`racial-${option.value}`, option.label, [{ value: "1", label: "+1" }, { value: "2", label: "+2" }],
                    String(draft.racial.filter(value => value === option.value).length), { placeholder: "0" })).join("")}</div></fieldset>`
                : checklist(description, "racial", options, draft.racial, rule.total);
            return chooseAttributes(draft.attributeSelection, { title: "Criar personagem · Atributos", back,
                content: `${racialFields}
                    ${aspirante() ? select("aspirante", "Atributo de Aspirante a herói (+1)", attributes, draft.aspiranteAttribute, { required: true }) : ""}`,
                save(data) {
                    draft.racial = stacked ? rule.eligible.flatMap(key => Array.from({ length: Math.min(2, Math.max(0, Number(value(data, `racial-${key}`)) || 0)) }, () => key))
                        : values(data, "racial");
                    draft.aspiranteAttribute = value(data, "aspirante");
                },
                validate() {
                    if (!racialAllocationValid(rule, draft.racial)) return stacked ? "Distribua exatamente 2 pontos de bônus racial."
                        : `Escolha ${rule.total} ${rule.total === 1 ? "atributo para o bônus racial" : "atributos para os bônus raciais"}.`;
                    if (aspirante() && !attributes.some(option => option.value === draft.aspiranteAttribute)) return "Escolha o atributo de Aspirante a herói.";
                },
            }, traits => { draft.traits = traits; });
        } },
        { show: back => {
            const plan = classPlan();
            const innates = [...plan.fixed, ...plan.alternatives.flat()];
            const choices = excluding(plan.choices.length ? matching(skills, plan.choices) : skills, plan.fixed);
            const count = Math.max(0, plan.count - Number(band()?.name === "Adolescente" && origin().fixed));
            return step({ title: "Criar personagem · Perícias de classe", back,
                content: `${plan.fixed.length ? `<p>Treinos da classe: ${escapeHtml(matching(skills, plan.fixed).map(skill => skill.label).join(", "))}</p>` : ""}
                    ${plan.alternatives.map((group, i) => select(`alternative${i}`, `Treino da classe ${i + 1}`, matching(skills, group), draft.alternatives[i] ?? "", { required: true })).join("")}
                    ${checklist("Perícias adicionais da classe", "trained", choices, draft.classSkills, Math.min(count, choices.length))}
                    ${!innates.length && !count ? "<p>Esta classe não informa treinos iniciais estruturados no compêndio.</p>" : ""}`,
                save(data) { draft.alternatives = plan.alternatives.map((_, i) => value(data, `alternative${i}`)); draft.classSkills = values(data, "trained"); },
                validate() {
                    if (draft.alternatives.some(key => !key) || draft.classSkills.length !== Math.min(count, choices.length) || !unique(classTrained())) return "Complete os treinos de classe sem repetir perícias.";
                },
            });
        } },
        { show: back => {
            const choices = excluding(skills, classTrained());
            const count = Math.min(choices.length, Math.max(0, stats().int));
            if (!count) { draft.extraSkills = []; return Promise.resolve("skip" as const); }
            return step({ title: "Criar personagem · Treinos por Inteligência", back,
                content: checklist("Treinos por Inteligência", "int", choices, draft.extraSkills, count),
                save(data) { draft.extraSkills = values(data, "int"); },
                validate() {
                    if (draft.extraSkills.length !== count || !draft.extraSkills.every(key => choices.some(choice => choice.value === key))
                        || !unique(draft.extraSkills)) return "Complete os treinos por Inteligência sem repetir perícias.";
                },
            });
        } },
        { show: back => golemMashinStep(catalog, draft.golem, skills, [...classTrained(), ...draft.extraSkills], back) },
        { show: async back => {
            if (!raceGrants(race()).some(id => normalize(catalog.entries.get(id)?.name ?? "") === "ambicao herdada")) return "skip";
            const uniqueOriginPowers = [...catalog.origins.values()].filter(origin => Object.hasOwn(standardOrigins, origin.name))
                .flatMap(origin => origin.powers).flatMap(id => {
                    const power = catalog.entries.get(id);
                    return power?.category === "origem" ? [power] : [];
                });
            const candidates = [...new Map([...generalCandidates(), ...uniqueOriginPowers].map(power => [normalize(power.name), power])).values()]
                .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
            const context = benefitContext([...classTrained(), ...draft.extraSkills], false);
            const known = new Set(context.known);
            known.delete(normalize(catalog.entries.get(draft.ambition)?.name ?? ""));
            const restriction = benefitRestriction(candidates, { ...context, known, spellPowerAvailability: spellAvailability([]) });
            const options = catalogCards(candidates);
            return step({ title: "Criar personagem · Ambição Herdada", back,
                content: `<p>Escolha um poder geral ou um poder exclusivo de origem do Jogo do Ano.</p>
                    ${cardPicker("ambition", "Poder de Ambição Herdada", options, { selected: [draft.ambition], limit: 1 }, true)}`,
                setup: root => wireCardPickers(root, { ambition: restriction }),
                save(data) { draft.ambition = value(data, "ambition"); },
                validate() {
                    if (!options.some(option => option.value === draft.ambition) || restriction(draft.ambition, new Set())) return "Escolha um poder disponível.";
                },
            });
        } },
        ...startingBindingSteps(["ambition"]),
        almaLivreStep(() => [draft.ambition]),
        { show: back => {
            const context = benefitContext([...classTrained(), ...draft.extraSkills], false);
            const chosen = ancestryBenefitPower(draft.ancestry);
            if (chosen) (context.known as Set<string>).delete(normalize(catalog.entries.get(chosen)?.name ?? ""));
            return ancestryBenefitStep(race(), draft.ancestry, generalCandidates(), { ...context, spellPowerAvailability: spellAvailability([]) }, back);
        } },
        { show: back => ancestryDonorStep(catalog, draft.ancestry, back) },
        { show: back => ancestryDonorPowerStep(catalog, draft.ancestry, back) },
        ...startingBindingSteps(["ancestry"]),
        almaLivreStep(() => [ancestryBenefitPower(draft.ancestry) ?? ""]),
        { show: back => {
            if (!raceGrants(race()).some(uuid => normalize(catalog.entries.get(uuid)?.name ?? "") === "versatil")) {
                draft.versatile = [];
                draft.versatilePower = "";
                return Promise.resolve("skip" as const);
            }
            const powers = generalCandidates();
            const context = benefitContext([...classTrained(), ...draft.extraSkills], false);
            const restriction = benefitRestriction(powers, context);
            const options: CardOption[] = [
                ...skills.map(skill => ({ value: `skill:${skill.value}`, label: `Treino em ${skill.label}`, source: "Perícia", group: "skill" })),
                ...catalogCards(powers).map(card => ({ ...card, group: "power" })),
            ];
            return step({ title: "Criar personagem · Versátil", back,
                content: `<p>Escolha duas perícias ou uma perícia e um poder geral.</p>
                    ${cardPicker("versatile", "Benefícios de Versátil", options, {
                        selected: [...draft.versatile.map(key => `skill:${key}`), draft.versatilePower], limit: 2, groupLimits: { power: 1 },
                    }, true)}`,
                setup: root => wireCardPickers(root, { versatile: restriction }),
                save(data) {
                    const selected = values(data, "versatile");
                    draft.versatile = selected.filter(id => id.startsWith("skill:")).map(id => id.slice(6));
                    draft.versatilePower = selected.find(id => !id.startsWith("skill:")) ?? "";
                },
                validate(data) {
                    const selected = values(data, "versatile");
                    if (selected.length !== 2 || !unique(selected) || !draft.versatile.length
                        || !selected.every(id => options.some(option => option.value === id) && !restriction(id, new Set(selected)))) return "Escolha duas perícias ou uma perícia e um poder geral.";
                },
            });
        } },
        ...startingBindingSteps(["versatile"]),
        almaLivreStep(versatilePowers, racialPowers),
        { show: back => originStep(catalog, draft, benefitContext(guaranteedTrained()), generalCandidates(), classPlan().choices, band(), back) },
        { show: back => chooseComplications(catalog, draft, settings, band(), back) },
        { show: back => chooseComplicationPowers(catalog, draft, benefitContext([...guaranteedTrained(), ...draft.originTrained]), generalCandidates(), back) },
        ...startingBindingSteps(["originFocus", "adult", "complication", "originSpecialization"]),
        almaLivreStep(originPowers, versatilePowers),
        { show: back => duploSpellStep(catalog, draft, klass().name, back) },
        { show: back => {
            return specialOriginStep(catalog, origin().fixed && band()?.originLimit !== 0 ? origin().name : "",
                benefitContext([...guaranteedTrained(), ...draft.originTrained]), draft.specialOrigin, back, choice => { draft.specialOrigin = choice; },
                devotionPowerAccess(catalog, draft.deity));
        } },
        { show: async back => {
            if (!draft.specialOrigin?.picks.some(id => isSchoolSpecialist(catalog.entries.get(id)))) return "skip";
            return chooseSpecialistSchool("Criar personagem", school => { draft.specialistSchool = school; }, draft.specialistSchool, back);
        } },
        almaLivreStep(specialOriginPowers, originPowers),
        { show: back => {
            const trained = [...guaranteedTrained(), ...draft.originTrained];
            if (!trained.includes("ofic")) { delete draft.trade; return Promise.resolve("skip" as const); }
            const available = excluding(originTrades, trained);
            return step({ title: "Criar personagem · Ofício", back,
                content: `${select("trade", "Ofício do treinamento", available, draft.trade ?? "", { placeholder: "Outro ofício" })}
                    <label>Nome de outro ofício<input name="customTrade" maxlength="50" value="${escapeHtml(draft.trade?.startsWith("trade:") ? draft.trade.slice(6) : "")}"></label>`,
                save(data) {
                    const custom = value(data, "customTrade").trim();
                    draft.trade = value(data, "trade") || (custom ? tradeSkill(custom) : "");
                },
                validate() { if (!draft.trade || trained.includes(draft.trade)) return "Escolha um ofício em que ainda não seja treinado."; },
            });
        } },
        { show: back => golemWonderStep(catalog, draft.golem, matching(skills, [...guaranteedTrained(), ...draft.originTrained]), back) },
        { show: back => chooseDevotionPowers(catalog, draft.deity, [klass().name], [], draft.granted,
            "Criar personagem", granted => { draft.granted = granted; }, back) },
        { show: back => chooseDevotionEnergy(catalog, draft.deity, [klass().name], "Criar personagem", draft.devotionEnergy,
            energy => { draft.devotionEnergy = energy; }, back) },
        almaLivreStep(() => draft.granted, specialOriginPowers),
        ...(["training", "proficiency", "focus"] as const).map(kind => ({ show: async (back: boolean) => {
            const power = optionPowers().find(id => powerOptionKind(catalog.entries.get(id)?.name ?? "") === kind);
            if (!power) return "skip" as const;
            return choosePowerOption("Criar personagem", catalog.entries.get(power)!.name, optionContext(power), draft.startingPowerOptions[power],
                target => { draft.startingPowerOptions[power] = target; }, back);
        } })),
        ...acquisitionSteps(catalog, "Criar personagem", () => [...optionPowers(), ...classAbilities(catalog, klass().name, 1)],
            () => {
                const context = optionContext("");
                const profile = classProficiencies(klass().name);
                const spell = catalog.entries.get(draft.duploSpell ?? "");
                const names = [...optionPowers(), ...classAbilities(catalog, klass().name, 1)].map(id => catalog.entries.get(id)?.name ?? "");
                return { trained: context.trained, proficiencies: context.proficiencies ?? [], intelligence: stats().int,
                    namedWeapons: [...profile.namedWeapons, ...abilityProficiencies(names).namedWeapons].join("; "),
                    powers: names, spells: spell ? [catalogSpell(spell)] : [] };
            }, () => draft.startingAcquisitions, () => {}),
    ];
}

function equipmentSteps(catalog: CharacterCatalog, draft: Draft, settings: CreationSettings, stock: CatalogEntry[], equipmentKit: () => ReturnType<typeof equipmentForClass>): Step[] {
    return [
        { show: back => {
            const { slots, defaults } = equipmentKit();
            return startingEquipmentStep(slots, defaults, draft.equipment, back);
        } },
        { show: back => classEquipmentStep(stock, catalog.entries.get(draft.initial)!.name, draft.equipment, back) },
        { show: back => {
            const { slots, defaults } = equipmentKit();
            const band = settings.variedAges && draft.age !== "" ? ageBand(Number(draft.age), catalog.entries.get(draft.race)!.name) : undefined;
            return marketStep(stock, slots, defaults, draft.equipment, draft.base + (band?.levels ?? 0), settings.startingMoneyMultiplier, back);
        } },
    ];
}

async function originStep(catalog: CharacterCatalog, draft: Draft, context: BenefitContext, generalCandidates: CatalogEntry[], classSkills: string[], band: ReturnType<typeof ageBand>, back: boolean) {
    const origin = catalog.origins.get(draft.origin)!;
    const custom = draft.origin === CUSTOM_ORIGIN;
    const purpose = draft.origin === GOLEM_PURPOSE;
    const slots = purpose ? 1 : band?.originLimit ?? (origin.fixed ? 1 : 2);
    const namedPowers = origin.powers.map(id => catalog.entries.get(id)!).filter(entry => entry && !isWynllaPower(entry));
    const heranca = normalize(origin.name) === "herdeiro" ? namedPowers.find(power => normalize(power.name) === "heranca") : undefined;
    const groupPowers = origin.group ? generalCandidates.filter(entry => normalize(entry.subtype) === origin.group) : [];
    const regionalWynlla = WYNLLA_ORIGINS.has(normalize(origin.name)) ? catalog.list(isWynllaPower)[0] : undefined;
    const powers = purpose || custom || origin.assigned ? generalCandidates : [...namedPowers, ...groupPowers, ...(regionalWynlla ? [regionalWynlla] : [])];
    const distinctPowers = [...new Map(powers.map(power => [normalize(power.name), power])).values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const trade = specifiedOriginTrade[normalize(origin.name)];
    const originSkills = custom || origin.assigned ? skills : matching(skills, origin.skills)
        .map(skill => skill.value === "ofic" && trade ? { value: trade, label: skillLabel(trade) } : skill);
    const groupLimits: Record<string, number> = origin.assigned ? { skill: 1, power: 1 } : custom ? { skill: 1 } : origin.group ? { category: 1 } : {};
    const originChoices: CardOption[] = [
        ...distinctPowers.map(power => ({
            ...entryCard({ value: power.uuid, label: power.name, source: power.source }, power),
            group: origin.group && !origin.powers.includes(power.uuid) && normalize(power.subtype) === origin.group ? "category" : "power",
        })),
        ...originSkills.map(skill => ({ ...skill, value: `skill:${skill.value}`, label: `Treino em ${skill.label}`, source: "Perícia", group: "skill" })),
        ...(heranca && slots === 2 ? [{ value: HERANCA_EXTRA, label: "Herança (segunda escolha)", source: heranca.source,
            description: "Aumenta o limite de preço do item herdado para T$ 2.000." }] : []),
    ];
    const slotsToChoose = origin.fixed ? 0 : slots;
    const fixedText = origin.fixed ? namedPowers.map(entry => {
        const text = descriptionText(entry.system.description?.value).split(/\bItens\./i)[0];
        return text.split(/\bBenef[ií]cios?[.:]\s*/i).at(-1) ?? "";
    }).filter(Boolean).join("\n\n") : "";
    const fixedSkills = slots && origin.fixed ? fixedOriginSkills(fixedText, skills) : [];
    const replacementSkills = excluding(classSkills.length ? matching(skills, classSkills) : skills, [...context.trained, ...fixedSkills]);
    const replacements = Math.min(replacementSkills.length, fixedSkills.filter(key => context.trained.includes(key)).length);
    const checkPower = benefitRestriction(distinctPowers, context);
    let native = draft.nativeWynlla;
    const restriction: typeof checkPower = (id, selected) => {
        if (id === HERANCA_EXTRA && !selected.has(heranca?.uuid ?? "")) return "Escolha Herança antes de dobrar o limite.";
        if (id === regionalWynlla?.uuid && !native) return "Requer que o personagem seja nativo de Wynlla.";
        if (isWynllaPower(catalog.entries.get(id)) && !canCastArcaneClass(context.className)) return "Requer uma magia arcana de 1º círculo.";
        return checkPower(id, selected);
    };
    if (origin.assigned && slotsToChoose) {
        if (draft.amnesiacAssignment === "assigned" && !validAmnesiacSelection(draft.originBenefits, originChoices, slotsToChoose, restriction)) {
            draft.amnesiacAssignment = undefined;
            draft.originBenefits = [];
        }
        if (!draft.amnesiacAssignment) {
            const assignment = await requestAmnesiacAssignment(draft.name, originChoices, slotsToChoose, restriction, back);
            if (typeof assignment === "string") return assignment;
            draft.amnesiacAssignment = assignment.mode;
            draft.originBenefits = assignment.mode === "assigned" ? assignment.picks : [];
        }
    }
    const assigned = Boolean(origin.assigned && slotsToChoose && draft.amnesiacAssignment === "assigned");
    const duplo = Boolean(slots && isDuploFeerico(origin.name));
    const duploOptions = duplo ? duploAbilities(catalog, catalog.entries.get(draft.initial)!.name, draft.initialDecisions.path) : [];
    const originBenefit = () => {
        if (duplo) return `<p>Escolha uma habilidade de 1º nível de outra classe.</p>
            ${cardPicker("duploAbility", "Habilidade de classe", duploOptions.map(option => option.card), draft.duploAbility?.id ?? "")}`;
        if (slotsToChoose) return `${origin.assigned ? `<p>${assigned ? "Benefícios escolhidos pelo mestre." : "O mestre passou a escolha dos benefícios para você."} Lembranças Graduais é concedido automaticamente.</p>` : ""}
            ${cardPicker("originBenefit", purpose ? "Poder geral do Propósito" : "Benefícios da origem",
                assigned ? originChoices.filter(option => draft.originBenefits.includes(option.value)) : originChoices,
                { selected: draft.originBenefits, limit: slotsToChoose, groupLimits, splitBenefits: !purpose }, !assigned && distinctPowers.length > 0, assigned)}`;
        if (!slots) return "<p>A faixa etária tem zero benefícios de origem.</p>";
        return `${fixedText.split("\n\n").map(paragraph => `<p>${escapeHtml(paragraph)}</p>`).join("")}
            ${checklist("Substitua os treinos repetidos por perícias de classe", "originReplacement", replacementSkills, draft.originTrained, replacements)}`;
    };
    return step({ title: purpose ? "Criar personagem · Propósito de Criação" : "Criar personagem · Benefícios da origem", back,
        content: `<p><strong>${escapeHtml(origin.name)}</strong>${origin.fixed && slots ? ` · ${escapeHtml(origin.source)}` : ""}</p>
            ${regionalWynlla && slotsToChoose ? `<label class="t20-wynlla-native"><input type="checkbox" name="nativeWynlla"${draft.nativeWynlla ? " checked" : ""}> Nativo de Wynlla</label>` : ""}
            ${originBenefit()}`,
        setup(root) {
            const nativeWynlla = root.querySelector<HTMLInputElement>("[name=nativeWynlla]");
            nativeWynlla?.addEventListener("change", () => {
                native = nativeWynlla.checked;
                root.querySelector("[data-card-search]")?.dispatchEvent(new Event("input"));
            });
            return wireCardPickers(root, { originBenefit: restriction });
        },
        save(data) {
            if (!assigned) draft.originBenefits = values(data, "originBenefit");
            draft.nativeWynlla = data.has("nativeWynlla");
            const selectedPowers = draft.originBenefits.filter(id => !id.startsWith("skill:") && id !== HERANCA_EXTRA);
            draft.originPowers = slots && (origin.fixed || origin.assigned)
                ? [...namedPowers.map(entry => entry.uuid), ...fixedOriginGrants(catalog, origin.name), ...selectedPowers] : selectedPowers;
            draft.originTrained = [...fixedSkills.filter(key => !context.trained.includes(key)), ...values(data, "originReplacement"),
                ...draft.originBenefits.filter(id => id.startsWith("skill:")).map(id => id.slice(6))];
            const borrowed = duploOptions.find(option => option.id === value(data, "duploAbility"));
            if (draft.duploAbility?.id !== borrowed?.id) draft.duploSpell = undefined;
            draft.duploAbility = borrowed;
        },
        validate(data) {
            if (duplo && !draft.duploAbility) return "Escolha uma habilidade de 1º nível de outra classe.";
            if (draft.originBenefits.length !== slotsToChoose) return `Escolha ${slotsToChoose} ${slotsToChoose === 1 ? "benefício" : "benefícios"} da origem.`;
            const selected = new Set(draft.originBenefits);
            const picked = originChoices.filter(option => selected.has(option.value));
            if (picked.length !== slotsToChoose || picked.some(option => restriction(option.value, selected))) return "Escolha benefícios disponíveis para o personagem.";
            if (Object.entries(groupLimits).some(([group, limit]) => picked.filter(option => option.group === group).length > limit)) return "Respeite o limite de cada tipo de benefício da origem.";
            const replacement = values(data, "originReplacement");
            if (replacement.length !== replacements || !unique(replacement)
                || replacement.some(key => !replacementSkills.some(skill => skill.value === key))) return "Escolha perícias de classe para substituir os treinos repetidos.";
            const chosen = [...draft.originPowers, draft.versatilePower].filter(Boolean);
            const focus = chosen.filter(id => spellPowerKind(catalog.entries.get(id)) === "focus").length;
            if (focus > (context.spellPowerAvailability?.focusLimit ?? 0)) return "Cada Foco em Magia exige uma magia inicial diferente.";
            if (!unique(chosen.filter(id => spellPowerKind(catalog.entries.get(id)) !== "focus"))) return "Escolha poderes distintos entre os benefícios.";
        },
    });
}

async function chooseComplications(catalog: CharacterCatalog, draft: Draft, settings: CreationSettings, band: ReturnType<typeof ageBand>, back: boolean) {
    const optionalAge = band?.name === "Adulto";
    const required = band?.complications ?? 0;
    if (!optionalAge && !required) { draft.adultChoice = false; draft.adultPower = ""; draft.ageComplications = []; }
    if (!settings.complications) { draft.complication = ""; draft.complicationPower = ""; }
    if (!optionalAge && !required && !settings.complications) return "skip" as const;
    const className = catalog.entries.get(draft.initial)!.name;
    const cards = (entries: CatalogEntry[]) => entries.map(entry => entryCard({ value: entry.uuid, label: entry.name,
        source: [entry.subtype, entry.source].filter(Boolean).join(" · ") }, entry));
    const none = { value: "", label: "Sem complicação" };
    const regular = cards(catalog.list(entry => entry.category === "complicacao" && !entry.uuid.startsWith("age:")
        && (!entry.subtype || classFamily(entry.subtype) === classFamily(className))));
    const ages = cards(catalog.list(entry => entry.uuid.startsWith("age:")));
    return step({ title: "Criar personagem · Complicações", back, setup: wireCardPickers,
        content: `${settings.complications ? cardPicker("complication", "Complicações gerais e de classe", [none, ...regular], draft.complication) : ""}
            ${optionalAge ? `<p>Um adulto pode escolher uma complicação de idade para receber um poder geral.</p>${cardPicker("ageChoices", "Complicações de idade", [none, ...ages], draft.ageComplications[0] ?? "")}`
                : required ? cardPicker("ageChoices", `Complicações de idade · ${band?.name}`, ages, { selected: draft.ageComplications, limit: required }) : ""}`,
        save(data) {
            draft.complication = value(data, "complication");
            draft.ageComplications = values(data, "ageChoices").filter(Boolean);
            draft.adultChoice = optionalAge && draft.ageComplications.length === 1;
            if (!draft.complication) draft.complicationPower = "";
            if (!draft.adultChoice) draft.adultPower = "";
        },
        validate() {
            if (!optionalAge && draft.ageComplications.length !== required || !unique(draft.ageComplications)
                || !draft.ageComplications.every(id => ages.some(card => card.value === id))) return "Escolha as complicações exigidas pela faixa etária.";
            if (draft.complication && !regular.some(card => card.value === draft.complication)) return "Escolha uma complicação disponível para esta classe.";
        },
    });
}

async function chooseComplicationPowers(catalog: CharacterCatalog, draft: Draft, context: BenefitContext, general: CatalogEntry[], back: boolean) {
    if (!draft.complication && !draft.adultChoice) return "skip" as const;
    const owned = [...draft.originPowers, draft.versatilePower].filter(Boolean);
    const check = benefitRestriction(general, { ...context, known: new Set([...context.known, ...owned.map(id => normalize(catalog.entries.get(id)?.name ?? ""))]) });
    const restriction = (id: string) => check(id, new Set());
    const options = general.map(entry => ({ ...entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry), restriction: restriction(entry.uuid) }));
    return step({ title: "Criar personagem · Poder da complicação", back, setup: wireCardPickers,
        content: `${draft.complication ? cardPicker("complicationPower", `Poder de ${catalog.entries.get(draft.complication)!.name}`, options, draft.complicationPower, true) : ""}
            ${draft.adultChoice ? cardPicker("adultPower", "Poder da complicação de idade", options, draft.adultPower, true) : ""}`,
        save(data) { draft.complicationPower = value(data, "complicationPower"); draft.adultPower = value(data, "adultPower"); },
        validate() {
            const valid = (id: string) => options.some(option => option.value === id && !option.restriction);
            if (draft.complication && !valid(draft.complicationPower) || draft.adultChoice && !valid(draft.adultPower)) return "Escolha um poder geral disponível para cada complicação.";
            const chosen = [...owned, draft.adultPower, draft.complicationPower].filter(Boolean);
            const focus = (id: string) => spellPowerKind(catalog.entries.get(id)) === "focus";
            if (!unique(chosen.filter(id => !focus(id)))) return "Escolha poderes distintos entre os benefícios.";
            if (chosen.filter(focus).length > (context.spellPowerAvailability?.focusLimit ?? 0)) return "Cada Foco em Magia exige uma magia inicial diferente.";
        },
    });
}

function duploSpellStep(catalog: CharacterCatalog, draft: Draft, className: string, back: boolean) {
    const ability = draft.duploAbility;
    if (!ability?.casting) return Promise.resolve("skip" as const);
    const options = duploSpells(catalog, ability, className);
    return step({
        title: "Criar personagem · Magia do Duplo Feérico", back,
        content: `<p>Escolha uma magia de 1º círculo de ${escapeHtml(ability.className)}. Você recebe +1 PM.</p>
            ${cardPicker("duploSpell", "Magia", spellCards(options), draft.duploSpell ?? "")}`,
        setup: wireCardPickers,
        save(data) { draft.duploSpell = value(data, "duploSpell"); },
        validate() { if (!options.some(entry => entry.uuid === draft.duploSpell)) return "Escolha uma magia para continuar."; },
    });
}

function ageEffect(band: ReturnType<typeof ageBand>): Record<string, unknown>[] {
    if (!band) return [];
    const changes: Array<{ key: string; mode: number; value: string }> = [];
    if (band.defense) changes.push({ key: "system.attributes.defesa.bonus", mode: 2, value: String(band.defense) });
    if (band.resistance) changes.push({ key: "system.modificadores.pericias.resistencia", mode: 2, value: String(band.resistance) });
    if (band.mana) changes.push({ key: "system.attributes.pm.bonus.total", mode: 2, value: String(band.mana) });
    return changes.length ? [{ name: `Idades Variadas · ${band.name}`, changes, transfer: false }] : [];
}

export async function openCharacterCreator(): Promise<void> {
    if (!canCreateCharacter()) { ui.notifications.warn("Peça ao mestre para habilitar Criar Atores para sua função em Configurar permissões."); return; }
    const settings = creationSettings();
    const epicDefense = game.settings.get("tormenta20", "progressiveDefense");
    const catalog = new CharacterCatalog();
    ui.notifications.info("Carregando o catálogo do criador de personagens…");
    await catalog.load();
    addGolemCreationOptions(catalog);
    const draft = initialDraft(settings.attributeMethod);
    const stock = catalog.list(entry => ["arma", "equipamento", "consumivel", "tesouro"].includes(entry.type));
    const equipmentKit = () => {
        const className = catalog.entries.get(draft.initial)!.name;
        const child = settings.variedAges && draft.age !== "" && ageBand(Number(draft.age), catalog.entries.get(draft.race)!.name)?.originLimit === 0;
        const kit = equipmentForClass(stock, className,
            draft.originPowers.some(id => isDesertor(catalog.entries.get(id)!)), child ? "" : catalog.origins.get(draft.origin)!.name);
        kit.defaults.push(...classEquipmentLines(stock, className, draft.equipment));
        if ([...draft.originPowers, draft.ambition].some(id => normalize(catalog.entries.get(id)?.name ?? "") === "heranca")) {
            const limit = draft.originBenefits.includes(HERANCA_EXTRA) ? 200_000 : 100_000;
            const entries = stock.filter(entry => isStartingEquipment(entry) && (itemPrice(entry) ?? Infinity) <= limit);
            if (entries.length) kit.slots.push({ key: "heranca", label: `Item herdado (até ${tibar(limit)})`, entries });
        }
        return kit;
    };
    if (!await walk([...initialSteps(catalog, draft, settings), ...equipmentSteps(catalog, draft, settings, stock, equipmentKit)])) return;
    const levels = new Map<number, LevelChoice>();
    const plan = () => planCreation(catalog, structuredClone(draft), settings, equipmentKit, levels);
    let prepared = await plan();
    if (!prepared) return;
    const appearance = () => step({ title: "Criar personagem · Aparência",
        content: `${fileField("portrait", "Retrato (opcional)", draft.image)}${fileField("token", "Token (opcional)", draft.token)}`, setup: wireFilePicker,
        save(data) { draft.image = value(data, "portrait").trim(); draft.token = value(data, "token").trim(); },
        validate() { if (!validImage(draft.image) || !validImage(draft.token)) return "Use um caminho de arquivo do Foundry ou uma URL HTTPS."; },
    });
    if (await appearance() !== "next") return;
    for (;;) {
        const { working, final, plans, race, band, trained, suspended, balance, spellSchools, assemble } = prepared;
        working.image = draft.image;
        working.token = draft.token;
        const assembly = await assemble();
        const predicted = previewCharacter(assembly, skillTraining(trained), working.aspiranteAttribute);
        const stats = predicted?.system?.attributes;
        const origin = band?.originLimit === 0 && draft.origin !== GOLEM_PURPOSE ? "Sem origem" : catalog.origins.get(draft.origin)!.name;
        const action = await step({ title: "Criar personagem · Revisão", back: true, backLabel: "Editar escolhas", confirm: "Criar ficha",
            content: `<h2>${escapeHtml(working.name)}</h2><p>${escapeHtml([race.name, origin, band?.name].filter(Boolean).join(" · "))}</p>
                ${reviewStats([
                    { key: "level", label: "Nível final", value: final }, { key: "defense", label: "Defesa prevista", value: stats?.defesa?.value },
                    { key: "pv", label: "PV máximos", value: stats?.pv?.max }, { key: "pm", label: "PM máximos", value: stats?.pm?.max },
                    { key: "money", label: "Dinheiro restante", value: tibar(balance) },
                ])}
                ${reviewAttributes(predicted)}
                ${reviewGroups([
                    { label: "Classes", items: [...plans].map(([id, count]) => `${catalog.entries.get(id)!.name} · nível ${count}`) },
                    { label: "Devoção", items: working.deity ? [devotionLabel(catalog, working.deity)] : [] },
                    { label: "Chassi e fonte", items: working.golem.chassis ? [golemReview(catalog, working.golem)] : [] },
                    { label: "Perícias treinadas", items: [...trained].map(skillLabel) },
                    { label: "Habilidades e poderes", items: assembly.grants.filter(item => item.type === "poder")
                        .map(item => reviewPower(item, id => assembly.grants.find(spell => spell._id === id)?.name)) },
                    { label: "Magias", items: assembly.grants.filter(item => item.type === "magia").map(item => item.name) },
                    { label: "Escolas de magia", items: [...plans.keys()].flatMap(id => {
                        const name = catalog.entries.get(id)!.name;
                        const schools = reviewSchools(spellSchools[normalize(name)]);
                        return schools ? [`${name} · ${schools}`] : [];
                    }) },
                    { label: "Equipamentos", items: assembly.grants.filter(item => ["arma", "equipamento", "consumivel", "tesouro"].includes(item.type))
                        .map(item => [`${Number(item.system.qtd ?? 1)} × ${item.name}`, ...equipmentUpgradeLabels(item)].join(" · ")) },
                    { label: "Aparência", items: [working.image && `Retrato · ${working.image}`, working.token && `Token · ${working.token}`].filter(Boolean) },
                ])}
                ${suspended ? `<p>${escapeHtml(catalog.entries.get(working.complicationPower)?.name)} ficará suspenso até a classe da complicação atingir metade dos níveis da ficha.</p>` : ""}`,
        });
        if (action === "closed") return;
        if (action === "next") {
            if (!canCreateCharacter() || JSON.stringify(creationSettings()) !== JSON.stringify(settings)
                || epicDefense !== game.settings.get("tormenta20", "progressiveDefense")) throw new Error("As permissões ou regras mudaram durante a criação. Revise suas escolhas com a configuração atual.");
            if (!validateDevotion(catalog, { key: "", granted: [], race: race.name, classes: [...plans.keys()].map(id => catalog.entries.get(id)!.name),
                freeDevotion: settings.freeDevotion },
                { key: working.deity, granted: working.granted, energy: working.devotionEnergy })) throw new Error("A devoção deixou de estar disponível para uma das classes escolhidas.");
            const save = async () => {
                const persist = () => persistCharacter(assembly, working, trained);
                if (final === 1 && draft.equipment.startingRoll) await finishStartingMoneyRoll(draft.equipment.startingRoll.id, persist);
                else await persist();
            };
            const attributeRoll = draft.attributeSelection.rolled;
            const finish = () => attributeRoll ? finishCreationWithRoll(attributeRoll.id, save) : save();
            if (working.raceSelection.randomId) await finishDuendeRoll(working.raceSelection.randomId, finish);
            else await finish();
            return;
        }
        const options = [{ value: "initial", label: "Raça, classe inicial, origem, atributos e benefícios" }, { value: "equipment", label: "Equipamentos e compras" },
            { value: "levels", label: "Poderes e magias por nível" }, { value: "appearance", label: "Retrato e token" }];
        let edit = "";
        const editAction = await step({ title: "Criar personagem · Editar escolhas", back: true, backLabel: "Voltar à revisão", confirm: "Abrir etapa",
            content: cardPicker("editStage", "Etapa para editar", options, ""), setup: wireCardPickers,
            save(data) { edit = value(data, "editStage"); }, validate() { if (!options.some(option => option.value === edit)) return "Escolha a etapa para editar."; },
        });
        if (editAction === "closed") return;
        if (editAction === "back") continue;
        if (edit === "appearance") { if (await appearance() !== "next") return; continue; }
        if (edit === "initial" && !await walk([...initialSteps(catalog, draft, settings), ...equipmentSteps(catalog, draft, settings, stock, equipmentKit)])) return;
        if (edit === "equipment") {
            if (!await walk(equipmentSteps(catalog, draft, settings, stock, equipmentKit))) return;
            // O inventário é montado novamente com as escolhas revisadas.
            prepared.working.equipment = draft.equipment;
            continue;
        }
        prepared = await plan();
        if (!prepared) return;
    }
}

async function planCreation(catalog: CharacterCatalog, draft: Draft, settings: CreationSettings, equipmentKit: () => ReturnType<typeof equipmentForClass>, levels: Map<number, LevelChoice>) {
    const race = catalog.entries.get(draft.race)!;
    const band = settings.variedAges && draft.age !== "" ? ageBand(Number(draft.age), race.name) : undefined;
    const final = draft.base + (band?.levels ?? 0);
    const initial = catalog.entries.get(draft.initial)!;
    const racials = creationRaceGrants(catalog, race, draft);
    const plans = new Map<string, number>([[draft.initial, 1]]);
    const extraOriginItems = draft.specialOrigin && !["boticario", "espiao"].includes(draft.specialOrigin.origin)
        ? draft.specialOrigin.picks.filter(id => catalog.entries.has(id)) : [];
    const ids = new Set([...racials, ...draft.originPowers, ...extraOriginItems, draft.duploAbility?.id ?? "", draft.duploSpell ?? "", draft.versatilePower, ...draft.ageComplications, draft.adultPower, draft.complication, draft.complicationPower, ...draft.granted,
        ...classAbilities(catalog, initial.name, 1), ...classDecisionItems(draft.initialDecisions)].filter(Boolean));
    draft.spellPowers = startingSpellPowers(catalog, draft, STARTING_SPELL_POWER_SLOTS);
    for (const pick of draft.spellPowers) ids.delete(pick.powerId);
    const attrs = Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, draft.traits[key] + racialBonus(race, draft, key)
        + (band?.attributes?.[key] ?? 0) + Number(draft.aspiranteAttribute === key)]));
    const increases: Record<string, number> = {};
    const classPlan = initialClassSkills(initial);
    const trained = new Set([...classPlan.fixed, ...classDecisionTraining(catalog, draft.initialDecisions), ...draft.classSkills, ...draft.alternatives, ...draft.extraSkills,
        ...draft.versatile, ...(draft.golem.skills ?? []), ...ancestryBenefitSkill(draft.ancestry), ...draft.originTrained]);
    const hasSunnary = (powers: string[]) => powers.some(id => normalize(catalog.entries.get(id)?.name ?? "") === "alimento da alma");
    const originTrain = trained.has("cozi");
    if (hasSunnary(draft.granted)) trained.add("cozi");
    if (draft.trade && trained.delete("ofic")) trained.add(draft.trade);
    if (draft.originPowers.some(id => isDesertor(catalog.entries.get(id)!))) trained.add("guer");
    draft.boundPowerOptions = [...ids].flatMap(id => {
        const target = draft.startingPowerOptions[id];
        if (!target || !powerOptionKind(catalog.entries.get(id)?.name ?? "")) return [];
        ids.delete(id);
        return [{ id, target }];
    });
    const pickedOptions = (kind: NonNullable<ReturnType<typeof powerOptionKind>>) => draft.boundPowerOptions
        .filter(({ id }) => powerOptionKind(catalog.entries.get(id)?.name ?? "") === kind).map(({ target }) => target);
    const additionalContext = (): PowerOptionContext => {
        const profile = classProficiencies(initial.name);
        const abilities = abilityProficiencies(knownPowers());
        return { trained: new Set([...trained, ...pickedOptions("training")]), focused: pickedOptions("focus"),
            proficiencies: [...profile.weapons, ...profile.armor, ...abilities.weapons, ...abilities.armor, ...pickedOptions("proficiency"),
                ...(draft.originPowers.some(id => isDesertor(catalog.entries.get(id)!)) ? ["esc"] : [])] };
    };
    const powerAccess = {
        get paladinDevotion() { return devotionPowerAccess(catalog, draft.deity).paladinDevotion; },
        get deity() { return devotionPowerAccess(catalog, draft.deity).deity; },
        get shieldProficiency() { return classProficiencies(initial.name).armor.includes("esc")
            || abilityProficiencies(knownPowers()).armor.includes("esc") || pickedOptions("proficiency").includes("esc")
            || draft.originPowers.some(id => isDesertor(catalog.entries.get(id)!)); },
        get specialistSchools() { return draft.specialistSchool ? [draft.specialistSchool] : []; },
    };
    const knownPowers = () => new Set([...ids, ...draft.spellPowers.map(pick => pick.powerId), ...draft.boundPowerOptions.map(pick => pick.id)]
        .map(id => normalize(catalog.entries.get(id)?.name ?? "")));
    const acquiredSpells = () => draft.acquisitions.flatMap(({ id, targets }) => {
        const kind = acquisitionKind(catalog.entries.get(id)?.name ?? "", catalog.entries.get(id)?.subtype);
        if (kind !== "spark" && kind !== "totem" && kind !== "tattoo" && kind !== "song") return [];
        return (targets ?? []).flatMap((target, index) => {
            const spell = catalog.entries.get(target);
            return spell ? [{ ...spell, uuid: acquisitionSpellKey(id, index) }] : [];
        });
    });
    const spellEntries = () => [...catalog.list(entry => entry.type === "magia" && ids.has(entry.uuid)), ...acquiredSpells()];
    const knownSpellOptions = () => spellCards(spellEntries());
    const acquisitionContext = (): AcquisitionContext => {
        const context = additionalContext();
        const powers = [...knownPowers()];
        const profile = classProficiencies(initial.name);
        const distorted = new Set(draft.acquisitions.filter(({ id }) => acquisitionKind(catalog.entries.get(id)?.name ?? "", catalog.entries.get(id)?.subtype) === "distortion")
            .flatMap(({ targets }) => targets ?? []));
        return { trained: context.trained, proficiencies: context.proficiencies ?? [], intelligence: attrs.int,
            namedWeapons: [...profile.namedWeapons, ...abilityProficiencies(powers).namedWeapons].join("; "), powers,
            spells: spellEntries().map(entry => {
                const spell = catalogSpell(entry);
                return distorted.has(spell.id) ? { ...spell, school: "nec" } : spell;
            }),
            focusedWeapons: draft.acquisitions.filter(({ id }) => acquisitionKind(catalog.entries.get(id)?.name ?? "", catalog.entries.get(id)?.subtype) === "weapon")
                .flatMap(({ targets }) => (targets ?? []).map(id => ({ id, name: normalize(catalog.entries.get(id)?.name ?? "") }))),
        };
    };
    draft.acquisitions = [];
    const startingContext = acquisitionContext();
    for (const id of ids) if (acquisitionKind(catalog.entries.get(id)?.name ?? "", catalog.entries.get(id)?.subtype)) {
        draft.acquisitions.push({ id, targets: draft.startingAcquisitions[id], context: startingContext, devotion: draft.granted.includes(id) });
    }
    const configureExtraPower = async (entry: CatalogEntry) => {
        if (!acquisitionKind(entry.name, entry.subtype)) return true;
        const context = acquisitionContext();
        const selection: AcquisitionSelections = {};
        if (!await walk(acquisitionSteps(catalog, "Criar personagem", () => [entry.uuid], () => context, () => selection, () => {}))) return false;
        draft.acquisitions.push({ id: entry.uuid, targets: selection[entry.uuid], context });
        return true;
    };
    const chooseSchool = () => chooseSpecialistSchool("Criar personagem", school => { draft.specialistSchool = school; }, draft.specialistSchool);
    const chooseMaster = () => chooseMasterSchool("Criar personagem", powerAccess.specialistSchools,
        school => { draft.masterSchool = school; }, draft.masterSchool);
    const applyKnightExchange = () => {
        const known = knownPowers();
        if (!known.has(CAVALEIRO_BANDIDO)) return;
        const sneak = classAbilities(catalog, "Ladino", 1).find(id => normalize(catalog.entries.get(id)?.name ?? "") === "ataque furtivo");
        if (sneak && !known.has("ataque furtivo")) ids.add(sneak);
        for (const id of ids) {
            const entry = catalog.entries.get(id);
            if (entry?.category === "ability" && ABANDONED_KNIGHT_ABILITIES.includes(normalize(entry.name))) ids.delete(id);
        }
    };
    let almaLivre: AlmaLivre | undefined = knownPowers().has(ALMA_LIVRE) && draft.almaLivreDonor ? { donor: draft.almaLivreDonor } : undefined;
    const koboldTalentTiers = ["kobold", "kobolds"].includes(normalize(race.name)) ? [] as number[] : undefined;
    const resolvePowerGrant = async (entry: CatalogEntry, className: string, classLevel: number, level: number, canCast: boolean) => {
        let parent = entry;
        let grant = classPowerGrant(parent.name, className, classLevel, level);
        const context = { ...powerAccess, canCast };
        while (grant) {
            const options = grantedClassPowerOptions(catalog, grant, level, knownPowers(), attrs, trained, context);
            if (!options.some(option => !option.restriction)) {
                if (grant.powerPrefix) return true;
                ui.notifications.warn(`Nenhum poder elegível para ${parent.name}. Revise os pré-requisitos e tente novamente.`);
                return false;
            }
            let chosen = "";
            const action = await chooseGrantedClassPower("Criar personagem", parent.name, options, "", id => { chosen = id; });
            if (action !== "next") return false;
            ids.add(chosen);
            parent = catalog.entries.get(chosen)!;
            if (!await configureExtraPower(parent)) return false;
            if (isSchoolSpecialist(parent) && await chooseSchool() !== "next") return false;
            if (isSchoolMaster(parent) && await chooseMaster() !== "next") return false;
            grant = classPowerGrant(parent.name, parent.subtype, grant.level, level);
        }
        return true;
    };
    const startingPowers = new Set(ids);
    const startingGrants = [...ids].map(id => catalog.entries.get(id))
        .filter((entry): entry is CatalogEntry => Boolean(entry && (normalize(entry.name) === "diferentao"
            || entry.category === "concedido" && classPowerGrant(entry.name, initial.name, 1, 1))));
    if (draft.specialOrigin?.origin === "futura lenda") for (const id of draft.specialOrigin.picks) {
        const entry = catalog.entries.get(id);
        if (entry && classPowerGrant(entry.name, initial.name, 1, 1)) startingGrants.push(entry);
    }
    for (const entry of startingGrants) {
        if (!await resolvePowerGrant(entry, initial.name, 1, 1, Boolean(spellAllowance(initial.name, 1)?.count))) return;
    }
    if (!draft.specialistSchool && [...ids].some(id => isSchoolSpecialist(catalog.entries.get(id))) && await chooseSchool() !== "next") return;
    const spellTraditions = new Map<string, "arc" | "div">();
    const spellClasses = new Map<string, string>();
    const spellAttributes = new Map<string, Attribute>();
    for (const id of [...draft.originPowers, ...extraOriginItems]) {
        const spell = catalog.entries.get(id);
        if (spell?.type === "magia") spellTraditions.set(id, spell.category === "div" ? "div" : "arc");
    }
    if (draft.duploSpell && draft.duploAbility?.casting) {
        spellTraditions.set(draft.duploSpell, draft.duploAbility.casting.type);
        spellClasses.set(draft.duploSpell, normalize(draft.duploAbility.className));
    }
    const spellSchools: Record<string, string[]> = draft.initialDecisions.schools ? { [normalize(initial.name)]: draft.initialDecisions.schools } : {};
    const classDecisions: Record<string, ClassDecisions> = { [normalize(initial.name)]: draft.initialDecisions };
    const learn = (choice: LevelChoice) => {
        const className = catalog.entries.get(choice.classId)?.name ?? "";
        const classLevel = plans.get(choice.classId) ?? 1;
        const context = levelAcquisitionContext(catalog, className, classLevel, choice, acquisitionContext());
        const newGrants = choice.devotion?.granted.filter(id => !draft.granted.includes(id)) ?? [];
        const earned = [...levelGrantedItems(catalog, className, classLevel, choice, knownPowers()), ...newGrants];
        if (choice.devotion) {
            for (const id of draft.granted) if (!choice.devotion.granted.includes(id)) ids.delete(id);
            draft.acquisitions = draft.acquisitions.filter(pick => !pick.devotion || choice.devotion!.granted.includes(pick.id));
            draft.deity = choice.devotion.key;
            draft.devotionEnergy = choice.devotion.energy;
            draft.granted = choice.devotion.granted;
            if (hasSunnary(draft.granted)) trained.add("cozi");
            else if (!originTrain) trained.delete("cozi");
            for (const id of draft.granted) ids.add(id);
        }
        almaLivre = choice.almaLivre ?? almaLivre;
        if (choice.specialistSchool) draft.specialistSchool = choice.specialistSchool;
        if (choice.masterSchool) draft.masterSchool = choice.masterSchool;
        if (choice.koboldTalentTier !== undefined) koboldTalentTiers?.push(choice.koboldTalentTier);
        const spells = learnedSpells(choice);
        const kind = spellPowerKind(catalog.entries.get(choice.power));
        if (kind && choice.spellPowerTarget) draft.spellPowers.push({ kind, powerId: choice.power, spellId: choice.spellPowerTarget });
        if (choice.powerOption) draft.boundPowerOptions.push({ id: choice.power, target: choice.powerOption });
        for (const id of levelGrantedItems(catalog, className, classLevel, choice)) if (id !== choice.power || !kind && !choice.powerOption) ids.add(id);
        for (const id of new Set(earned)) if (Object.hasOwn(choice.acquisitions ?? {}, id)) {
            draft.acquisitions.push({ id, targets: choice.acquisitions![id], context, devotion: newGrants.includes(id) });
        }
        applyKnightExchange();
        const casting = spellAllowance(className, classLevel, choice.castingPath);
        for (const id of spells) {
            spellTraditions.set(id, learnedSpellTradition(choice, catalog, id, casting?.type ?? "div"));
            spellClasses.set(id, normalize(className));
            spellAttributes.set(id, spellcastingAttribute(className, choice.castingPath));
        }
        for (const skill of classDecisionTraining(catalog, choice)) trained.add(skill);
        const decisions = decisionData(choice);
        if (Object.keys(decisions).length) {
            const past = classDecisions[normalize(className)] ?? EMPTY_CLASS_DECISIONS();
            classDecisions[normalize(className)] = { ...past, ...decisions, milestones: { ...past.milestones, ...decisions.milestones },
                terrains: { ...past.terrains, ...decisions.terrains }, companionTricks: { ...past.companionTricks, ...decisions.companionTricks }, capturedPowers: { ...past.capturedPowers, ...decisions.capturedPowers } };
        }
        if ((choice.schools?.length ?? 0) >= 3) spellSchools[normalize(className)] = choice.schools!;
        const attribute = ATTRIBUTE_KEYS.find(key => key === choice.attribute);
        if (attribute && isAttributeIncrease(catalog.entries.get(choice.power))) {
            attrs[attribute]++;
            draft.attributeIncreases.push({ attribute, level: [...plans.values()].reduce((sum, count) => sum + count, 0) });
        }
        for (const attribute of choice.bonusAttributes ?? []) {
            attrs[attribute]++;
            increases[attribute] = (increases[attribute] ?? 0) + 1;
        }
    };
    const choices = (classCounts: ReadonlyMap<string, number>, level: number, options: Option[], preselected?: LevelChoice) => {
        const necromancy = [...spellClasses].filter(([, klass]) => klass === "necromante");
        return chooseLevel({ catalog,
        classes: options, classCounts, level, known: knownPowers(), attrs, trained: new Set(additionalContext().trained),
        title: `Criar personagem · Nível ${level} de ${final}`, lockPhysical: band?.lockPhysical,
        schools: spellSchools, decisions: classDecisions, preselected, draft: levels.get(level), divineCircle: catalog.deities.get(draft.deity)?.minor?.status,
        powerAccess: { ...powerAccess, almaLivre, canCast: [...classCounts].some(([id, count]) => classCanCastSpells(catalog.entries.get(id)!.name, count)) },
        koboldTalentTiers,
        attributeIncreases: draft.attributeIncreases,
        knownSpellOptions: knownSpellOptions(), spellPowerTargets: draft.spellPowers,
        powerOptionContext: additionalContext(),
        acquisitionContext: acquisitionContext(),
        requiredSpells: level === 1 ? draft.spellPowers.filter(pick => pick.kind === "focus" && !ids.has(pick.spellId)
            && !acquiredSpells().some(entry => entry.uuid === pick.spellId)).map(pick => pick.spellId) : undefined,
        necromancy: { total: necromancy.length, necromancy: acquisitionContext().spells.filter(spell => spell.school === "nec" && spellClasses.get(spell.id) === "necromante").length },
        ...(preselected ? {} : { devotion: { key: draft.deity, granted: draft.granted, energy: draft.devotionEnergy, race: race.name,
            classes: [...classCounts.keys()].map(id => catalog.entries.get(id)!.name), freeDevotion: settings.freeDevotion } }),
        });
    };
    if (spellAllowance(initial.name, 1) || normalize(initial.name) === "arcanista") {
        const grantedClassPowers = [...ids].filter(id => !startingPowers.has(id) || draft.specialOrigin?.origin === "futura lenda" && draft.specialOrigin.picks.includes(id));
        const saved = levels.get(1);
        const previous = saved?.classId === draft.initial ? saved : undefined;
        const first = await choices(new Map(), 1, entryOptions([initial]), { ...previous, ...draft.initialDecisions, classId: draft.initial,
            power: "", spells: previous?.spells ?? [], attribute: "", grantedClassPowers });
        if (!first) return;
        levels.set(1, structuredClone(first));
        learn(first);
    }
    const classes = entryOptions(playerClassEntries(catalog));
    for (let level = 2; level <= final; level++) {
        const choice = await choices(plans, level, classes);
        if (!choice) return;
        levels.set(level, structuredClone(choice));
        const classLevel = (plans.get(choice.classId) ?? 0) + 1;
        plans.set(choice.classId, classLevel);
        learn(choice);
    }
    if ([...ids].some(id => isCosmopolitan(catalog.entries.get(id)))) {
        const known = knownPowers();
        const allowed = new Map<string, CatalogEntry>();
        const availableIncreases = availableAttributeIncreases(catalog, draft.attributeIncreases, final, band?.lockPhysical);
        const availableSpellTargets = (kind: SpellPowerTarget["kind"]) => eligibleSpellPowerTargets(kind, knownSpellOptions(), draft.spellPowers);
        for (const [classId, level] of plans) {
            const name = catalog.entries.get(classId)!.name;
            for (const entry of powerChoices(catalog, name, level, final, known, attrs, trained, entry =>
                (entry.category === "geral" || level >= 2) && normalize(entry.subtype) !== "tormenta"
                && (isAttributeIncrease(entry) ? availableIncreases.length > 0 : spellPowerKind(entry) === "focus" || !known.has(normalize(entry.name))),
                { ...powerAccess, canCast: [...plans].some(([id, count]) => classCanCastSpells(catalog.entries.get(id)!.name, count)) })) {
                const kind = spellPowerKind(entry);
                const option = powerOptionKind(entry.name);
                if ((!kind || availableSpellTargets(kind).length) && (!option || powerOptionTargets(option, additionalContext()).length)) allowed.set(entry.uuid, entry);
            }
        }
        const raise = [...allowed.values()].find(isAttributeIncrease);
        const eligibleAttributes = attributes.filter(option => availableIncreases.some(key => key === option.value));
        let increase = "";
        const options = [...allowed.values()].map(entry => entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry));
        const action = await step({ title: "Criar personagem · Cosmopolita",
            content: `<p>Escolha um poder geral ou de uma classe em que tenha pelo menos dois níveis.</p>
                ${cardPicker("cosmopolitan", "Poder de Cosmopolita", options, draft.cosmopolitanPower)}
                ${raise ? `<div data-raise hidden>${select("attribute", "Atributo a aumentar", eligibleAttributes, "")}</div>` : ""}`,
            setup(root) {
                const field = root.querySelector<HTMLElement>("[data-raise]");
                const sync = () => { if (field) field.hidden = root.querySelector<HTMLInputElement>("[name=cosmopolitan]:checked")?.value !== raise?.uuid; };
                root.querySelector(".builder-card-picker")?.addEventListener("change", sync);
                sync();
                return wireCardPickers(root);
            },
            save(data) { draft.cosmopolitanPower = value(data, "cosmopolitan"); increase = value(data, "attribute"); },
            validate() {
                if (!allowed.has(draft.cosmopolitanPower)) return "Escolha um poder elegível.";
                if (draft.cosmopolitanPower === raise?.uuid && !eligibleAttributes.some(option => option.value === increase)) return "Escolha o atributo do poder.";
            },
        });
        if (action !== "next") return;
        const chosenPower = catalog.entries.get(draft.cosmopolitanPower)!;
        const spellPower = spellPowerKind(chosenPower);
        if (spellPower) {
            const result = await chooseSpellPowerTarget(spellPower, availableSpellTargets(spellPower), "Criar personagem",
                spellId => { draft.spellPowers.push({ kind: spellPower, powerId: draft.cosmopolitanPower, spellId, slot: "cosmopolitan" }); });
            if (result !== "next") return;
        } else if (powerOptionKind(chosenPower.name)) {
            const result = await choosePowerOption("Criar personagem", chosenPower.name, additionalContext(), draft.startingPowerOptions[chosenPower.uuid], target => {
                draft.startingPowerOptions[chosenPower.uuid] = target;
                draft.boundPowerOptions.push({ id: chosenPower.uuid, target });
            });
            if (result !== "next") return;
        } else ids.add(draft.cosmopolitanPower);
        if (!await configureExtraPower(chosenPower)) return;
        if (isSchoolSpecialist(chosenPower) && await chooseSchool() !== "next") return;
        if (isSchoolMaster(chosenPower) && await chooseMaster() !== "next") return;
        if (normalize(chosenPower.name) === ALMA_LIVRE) {
            const result = await chooseAlmaLivreClass(catalog, "Criar personagem", donor => { almaLivre = { donor }; });
            if (result !== "next") return;
        }
        const equivalentLevel = Math.max(0, ...[...plans].filter(([id]) => {
            const name = catalog.entries.get(id)?.name ?? "";
            return normalize(chosenPower.subtype) === classPowerGroup(name) || normalize(chosenPower.subtype) === normalize(name);
        }).map(([, level]) => level));
        if (!await resolvePowerGrant(chosenPower, chosenPower.subtype, equivalentLevel, final, spellTraditions.size > 0)) return;
        applyKnightExchange();
        const raisedAttribute = ATTRIBUTE_KEYS.find(key => key === increase);
        if (draft.cosmopolitanPower === raise?.uuid && raisedAttribute) draft.cosmopolitanIncrease = { attribute: raisedAttribute, level: final };
    }
    let wynllaSpell: string | null = null;
    if ([...ids].some(id => isWynllaPower(catalog.entries.get(id)!))) {
        const options = catalog.list(entry => ids.has(entry.uuid) && isWynllaSpellChoice({
            type: entry.type, system: entry.system,
            flags: { [MODULE_ID]: { spellTradition: spellTraditions.get(entry.uuid) } },
        }));
        if (!options.length) { ui.notifications.warn("Presente de Wynlla exige uma magia arcana conhecida de 1º círculo."); return; }
        wynllaSpell = await chooseWynllaSpell(entryOptions(options));
        if (!wynllaSpell) return;
    }
    const account = () => {
        const { slots, defaults } = equipmentKit();
        const funds = startingFunds(final, draft.equipment.startingRoll?.total ?? 0, settings.startingMoneyMultiplier);
        return equipmentAccount(funds, selectedKit(slots, defaults, draft.equipment), draft.equipment);
    };
    const assemble = async () => {
        const selection = account();
        const assembly = await prepareCharacter(catalog, draft, plans, [...ids], increases, band, spellTraditions, spellClasses, spellAttributes, spellSchools, classDecisions, wynllaSpell, almaLivre, koboldTalentTiers);
        await configureStartingGift(catalog, initial.name, draft.equipment, assembly.grants);
        assembly.actorSource.system.dinheiro = startingCoins(selection.balance);
        const equipment = await Promise.all([...selection.kept, ...selection.purchases].map(async line => {
            const item = await catalog.item(line.entry.uuid);
            item._id = randomID();
            item.system.qtd = (Number(item.system.qtd) || 1) * line.quantity;
            if (line.label) item.name = line.label;
            const price = itemPrice(line.entry);
            if (price != null) item.system.preco = price / 100;
            applyEquipmentUpgrades(item, line.entry, equipmentLineUpgrades(line, draft.equipment));
            return item;
        }));
        assembly.grants.push(...equipment);
        return assembly;
    };
    const classComplication = Boolean(catalog.entries.get(draft.complication)?.subtype);
    const suspended = classComplication && !qualifiesForClassComplicationPower(plans.get(draft.initial) ?? 0, final);
    return { working: draft, final, plans, race, band, trained, suspended, spellSchools, get balance() { return account().balance; }, assemble };
}

export interface CharacterAssembly {
    actorSource: {
        items: ItemSource[];
        effects: Record<string, unknown>[];
        system: { dinheiro?: { tp: number; tc: number } } & Record<string, unknown>;
    } & Record<string, unknown>;
    grants: ItemSource[];
    deityItem?: ItemSource;
}

async function prepareCharacter(catalog: CharacterCatalog, draft: Draft, plans: Map<string, number>, ids: string[], increases: Record<string, number>, band: ReturnType<typeof ageBand>, spellTraditions: ReadonlyMap<string, "arc" | "div">, spellClasses: ReadonlyMap<string, string>, spellAttributes: ReadonlyMap<string, Attribute>, spellSchools: Record<string, string[]>, classDecisions: Record<string, ClassDecisions>, wynllaSpell: string | null, almaLivre?: AlmaLivre, koboldTalentTiers?: number[]): Promise<CharacterAssembly> {
    const race = catalog.entries.get(draft.race)!;
    const initial = catalog.entries.get(draft.initial)!;
    const origin = catalog.origins.get(draft.origin)!;
    const raceItem = await catalog.item(draft.race);
    const raceIds = new Map(creationRaceGrants(catalog, race, draft).map(id => [id, randomID()]));
    raceItem._id = randomID();
    raceItem.flags = { ...raceItem.flags, tormenta20: { ...raceItem.flags?.tormenta20, grantedItems: [...raceIds.values()] } };
    configureRaceItem(raceItem, draft.raceSelection);
    storeGolemSelection(raceItem, draft.golem);
    if (draft.ancestry.choice) (raceItem.flags ??= {})[MODULE_ID] = { ...raceItem.flags[MODULE_ID], ancestryBenefit: draft.ancestry };
    const heritageSize = inheritedSize(catalog, draft.ancestry);
    const initialClassId = randomID();
    const classes = await Promise.all([...plans].map(async ([id, count]) => {
        const item = await catalog.item(id);
        item._id = id === draft.initial ? initialClassId : randomID();
        Object.assign(item.system, { niveis: count, inicial: id === draft.initial });
        return item;
    }));
    const equipment = new Set<string>();
    const deserter = ids.some(id => isDesertor(catalog.entries.get(id)!));
    if (deserter) {
        for (const name of ["Brunea", "Escudo Pesado", "Espada Bastarda", "Ração de Viagem"]) {
            const entry = catalog.list(item => normalize(item.name) === normalize(name) && item.type !== "poder" && isStartingEquipment(item))[0];
            if (entry) equipment.add(entry.uuid);
        }
    }
    const addStartingItem = (name: string) => {
        const entry = catalog.list(item => item.type !== "poder" && normalize(item.name) === normalize(name))[0];
        if (entry) equipment.add(entry.uuid);
    };
    if (draft.cosmopolitanPower) ["Equipamento de Viagem", "Traje de viajante", "Item artístico de origem cultural indefinida"].forEach(addStartingItem);
    if (normalize(origin.name) === "aspirante a heroi" && origin.powers.some(id => ids.includes(id))) ["Essência de Mana", "Mochila de Aventureiro"].forEach(addStartingItem);
    const sourceIds = new Map([...new Set([...ids, ...equipment])].map(id => [id, raceIds.get(id) ?? randomID()]));
    const cosmopolitanSpellPowerId = draft.spellPowers.some(pick => pick.slot === "cosmopolitan") ? randomID() : undefined;
    const complicationId = catalog.entries.get(draft.complication)?.subtype ? sourceIds.get(draft.complication) : undefined;
    const grants = await Promise.all([...sourceIds].map(async ([id, localId]) => {
        const item = draft.cosmopolitanIncrease && id === draft.cosmopolitanPower
            ? await attributeIncreaseItem(catalog, draft.cosmopolitanIncrease) : await catalog.item(id);
        item._id = localId;
        if (raceIds.has(id)) {
            configureRacialItem(item, draft.raceSelection, catalog, race);
            configureGolemGrant(item, id, race, draft.golem, catalog);
            describeAncestryBenefit(item, race, draft.ancestry, catalog, skillLabel);
            if (draft.ambition && normalize(item.name) === "ambicao herdada") {
                const chosen = catalog.entries.get(draft.ambition)?.name;
                if (chosen) item.system.description = { ...item.system.description,
                    value: `<p><strong>Poder escolhido</strong> · ${escapeHtml(chosen)}</p>${item.system.description?.value ?? ""}` };
            }
            if (heritageSize && id === draft.ancestry.power) {
                for (const effect of item.effects ?? []) {
                    if (Array.isArray(effect.changes)) effect.changes = effect.changes.filter(change => change.key !== "system.tracos.tamanho");
                }
            }
        }
        if (draft.granted.includes(id)) item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], [DEVOTION_GRANT]: draft.deity } };
        bindSchoolSpecialist(item, draft.specialistSchool);
        bindSchoolMaster(item, draft.masterSchool, draft.specialistSchool ? [draft.specialistSchool] : []);
        const special = draft.specialOrigin;
        if (special?.picks.includes(id) && item.type === "magia" && item.system.resistencia) {
            item.system.resistencia.atributo = special.origin === "estudante da academia" ? "int"
                : special.origin === "tamalu" ? "sab" : special.attribute ?? item.system.resistencia.atributo;
        }
        if (special && origin.powers.includes(id) && origin.fixed) {
            const summary = specialOriginSummary(catalog, special);
            item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], originBenefit: special } };
            if (summary) item.system.description = { ...item.system.description, value: `${item.system.description?.value ?? ""}<p>${escapeHtml(summary)}</p>` };
            if (special.origin === "espiao") {
                const chosenSkill = special.picks[0];
                const label = skills.find(skill => skill.value === chosenSkill)?.label;
                item.system.description.value += `<p>${escapeHtml(label)} pode usar Carisma como atributo-chave.</p>`;
            }
        }
        if (draft.duploAbility?.id === id) applyDuploAbility(item, draft.duploAbility);
        if (draft.duploSpell === id && draft.duploAbility?.casting && item.system.resistencia) {
            item.system.resistencia.atributo = draft.duploAbility.casting.attribute;
        }
        if (deserter && normalize(item.name) === "racao de viagem") item.system.qtd = 10;
        if (deserter && normalize(item.name) === "brunea") item.name = "Brunea (símbolo raspado)";
        const tradition = spellTraditions.get(id);
        const spellAttribute = spellAttributes.get(id);
        if (spellAttribute && item.system.resistencia) item.system.resistencia.atributo = spellAttribute;
        const bound = wynllaSpell && isWynllaPower(item) ? sourceIds.get(wynllaSpell) : undefined;
        const cosmopolitan = isCosmopolitan(catalog.entries.get(id)) ? sourceIds.get(draft.cosmopolitanPower) ?? cosmopolitanSpellPowerId : undefined;
        const aspirante = isAspiranteHeroiPoder(item) ? draft.aspiranteAttribute : "";
        const complication = id === draft.complicationPower && complicationId ? {
            complicationId, classId: initialClassId, classSource: draft.initial,
        } : undefined;
        if (tradition || bound || cosmopolitan || aspirante || complication) item.flags = { ...item.flags, [MODULE_ID]: {
            ...item.flags?.[MODULE_ID], ...(tradition ? { spellTradition: tradition, builderSpellClass: spellClasses.get(id) } : {}), ...(bound ? { [WYNLLA_SPELL_FLAG]: bound } : {}),
            ...(cosmopolitan ? { cosmopolitanPowerId: cosmopolitan } : {}),
            ...(aspirante ? { [ASPIRANTE_ATTRIBUTE_FLAG]: aspirante } : {}),
            ...(complication ? { [COMPLICATION_POWER_FLAG]: complication } : {}),
        } };
        return item;
    }));
    for (const increase of draft.attributeIncreases) {
        const item = await attributeIncreaseItem(catalog, increase);
        item._id = randomID();
        grants.push(item);
    }
    for (const { id, target } of draft.boundPowerOptions) {
        const item = await catalog.item(id);
        item._id = randomID();
        bindPowerOption(item, target);
        if (complicationId && id === draft.complicationPower && target === draft.startingPowerOptions[id]) {
            (item.flags ??= {})[MODULE_ID] = { ...item.flags[MODULE_ID],
                [COMPLICATION_POWER_FLAG]: { complicationId, classId: initialClassId, classSource: draft.initial } };
        }
        grants.push(item);
    }
    const configured = new Set<string>();
    for (const pick of draft.acquisitions) {
        const first = grants.find(item => item._id === sourceIds.get(pick.id));
        if (!first) continue;
        const power = configured.has(pick.id) ? { ...await catalog.item(pick.id), _id: randomID() } : first;
        if (power !== first) grants.push(power);
        configured.add(pick.id);
        let spellIndex = 0;
        await configureAcquisition({ catalog, power, selections: pick.targets, context: pick.context, grants,
            nextId() {
                const id = randomID();
                sourceIds.set(acquisitionSpellKey(pick.id, spellIndex++), id);
                return id;
            },
            findSpell(id) {
                const target = grants.find(item => item._id === sourceIds.get(id));
                return target?._id ? { id: target._id, school: target.system.escola, pending: target } : undefined;
            } });
    }
    for (const pick of draft.spellPowers) {
        const power = await catalog.item(pick.powerId);
        const target = sourceIds.get(pick.spellId);
        if (!target) throw new Error("A magia vinculada ao poder precisa ser aprendida na criação.");
        power._id = pick.slot === "cosmopolitan" ? cosmopolitanSpellPowerId : randomID();
        bindSpellPower(power, target);
        if (pick.slot === "complication" && complicationId) {
            power.flags![MODULE_ID][COMPLICATION_POWER_FLAG] = { complicationId, classId: initialClassId, classSource: draft.initial };
        }
        grants.push(power);
    }
    for (const power of grants.filter(item => item.type === "poder")) await appendMinorSpells(catalog, power, grants, randomID);
    grants.push(...await racialSpells(catalog, race, draft.raceSelection, grants));
    await appendGolemSpell(catalog, draft.golem, grants);
    const deityItem = await devotionItemSource(catalog, draft.deity, draft.devotionEnergy);
    const profile = classProficiencies(initial.name);
    const skillsGranted = abilityProficiencies(grants.filter(item => item.type === "poder").map(item => item.name));
    const awakened = awakenGolemKind(race);
    const selectedSize = awakened ? golemSize(draft.golem) : duendeSize(race, draft.raceSelection) ?? heritageSize;
    const raceType = awakened || /^yi?dishan$/.test(normalize(race.name)) ? "con" : normalize(race.name) === "osteon" ? "mor" : undefined;
    const baseSize = selectedSize ?? Array.from(raceItem.system.tamanho ?? [])[0] as string | undefined;
    const walking = awakened ? golemMovement(draft.golem.chassis).base : duendeMovement(duendeSize(race, draft.raceSelection));
    const sizes = ["min", "peq", "med", "gra", "eno", "col"];
    const size = sizes[Math.max(0, sizes.indexOf(baseSize ?? "med") - Number(!!band?.smaller))] ?? "med";
    const tokenSize = (awakened || heritageSize) && size === "gra" ? { width: 2, height: 2 } : {};
    const effects = ageEffect(band);
    if (draft.raceSelection.random && normalize(race.name) === "duende") effects.push({ name: "Sonhos Malucos", type: "base", transfer: false,
        changes: [{ key: "system.attributes.pm.bonus.total", mode: 2, value: "2" }] });
    const actorSource: CharacterAssembly["actorSource"] = { name: draft.name, type: "character", ...(draft.image ? { img: draft.image } : {}),
        prototypeToken: { actorLink: true, ...tokenSize, ...(draft.token ? { texture: { src: draft.token } } : {}) },
        flags: { [MODULE_ID]: {
            characterCreation: { age: draft.age === "" ? null : Number(draft.age), ageBand: band?.name ?? null, baseLevel: draft.base, origin: draft.origin, ageChoices: draft.ageComplications, nativeWynlla: draft.nativeWynlla,
                ...([...plans.values()].reduce((total, count) => total + count, 0) === 1 && draft.equipment.startingRoll ? { moneyRollId: draft.equipment.startingRoll.id } : {}),
                ...(draft.attributeSelection.rolled ? { attributeRollId: draft.attributeSelection.rolled.id } : {}),
                ...(draft.raceSelection.randomId ? { duendeRollId: draft.raceSelection.randomId } : {}) },
            [CHARACTER_SCHOOLS_FLAG]: spellSchools,
            [CLASS_DECISIONS_FLAG]: classDecisions,
            ...(draft.devotionEnergy ? { [DEVOTION_ENERGY]: draft.devotionEnergy } : {}),
            ...(almaLivre ? { [ALMA_LIVRE_FLAG]: almaLivre } : {}),
            ...(koboldTalentTiers ? { [KOBOLD_TALENTS_FLAG]: koboldTalentTiers } : {}),
            ...(classDecisions.arcanista?.dragonElement ? { [LINHAGEM_DRACONICA_ELEMENT_FLAG]: classDecisions.arcanista.dragonElement } : {}),
            ...(spellSchools.magimarcialista ? { [MAGIMARCIAL_SCHOOLS_FLAG]: spellSchools.magimarcialista } : {}),
        } },
        system: { detalhes: { raca: race.name, ...(raceType ? { tipo: raceType } : {}), origem: draft.origin === GOLEM_PURPOSE || band?.originLimit === 0 ? "" : origin.name,
            divindade: devotionLabel(catalog, draft.deity) },
            atributos: Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, { base: draft.traits[key] + (band?.attributes?.[key] ?? 0) + (increases[key] ?? 0), racial: racialBonus(race, draft, key) }])),
            ...(walking ? { attributes: { movement: { walk: { base: walking } } } } : {}),
            ...(draft.specialOrigin?.origin === "espiao" ? { pericias: { [draft.specialOrigin.picks[0]]: { atributo: "car" } } } : {}),
            tracos: { tamanho: size, profArmas: { value: [...new Set([...profile.weapons, ...skillsGranted.weapons])],
                custom: [...new Set([...profile.namedWeapons, ...skillsGranted.namedWeapons, ...(deserter ? ["Espada bastarda"] : [])])].join("; ") },
                profArmaduras: { value: [...new Set([...profile.armor, ...skillsGranted.armor, ...(deserter ? ["esc"] : [])])] } },
        }, items: [raceItem, ...classes], effects,
    };
    return { actorSource, grants, deityItem };
}

function acquisitionSpellKey(powerId: string, index: number): string {
    return `builder:power-spell:${powerId}:${index}`;
}

function skillTraining(trained: Set<string>): Record<string, unknown> {
    const updates: Record<string, unknown> = {};
    let custom = 0;
    for (const key of trained) {
        if (key.startsWith("trade:")) {
            updates[`system.pericias.ofi${++custom}`] = { label: `Ofício: ${key.slice(6)}`, atributo: "int", custom: true, st: true, treinado: true };
        } else updates[`system.pericias.${key}.treinado`] = true;
    }
    return updates;
}

export function previewCharacter(assembly: CharacterAssembly, updates: Record<string, unknown>, aspiranteAttribute = ""): CharacterActor | undefined {
    try {
        const { actorSource, grants, deityItem } = structuredClone(assembly);
        const id = String(actorSource._id ?? randomID());
        if (deityItem) {
            deityItem._id ??= randomID();
            grants.push(deityItem);
        }
        // A criação real equipa pelo fluxo normal do sistema e espelha efeitos transferíveis no ator.
        const legacy = (CONFIG as unknown as { ActiveEffect?: { legacyTransferral?: boolean } }).ActiveEffect?.legacyTransferral;
        for (const item of grants) {
            if (item.type === "equipamento") item.system.equipado = 0;
            if (legacy) for (const effect of item.effects ?? []) {
                if (effect.transfer === true) actorSource.effects.push({ ...effect, _id: randomID(), origin: `Actor.${id}.Item.${item._id}` });
            }
        }
        const aspirante = aspiranteAttribute ? grants.find(isAspiranteHeroiPoder) : undefined;
        if (aspirante) actorSource.effects.push(buildAspiranteAE(aspiranteAttribute, `Actor.${id}.Item.${aspirante._id}`));
        const heritage = grants.find(isHerancaDraconica);
        const effect = draconicHeritageEffect(heritage, grants.some(isEscamasElementais), heritage && `Actor.${id}.Item.${heritage._id}`);
        if (effect) actorSource.effects.push(effect);
        const ActorClass = actorClass();
        const preview = new ActorClass({ ...actorSource, _id: id, items: [...actorSource.items, ...grants] }, { temporary: true });
        preview.updateSource(updates);
        preview.reset();
        return preview;
    } catch (error) {
        warn("Não foi possível calcular a prévia da ficha", error);
        return undefined;
    }
}

async function persistCharacter({ actorSource, grants, deityItem }: CharacterAssembly, draft: Draft, trained: Set<string>): Promise<void> {
    const actor = await actorClass().create(actorSource);
    if (!actor) throw new Error("O Foundry não criou a ficha.");
    try {
        // Create the native skill map first. Sending a partial `pericias` map
        // when creating the Actor would replace the default untrained skills.
        if (trained.size) await actor.update(skillTraining(trained));
        const dragonElement = readLinhagemElement(actor);
        const configuredHeritage = grants.some(item => isHerancaDraconica(item) && draconicHeritageEffect(item, false));
        await embedCharacterItems(actor, grants, { t20BuilderLinhagem: Boolean(dragonElement), t20BuilderHeritage: configuredHeritage });
        if (dragonElement) await syncLinhagem(actor);
        if (configuredHeritage) await syncDraconico(actor);
        if (draft.aspiranteAttribute) {
            const aspirante = actor.items?.contents.find(isAspiranteHeroiPoder);
            if (aspirante) await applyAspirante(aspirante as Parameters<typeof applyAspirante>[0], draft.aspiranteAttribute);
        }
        if (deityItem) {
            await actor.createEmbeddedDocuments("Item", [{ ...deityItem }], { t20BuilderDeity: true });
            const patron = devotionRecord(actor);
            if (draft.deity === "nimb" && patron) await actor.createEmbeddedDocuments("ActiveEffect", [nimbDevotionEffect(patron)]);
        }
        actor.reset();
        const current = actor.system?.attributes;
        await actor.update({ "system.attributes.pv.value": current?.pv?.max ?? 0, "system.attributes.pm.value": current?.pm?.max ?? 0,
            "system.attributes.nivel.xp.value": actor.getLevelExp?.(Math.max(0, actor.nivel - 1)) ?? 0,
            [`flags.${MODULE_ID}.characterCreation.ready`]: true });
    } catch (error) {
        try { await actor.delete(); } catch (cleanup) { warn("Criador: ficha incompleta precisa de revisão", actor.id, cleanup); }
        throw error;
    }
    actor.sheet?.render(true);
}
