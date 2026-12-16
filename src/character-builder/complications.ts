import { MODULE_ID } from "@/constants";
import { ensureBuilderStyles } from "./dialog";

export const COMPLICATION_POWER_FLAG = "classComplicationPower";

interface ComplicationLink {
    complicationId: string;
    classId: string;
    classSource: string;
}

export function qualifiesForClassComplicationPower(classLevels: number, totalLevels: number): boolean {
    return classLevels > 0 && classLevels * 2 >= totalLevels;
}

function source(item: FoundryItem): unknown {
    return item.flags?.[MODULE_ID]?.characterSource
        ?? (item as FoundryItem & { _stats?: { compendiumSource?: string | null } })._stats?.compendiumSource;
}

interface ComplicationPower {
    flags?: FoundryItem["flags"];
    actor?: Pick<FoundryActor, "items"> | null;
}

export function isComplicationPowerSuspended(item: ComplicationPower | undefined): boolean {
    const link = item?.flags?.[MODULE_ID]?.[COMPLICATION_POWER_FLAG] as ComplicationLink | undefined;
    const items = item?.actor?.items;
    if (!link || !items) return false;
    const complication = items.get(link.complicationId);
    if (!complication) return true;
    const classes = items.contents.filter(entry => entry.type === "classe");
    const related = classes.find(entry => entry.id === link.classId)
        ?? classes.find(entry => link.classSource && source(entry) === link.classSource);
    const levels = (entry: FoundryItem) => parseInt(String(entry.system.niveis ?? ""), 10) || 1;
    return !related || !qualifiesForClassComplicationPower(levels(related), classes.reduce((total, entry) => total + levels(entry), 0));
}

function effectSuspended(effect: FoundryItemEffect): boolean {
    const parent = effect.parent;
    if (!parent) return false;
    if (parent.type === "poder") return isComplicationPowerSuspended(parent as FoundryItem);
    const id = effect.origin?.match(/\.Item\.([^.]+)(?:\.ActiveEffect\.[^.]+)?$/)?.[1];
    return Boolean(id && isComplicationPowerSuspended((parent as FoundryActor).items?.get(id) ?? undefined));
}

function patchUntrainedSkills(): void {
    type Skill = { treinado?: boolean };
    type SkillOptions = { skillData?: Skill; rollData?: Record<string, unknown>; atributo?: string };
    interface CharacterData {
        pericias: Record<string, Skill>;
        parent: FoundryActor & { getRollData(): Record<string, unknown> };
        prepareSkill(key: string, options?: SkillOptions): Skill | undefined;
    }
    const model = (CONFIG as unknown as { Actor?: { dataModels?: { character?: { prototype: CharacterData } } } }).Actor?.dataModels?.character?.prototype;
    if (!model?.prepareSkill) return;
    const prepare = model.prepareSkill;
    model.prepareSkill = function (key, options = {}) {
        const skill = options.skillData ?? this.pericias[key];
        if (!skill || skill.treinado || !this.parent.items?.contents.some(item => item.type === "poder" && item.name === "Turrão")) {
            return prepare.call(this, key, options);
        }
        const rollData = { ...(options.rollData ?? this.parent.getRollData()), meionivel: 0 };
        return prepare.call(this, key, { ...options, rollData });
    };
}

function patchDocuments(): void {
    const classes = CONFIG as unknown as {
        Item?: { documentClass?: { prototype: FoundryItem & { roll(...args: unknown[]): unknown } } };
        ActiveEffect?: { documentClass?: { prototype: FoundryItemEffect } };
    };
    const item = classes.Item?.documentClass?.prototype;
    if (item) {
        const roll = item.roll;
        item.roll = function (...args) {
            if (isComplicationPowerSuspended(this)) {
                ui.notifications?.warn("Poder suspenso: mantenha pelo menos metade dos níveis na classe da complicação.");
                return Promise.resolve(undefined);
            }
            return roll.apply(this, args);
        };
        const onUse = Object.getOwnPropertyDescriptor(item, "validOnUseEffects");
        const getOnUse = onUse?.get;
        if (onUse?.configurable && getOnUse) Object.defineProperty(item, "validOnUseEffects", {
            ...onUse, get(this: FoundryItem) {
                return (getOnUse.call(this) as FoundryItemEffect[]).filter(effect => !effectSuspended(effect));
            },
        });
    }
    const effect = classes.ActiveEffect?.documentClass?.prototype;
    const suppressed = effect && Object.getOwnPropertyDescriptor(effect, "isSuppressed");
    const getSuppressed = suppressed?.get;
    if (effect && suppressed?.configurable && getSuppressed) Object.defineProperty(effect, "isSuppressed", {
        ...suppressed, get(this: FoundryItemEffect) {
            if (!effectSuspended(this)) return getSuppressed.call(this);
            (this as FoundryItemEffect & { _suppressed?: boolean })._suppressed = true;
            return true;
        },
    });
}

function htmlRoot(html: unknown): HTMLElement | undefined {
    return html instanceof HTMLElement ? html : (html as JQuery | undefined)?.[0];
}

export function setupClassComplicationPowers(): void {
    Hooks.once("ready", () => { patchDocuments(); patchUntrainedSkills(); });
    // O diálogo nativo monta a lista de aprimoramentos diretamente a partir do ator.
    Hooks.on("renderAbilityUseDialog", (app, html) => {
        const item = (app as { item?: FoundryItem }).item;
        const root = htmlRoot(html);
        if (!item || !root) return;
        const blocked = new Set([...(item.actor?.effects?.contents ?? []), ...(item.effects?.contents ?? [])]
            .filter(effectSuspended).map(effect => effect.id));
        for (const input of root.querySelectorAll<HTMLInputElement>('input[name^="aprs."][name$=".aplica"]')) {
            if (blocked.has(input.name.split(".")[1])) input.closest("li")?.remove();
        }
    });
    for (const hook of ["renderActorSheet", "renderActorSheetT20CharacterTabbed"]) Hooks.on(hook, (app, html) => {
        const actor = (app as { actor?: FoundryActor }).actor;
        const root = htmlRoot(html);
        if (!actor?.items || !root) return;
        for (const row of root.querySelectorAll<HTMLElement>(".item[data-item-id]")) {
            const item = actor.items.get(row.dataset.itemId ?? "");
            const existing = row.querySelector(".t20-complication-suspended");
            if (!item || !isComplicationPowerSuspended(item)) {
                existing?.remove();
                continue;
            }
            if (existing) continue;
            ensureBuilderStyles();
            const label = document.createElement("span");
            label.className = "t20-complication-suspended";
            label.textContent = "Suspenso";
            label.title = "Poder extra da complicação. Exige pelo menos metade dos níveis na classe vinculada.";
            row.querySelector(".item-name")?.append(label);
        }
    });
}
