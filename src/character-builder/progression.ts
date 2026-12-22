import { MODULE_ID } from "@/constants";
import { T20Overlay } from "@/overlay/T20Overlay";
import { warn } from "@/utils/logging";
import { CharacterCatalog, type ItemSource } from "./catalog";
import { chooseLevel, entryOptions, learnedSpellTradition, levelAcquisitionContext, levelGrantedItems, playerClassEntries, values, type LevelChoice } from "./choices";
import { checkboxes, ensureBuilderStyles, step } from "./dialog";
import { ageBand, ATTRIBUTE_KEYS, ATTRIBUTES, canAdvanceClass, classCanCastSpells, MAX_LEVEL, normalize, resourceAfterAdvance, spellAllowance, spellcastingAttribute } from "./rules";
import { GOLEM_SACRED_SPELL } from "./golem-builder";
import { creationSettings, embedCharacterItems, previewCharacter, type CharacterActor } from "./create";
import { CHARACTER_SCHOOLS_FLAG, MAGIMARCIAL_SCHOOLS_FLAG, validSchools } from "./spell-schools";
import { getDivindadeFlag, isNimbDevotionEffect, nimbDevotionEffect } from "@/divindades";
import { CLASS_DECISIONS_FLAG, classDecisionTraining, decisionData, type ClassDecisions } from "./class-decisions";
import { ABANDONED_KNIGHT_ABILITIES, ALMA_LIVRE, ALMA_LIVRE_FLAG, CAVALEIRO_BANDIDO, KOBOLD_TALENTS_FLAG, readAlmaLivre } from "./class-power-access";
import { actorAttributeIncreases, attributeIncreaseItem, availableAttributeIncreases, isAttributeIncrease, LEGACY_INCREASE_LEVELS_FLAG } from "./attribute-increase";
import { LINHAGEM_DRACONICA_ELEMENT_FLAG, readLinhagemElement, syncLinhagem } from "@/linhagem-draconica";
import { bindSchoolMaster, bindSchoolSpecialist, ownedSpecialistSchools } from "@/especialista-em-escola";
import { bindSpellPower, eligibleSpellPowerTargets, ownedSpellOptions, ownedSpellPowerTargets, spellPowerKind } from "@/spell-powers";
import { actorDevotionGrants, actorDevotionKey, DEVOTION_ENERGY, DEVOTION_GRANT, devotionItemSource, devotionKey, devotionLabel, devotionRecord, validDevotionEnergy, validateDevotion } from "./devotion";
import { abilityProficiencies, hasShieldProficiency, proficiencyUpdates, type ProficiencyTraits } from "./class-proficiencies";
import { reviewGroups, reviewPower, reviewSchools, reviewStats } from "./review";
import { T20_SKILLS } from "@/hidden-test/skills";
import { isComplicationPowerSuspended } from "./complications";
import { acquisitionKind, configureAcquisition, type AcquisitionContext, type SchoolChange } from "./acquisition-choices";
import { POWER_SPELL_SOURCE, WEAPON_FOCUS } from "./acquisition-effects";
import { appendMinorSpells, minorTraining, relearnableGrantedSpells } from "@/divindades/minor-grants";

function ownedAcquisitions(actor: CharacterActor): AcquisitionContext {
    const items = actor.items?.contents ?? [];
    const traits = actor.system?.tracos as ProficiencyTraits | undefined;
    const source = actor.toObject();
    const persistent = source.effects.filter(effect => {
        const duration = effect.duration as { seconds?: number; rounds?: number; turns?: number } | undefined;
        const flags = effect.flags as Record<string, Record<string, unknown>> | undefined;
        return !duration?.seconds && !duration?.rounds && !duration?.turns && !flags?.tormenta20?.durationScene && !flags?.[MODULE_ID]?.dur;
    });
    const preview = persistent.length !== source.effects.length
        ? previewCharacter({ actorSource: { ...source, effects: persistent }, grants: [] }, {}) : actor;
    return {
        intelligence: Number((preview ?? actor).system?.atributos?.int?.value ?? 0), actorId: actor.id,
        trained: new Set(Object.entries(actor.system?.pericias ?? {}).filter(([, skill]) => skill.treinado).map(([key]) => key)),
        skillLabels: Object.fromEntries(Object.entries(actor.system?.pericias ?? {}).map(([key, skill]) => [key, skill.label ?? key])),
        proficiencies: [traits?.profArmas?.value ?? [], traits?.profArmaduras?.value ?? []].flat(),
        namedWeapons: traits?.profArmas?.custom,
        powers: items.filter(item => item.type === "poder").map(item => item.name),
        spells: items.filter(item => item.type === "magia").map(item => ({
            id: item.id, name: item.name, circle: Number(item.system.circulo), school: String(item.system.escola ?? ""),
        })),
        focusedWeapons: items.flatMap(item => {
            const focus = item.flags?.[MODULE_ID]?.[WEAPON_FOCUS] as { id?: unknown; name?: unknown } | undefined;
            return typeof focus?.id === "string" && typeof focus.name === "string" ? [{ id: focus.id, name: focus.name }] : [];
        }),
    };
}

export const PROGRESSION_SETTING = "characterLevelRequests";
export const LEVEL_UP_SOUND = "characterLevelUpSound";
export const DEFAULT_LEVEL_UP_SOUND = "sounds/t20-overhaul/FF-victory-fanfare.wav";
interface Request {
    id: string;
    actorId: string;
    userId: string;
    level: number;
    classes: string;
    notice: string;
}
type Requests = Record<string, Request>;
const open = new Set<string>();
const seen = new Set<string>();
const autos = new Map<string, HTMLElement>();
let showing = false;
let scanning = false;

const draftKey = (actorId: string) => `${MODULE_ID}:level-up:${game.user?.id}:${actorId}`;

function readDraft(request: Request): LevelChoice {
    try {
        const saved = JSON.parse(localStorage.getItem(draftKey(request.actorId)) ?? "null");
        if (saved?.id === request.id && typeof saved.choice?.classId === "string" && Array.isArray(saved.choice.spells)) return saved.choice;
    } catch (error) { warn("Level UP: rascunho local indisponível", error); }
    return { classId: "", power: "", path: "", spells: [], attribute: "" };
}

function writeDraft(request: Request, choice?: LevelChoice): void {
    const key = draftKey(request.actorId);
    try {
        if (choice) localStorage.setItem(key, JSON.stringify({ id: request.id, choice }));
        else localStorage.removeItem(key);
    } catch (error) { warn("Level UP: falha ao atualizar rascunho local", error); }
}

function stored(): Requests {
    return (game.settings.get(MODULE_ID, PROGRESSION_SETTING) ?? {}) as Requests;
}

const classItems = (actor: CharacterActor) => (actor.items?.contents ?? []).filter(item => item.type === "classe");
const signature = (actor: CharacterActor) => classItems(actor).map(item => `${item.id}:${item.system.niveis}`).sort().join("/");
const actorAt = (id: string) => game.actors?.get(id) as CharacterActor | undefined;
const requests = () => Object.values(stored()).filter(request => request && typeof request.id === "string");

function valid(actor: CharacterActor, request: Request): boolean {
    return actor.type === "character" && actor.nivel === request.level && request.level < MAX_LEVEL
        && signature(actor) === request.classes && actor.flags?.[MODULE_ID]?.lastCharacterAdvance !== request.id;
}

function accessible(actor: CharacterActor, request: Request): boolean {
    const user = game.user;
    return Boolean(user && user.id === request.userId && actor.testUserPermission(user, "OWNER") && valid(actor, request));
}

function playLevelUpSound(): void {
    const src = String(game.settings.get(MODULE_ID, LEVEL_UP_SOUND) ?? "");
    if (!src) return;
    const audio = (game as unknown as { audio?: { interface: unknown; play(path: string, options: { volume: number; loop: boolean; context: unknown }): Promise<unknown> } }).audio;
    if (audio) void audio.play(src, { volume: .5, loop: false, context: audio.interface }).catch(error => warn("Level UP: áudio indisponível", error));
}

interface Player extends FoundryUser { character?: { id: string } | string | null }

function owner(actor: CharacterActor): Player | undefined {
    const players = (game.users?.contents ?? []) as Player[];
    const eligible = players.filter(player => !player.isGM && actor.testUserPermission(player, "OWNER"));
    return eligible.find(player => (typeof player.character === "string" ? player.character : player.character?.id) === actor.id)
        ?? eligible.find(player => actor.ownership[player.id] === 3 && player.active)
        ?? eligible.find(player => actor.ownership[player.id] === 3)
        ?? eligible.find(player => player.active)
        ?? eligible[0];
}

export async function notifyLevelUp(): Promise<void> {
    if (!game.user?.isGM) return;
    const eligible = (game.actors?.contents ?? []).filter(item => item.type === "character" && Number((item as CharacterActor).nivel) >= 1 && Number((item as CharacterActor).nivel) < MAX_LEVEL) as CharacterActor[];
    const candidates = eligible.map(actor => ({ actor, player: owner(actor) })).filter(entry => entry.player);
    if (!candidates.length) { ui.notifications.warn("Nenhum personagem com jogador responsável pode subir de nível."); return; }
    const selections: string[] = [];
    const action = await step({ title: "Level UP!!!", confirm: "Avisar jogadores",
        content: checkboxes("characters", "Personagens que vão subir de nível",
            candidates.map(({actor, player}) => ({ value: actor.id, label: `${actor.name} · nível ${actor.nivel} · ${player!.name}` })), [], candidates.length),
        save(data) { selections.splice(0, selections.length, ...values(data, "characters")); },
        validate() { if (!selections.length) return "Selecione pelo menos um personagem."; },
    });
    if (action !== "next" || !game.user?.isGM) return;
    const all = Object.fromEntries(requests().filter(request => {
        const actor = actorAt(request.actorId);
        return actor && valid(actor, request);
    }).map(request => [request.actorId, request]));
    for (const id of selections) {
        const actor = actorAt(id);
        const player = actor && owner(actor);
        if (!actor || !player || actor.nivel >= MAX_LEVEL) continue;
        const current = all[id];
        all[id] = { id: current?.userId === player.id ? current.id : randomID(), actorId: id,
            userId: player.id, level: actor.nivel, classes: signature(actor), notice: randomID(),
        };
    }
    await game.settings.set(MODULE_ID, PROGRESSION_SETTING, all);
    ui.notifications.info("Aviso de subida de nível registrado.");
}

function ownedSource(item: FoundryItem): string {
    const native = item as FoundryItem & { _stats?: { compendiumSource?: string } };
    return (item.flags?.[MODULE_ID]?.characterSource as string | undefined) ?? native._stats?.compendiumSource ?? "";
}

function progressionDevotion(actor: CharacterActor, catalog: CharacterCatalog) {
    const details = actor.system?.detalhes as { raca?: string } | undefined;
    const key = actorDevotionKey(actor, actor.system?.detalhes as { divindade?: string } | undefined);
    const grants = actorDevotionGrants(catalog, key, actor.items?.contents ?? []);
    const energy = actor.flags?.[MODULE_ID]?.[DEVOTION_ENERGY];
    return { key, grants, granted: [...grants.keys()], energy: validDevotionEnergy(energy) ? energy : undefined,
        race: details?.raca || actor.items?.contents.find(item => item.type === "race")?.name || "",
        classes: classItems(actor).map(item => item.name), actorId: actor.id, freeDevotion: creationSettings().freeDevotion };
}

function itemId(seed: string, number: number): string {
    // Deterministic IDs keep the same planned grants on a retry.
    return `${seed.slice(0, 12)}${number.toString(36).padStart(4, "0")}`;
}

async function planAdvance(actor: CharacterActor, request: Request, catalog: CharacterCatalog, choice: LevelChoice, owned: Map<string, FoundryItem>, lockPhysical?: boolean) {
    const current = stored()[actor.id];
    if (!current || current.id !== request.id || !accessible(actor, current)) throw new Error("A ficha mudou desde o aviso. Peça ao mestre um novo Level UP!!!.");
    const selected = catalog.entries.get(choice.classId);
    const existing = owned.get(choice.classId);
    if (!selected && !existing) throw new Error("A classe escolhida não está mais no catálogo.");
    const className = selected?.name ?? existing!.name;
    const priorDevotion = progressionDevotion(actor, catalog);
    if (!canAdvanceClass(className, priorDevotion.classes)) {
        throw new Error("A classe escolhida não está disponível para esta ficha.");
    }
    const devotion = choice.devotion ?? { key: priorDevotion.key, granted: priorDevotion.granted, energy: priorDevotion.energy };
    if (!validateDevotion(catalog, priorDevotion, devotion, className)) throw new Error("A devoção mudou. Reabra a subida e confira as escolhas.");
    const classLevel = Number(existing?.system.niveis ?? 0) + 1;
    const ids = levelGrantedItems(catalog, className, classLevel, choice, new Set((actor.items?.contents ?? []).map(item => normalize(item.name))));
    const added = await Promise.all(ids.map(async (id, i) => ({ ...await catalog.item(id), _id: itemId(request.id, i + 1) })));
    const specialistSchools = ownedSpecialistSchools(actor);
    for (const item of added) {
        bindSchoolSpecialist(item, choice.specialistSchool);
        bindSchoolMaster(item, choice.masterSchool, specialistSchools);
    }
    const configuredPower = added[ids.indexOf(choice.power)];
    if (configuredPower) bindPowerOption(configuredPower, choice.powerOption);
    const spellPower = added.find(item => spellPowerKind(item));
    const spellPowerType = spellPowerKind(spellPower);
    if (spellPower && spellPowerType) {
        const pendingSpells = added.flatMap((item, index) => item.type === "magia"
            ? [{ value: ids[index], label: item.name }] : []);
        const options = eligibleSpellPowerTargets(spellPowerType, [...ownedSpellOptions(actor), ...pendingSpells], ownedSpellPowerTargets(actor));
        const picked = options.find(option => option.value === choice.spellPowerTarget);
        if (!picked) throw new Error("A magia escolhida deixou de estar disponível para o poder.");
        const pending = pendingSpells.some(spell => spell.value === picked.value);
        bindSpellPower(spellPower, pending ? added[ids.indexOf(picked.value)]._id : picked.value);
    }
    const increases = actorAttributeIncreases(actor, current.level);
    if (isAttributeIncrease(catalog.entries.get(choice.power))) {
        const level = current.level + 1;
        const attribute = availableAttributeIncreases(catalog, increases.history, level, lockPhysical).find(key => key === choice.attribute);
        if (!attribute) throw new Error("O atributo escolhido não está disponível para Aumento de Atributo neste patamar.");
        added.push({ ...await attributeIncreaseItem(catalog, { attribute, level }), _id: itemId(request.id, ids.length + 1) });
    }
    const casting = spellAllowance(className, classLevel, choice.castingPath);
    for (const [index, item] of added.entries()) if (item.type === "magia") {
        if (item.system.resistencia) item.system.resistencia.atributo = spellcastingAttribute(className, choice.castingPath);
        item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], spellTradition: learnedSpellTradition(choice, catalog, ids[index], casting?.type ?? "div"), builderSpellClass: normalize(className) } };
    }
    if (!existing) {
        const source = await catalog.item(choice.classId);
        added.push({ ...source, _id: itemId(request.id, 0), system: { ...source.system, niveis: 1, inicial: false } });
    }
    const previousPatron = devotionRecord(actor);
    const changedDevotion = devotion.key !== priorDevotion.key;
    const previousDevotionItems = changedDevotion ? (actor.items?.contents ?? []).filter(item => item === previousPatron
        || [...priorDevotion.grants.values()].includes(item)
        || [...priorDevotion.grants.values()].some(power => item.flags?.[MODULE_ID]?.[POWER_SPELL_SOURCE] === power.id)
        || devotionKey(String((item.flags?.[MODULE_ID]?.divindadeComplicacao as { deus?: string } | undefined)?.deus ?? "")) === priorDevotion.key
            && Boolean(item.flags?.[MODULE_ID]?.divindadeComplicacao)) : [];
    const addingDevotionPowers = devotion.granted.filter(id => changedDevotion || !priorDevotion.grants.has(id));
    for (const id of addingDevotionPowers) {
        const power = await catalog.item(id);
        power.flags = { ...power.flags, [MODULE_ID]: { ...power.flags?.[MODULE_ID], [DEVOTION_GRANT]: devotion.key } };
        added.push({ ...power, _id: itemId(request.id, added.length + ids.length + 2) });
    }
    const patron = (changedDevotion || !previousPatron) && devotion.key ? await devotionItemSource(catalog, devotion.key, devotion.energy) : undefined;
    if (patron) added.push({ ...patron, _id: itemId(request.id, added.length + ids.length + 2) });
    const context = levelAcquisitionContext(catalog, className, classLevel, choice, ownedAcquisitions(actor));
    const schoolChanges: SchoolChange[] = [];
    const sources = [...ids, ...addingDevotionPowers];
    for (const id of new Set(sources)) {
        const entry = catalog.entries.get(id);
        if (!entry || !acquisitionKind(entry.name, entry.subtype)) continue;
        const power = added.find(item => item.flags?.[MODULE_ID]?.characterSource === id) ?? added[ids.indexOf(id)];
        if (!power) throw new Error(`Não foi possível preparar ${entry.name}.`);
        const change = await configureAcquisition({ catalog, power, context, grants: added, selections: choice.acquisitions?.[id],
            nextId: () => itemId(request.id, ids.length + added.length + 4),
            findSpell(id) {
                const pending = added[ids.indexOf(id)];
                const current = actor.items?.get(id);
                if (pending?._id) return { id: pending._id, school: pending.system.escola, pending };
                return current ? { id: current.id, school: String(current.system.escola ?? "") } : undefined;
            } });
        if (change) schoolChanges.push(change);
    }
    for (const power of added.filter(item => item.type === "poder")) {
        await appendMinorSpells(catalog, power, added, () => itemId(request.id, ids.length + added.length + 5));
    }
    return { current, className, classLevel, existing, priorDevotion, devotion, changedDevotion, previousDevotionItems, patron, added, increases, schoolChanges };
}

function advanceBaseAttributes(actor: CharacterActor, choice: LevelChoice): Record<string, number> {
    return Object.fromEntries([...new Set(choice.bonusAttributes ?? [])].map(key => [`system.atributos.${key}.base`,
        Number((actor.system?.atributos?.[key] as { base?: number } | undefined)?.base ?? 0)]));
}

function advanceAttributes(bases: Record<string, number>): Record<string, number> {
    return Object.fromEntries(Object.entries(bases).map(([key, base]) => [key, base + 1]));
}

function advanceProficiencies(actor: CharacterActor, catalog: CharacterCatalog, choice: LevelChoice, added: ItemSource[]) {
    const grants = abilityProficiencies(added.filter(item => item.type === "poder").map(item => item.name));
    const stoneWeapon = catalog.entries.get(choice.stoneWeapon ?? "")?.name;
    if (stoneWeapon) grants.namedWeapons.push(stoneWeapon);
    return proficiencyUpdates(actor.system?.tracos as ProficiencyTraits | undefined, grants);
}

function knightAbilitiesToRemove(actor: CharacterActor, added: ItemSource[]) {
    return added.some(item => item.type === "poder" && normalize(item.name) === CAVALEIRO_BANDIDO)
        ? (actor.items?.contents ?? []).filter(item => item.type === "poder" && item.system.tipo === "ability"
            && ABANDONED_KNIGHT_ABILITIES.includes(normalize(item.name))) : [];
}

async function reviewAdvance(actor: CharacterActor, request: Request, catalog: CharacterCatalog, choice: LevelChoice, owned: Map<string, FoundryItem>, back: boolean, lockPhysical?: boolean) {
    const plan = await planAdvance(actor, request, catalog, choice, owned, lockPhysical);
    const { added, className, classLevel, existing, devotion, previousDevotionItems, changedDevotion, patron } = plan;
    const actorSource = actor.toObject();
    const removed = [...previousDevotionItems, ...knightAbilitiesToRemove(actor, added)];
    const removedIds = new Set(removed.map(item => item.id));
    actorSource.items = actorSource.items.filter(item => item._id && !removedIds.has(item._id));
    for (const { id } of plan.schoolChanges) {
        const spell = actorSource.items.find(item => item._id === id);
        if (spell) spell.system.escola = "nec";
    }
    actorSource.effects = actorSource.effects.filter(effect => !removedIds.has(String(effect.origin ?? "").split(".Item.").at(-1) ?? ""));
    const currentClass = actorSource.items.find(item => item._id === existing?.id);
    if (currentClass) currentClass.system.niveis = classLevel;
    const training = [...classDecisionTraining(catalog, choice), ...minorTraining(added)];
    const predicted = previewCharacter({ actorSource, grants: added }, {
        ...advanceAttributes(advanceBaseAttributes(actor, choice)),
        ...Object.fromEntries(training.map(key => [`system.pericias.${key}.treinado`, true])),
        ...advanceProficiencies(actor, catalog, choice, added),
        ...(changedDevotion || patron ? { "system.detalhes.divindade": devotionLabel(catalog, devotion.key) } : {}),
    });
    const previous = actor.system?.attributes;
    const next = predicted?.system?.attributes;
    const change = (a: number | undefined, b: number | undefined) => a == null || b == null ? undefined : a === b ? `${b}` : `${a} → ${b}`;
    const resource = (before: { value?: number; max?: number } | undefined, after: { max?: number } | undefined) => {
        if (before?.max == null || before.value == null || after?.max == null) return;
        return `${before.value}/${before.max} → ${resourceAfterAdvance(before.value, before.max, after.max)}/${after.max}`;
    };
    const schools = reviewSchools(choice.schools);
    const suspended = (predicted?.items?.contents ?? []).filter(item => isComplicationPowerSuspended(item)
        && !isComplicationPowerSuspended(actor.items?.get(item.id) ?? undefined));
    return step({ title: `${actor.name} · Nível ${request.level + 1} · Revisão`, back, close: "Fazer mais tarde", confirm: "Confirmar subida",
        content: `${reviewStats([
            { key: "level", label: "Nível do personagem", value: change(request.level, request.level + 1) },
            { key: "class", label: "Classe escolhida", value: `${className} · nível ${classLevel}` },
            { key: "pv", label: "PV previstos", value: resource(previous?.pv, next?.pv) },
            { key: "pm", label: "PM previstos", value: resource(previous?.pm, next?.pm) },
            { key: "defense", label: "Defesa prevista", value: change(previous?.defesa?.value, next?.defesa?.value) },
        ])}${reviewGroups([
            { label: "Habilidades e poderes adquiridos", items: added.filter(item => item.type === "poder" && item !== patron)
                .map(item => reviewPower(item, id => added.find(spell => spell._id === id)?.name ?? actor.items?.get(id)?.name)) },
            { label: "Magias aprendidas", items: added.filter(item => item.type === "magia").map(item => item.name) },
            { label: "Escolas de magia", items: schools ? [schools] : [] },
            { label: "Atributos alterados", items: ATTRIBUTE_KEYS.flatMap(key => {
                const before = actor.system?.atributos?.[key]?.value;
                const after = predicted?.system?.atributos?.[key]?.value;
                return after == null || before === after ? [] : [`${ATTRIBUTES[key]} · ${change(before, after) ?? after}`];
            }) },
            { label: "Perícias adquiridas", items: training.filter(key => !(actor.system?.pericias?.[key] as { treinado?: boolean } | undefined)?.treinado)
                .map(key => T20_SKILLS.find(skill => skill.key === key)?.label ?? key) },
            { label: "Devoção", items: devotion.key ? [devotionLabel(catalog, devotion.key)] : [] },
            { label: "Poderes suspensos", items: suspended.map(item => item.name) },
            { label: "Itens e poderes removidos", items: removed.map(item => item.name) },
        ])}`,
        validate() { if (!accessible(actor, request) || stored()[actor.id]?.id !== request.id) return "A ficha mudou. Reabra a subida de nível pelo marcador na ficha."; },
    });
}

async function applyAdvance(actor: CharacterActor, request: Request, catalog: CharacterCatalog, choice: LevelChoice, owned: Map<string, FoundryItem>, lockPhysical?: boolean): Promise<boolean> {
    const { current, className, classLevel, existing, priorDevotion, devotion, changedDevotion, previousDevotionItems, patron, added, increases, schoolChanges }
        = await planAdvance(actor, request, catalog, choice, owned, lockPhysical);
    if (!accessible(actor, current) || stored()[actor.id]?.id !== request.id) throw new Error("A subida precisou ser atualizada. Abra a ficha novamente.");
    const native = actor.system?.attributes;
    const pv = { current: Number(native?.pv?.value ?? 0), max: Number(native?.pv?.max ?? 0) };
    const pm = { current: Number(native?.pm?.value ?? 0), max: Number(native?.pm?.max ?? 0) };
    const originalAttributes = advanceBaseAttributes(actor, choice);
    const previousDevotionSources = previousDevotionItems.map(item => ({ ...(item as FoundryItem & { toObject(): ItemSource }).toObject(), _id: item.id }));
    const priorAccess = readAlmaLivre(actor.flags?.[MODULE_ID]?.[ALMA_LIVRE_FLAG]);
    const koboldTalentTiers = koboldTiers(actor);
    if (choice.koboldTalentTier !== undefined && (!koboldTalentTiers || koboldTalentTiers.includes(choice.koboldTalentTier))) {
        throw new Error("A escolha de Talentos do Bando mudou. Abra a subida de nível novamente.");
    }
    const knownAlmaLivre = (actor.items?.contents ?? []).some(item => item.type === "poder" && normalize(item.name) === ALMA_LIVRE);
    if (choice.almaLivre && normalize(catalog.entries.get(choice.power)?.name ?? "") !== ALMA_LIVRE
        && (!knownAlmaLivre || priorAccess && (priorAccess.donor !== choice.almaLivre.donor || priorAccess.used && priorAccess.used !== choice.almaLivre.used))) {
        throw new Error("A escolha de Alma Livre mudou. Abra a subida de nível novamente.");
    }
    const created = added.filter(item => !actor.items?.get(item._id));
    const abandoned = knightAbilitiesToRemove(actor, created).map(item => ({
            id: item.id, source: (item as FoundryItem & { toObject(): ItemSource }).toObject(),
        }));
    let advancedExisting = false;
    let increasedAttribute = false;
    let changedDragonElement = false;
    const originalDragonElement = readLinhagemElement(actor);
    const dragonElement = originalDragonElement ? undefined : choice.dragonElement;
    const oldNimbEffects = (actor.effects?.contents ?? []).filter(isNimbDevotionEffect);
    const oldNimbIds = new Set(oldNimbEffects.map(effect => effect.id));
    try {
        if (!validateDevotion(catalog, progressionDevotion(actor, catalog), devotion, className)) throw new Error("A devoção deixou de estar disponível.");
        await embedCharacterItems(actor, created, { t20BuilderLinhagem: Boolean(dragonElement), t20BuilderDeity: true });
        if (schoolChanges.length) await actor.updateEmbeddedDocuments("Item", schoolChanges.map(({ id }) => ({ _id: id, "system.escola": "nec" })));
        if (previousDevotionItems.length) await actor.deleteEmbeddedDocuments("Item", previousDevotionItems.map(item => item.id), { t20BuilderDeity: true });
        if (changedDevotion && oldNimbEffects.length) await actor.deleteEmbeddedDocuments("ActiveEffect", [...oldNimbIds]);
        if (devotion.key === "nimb" && (!oldNimbEffects.length || changedDevotion)) {
            const nimb = actor.items?.contents.find(item => getDivindadeFlag(item)?.automacao === "nimb");
            if (nimb) await actor.createEmbeddedDocuments("ActiveEffect", [nimbDevotionEffect(nimb)]);
        }
        if (existing) {
            await actor.updateEmbeddedDocuments("Item", [{ _id: existing.id, "system.niveis": classLevel }]);
            advancedExisting = true;
        }
        if (actor.nivel !== current.level + 1) throw new Error("O novo nível da ficha divergiu do plano de progressão.");
        if (abandoned.length) await actor.deleteEmbeddedDocuments("Item", abandoned.map(item => item.id));
        if (Object.keys(originalAttributes).length) {
            await actor.update(advanceAttributes(originalAttributes));
            increasedAttribute = true;
        }
        if (dragonElement) {
            await actor.update({ [`flags.${MODULE_ID}.${LINHAGEM_DRACONICA_ELEMENT_FLAG}`]: dragonElement });
            changedDragonElement = true;
            await syncLinhagem(actor);
        }
        actor.reset();
        const schools = validSchools(choice.schools);
        const key = normalize(className);
        const decisions = decisionData(choice);
        const training = [...classDecisionTraining(catalog, choice), ...minorTraining(added)];
        await actor.update({
            "system.attributes.pv.value": resourceAfterAdvance(pv.current, pv.max, Number(actor.system?.attributes?.pv?.max ?? pv.max)),
            "system.attributes.pm.value": resourceAfterAdvance(pm.current, pm.max, Number(actor.system?.attributes?.pm?.max ?? pm.max)),
            [`flags.${MODULE_ID}.lastCharacterAdvance`]: request.id,
            ...advanceProficiencies(actor, catalog, choice, added),
            ...(changedDevotion || patron ? { "system.detalhes.divindade": devotionLabel(catalog, devotion.key) } : {}),
            ...(devotion.energy !== priorDevotion.energy ? devotion.energy ? { [`flags.${MODULE_ID}.${DEVOTION_ENERGY}`]: devotion.energy }
                : { [`flags.${MODULE_ID}.-=${DEVOTION_ENERGY}`]: null } : {}),
            ...(Object.keys(decisions).length ? { [`flags.${MODULE_ID}.${CLASS_DECISIONS_FLAG}.${key}`]: decisions } : {}),
            ...Object.fromEntries(training.map(skill => [`system.pericias.${skill}.treinado`, true])),
            ...(choice.almaLivre ? { [`flags.${MODULE_ID}.${ALMA_LIVRE_FLAG}`]: choice.almaLivre } : {}),
            ...(choice.koboldTalentTier !== undefined ? { [`flags.${MODULE_ID}.${KOBOLD_TALENTS_FLAG}`]: [...koboldTalentTiers!, choice.koboldTalentTier] } : {}),
            ...(Object.keys(increases.legacyLevels).length ? { [`flags.${MODULE_ID}.${LEGACY_INCREASE_LEVELS_FLAG}`]: increases.legacyLevels } : {}),
            ...(schools.length >= 3 ? { [`flags.${MODULE_ID}.${CHARACTER_SCHOOLS_FLAG}.${key}`]: schools } : {}),
            ...(schools.length === 3 && key === "magimarcialista" ? { [`flags.${MODULE_ID}.${MAGIMARCIAL_SCHOOLS_FLAG}`]: schools } : {}),
        });
    } catch (error) {
        try {
            if (advancedExisting && existing) await actor.updateEmbeddedDocuments("Item", [{ _id: existing.id, "system.niveis": classLevel - 1 }]);
            const createdIds = created.filter(item => actor.items?.get(item._id)).map(item => item._id);
            if (createdIds.length) await actor.deleteEmbeddedDocuments("Item", createdIds, { t20BuilderDeity: true });
            await embedCharacterItems(actor, previousDevotionSources.filter(item => !actor.items?.get(item._id)), { t20BuilderDeity: true });
            if (schoolChanges.length) await actor.updateEmbeddedDocuments("Item", schoolChanges.map(({ id, previous }) => ({ _id: id, "system.escola": previous })));
            const newNimbEffects = (actor.effects?.contents ?? []).filter(effect => isNimbDevotionEffect(effect) && !oldNimbIds.has(effect.id));
            if (newNimbEffects.length) await actor.deleteEmbeddedDocuments("ActiveEffect", newNimbEffects.map(effect => effect.id));
            const missingNimbEffects = oldNimbEffects.filter(effect => !actor.effects?.contents.some(current => current.id === effect.id));
            if (missingNimbEffects.length) await actor.createEmbeddedDocuments("ActiveEffect", missingNimbEffects.map(effect => effect.toObject()), { keepId: true });
            await embedCharacterItems(actor, abandoned.filter(item => !actor.items?.get(item.id)).map(item => item.source));
            if (changedDragonElement) {
                await actor.update(originalDragonElement ? { [`flags.${MODULE_ID}.${LINHAGEM_DRACONICA_ELEMENT_FLAG}`]: originalDragonElement }
                    : { [`flags.${MODULE_ID}.-=${LINHAGEM_DRACONICA_ELEMENT_FLAG}`]: null });
                await syncLinhagem(actor);
            }
            await actor.update({ "system.attributes.pv.value": pv.current, "system.attributes.pm.value": pm.current, ...(increasedAttribute ? originalAttributes : {}) });
        } catch (cleanup) { warn("Level UP: não foi possível restaurar a ficha após falha", actor.id, cleanup); }
        throw error;
    }
    refreshSheets();
    ui.notifications.info(`${actor.name} subiu para o nível ${actor.nivel}.`);
    return true;
}

function koboldTiers(actor: CharacterActor): number[] | undefined {
    if (!actor.items?.contents.some(item => item.type === "race" && ["kobold", "kobolds"].includes(normalize(item.name)))) return;
    const stored = actor.flags?.[MODULE_ID]?.[KOBOLD_TALENTS_FLAG];
    return Array.isArray(stored) ? stored.filter((entry): entry is number => Number.isInteger(entry)) : [];
}

async function openProgression(actor: CharacterActor, request: Request, announce: boolean): Promise<void> {
    if (open.has(actor.id) || !accessible(actor, request)) return;
    open.add(actor.id);
    refreshSheets();
    try {
        const catalog = new CharacterCatalog();
        const loading = catalog.load();
        if (announce) {
            T20Overlay.showLevelUp();
            playLevelUpSound();
        }
        await loading;
        const owned = new Map<string, FoundryItem>();
        const counts = new Map<string, number>();
        for (const item of classItems(actor)) {
            const origin = ownedSource(item);
            const matches = catalog.list(entry => entry.type === "classe" && normalize(entry.name) === normalize(item.name));
            const key = catalog.entries.has(origin) ? origin : matches.length === 1 ? matches[0].uuid : `owned:${item.id}`;
            owned.set(key, item);
            counts.set(key, Number(item.system.niveis ?? 0));
        }
        const available = entryOptions(playerClassEntries(catalog));
        for (const [key, item] of owned) {
            const option = available.find(entry => entry.value === key);
            if (option) option.label = `${item.name} · classe atual (${counts.get(key)})`;
            else {
                available.unshift({ value: key, label: `${item.name} · classe atual (${counts.get(key)})` });
                catalog.entries.set(key, { uuid: key, name: item.name, type: "classe", source: "Ficha", category: "", subtype: "", system: item.system });
            }
        }
        const draft = readDraft(request);
        const metadata = actor.flags?.[MODULE_ID]?.characterCreation as { age?: number | null; ageBand?: string | null } | undefined;
        const details = actor.system?.detalhes as { raca?: string; divindade?: string } | undefined;
        const band = metadata?.ageBand && metadata.age != null ? ageBand(metadata.age, details?.raca ?? "") : undefined;
        const known = new Set((actor.items?.contents ?? []).filter(item => item.flags?.[MODULE_ID]?.[GOLEM_SACRED_SPELL] !== true).map(item => normalize(item.name)));
        const classNames = classItems(actor).map(item => item.name);
        const flags = actor.flags?.[MODULE_ID];
        const traits = actor.system?.tracos as ProficiencyTraits | undefined;
        const schools = { ...(flags?.[CHARACTER_SCHOOLS_FLAG] as Record<string, string[]> | undefined) };
        const decisions = flags?.[CLASS_DECISIONS_FLAG] as Record<string, ClassDecisions> | undefined;
        const spells = (actor.items?.contents ?? []).filter(item => item.type === "magia");
        const onlyNecromancerCasts = classNames.some(name => normalize(name) === "necromante")
            && !classNames.some(name => normalize(name) !== "necromante" && spellAllowance(name, 1));
        const necromancy = spells.filter(item => {
            const source = item.flags?.[MODULE_ID]?.builderSpellClass;
            return source === "necromante" || !source && onlyNecromancerCasts;
        });
        const legacy = validSchools(flags?.[MAGIMARCIAL_SCHOOLS_FLAG]);
        if (legacy.length === 3) schools.magimarcialista = legacy;
        const choice = await chooseLevel({ catalog, classes: available, classCounts: counts, level: request.level + 1,
            known, attrs: Object.fromEntries(Object.entries(actor.system?.atributos ?? {}).map(([key, data]) => [key, Number(data.value ?? 0)])),
            trained: new Set(Object.entries(actor.system?.pericias ?? {}).filter(([, skill]) => (skill as { treinado?: boolean }).treinado).map(([key]) => key)),
            title: `${actor.name} · Nível ${request.level + 1}`, close: "Fazer mais tarde", draft, lockPhysical: band?.lockPhysical,
            schools, decisions, onSave: choice => writeDraft(request, choice),
            powerAccess: { almaLivre: readAlmaLivre(flags?.[ALMA_LIVRE_FLAG]),
                shieldProficiency: hasShieldProficiency(traits, (actor.items?.contents ?? []).filter(item => item.type === "poder").map(item => item.name)),
                canCast: classItems(actor).some(item => classCanCastSpells(item.name, Number(item.system.niveis ?? 1))),
                specialistSchools: ownedSpecialistSchools(actor) },
            koboldTalentTiers: koboldTiers(actor),
            attributeIncreases: actorAttributeIncreases(actor, request.level).history,
            knownSpellOptions: ownedSpellOptions(actor),
            relearnableSpells: relearnableGrantedSpells(actor.items?.contents ?? []),
            spellPowerTargets: ownedSpellPowerTargets(actor),
            acquisitionContext: ownedAcquisitions(actor),
            powerOptionContext: {
                proficiencies: [traits?.profArmas?.value ?? [], traits?.profArmaduras?.value ?? []].flat(),
                focused: (actor.items?.contents ?? []).flatMap(item => {
                    const skill = item.flags?.[MODULE_ID]?.[FOCUSED_SKILL];
                    return typeof skill === "string" ? [skill] : [];
                }),
            },
            necromancy: { total: necromancy.length, necromancy: necromancy.filter(item => item.system.escola === "nec").length },
            devotion: progressionDevotion(actor, catalog),
            review: (choice, back) => reviewAdvance(actor, request, catalog, choice, owned, back, band?.lockPhysical),
        });
        if (!choice) return;
        const apply = () => applyAdvance(actor, request, catalog, choice, owned, band?.lockPhysical);
        const advanced = navigator.locks ? await navigator.locks.request(`${MODULE_ID}:${actor.uuid}:${request.id}`, apply) : await apply();
        if (advanced) writeDraft(request);
    } catch (error) {
        warn("Level UP: a progressão não foi concluída", error);
        ui.notifications.error(error instanceof Error ? error.message : "Não foi possível concluir a subida de nível.");
    } finally {
        open.delete(actor.id);
        refreshSheets();
    }
}

function mountMarker(actor: CharacterActor, root: HTMLElement): void {
    const anchor = root.querySelector<HTMLElement>(".sheet-header .charlevel [data-action=resources], .charlevel [data-action=resources]");
    if (!anchor) return;
    const request = stored()[actor.id];
    const marker = root.querySelector<HTMLButtonElement>(".t20-sheet-level-pending");
    if (!request || !accessible(actor, request) || open.has(actor.id)) { marker?.remove(); return; }
    if (marker) return;
    ensureBuilderStyles();
    const button = document.createElement("button");
    button.className = "t20-sheet-level-pending";
    button.type = "button";
    const icon = document.createElement("i");
    icon.className = "fa-solid fa-plus";
    icon.setAttribute("aria-hidden", "true");
    button.append(icon);
    button.title = "Retomar subida de nível";
    button.setAttribute("aria-label", button.title);
    button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        const next = stored()[actor.id];
        if (next) void openProgression(actor, next, false);
    });
    anchor.before(button);
}

function refreshSheets(): void {
    for (const [id, node] of autos) {
        if (!node.isConnected) { autos.delete(id); continue; }
        const actor = actorAt(id);
        if (actor) mountMarker(actor, node);
    }
}

function scan(): void {
    refreshSheets();
    if (scanning || !game.user) return;
    scanning = true;
    void (async () => {
        try {
            while (true) {
                const request = requests().find(pending => {
                    const actor = actorAt(pending.actorId);
                    return actor && accessible(actor, pending) && !seen.has(pending.notice);
                });
                if (!request) break;
                const actor = actorAt(request.actorId);
                if (!actor) break;
                seen.add(request.notice);
                if (showing) continue;
                showing = true;
                try { await openProgression(actor, request, true); } finally { showing = false; }
            }
        } finally { scanning = false; }
    })();
}

export function setupProgression(): void {
    game.settings.register(MODULE_ID, PROGRESSION_SETTING, { scope: "world", config: false, type: Object, default: {}, onChange: scan });
    for (const hook of ["renderActorSheet", "renderActorSheetT20CharacterTabbed"]) Hooks.on(hook, (app, html) => {
        const sheet = app as { actor?: CharacterActor; document?: CharacterActor };
        const actor = sheet.actor ?? sheet.document;
        const root = html instanceof HTMLElement ? html : (html as JQuery | undefined)?.[0];
        if (!actor || actor.type !== "character" || !(root instanceof HTMLElement)) return;
        autos.set(actor.id, root);
        mountMarker(actor, root);
    });
    Hooks.on("updateActor", refreshSheets);
    Hooks.once("ready", () => { for (const request of requests()) seen.add(request.notice); refreshSheets(); });
}
import { bindPowerOption, FOCUSED_SKILL } from "./power-option";
