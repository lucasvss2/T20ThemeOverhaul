import { MODULE_ID } from "@/constants";
import { ALCHEMICAL_POTION } from "@/alchemy";
import { isComplicationPowerSuspended } from "@/character-builder/complications";
import { select, step } from "@/character-builder/dialog";
import { normalize } from "@/character-builder/rules";
import { SCHOOLS } from "@/character-builder/spell-schools";
import { warn } from "@/utils/logging";
import { legacyEffectsForPower, legacySpellEffectKind, parseSpellPowerName, type LegacySpellPowerEffect, type SpellPowerOwner } from "@/_shared/legacy-spell-powers";
import { registerSpellDiscount } from "@/_shared/spell-upgrade-discounts";

export type School = keyof typeof SCHOOLS;
type PowerSource = Pick<FoundryItem, "type" | "name">;
type SchoolPower = "specialist" | "master";
const SCHOOL_POWERS = {
    specialist: { name: "Especialista em Escola", flag: "spellSpecialistSchool", description: "A CD para resistir às suas magias da escola escolhida aumenta em +2.", field: "specialistSchool" },
    master: { name: "Mestre em Escola", flag: "spellMasterSchool", description: "O custo para lançar magias da escola escolhida diminui em 1 PM.", field: "masterSchool" },
} as const;

interface OwnedPower extends FoundryItem {
    actor?: (FoundryActor & { isOwner?: boolean }) | null;
    update(changes: Record<string, unknown>): Promise<unknown>;
    deleteEmbeddedDocuments(type: "ActiveEffect", ids: string[]): Promise<unknown>;
}

export function isSchoolSpecialist(item?: PowerSource): boolean {
    return schoolPower(item) === "specialist";
}

export function isSchoolMaster(item?: PowerSource): boolean {
    return schoolPower(item) === "master";
}

function schoolPower(item?: PowerSource): SchoolPower | undefined {
    if (item?.type !== "poder") return;
    const kind = parseSpellPowerName(item.name)?.kind;
    if (kind === "specialist" || kind === "master") return kind;
}

export function schoolSpecialistPrerequisite(known: ReadonlySet<string>): boolean {
    return [...known].some(name => /^(?:caminho do arcanista:\s*)?(bruxo|mago)$/.test(normalize(name)));
}

function isSchool(choice: unknown): choice is School {
    return typeof choice === "string" && Object.hasOwn(SCHOOLS, choice);
}

type BoundSchoolPower = PowerSource & { flags?: FoundryItem["flags"]; effects?: LegacySpellPowerEffect[] };

function bindSchoolPower(item: BoundSchoolPower, school: unknown, kind: SchoolPower): void {
    if (schoolPower(item) !== kind) return;
    const { name, flag } = SCHOOL_POWERS[kind];
    if (!isSchool(school)) throw new Error(`Escolha a escola de ${name}.`);
    item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], [flag]: school } };
    if (item.effects) item.effects = item.effects.filter(effect => legacySpellEffectKind(effect) !== kind);
}

export function bindSchoolSpecialist(item: BoundSchoolPower, school: unknown): void {
    bindSchoolPower(item, school, "specialist");
}

export function bindSchoolMaster(item: BoundSchoolPower, school: unknown, available: readonly School[]): void {
    if (!isSchoolMaster(item)) return;
    if (!isSchool(school) || !available.includes(school)) throw new Error("Mestre em Escola exige Especialista em Escola na escola escolhida.");
    bindSchoolPower(item, school, "master");
}

function chosenSchool(item: FoundryItem, kind: SchoolPower, actor: SpellPowerOwner): School | undefined {
    const flag = SCHOOL_POWERS[kind].flag;
    const value = item.flags?.[MODULE_ID]?.[flag];
    if (isSchool(value)) return value;
    const choices = [parseSpellPowerName(item.name)?.choice, item.flags?.tormenta20?.escola,
        ...legacyEffectsForPower(item, actor, kind).flatMap(effect => [parseSpellPowerName(effect.name)?.choice,
            effect.flags.tormenta20?.escola, effect.flags[MODULE_ID]?.[flag]])];
    const schools = new Set(choices.flatMap(choice => {
        if (typeof choice !== "string") return [];
        const name = normalize(choice);
        const school = allSchools.find(key => key === name || normalize(SCHOOLS[key]) === name);
        return school ? [school] : [];
    }));
    if (schools.size === 1) return [...schools][0];
}

export function ownedSpecialistSchools(actor: SpellPowerOwner): School[] {
    const schools = (actor.items?.contents ?? []).flatMap(item => {
        const school = isSchoolSpecialist(item) && !isComplicationPowerSuspended(item) ? chosenSchool(item, "specialist", actor) : undefined;
        return school ? [school] : [];
    });
    return [...new Set(schools)];
}

function canApplyToSpell(spell: { type?: string; flags?: FoundryItem["flags"] }): boolean {
    return spell.type === "magia" && !spell.flags?.[MODULE_ID]?.[ALCHEMICAL_POTION];
}

export function schoolSpecialistBonus(actor: SpellPowerOwner, spell: { type?: string; flags?: FoundryItem["flags"] }, school: unknown): number {
    return canApplyToSpell(spell) && isSchool(school) && ownedSpecialistSchools(actor).includes(school) ? 2 : 0;
}

export function schoolMasterDiscount(actor: SpellPowerOwner, spell: { type?: string; flags?: FoundryItem["flags"] }, school: unknown): number {
    if (!canApplyToSpell(spell) || !isSchool(school)
        || !actor.items?.contents.some(item => isSchoolMaster(item) && chosenSchool(item, "master", actor) === school && !isComplicationPowerSuspended(item))) return 0;
    return ownedSpecialistSchools(actor).includes(school) ? 1 : 0;
}

function chooseSchoolPower(kind: SchoolPower, title: string, available: readonly School[], save: (school: School) => void,
    selected?: School, back = false, close?: string) {
    const { name, description, field } = SCHOOL_POWERS[kind];
    const options = (Object.keys(SCHOOLS) as School[]).filter(school => available.includes(school))
        .map(value => ({ value, label: SCHOOLS[value] }));
    let school: FormDataEntryValue | null;
    return step({ title: `${title} · ${name}`, back, close, confirm: "Escolher escola",
        content: `<p>${description}</p>${select(field, "Escola de magia", options, selected ?? "", { required: true })}`,
        save(data) {
            school = data.get(field);
            if (isSchool(school) && available.includes(school)) save(school);
        },
        validate() { if (!isSchool(school) || !available.includes(school)) return "Escolha uma escola de magia."; },
    });
}

const allSchools = Object.keys(SCHOOLS) as School[];
export function chooseSpecialistSchool(title: string, save: (school: School) => void, selected?: School, back = false, close?: string) {
    return chooseSchoolPower("specialist", title, allSchools, save, selected, back, close);
}

export function chooseMasterSchool(title: string, available: readonly School[], save: (school: School) => void, selected?: School, back = false, close?: string) {
    return chooseSchoolPower("master", title, available, save, selected, back, close);
}

const choosing = new WeakSet<OwnedPower>();

async function configureSchool(item: OwnedPower): Promise<void> {
    const actor = item.actor;
    const kind = schoolPower(item);
    if (!actor?.isOwner || !kind || choosing.has(item) || chosenSchool(item, kind, actor)) return;
    const { name, flag } = SCHOOL_POWERS[kind];
    const available = () => kind === "master" ? ownedSpecialistSchools(actor) : allSchools;
    const options = available();
    if (!options.length) {
        ui.notifications.warn("Escolha a escola de Especialista em Escola antes de configurar Mestre em Escola.");
        return;
    }
    choosing.add(item);
    try {
        let school: School | undefined;
        const action = await chooseSchoolPower(kind, actor.name, options, value => { school = value; });
        if (action !== "next" || !school || !actor.items?.get(item.id)) return;
        if (!available().includes(school)) {
            ui.notifications.warn("A escola escolhida deixou de estar disponível para Mestre em Escola.");
            return;
        }
        await item.update({ [`flags.${MODULE_ID}.${flag}`]: school });
        const oldEffects = (item.effects?.contents ?? []).filter(effect => legacySpellEffectKind(effect) === kind).map(effect => effect.id);
        if (oldEffects.length) await item.deleteEmbeddedDocuments("ActiveEffect", oldEffects);
    } catch (error) {
        warn(`${name}: escolha da escola`, error);
        ui.notifications.warn(`Não foi possível salvar a escola de ${name}.`);
    } finally {
        choosing.delete(item);
    }
}

export function setupSchoolSpecialist(): void {
    registerSpellDiscount(SCHOOL_POWERS.master.name, spell => {
        const actor = spell.actor as FoundryActor | undefined;
        return actor ? schoolMasterDiscount(actor, spell, spell.system?.escola) : 0;
    }, { source: "masterOfSchool" });
    Hooks.on("createItem", (doc, options, userId) => {
        const item = doc as OwnedPower;
        if (userId === game.user?.id && !(options as { t20CharacterBuilder?: boolean } | undefined)?.t20CharacterBuilder
            && schoolPower(item)) void configureSchool(item);
    });
    Hooks.on("renderItemSheet", (sheet, html) => {
        const item = (sheet as { item?: OwnedPower }).item;
        const kind = schoolPower(item);
        if (!item?.actor || !kind) return;
        const root = html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
        const description = root?.querySelector('.tab[data-tab="description"] > .item-description');
        if (!description || description.querySelector("[data-t20-specialist-school]")) return;
        const section = document.createElement("p");
        section.dataset.t20SpecialistSchool = "";
        const school = chosenSchool(item, kind, item.actor);
        if (school) section.textContent = `Escola escolhida · ${SCHOOLS[school]}`;
        else if (item.actor.isOwner) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = "Escolher escola de magia";
            button.addEventListener("click", () => void configureSchool(item));
            section.append(button);
        } else section.textContent = "Escola de magia pendente";
        description.prepend(section);
    });
}
