import { MODULE_ID } from "@/constants";
import { isDesertor } from "@/atlas/desertor";
import { chooseWynllaSpell } from "@/atlas/wynlla";
import { canCastArcaneClass, isWynllaPower, isWynllaSpellChoice, WYNLLA_ORIGINS, WYNLLA_SPELL_FLAG } from "@/atlas/wynlla-rules";
import { T20_SKILLS } from "@/hidden-test/skills";
import { warn } from "@/utils/logging";
import { CharacterCatalog, CUSTOM_ORIGIN, type CatalogEntry, type ItemSource } from "./catalog";
import { ageBand, ageSummary, ATTRIBUTE_KEYS, ATTRIBUTES, classSkills, HEAVY_CLASSES, MARTIAL_CLASSES, MAX_LEVEL, normalize, spellAllowance, zeroAttributes, type Attribute } from "./rules";
import { checklist, classAbilities, chooseLevel, entryOptions, learnedSpells, learnedSpellTradition, powerChoices, spellCards, value, values, type LevelChoice } from "./choices";
import { cardPicker, descriptionText, entryCard, wireCardPickers, type CardOption } from "./cards";
import { raceGrants, racialAttributeChoiceCount } from "./race-options";
import { chooseAttributes, initialAttributeSelection, type AttributeMethod } from "./attribute-step";
import { finishCreationWithRoll } from "./attribute-rolls";
import { escapeHtml, numberField, select, step, walk, type Option, type Step } from "./dialog";
import { CHARACTER_SCHOOLS_FLAG, MAGIMARCIAL_SCHOOLS_FLAG } from "./spell-schools";
import { allowsMinorDevotee, CETTE_OBLIGATIONS, isDivineClass } from "@/divindades/minor-catalog";
import { hasClass, worshipedMinorDeity } from "@/divindades/minor-runtime";
import { applyAspirante, ASPIRANTE_ATTRIBUTE_FLAG, buildAspiranteAE, isAspiranteHeroiPoder } from "@/aspirante-heroi";
import { COMPLICATION_POWER_FLAG, qualifiesForClassComplicationPower } from "./complications";
import { emptyEquipment, equipmentAccount, equipmentForClass, isStartingEquipment, selectedKit, startingCoins, startingFunds, tibar, type EquipmentDraft } from "./equipment-market";
import { marketStep, startingEquipmentStep } from "./equipment-step";
import { applyEquipmentUpgrades, emptyUpgrades, upgradeCost } from "./equipment-upgrades";
import { finishStartingMoneyRoll } from "./equipment-roll";
import { CLASS_DECISIONS_FLAG, classDecisionItems, classDecisionSteps, classDecisionTraining, decisionData, EMPTY_CLASS_DECISIONS, type ClassDecisions } from "./class-decisions";
import { LINHAGEM_DRACONICA_ELEMENT_FLAG, readLinhagemElement, syncLinhagem } from "@/linhagem-draconica";
import { applyDuploAbility, duploAbilities, duploSpells, isDuploFeerico, type DuploAbility } from "./duplo-feerico";

export const CREATION_SETTING = "characterCreation";
export interface CreationSettings { maxBase: number; variedAges: boolean; complications: boolean; attributeMethod: AttributeMethod; startingMoneyMultiplier: number }
export const CREATION_DEFAULTS: CreationSettings = { maxBase: 1, variedAges: false, complications: false, attributeMethod: "points", startingMoneyMultiplier: 1 };
const skills: Option[] = [...T20_SKILLS, { key: "ofic", label: "Ofício" }].map(skill => ({ value: skill.key, label: skill.label }));
const attributes = ATTRIBUTE_KEYS.map(key => ({ value: key, label: ATTRIBUTES[key] }));

export interface CharacterActor extends FoundryActor {
    nivel: number;
    reset(): void;
    updateSource(data: Record<string, unknown>): unknown;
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
    return { ...CREATION_DEFAULTS, ...stored, attributeMethod: stored?.attributeMethod === "rolls" ? "rolls" : "points",
        startingMoneyMultiplier: multiplier >= 0 && Number.isSafeInteger(startingFunds(MAX_LEVEL, 0, multiplier)) ? multiplier : CREATION_DEFAULTS.startingMoneyMultiplier };
}

export async function embedCharacterItems(actor: CharacterActor, items: ItemSource[], options: { t20BuilderLinhagem?: boolean } = {}): Promise<void> {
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
    await actor.createEmbeddedDocuments("Item", items.map(item => ({ ...item })), { keepId: true, keepEmbeddedIds: true, ...options });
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

interface Draft {
    race: string;
    initial: string;
    initialDecisions: ClassDecisions;
    origin: string;
    deity: string;
    base: number;
    name: string;
    age: string;
    traits: Record<Attribute, number>;
    attributeSelection: ReturnType<typeof initialAttributeSelection>;
    racial: string[];
    alternatives: string[];
    classSkills: string[];
    extraSkills: string[];
    versatile: string[];
    versatilePower: string;
    originBenefits: string[];
    originPowers: string[];
    duploAbility?: DuploAbility;
    duploSpell?: string;
    cosmopolitanPower: string;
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
    race: "", initial: "", initialDecisions: EMPTY_CLASS_DECISIONS(), origin: "", deity: "", base: 1, name: "", age: "", traits: zeroAttributes(), attributeSelection: initialAttributeSelection(method), racial: [],
    alternatives: [], classSkills: [], extraSkills: [], versatile: [], versatilePower: "", originBenefits: [], originPowers: [], cosmopolitanPower: "", aspiranteAttribute: "", nativeWynlla: false, adultChoice: false, ageComplications: [], adultPower: "",
    complication: "", complicationPower: "", granted: [], equipment: emptyEquipment(), image: "", token: "",
});

const matching = (options: Option[], allowed: string[]) => options.filter(option => allowed.includes(option.value));
const excluding = (options: Option[], excluded: Iterable<string>) => {
    const used = new Set(excluded);
    return options.filter(option => !used.has(option.value));
};
const unique = (entries: string[]) => new Set(entries).size === entries.length;
const isCosmopolitan = (entry: CatalogEntry | undefined) => entry?.category === "origem" && normalize(entry.name) === "cosmopolita";
function initialClassSkills(entry: CatalogEntry) {
    if (normalize(entry.name) === "magimarcialista") return {
        fixed: ["atua", "luta"], alternatives: [],
        choices: ["acro", "atle", "cava", "conh", "dipl", "enga", "fort", "guer", "inic", "joga", "mist", "refl"], count: 6,
    };
    return classSkills(entry.system.pericias?.inatas ?? "", Number(entry.system.pericias?.numero ?? 0));
}

function availableDevotion(catalog: CharacterCatalog, deity: string, race: string, className: string): boolean {
    const minor = catalog.deities.get(deity)?.minor;
    if (!minor) return true;
    if (!allowsMinorDevotee(minor, race, className)) return false;
    return normalize(className) !== "paladino" || !(game.actors?.contents ?? []).some(actor =>
        hasClass(actor, "paladino") && worshipedMinorDeity(actor)?.name === minor.name);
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

function initialSteps(catalog: CharacterCatalog, draft: Draft, settings: CreationSettings, stock: CatalogEntry[], equipmentKit: () => ReturnType<typeof equipmentForClass>): Step[] {
    const raceOptions = catalog.races();
    const race = () => catalog.entries.get(draft.race)!;
    const klass = () => catalog.entries.get(draft.initial)!;
    const origin = () => catalog.origins.get(draft.origin)!;
    const band = () => settings.variedAges && draft.age !== "" ? ageBand(Number(draft.age), race().name) : undefined;
    const aspirante = () => band()?.originLimit !== 0 && origin().powers.some(id => isAspiranteHeroiPoder(catalog.entries.get(id)));
    const stats = () => Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, draft.traits[key] + (Number(race().system.atributos?.[key]) || 0)
        + Number(draft.racial.includes(key)) + (band()?.attributes?.[key] ?? 0) + Number(aspirante() && draft.aspiranteAttribute === key)]));
    const classPlan = () => {
        const plan = initialClassSkills(klass());
        return { ...plan, fixed: [...new Set([...plan.fixed, ...classDecisionTraining(catalog, draft.initialDecisions)])] };
    };
    const classTrained = () => [...classPlan().fixed, ...draft.alternatives, ...draft.classSkills];
    const guaranteedTrained = () => [...classTrained(), ...draft.extraSkills, ...draft.versatile];
    const general = () => powerChoices(catalog, klass().name, 1, 1, new Set(), stats(), new Set(guaranteedTrained()),
        entry => entry.category === "geral" && (!isWynllaPower(entry) || canCastArcaneClass(klass().name) && Boolean(spellAllowance(klass().name, 1)?.count)));
    const names = (ids: string[]) => ids.map(id => catalog.entries.get(id)?.name).filter(Boolean).join(", ");
    const catalogCards = (entries: CatalogEntry[]) => entries.map(entry => {
        const card = entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry);
        if (entry.type !== "race" || card.description) return card;
        const bonuses = ATTRIBUTE_KEYS.flatMap(key => {
            const change = Number(entry.system.atributos?.[key]);
            return change ? [`${ATTRIBUTES[key]} ${change > 0 ? "+" : ""}${change}`] : [];
        });
        const dynamic = Array.from(entry.system.atributosDinamicos?.value ?? []).length ? entry.system.atributosDinamicos.description : "";
        const powers = names(raceGrants(entry));
        return { ...card, description: [bonuses.join(" · "), dynamic, powers && `Habilidades raciais: ${powers}.`].filter(Boolean).join("\n\n") };
    });
    const choose = (key: "race" | "initial" | "origin" | "deity", label: string, options: CardOption[], back: boolean) => step({
        title: `Criar personagem · ${label}`, back,
        content: cardPicker(key, label, options, options.some(option => option.value === draft[key]) ? draft[key] : ""),
        setup: wireCardPickers,
        save(data) {
            const selected = value(data, key);
            if (key === "initial" && draft.initial !== selected) draft.initialDecisions = EMPTY_CLASS_DECISIONS();
            draft[key] = selected;
        },
        validate() { if (!options.some(option => option.value === draft[key])) return `Selecione uma opção em ${label}.`; },
    });

    return [
        { show: async back => choose("race", "Raça", catalogCards(await raceOptions), back) },
        { show: back => choose("initial", "Classe inicial", catalogCards(catalog.list(entry => entry.type === "classe")), back) },
        ...classDecisionSteps({ catalog, className: () => klass()?.name ?? "", level: () => 1, choices: () => draft.initialDecisions, title: "Criar personagem" }),
        { show: back => choose("origin", "Origem", [...catalog.origins].sort(([, a], [, b]) => a.name.localeCompare(b.name, "pt-BR")).map(([id, entry]) => {
            const trained = entry.skills.map(key => skills.find(skill => skill.value === key)?.label ?? key).join(", ");
            const powers = names(entry.powers);
            const description = id === CUSTOM_ORIGIN ? "Escolha dois poderes ou um poder e uma perícia."
                : [descriptionText(catalog.entries.get(id)?.system.description?.value), trained && `Perícias: ${trained}.`, powers && `Poderes: ${powers}.`].filter(Boolean).join("\n\n");
            return { value: id, label: entry.name, source: entry.source, description };
        }), back) },
        { show: back => choose("deity", "Divindade", [{ value: "", label: "Sem divindade" }, ...[...catalog.deities]
            .filter(([id]) => availableDevotion(catalog, id, race().name, klass().name))
            .sort(([, a], [, b]) => a.name.localeCompare(b.name, "pt-BR")).map(([id, entry]) => {
                const powers = names(entry.powers);
                const description = [descriptionText(catalog.entries.get(entry.record ?? "")?.system.description?.value),
                    powers && `Poderes concedidos: ${powers}.`].filter(Boolean).join("\n\n");
                return { value: id, label: entry.name, source: entry.source, description };
            })], back) },
        { show: back => step({ title: "Criar personagem · Nível-base", back,
            content: numberField("base", "Nível-base", draft.base, 1, settings.maxBase),
            save(data) { draft.base = Number(value(data, "base")); },
            validate() {
                if (!Number.isInteger(draft.base) || draft.base < 1 || draft.base > settings.maxBase) return `Escolha um nível-base de 1 a ${settings.maxBase}.`;
            },
        }) },
        { show: back => step({ title: "Criar personagem · Identidade", back,
            content: `<label>Nome do personagem<input name="name" type="text" maxlength="100" value="${escapeHtml(draft.name)}" autocomplete="off"></label>
                ${numberField("age", "Idade em anos", draft.age, 0)}${settings.variedAges ? '<div role="status" data-age-preview></div>' : ""}`,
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
                if (settings.variedAges && !band()) return "Informe uma idade prevista para a raça.";
                if (draft.base + (band()?.levels ?? 0) > MAX_LEVEL) return "O nível final ultrapassa o limite de 20 do sistema. Ajuste a idade ou o nível-base.";
            },
        }) },
        { show: back => {
            const selectedRace = race();
            const dynamic = selectedRace.system.atributosDinamicos;
            const options = matching(attributes, Array.from(dynamic?.value ?? []))
                .map(option => ({ ...option, fullLabel: option.label, label: option.label.slice(0, 3) }));
            const description = dynamic?.description || "Bônus racial de +1";
            const count = racialAttributeChoiceCount(selectedRace.name, description, options.length);
            return chooseAttributes(draft.attributeSelection, { title: "Criar personagem · Atributos", back,
                content: `${checklist(description, "racial", options, draft.racial, count)}
                    ${aspirante() ? select("aspirante", "Atributo de Aspirante a herói (+1)", attributes, draft.aspiranteAttribute, { required: true }) : ""}`,
                save(data) {
                    draft.racial = values(data, "racial");
                    draft.aspiranteAttribute = value(data, "aspirante");
                },
                validate() {
                    if (draft.racial.length !== count) return `Escolha ${count} ${count === 1 ? "atributo para o bônus racial" : "atributos para os bônus raciais"}.`;
                    if (aspirante() && !attributes.some(option => option.value === draft.aspiranteAttribute)) return "Escolha o atributo de Aspirante a herói.";
                },
            }, traits => { draft.traits = traits; });
        } },
        { show: back => {
            const plan = classPlan();
            const innates = [...plan.fixed, ...plan.alternatives.flat()];
            const choices = excluding(plan.choices.length ? matching(skills, plan.choices) : skills, plan.fixed);
            const count = Math.max(0, plan.count - Number(band()?.name === "Adolescente" && origin().regional));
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
            const versatile = raceGrants(race()).some(uuid => normalize(catalog.entries.get(uuid)?.name ?? "") === "versatil");
            const extra = Math.max(0, stats().int);
            if (!versatile && !extra) { draft.extraSkills = []; draft.versatile = []; draft.versatilePower = ""; return Promise.resolve("skip" as const); }
            const choices = excluding(skills, classTrained());
            return step({ title: "Criar personagem · Perícias adicionais", back,
                content: `${checklist("Treinos por Inteligência", "int", choices, draft.extraSkills, extra)}
                    ${versatile ? `${checklist("Versátil", "versatile", choices, draft.versatile, 2)}${select("versatilePower", "Poder geral no lugar de um treino de Versátil", entryOptions(general()), draft.versatilePower, { search: true })}` : ""}`,
                save(data) { draft.extraSkills = values(data, "int"); draft.versatile = values(data, "versatile"); draft.versatilePower = value(data, "versatilePower"); },
                validate() {
                    if (draft.extraSkills.length !== extra || versatile && draft.versatile.length + Number(!!draft.versatilePower) !== 2 || !unique(guaranteedTrained())) return "Escolha os treinos indicados e complete Versátil sem repetir perícias.";
                },
            });
        } },
        { show: back => originStep(catalog, draft, settings, guaranteedTrained(), general(), band(), back) },
        { show: back => duploSpellStep(catalog, draft, klass().name, back) },
        { show: back => deityStep(catalog, draft, klass(), back) },
        { show: back => {
            const { slots, defaults } = equipmentKit();
            return startingEquipmentStep(slots, defaults, draft.equipment, back);
        } },
        { show: back => {
            const { slots, defaults } = equipmentKit();
            return marketStep(stock, slots, defaults, draft.equipment, draft.base + (band()?.levels ?? 0), settings.startingMoneyMultiplier, back);
        } },
    ];
}

function originStep(catalog: CharacterCatalog, draft: Draft, settings: CreationSettings, trained: string[], general: CatalogEntry[], band: ReturnType<typeof ageBand>, back: boolean) {
    const origin = catalog.origins.get(draft.origin)!;
    const custom = draft.origin === CUSTOM_ORIGIN;
    const slots = band?.originLimit ?? (origin.regional ? 1 : 2);
    const complicationCount = band?.name === "Adulto" ? Number(draft.adultChoice) : band?.complications ?? 0;
    const ageOptions = catalog.list(entry => entry.uuid.startsWith("age:"));
    const powers = custom ? [...general] : origin.powers.map(id => catalog.entries.get(id)!).filter(Boolean);
    if (normalize(origin.name) === "soldado") powers.push(...general.filter(entry => normalize(entry.subtype) === "combate"));
    const regionalWynlla = WYNLLA_ORIGINS.has(normalize(origin.name)) ? general.find(isWynllaPower) : undefined;
    if (regionalWynlla && !powers.some(entry => entry.uuid === regionalWynlla.uuid)) powers.push(regionalWynlla);
    const originSkills = excluding(custom ? skills : matching(skills, origin.skills), trained);
    const distinctPowers = [...new Map(powers.map(power => [power.uuid, power])).values()];
    const originChoices: CardOption[] = [
        ...entryOptions(distinctPowers).map(option => ({
            ...entryCard(option, catalog.entries.get(option.value)),
            unavailable: option.value === regionalWynlla?.uuid && !draft.nativeWynlla,
        })),
        ...originSkills.map(skill => ({ ...skill, value: `skill:${skill.value}`, label: `Treino em ${skill.label}` })),
    ];
    const slotsToChoose = origin.regional ? 0 : slots;
    const duplo = Boolean(slots && isDuploFeerico(origin.name));
    const duploOptions = duplo ? duploAbilities(catalog, catalog.entries.get(draft.initial)!.name, draft.initialDecisions.path) : [];
    const originBenefit = () => {
        if (duplo) return `<p>Escolha uma habilidade de 1º nível de outra classe.</p>
            ${cardPicker("duploAbility", "Habilidade de classe", duploOptions.map(option => option.card), draft.duploAbility?.id ?? "")}`;
        if (slotsToChoose) return cardPicker("originBenefit", "Benefícios da origem", originChoices, { selected: draft.originBenefits, limit: slotsToChoose });
        return slots ? "<p>O benefício regional consta no item de origem.</p>" : "<p>A faixa etária tem zero benefícios de origem.</p>";
    };
    const standardComplications = catalog.list(entry => entry.category === "complicacao" && !entry.uuid.startsWith("age:") && (!entry.subtype || normalize(entry.subtype) === normalize(catalog.entries.get(draft.initial)?.name ?? "")));
    return step({ title: "Criar personagem · Benefícios da origem", back,
        content: `<p><strong>${escapeHtml(origin.name)}</strong>${origin.regional && slots ? ` · ${escapeHtml(origin.source)}` : ""}</p>
            ${regionalWynlla && slotsToChoose ? `<label class="t20-wynlla-native"><input type="checkbox" name="nativeWynlla"${draft.nativeWynlla ? " checked" : ""}> Nativo de Wynlla</label>` : ""}
            ${originBenefit()}
            ${band?.name === "Adulto" ? `<label><input type="checkbox" name="adult"${draft.adultChoice ? " checked" : ""}> Escolher um poder geral com uma complicação de idade</label>` : ""}
            ${band?.name === "Adulto" ? `<div data-adult>${select("adultPower", "Poder geral da idade", entryOptions(general), draft.adultPower, { search: true })}</div>` : ""}
            <div data-age-choices>${checklist("Complicações de idade", "ageChoices", entryOptions(ageOptions), draft.ageComplications, band?.name === "Adulto" ? 1 : complicationCount)}</div>
            ${settings.complications ? `${select("complication", "Complicação padrão (opcional)", entryOptions(standardComplications), draft.complication, { search: true })}${select("complicationPower", "Poder geral da complicação padrão", entryOptions(general), draft.complicationPower, { search: true })}` : ""}`,
        setup(root) {
            const nativeWynlla = root.querySelector<HTMLInputElement>("[name=nativeWynlla]");
            if (nativeWynlla && regionalWynlla) {
                const input = Array.from(root.querySelectorAll<HTMLInputElement>('[name="originBenefit"]')).find(field => field.value === regionalWynlla.uuid);
                nativeWynlla.addEventListener("change", () => {
                    input?.closest(".builder-card")?.toggleAttribute("data-card-unavailable", !nativeWynlla.checked);
                    if (input && !nativeWynlla.checked) input.checked = false;
                    root.querySelector("[data-card-search]")?.dispatchEvent(new Event("input"));
                });
            }
            const adult = root.querySelector<HTMLInputElement>("[name=adult]");
            if (adult) {
                const sync = () => {
                    for (const target of root.querySelectorAll<HTMLElement>("[data-adult], [data-age-choices]")) target.hidden = !adult.checked;
                };
                adult.addEventListener("change", sync);
                sync();
            }
            return wireCardPickers(root);
        },
        save(data) {
            draft.originBenefits = values(data, "originBenefit");
            draft.nativeWynlla = data.has("nativeWynlla");
            draft.originPowers = origin.regional && slots ? [...origin.powers] : draft.originBenefits.filter(id => !id.startsWith("skill:"));
            const borrowed = duploOptions.find(option => option.id === value(data, "duploAbility"));
            if (draft.duploAbility?.id !== borrowed?.id) draft.duploSpell = undefined;
            draft.duploAbility = borrowed;
            draft.adultChoice = data.has("adult");
            draft.adultPower = draft.adultChoice ? value(data, "adultPower") : "";
            draft.ageComplications = band?.name !== "Adulto" || draft.adultChoice ? values(data, "ageChoices") : [];
            draft.complication = value(data, "complication");
            draft.complicationPower = draft.complication ? value(data, "complicationPower") : "";
        },
        validate() {
            if (duplo && !draft.duploAbility) return "Escolha uma habilidade de 1º nível de outra classe.";
            if (draft.originBenefits.length !== slotsToChoose) return `Escolha ${slotsToChoose} ${slotsToChoose === 1 ? "benefício" : "benefícios"} da origem.`;
            if (regionalWynlla && draft.originPowers.includes(regionalWynlla.uuid) && !draft.nativeWynlla) return "Essa origem oferece Presente de Wynlla a personagens nativos da região.";
            if (custom && slots === 2 && !draft.originPowers.length) return "A origem Personalizada exige dois poderes ou um poder e uma perícia.";
            if (normalize(origin.name) === "soldado" && draft.originPowers.filter(id => normalize(catalog.entries.get(id)?.subtype ?? "") === "combate").length > 1) return "Soldado concede até um poder de combate.";
            if (draft.ageComplications.length !== (band?.name === "Adulto" ? Number(draft.adultChoice) : complicationCount)) return "Escolha as complicações de idade indicadas.";
            if (draft.adultChoice && !draft.adultPower || draft.complication && !draft.complicationPower) return "Escolha o poder geral correspondente à complicação.";
            const chosen = [...draft.originPowers, draft.versatilePower, draft.adultPower, draft.complicationPower].filter(Boolean);
            if (!unique(chosen)) return "Escolha poderes distintos entre os benefícios.";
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

function deityStep(catalog: CharacterCatalog, draft: Draft, klass: CatalogEntry, back: boolean) {
    const deity = catalog.deities.get(draft.deity);
    if (!deity) { draft.granted = []; return Promise.resolve("skip" as const); }
    const faithful = isDivineClass(klass.name);
    const count = Math.min(deity.powers.length, faithful && !deity.minor ? 2 : 1);
    const minor = deity.minor;
    const powers = deity.powers.map(id => catalog.entries.get(id)!).filter(Boolean);
    const options = entryOptions(powers).map(option => entryCard(option, catalog.entries.get(option.value)));
    return step({ title: `Criar personagem · Devoção a ${deity.name}`, back,
        content: `${minor ? `<p>Status divino ${minor.status} · Magias divinas até o ${minor.status}º círculo · Um poder concedido</p>
            ${faithful ? `<p>Você recebe até ${minor.status + 1} PM adicionais, limitados pelo seu nível.</p>` : ""}
            ${normalize(minor.name) === "cette" ? `<p>${CETTE_OBLIGATIONS}</p><p>Confirme com o mestre a disponibilidade de Cette na época da campanha.</p>` : ""}` : ""}
            ${count ? cardPicker("granted", "Poderes concedidos", options, { selected: draft.granted, limit: count }) : ""}`,
        setup: wireCardPickers,
        save(data) { draft.granted = values(data, "granted"); },
        validate() {
            if (draft.granted.length !== count) return `Escolha ${count} ${count === 1 ? "poder concedido" : "poderes concedidos"}.`;
        },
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
    const draft = initialDraft(settings.attributeMethod);
    const stock = catalog.list(entry => ["arma", "equipamento", "consumivel", "tesouro"].includes(entry.type));
    const equipmentKit = () => equipmentForClass(stock, catalog.entries.get(draft.initial)!.name,
        draft.originPowers.some(id => isDesertor(catalog.entries.get(id)!)), catalog.origins.get(draft.origin)!.name);
    if (!await walk(initialSteps(catalog, draft, settings, stock, equipmentKit))) return;
    const race = catalog.entries.get(draft.race)!;
    const band = settings.variedAges ? ageBand(Number(draft.age), race.name) : undefined;
    const final = draft.base + (band?.levels ?? 0);
    const initial = catalog.entries.get(draft.initial)!;
    const deity = catalog.deities.get(draft.deity)?.minor;
    const racials = raceGrants(race);
    const plans = new Map<string, number>([[draft.initial, 1]]);
    const ids = new Set([...racials, ...draft.originPowers, draft.duploAbility?.id ?? "", draft.duploSpell ?? "", draft.versatilePower, ...draft.ageComplications, draft.adultPower, draft.complication, draft.complicationPower, ...draft.granted,
        ...classAbilities(catalog, initial.name, 1), ...classDecisionItems(draft.initialDecisions)].filter(Boolean));
    const attrs = Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, draft.traits[key] + (Number(race.system.atributos?.[key]) || 0)
        + Number(draft.racial.includes(key)) + (band?.attributes?.[key] ?? 0) + Number(draft.aspiranteAttribute === key)]));
    const increases: Record<string, number> = {};
    const classPlan = initialClassSkills(initial);
    const trained = new Set([...classPlan.fixed, ...classDecisionTraining(catalog, draft.initialDecisions), ...draft.classSkills, ...draft.alternatives, ...draft.extraSkills, ...draft.versatile, ...draft.originBenefits.filter(id => id.startsWith("skill:")).map(id => id.slice(6))]);
    if (draft.originPowers.some(id => isDesertor(catalog.entries.get(id)!))) trained.add("guer");
    const spellTraditions = new Map<string, "arc" | "div">();
    const spellClasses = new Map<string, string>();
    if (draft.duploSpell && draft.duploAbility?.casting) {
        spellTraditions.set(draft.duploSpell, draft.duploAbility.casting.type);
        spellClasses.set(draft.duploSpell, normalize(draft.duploAbility.className));
    }
    const spellSchools: Record<string, string[]> = draft.initialDecisions.schools ? { [normalize(initial.name)]: draft.initialDecisions.schools } : {};
    const classDecisions: Record<string, ClassDecisions> = { [normalize(initial.name)]: draft.initialDecisions };
    const learn = (choice: LevelChoice) => {
        const spells = learnedSpells(choice);
        for (const id of [choice.power, ...classDecisionItems(choice), choice.bonusPower, ...spells]) if (id) ids.add(id);
        const className = catalog.entries.get(choice.classId)?.name ?? "";
        const classLevel = plans.get(choice.classId) ?? 1;
        const casting = spellAllowance(className, classLevel);
        if (casting) for (const id of spells) {
            spellTraditions.set(id, learnedSpellTradition(choice, catalog, id, casting.type));
            spellClasses.set(id, normalize(className));
        }
        if (classLevel === 1) for (const skill of classDecisionTraining(catalog, choice)) trained.add(skill);
        const decisions = decisionData(choice);
        if (Object.keys(decisions).length) classDecisions[normalize(className)] = { ...(classDecisions[normalize(className)] ?? EMPTY_CLASS_DECISIONS()), ...decisions };
        if (choice.schools?.length === 3) spellSchools[normalize(className)] = choice.schools;
        if (normalize(catalog.entries.get(choice.power)?.name ?? "") === "aumento de atributo" && choice.attribute) {
            attrs[choice.attribute]++;
            increases[choice.attribute] = (increases[choice.attribute] ?? 0) + 1;
        }
    };
    const choices = (classCounts: ReadonlyMap<string, number>, level: number, options: Option[], preselected?: LevelChoice) => chooseLevel({ catalog,
        classes: options, classCounts, level, known: new Set([...ids].map(id => normalize(catalog.entries.get(id)?.name ?? ""))), attrs, trained,
        title: `Criar personagem · Nível ${level} de ${final}`, lockPhysical: band?.lockPhysical,
        canCastArcane: [...spellTraditions.values()].includes("arc"),
        schools: spellSchools, decisions: classDecisions, preselected, divineCircle: deity?.status,
        classAllowed: name => !isDivineClass(name) || availableDevotion(catalog, draft.deity, race.name, name),
    });
    if (spellAllowance(initial.name, 1) || normalize(initial.name) === "arcanista") {
        const first = await choices(new Map(), 1, entryOptions([initial]), { ...draft.initialDecisions, classId: draft.initial, power: "", spells: [], attribute: "" });
        if (!first) return;
        learn(first);
    }
    const classes = entryOptions(catalog.list(entry => entry.type === "classe"));
    for (let level = 2; level <= final; level++) {
        const choice = await choices(plans, level, classes);
        if (!choice) return;
        const classLevel = (plans.get(choice.classId) ?? 0) + 1;
        plans.set(choice.classId, classLevel);
        for (const ability of classAbilities(catalog, catalog.entries.get(choice.classId)!.name, classLevel)) ids.add(ability);
        learn(choice);
    }
    if ([...ids].some(id => isCosmopolitan(catalog.entries.get(id)))) {
        const known = new Set([...ids].map(id => normalize(catalog.entries.get(id)?.name ?? "")));
        const allowed = new Map<string, CatalogEntry>();
        for (const [classId, level] of plans) {
            const name = catalog.entries.get(classId)!.name;
            for (const entry of powerChoices(catalog, name, level, final, known, attrs, trained, entry =>
                (entry.category === "geral" || level >= 2) && normalize(entry.subtype) !== "tormenta"
                && !known.has(normalize(entry.name)) && (!isWynllaPower(entry) || [...spellTraditions.values()].includes("arc")))) {
                allowed.set(entry.uuid, entry);
            }
        }
        const raise = [...allowed.values()].find(entry => normalize(entry.name) === "aumento de atributo");
        const eligibleAttributes = attributes.filter(option => !band?.lockPhysical || !["for", "des", "con"].includes(option.value));
        let increase = "";
        const action = await step({ title: "Criar personagem · Cosmopolita",
            content: `<p>Escolha um poder geral ou de uma classe em que tenha pelo menos dois níveis.</p>
                ${select("cosmopolitan", "Poder de Cosmopolita", entryOptions([...allowed.values()]), "", { required: true, search: true })}
                ${raise ? `<div data-raise hidden>${select("attribute", "Atributo a aumentar", eligibleAttributes, "")}</div>` : ""}`,
            setup(root) {
                const power = root.querySelector<HTMLSelectElement>("[name=cosmopolitan]");
                const field = root.querySelector<HTMLElement>("[data-raise]");
                power?.addEventListener("change", () => { if (field) field.hidden = power.value !== raise?.uuid; });
            },
            save(data) { draft.cosmopolitanPower = value(data, "cosmopolitan"); increase = value(data, "attribute"); },
            validate() {
                if (!allowed.has(draft.cosmopolitanPower)) return "Escolha um poder elegível.";
                if (draft.cosmopolitanPower === raise?.uuid && !eligibleAttributes.some(option => option.value === increase)) return "Escolha o atributo do poder.";
            },
        });
        if (action !== "next") return;
        ids.add(draft.cosmopolitanPower);
        if (draft.cosmopolitanPower === raise?.uuid) increases[increase] = (increases[increase] ?? 0) + 1;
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
    const { slots, defaults } = equipmentKit();
    const funds = () => startingFunds(final, draft.equipment.startingRoll?.total ?? 0, settings.startingMoneyMultiplier);
    const account = () => equipmentAccount(funds(), selectedKit(slots, defaults, draft.equipment), draft.equipment,
        line => upgradeCost(line.entry, draft.equipment.upgrades.get(line.key) ?? emptyUpgrades()));
    const assemble = async () => {
        const selection = account();
        const assembly = await prepareCharacter(catalog, draft, plans, [...ids], increases, band, spellTraditions, spellClasses, spellSchools, classDecisions, wynllaSpell);
        assembly.actorSource.system.dinheiro = startingCoins(selection.balance);
        const equipment = await Promise.all([...selection.kept, ...selection.purchases].map(async line => {
            const item = await catalog.item(line.entry.uuid);
            item._id = randomID();
            item.system.qtd = (Number(item.system.qtd) || 1) * line.quantity;
            applyEquipmentUpgrades(item, line.entry, draft.equipment.upgrades.get(line.key) ?? emptyUpgrades());
            return item;
        }));
        assembly.grants.push(...equipment);
        return assembly;
    };
    const classComplication = Boolean(catalog.entries.get(draft.complication)?.subtype);
    const suspended = classComplication && !qualifiesForClassComplicationPower(plans.get(draft.initial) ?? 0, final);
    const finished = await walk([
        { show: back => step({ title: "Criar personagem · Aparência", back,
            content: `${fileField("portrait", "Retrato (opcional)", draft.image)}${fileField("token", "Token (opcional)", draft.token)}`, setup: wireFilePicker,
            save(data) { draft.image = value(data, "portrait").trim(); draft.token = value(data, "token").trim(); },
            validate() { if (!validImage(draft.image) || !validImage(draft.token)) return "Use um caminho de arquivo do Foundry ou uma URL HTTPS."; },
        }) },
        { show: async back => {
            const defense = predictedDefense(await assemble(), trained, draft.aspiranteAttribute);
            return step({ title: "Criar personagem · Revisão", back, confirm: "Criar ficha",
            content: `<h2>${escapeHtml(draft.name)}</h2><p>${escapeHtml(race.name)} · ${escapeHtml(catalog.origins.get(draft.origin)!.name)}${band ? ` · ${escapeHtml(band.name)}` : ""}</p>
                <dl class="builder-review-stats">
                    <div><dt>Nível final</dt><dd>${final}</dd></div>
                    <div><dt>Defesa prevista</dt><dd data-predicted-defense>${defense ?? "Indisponível"}</dd></div>
                    <div><dt>Dinheiro restante</dt><dd>${tibar(account().balance)}</dd></div>
                </dl>
                <p>${escapeHtml([...plans].map(([id, count]) => `${catalog.entries.get(id)!.name} ${count}`).join(" · "))}</p>
                <p>${escapeHtml([...trained].map(key => skills.find(skill => skill.value === key)?.label ?? key).join(", "))}</p>
                <p>${escapeHtml([...ids].map(id => catalog.entries.get(id)?.name).filter(Boolean).join(" · "))}</p>
                ${suspended ? `<p>${escapeHtml(catalog.entries.get(draft.complicationPower)?.name)} ficará suspenso até a classe da complicação atingir metade dos níveis da ficha.</p>` : ""}`,
            });
        } },
    ]);
    if (!finished) return;
    if (!canCreateCharacter() || JSON.stringify(creationSettings()) !== JSON.stringify(settings)
        || epicDefense !== game.settings.get("tormenta20", "progressiveDefense")) throw new Error("As permissões ou regras mudaram durante a criação. Revise suas escolhas com a configuração atual.");
    if ([...plans.keys()].some(id => {
        const name = catalog.entries.get(id)!.name;
        return (id === draft.initial || isDivineClass(name)) && !availableDevotion(catalog, draft.deity, race.name, name);
    })) throw new Error("A devoção deixou de estar disponível para uma das classes escolhidas.");
    const save = async () => {
        const persist = async () => persistCharacter(await assemble(), draft, trained);
        if (final === 1 && draft.equipment.startingRoll) await finishStartingMoneyRoll(draft.equipment.startingRoll.id, persist);
        else await persist();
    };
    const attributeRoll = draft.attributeSelection.rolled;
    if (attributeRoll) await finishCreationWithRoll(attributeRoll.id, save);
    else await save();
}

interface CharacterAssembly {
    actorSource: {
        items: ItemSource[];
        effects: Record<string, unknown>[];
        system: { dinheiro?: { tp: number; tc: number } } & Record<string, unknown>;
    } & Record<string, unknown>;
    grants: ItemSource[];
    deityItem?: ItemSource;
}

async function prepareCharacter(catalog: CharacterCatalog, draft: Draft, plans: Map<string, number>, ids: string[], increases: Record<string, number>, band: ReturnType<typeof ageBand>, spellTraditions: ReadonlyMap<string, "arc" | "div">, spellClasses: ReadonlyMap<string, string>, spellSchools: Record<string, string[]>, classDecisions: Record<string, ClassDecisions>, wynllaSpell: string | null): Promise<CharacterAssembly> {
    const race = catalog.entries.get(draft.race)!;
    const initial = catalog.entries.get(draft.initial)!;
    const origin = catalog.origins.get(draft.origin)!;
    const deity = catalog.deities.get(draft.deity);
    const raceItem = await catalog.item(draft.race);
    const raceIds = new Map(raceGrants(race).map(id => [id, randomID()]));
    raceItem._id = randomID();
    raceItem.flags = { ...raceItem.flags, tormenta20: { ...raceItem.flags?.tormenta20, grantedItems: [...raceIds.values()] } };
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
    const complicationId = catalog.entries.get(draft.complication)?.subtype ? sourceIds.get(draft.complication) : undefined;
    const grants = await Promise.all([...sourceIds].map(async ([id, localId]) => {
        const item = await catalog.item(id);
        item._id = localId;
        if (draft.duploAbility?.id === id) applyDuploAbility(item, draft.duploAbility);
        if (draft.duploSpell === id && draft.duploAbility?.casting && item.system.resistencia) {
            item.system.resistencia.atributo = draft.duploAbility.casting.attribute;
        }
        if (deserter && normalize(item.name) === "racao de viagem") item.system.qtd = 10;
        if (deserter && normalize(item.name) === "brunea") item.name = "Brunea (símbolo raspado)";
        const tradition = spellTraditions.get(id);
        const bound = wynllaSpell && isWynllaPower(item) ? sourceIds.get(wynllaSpell) : undefined;
        const cosmopolitan = isCosmopolitan(catalog.entries.get(id)) ? sourceIds.get(draft.cosmopolitanPower) : undefined;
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
    const deityItem: ItemSource | undefined = deity?.record ? await catalog.item(deity.record) : deity ? {
        name: deity.name, type: "poder", system: { tipo: "geral", subtipo: "Divindade", source: deity.source },
    } : undefined;
    if (deityItem && deity?.minor) {
        const minor = deity.minor;
        deityItem.name = minor.name;
        deityItem.system.description = { value: `<p>Status divino ${minor.status}. Um poder concedido. Magias divinas até o ${minor.status}º círculo.</p>
            ${normalize(minor.name) === "cette" ? `<p><strong>Obrigações e Restrições.</strong> ${CETTE_OBLIGATIONS}</p><p>Símbolo sagrado. Flecha com folhas verdes. Arma preferida. Arco longo. Canalização. Qualquer.</p>` : ""}` };
        deityItem.flags = { ...deityItem.flags, [MODULE_ID]: { ...deityItem.flags?.[MODULE_ID],
            divindade: { nome: minor.name, poderes: deity.powers.map(id => catalog.entries.get(id)?.name).filter(Boolean), powerUuids: deity.powers, automacao: null }, minorDeity: true,
        } };
    }
    const className = normalize(initial.name);
    const baseSize = Array.from(raceItem.system.tamanho ?? [])[0] as string | undefined;
    const sizes = ["min", "peq", "med", "gra", "eno", "col"];
    const size = sizes[Math.max(0, sizes.indexOf(baseSize ?? "med") - Number(!!band?.smaller))] ?? "med";
    const actorSource: CharacterAssembly["actorSource"] = { name: draft.name, type: "character", ...(draft.image ? { img: draft.image } : {}),
        ...(draft.token ? { prototypeToken: { texture: { src: draft.token }, actorLink: true } } : { prototypeToken: { actorLink: true } }),
        flags: { [MODULE_ID]: {
            characterCreation: { age: draft.age === "" ? null : Number(draft.age), ageBand: band?.name ?? null, baseLevel: draft.base, origin: draft.origin, ageChoices: draft.ageComplications, nativeWynlla: draft.nativeWynlla,
                ...([...plans.values()].reduce((total, count) => total + count, 0) === 1 && draft.equipment.startingRoll ? { moneyRollId: draft.equipment.startingRoll.id } : {}),
                ...(draft.attributeSelection.rolled ? { attributeRollId: draft.attributeSelection.rolled.id } : {}) },
            [CHARACTER_SCHOOLS_FLAG]: spellSchools,
            [CLASS_DECISIONS_FLAG]: classDecisions,
            ...(classDecisions.arcanista?.dragonElement ? { [LINHAGEM_DRACONICA_ELEMENT_FLAG]: classDecisions.arcanista.dragonElement } : {}),
            ...(spellSchools.magimarcialista ? { [MAGIMARCIAL_SCHOOLS_FLAG]: spellSchools.magimarcialista } : {}),
        } },
        system: { detalhes: { raca: race.name, origem: origin.name, divindade: deity?.name ?? "" },
            atributos: Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, { base: draft.traits[key] + (band?.attributes?.[key] ?? 0) + (increases[key] ?? 0), racial: Number(race.system.atributos?.[key] ?? 0) + Number(draft.racial.includes(key)) }])),
            tracos: { tamanho: size, profArmas: { value: MARTIAL_CLASSES.has(className) ? ["simples", "marcial"] : ["simples"], ...(deserter ? { custom: "Espada bastarda" } : {}) },
                profArmaduras: { value: [...new Set([...(HEAVY_CLASSES.has(className) ? ["lev", "pes", "esc"] : ["arcanista", "lutador"].includes(className) ? [] : ["lev"]), ...(deserter ? ["esc"] : [])])] } },
        }, items: [raceItem, ...classes], effects: ageEffect(band),
    };
    return { actorSource, grants, deityItem };
}

function skillTraining(trained: Set<string>): Record<string, boolean> {
    return Object.fromEntries([...trained].map(key => [`system.pericias.${key}.treinado`, true]));
}

function predictedDefense(assembly: CharacterAssembly, trained: Set<string>, aspiranteAttribute: string): number | undefined {
    try {
        const { actorSource, grants, deityItem } = structuredClone(assembly);
        const id = randomID();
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
        const ActorClass = actorClass();
        const preview = new ActorClass({ ...actorSource, _id: id, items: [...actorSource.items, ...grants] }, { temporary: true });
        if (trained.size) preview.updateSource(skillTraining(trained));
        preview.reset();
        const defense = preview.system?.attributes?.defesa?.value;
        return Number.isFinite(defense) ? defense : undefined;
    } catch (error) {
        warn("Criador: não foi possível calcular a Defesa prevista", error);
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
        await embedCharacterItems(actor, grants, { t20BuilderLinhagem: Boolean(dragonElement) });
        if (dragonElement) await syncLinhagem(actor);
        if (draft.aspiranteAttribute) {
            const aspirante = actor.items?.contents.find(isAspiranteHeroiPoder);
            if (aspirante) await applyAspirante(aspirante as Parameters<typeof applyAspirante>[0], draft.aspiranteAttribute);
        }
        if (deityItem) await actor.createEmbeddedDocuments("Item", [{ ...deityItem }], { t20BuilderDeity: true });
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
