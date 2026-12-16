import { MODULE_ID } from "@/constants";
import { ALCHEMICAL_POTION } from "@/alchemy";
import { isComplicationPowerSuspended } from "@/character-builder/complications";
import { select, step } from "@/character-builder/dialog";
import { normalize } from "@/character-builder/rules";
import { SCHOOLS } from "@/character-builder/spell-schools";
import { warn } from "@/utils/logging";
import { legacySpellPowerEffect } from "@/spell-powers";

const POWER_NAME = "Especialista em Escola";
const SCHOOL_FLAG = "spellSpecialistSchool";
export type School = keyof typeof SCHOOLS;
type PowerSource = Pick<FoundryItem, "type" | "name">;

interface LegacyEffect {
    name?: unknown;
    changes?: unknown;
    flags?: FoundryItemEffect["flags"];
}

interface OwnedPower extends FoundryItem {
    actor?: (FoundryActor & { isOwner?: boolean }) | null;
    update(changes: Record<string, unknown>): Promise<unknown>;
    deleteEmbeddedDocuments(type: "ActiveEffect", ids: string[]): Promise<unknown>;
}

export function isSchoolSpecialist(item?: PowerSource): boolean {
    return item?.type === "poder" && normalize(item.name) === "especialista em escola";
}

export function schoolSpecialistPrerequisite(known: ReadonlySet<string>): boolean {
    return [...known].some(name => /^(?:caminho do arcanista:\s*)?(bruxo|mago)$/.test(normalize(name)));
}

function isSchool(choice: unknown): choice is School {
    return typeof choice === "string" && Object.hasOwn(SCHOOLS, choice);
}

function legacyEffect(effect: LegacyEffect): boolean {
    return typeof effect.name === "string" && normalize(effect.name) === "especialista em escola"
        && effect.flags?.tormenta20?.onuse === true && Array.isArray(effect.changes) && effect.changes.length === 1
        && ["cd", "system.attributes.cd", "system.resistencia.bonus"].includes(effect.changes[0].key)
        && Number(effect.changes[0].value) === 2;
}

export function bindSchoolSpecialist(item: PowerSource & { flags?: FoundryItem["flags"]; effects?: LegacyEffect[] }, school: unknown): void {
    if (!isSchoolSpecialist(item)) return;
    if (!isSchool(school)) throw new Error("Escolha a escola de Especialista em Escola.");
    item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], [SCHOOL_FLAG]: school } };
    if (item.effects) item.effects = item.effects.filter(effect => !legacyEffect(effect));
}

function chosenSchool(item: Pick<FoundryItem, "flags">): School | undefined {
    const value = item.flags?.[MODULE_ID]?.[SCHOOL_FLAG];
    return isSchool(value) ? value : undefined;
}

export function schoolSpecialistBonus(actor: Pick<FoundryActor, "items">, spell: { type?: string; flags?: FoundryItem["flags"] }, school: unknown): number {
    if (spell.type !== "magia" || !isSchool(school) || spell.flags?.[MODULE_ID]?.[ALCHEMICAL_POTION]) return 0;
    return actor.items?.contents.some(item => isSchoolSpecialist(item) && chosenSchool(item) === school && !isComplicationPowerSuspended(item)) ? 2 : 0;
}

export function chooseSpecialistSchool(title: string, save: (school: School) => void, selected?: School, back = false, close?: string) {
    const options = Object.entries(SCHOOLS).map(([value, label]) => ({ value, label }));
    let school: FormDataEntryValue | null;
    return step({ title: `${title} · ${POWER_NAME}`, back, close, confirm: "Escolher escola",
        content: `<p>A CD para resistir às suas magias da escola escolhida aumenta em +2.</p>${select("specialistSchool", "Escola de magia", options, selected ?? "", { required: true })}`,
        save(data) {
            school = data.get("specialistSchool");
            if (isSchool(school)) save(school);
        },
        validate() { if (!isSchool(school)) return "Escolha uma escola de magia."; },
    });
}

const choosing = new WeakSet<OwnedPower>();

async function configureSchool(item: OwnedPower): Promise<void> {
    if (!item.actor?.isOwner || choosing.has(item) || chosenSchool(item)) return;
    choosing.add(item);
    try {
        let school: School | undefined;
        const action = await chooseSpecialistSchool(item.actor.name, value => { school = value; });
        if (action !== "next" || !school || !item.actor.items?.get(item.id)) return;
        const oldEffects = (item.effects?.contents ?? []).filter(legacyEffect).map(effect => effect.id);
        if (oldEffects.length) await item.deleteEmbeddedDocuments("ActiveEffect", oldEffects);
        await item.update({ [`flags.${MODULE_ID}.${SCHOOL_FLAG}`]: school });
    } catch (error) {
        warn("Especialista em Escola: escolha da escola", error);
        ui.notifications.warn("Não foi possível salvar a escola de Especialista em Escola.");
    } finally {
        choosing.delete(item);
    }
}

export function setupSchoolSpecialist(): void {
    Hooks.on("createItem", (doc, options, userId) => {
        const item = doc as OwnedPower;
        if (userId === game.user?.id && !(options as { t20CharacterBuilder?: boolean } | undefined)?.t20CharacterBuilder
            && isSchoolSpecialist(item)) void configureSchool(item);
    });
    Hooks.on("renderItemSheet", (sheet, html) => {
        const item = (sheet as { item?: OwnedPower }).item;
        if (!item?.actor || !isSchoolSpecialist(item)) return;
        const root = html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
        const description = root?.querySelector('.tab[data-tab="description"] > .item-description');
        if (!description || description.querySelector("[data-t20-specialist-school]")) return;
        const section = document.createElement("p");
        section.dataset.t20SpecialistSchool = "";
        const school = chosenSchool(item);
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
    Hooks.once("ready", () => {
        const proto = (CONFIG as unknown as { Item?: { documentClass?: { prototype: object } } }).Item?.documentClass?.prototype;
        const current = proto && Object.getOwnPropertyDescriptor(proto, "validOnUseEffects");
        if (!proto || !current?.get || !current.configurable) return;
        const getEffects = current.get;
        Object.defineProperty(proto, "validOnUseEffects", { ...current, get(this: FoundryItem) {
            const effects = getEffects.call(this) as LegacyEffect[];
            return this.type === "magia" ? effects.filter(effect => !legacyEffect(effect) && !legacySpellPowerEffect(effect)) : effects;
        } });
    });
}
