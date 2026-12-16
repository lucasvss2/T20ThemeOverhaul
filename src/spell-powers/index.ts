import { MODULE_ID } from "@/constants";
import { ALCHEMICAL_POTION } from "@/alchemy";
import { castingSpellId, registerSpellDiscount } from "@/_shared/spell-upgrade-discounts";
import { cardPicker, descriptionText, wireCardPickers, type CardOption } from "@/character-builder/cards";
import { isComplicationPowerSuspended } from "@/character-builder/complications";
import { step } from "@/character-builder/dialog";
import { normalize } from "@/character-builder/rules";
import { spellDisplayName } from "@/character-builder/spell-catalog";
import { TEMP_SPELL_FLAG } from "@/pocoes-pergaminhos";
import { warn } from "@/utils/logging";

export type SpellPowerKind = "focus" | "specialization";
export interface SpellPowerTarget { kind: SpellPowerKind; spellId: string }
type NamedItem = Pick<FoundryItem, "type" | "name">;
const LABELS: Record<SpellPowerKind, string> = { focus: "Foco em Magia", specialization: "Especialização em Magia" };
const TARGET_FLAG = "spellPowerTarget";

export function spellPowerKind(item?: NamedItem): SpellPowerKind | undefined {
    if (item?.type !== "poder") return;
    const name = normalize(item.name);
    if (/^foco em magia(?:$|\s*[:(])/.test(name)) return "focus";
    if (/^especializacao em magia(?:$|\s*[:(])/.test(name)) return "specialization";
}

export function eligibleSpellPowerTargets(kind: SpellPowerKind, options: readonly CardOption[], bindings: readonly SpellPowerTarget[]): CardOption[] {
    const focused = new Set(bindings.filter(binding => binding.kind === "focus").map(binding => binding.spellId));
    const specialized = new Set(bindings.filter(binding => binding.kind === "specialization").map(binding => binding.spellId));
    const nameOf = (option: CardOption) => normalize(spellDisplayName(option.label));
    const focusedNames = new Set(options.filter(option => focused.has(option.value)).map(nameOf));
    const valid = new Map<string, CardOption>();
    for (const option of options) {
        const name = nameOf(option);
        const eligible = kind === "focus" ? !focusedNames.has(name) : focused.has(option.value) && !specialized.has(option.value);
        if (eligible && !valid.has(name)) valid.set(name, option);
    }
    return [...valid.values()];
}

interface LegacyEffect {
    name?: unknown;
    changes?: unknown;
    flags?: FoundryItemEffect["flags"];
}

export function legacySpellPowerEffect(effect: LegacyEffect, expected?: SpellPowerKind): boolean {
    if (typeof effect.name !== "string" || effect.flags?.tormenta20?.onuse !== true || !Array.isArray(effect.changes)) return false;
    const kind = spellPowerKind({ type: "poder", name: effect.name });
    if (!kind || expected && kind !== expected) return false;
    if (kind === "focus" && !effect.changes.length && Number(effect.flags.tormenta20.custo) === -1) return true;
    if (effect.changes.length !== 1) return false;
    const { key, value } = effect.changes[0];
    return kind === "focus"
        ? ["custo", "pm", "custoPM", "system.ativacao.custo", "system.modificadores.custoPM"].includes(key) && Number(value) === -1
        : ["cd", "system.attributes.cd", "system.resistencia.bonus"].includes(key) && Number(value) === 2;
}

export function bindSpellPower(item: NamedItem & { flags?: FoundryItem["flags"]; effects?: LegacyEffect[] }, spellId: string): void {
    const kind = spellPowerKind(item);
    if (!kind || !spellId) throw new Error("Escolha uma magia válida para o poder.");
    item.flags = { ...item.flags, [MODULE_ID]: { ...item.flags?.[MODULE_ID], [TARGET_FLAG]: spellId } };
    if (item.effects) item.effects = item.effects.filter(effect => !legacySpellPowerEffect(effect, kind));
}

export function isKnownSpell(item: { type?: string; flags?: FoundryItem["flags"] }): boolean {
    return item.type === "magia" && !item.flags?.[MODULE_ID]?.[TEMP_SPELL_FLAG] && !item.flags?.[MODULE_ID]?.[ALCHEMICAL_POTION];
}

export function ownedSpellOptions(actor: Pick<FoundryActor, "items">): CardOption[] {
    return (actor.items?.contents ?? []).filter(isKnownSpell).map(spell => {
        const description = spell.system.description as { value?: string } | undefined;
        return { value: spell.id, label: spellDisplayName(spell.name), description: descriptionText(description?.value) };
    }).sort((left, right) => left.label.localeCompare(right.label, "pt-BR"));
}

function targetId(item: FoundryItem, spells: FoundryItem[]): string | undefined {
    const stored = item.flags?.[MODULE_ID]?.[TARGET_FLAG];
    if (typeof stored === "string" && spells.some(spell => spell.id === stored)) return stored;
    const suffix = item.name.match(/(?:\(([^()]+)\)|:\s*(.+))$/);
    const legacyNames = [suffix?.[1] ?? suffix?.[2], ...(item.effects?.contents ?? [])
        .filter(effect => legacySpellPowerEffect(effect, spellPowerKind(item)))
        .map(effect => effect.flags.tormenta20?.items)]
        .filter((name): name is string => typeof name === "string" && !!name.trim());
    return spells.find(spell => legacyNames.some(name => normalize(spellDisplayName(name)) === normalize(spellDisplayName(spell.name))))?.id;
}

export function ownedSpellPowerTargets(actor: Pick<FoundryActor, "items">, exclude?: string): SpellPowerTarget[] {
    const items = actor.items?.contents ?? [];
    const spells = items.filter(isKnownSpell);
    return items.flatMap((item): SpellPowerTarget[] => {
        const kind = spellPowerKind(item);
        if (!kind || exclude && item.id === exclude || isComplicationPowerSuspended(item)) return [];
        const spellId = targetId(item, spells);
        return spellId ? [{ kind, spellId }] : [];
    });
}

export function spellSpecializationBonus(actor: Pick<FoundryActor, "items">, spell: { id?: string; type?: string; flags?: FoundryItem["flags"] }): number {
    const spellId = castingSpellId(spell);
    if (!spellId || !isKnownSpell(spell)) return 0;
    const bindings = ownedSpellPowerTargets(actor).filter(binding => binding.spellId === spellId);
    return bindings.some(binding => binding.kind === "focus") && bindings.some(binding => binding.kind === "specialization") ? 2 : 0;
}

export function chooseSpellPowerTarget(kind: SpellPowerKind, options: CardOption[], title: string, save: (spellId: string) => void,
    selected = "", back = false, close?: string) {
    const description = kind === "focus" ? "O custo da magia escolhida diminui em 1 PM."
        : "A CD para resistir à magia escolhida aumenta em +2.";
    return step({ title: `${title} · ${LABELS[kind]}`, back, close, confirm: "Vincular magia",
        content: `<p>${description}</p>${cardPicker("spellPowerTarget", "Magia", options, selected)}`, setup: wireCardPickers,
        save(data) {
            const target = String(data.get("spellPowerTarget") ?? "");
            if (options.some(option => option.value === target)) save(target);
        },
        validate(data) { if (!options.some(option => option.value === data.get("spellPowerTarget"))) return "Escolha uma magia para continuar."; },
    });
}

interface OwnedPower extends FoundryItem {
    actor?: (FoundryActor & { isOwner?: boolean }) | null;
    update(changes: Record<string, unknown>): Promise<unknown>;
    deleteEmbeddedDocuments(type: "ActiveEffect", ids: string[]): Promise<unknown>;
}

const configuring = new WeakSet<OwnedPower>();
async function configure(item: OwnedPower): Promise<void> {
    const actor = item.actor;
    const kind = spellPowerKind(item);
    const spells = (actor?.items?.contents ?? []).filter(isKnownSpell);
    if (!actor?.isOwner || !kind || configuring.has(item) || targetId(item, spells)) return;
    const available = () => eligibleSpellPowerTargets(kind, ownedSpellOptions(actor), ownedSpellPowerTargets(actor, item.id));
    if (!available().length) {
        ui.notifications.warn(kind === "focus" ? "Nenhuma magia conhecida está disponível para Foco em Magia."
            : "Especialização em Magia exige Foco em uma magia conhecida.");
        return;
    }
    configuring.add(item);
    try {
        let spellId = "";
        const action = await chooseSpellPowerTarget(kind, available(), actor.name, value => { spellId = value; });
        if (action !== "next" || !actor.items?.get(item.id)) return;
        if (!available().some(option => option.value === spellId)) {
            ui.notifications.warn("A magia escolhida deixou de estar disponível para o poder.");
            return;
        }
        const old = (item.effects?.contents ?? []).filter(effect => legacySpellPowerEffect(effect, kind));
        if (old.length) await item.deleteEmbeddedDocuments("ActiveEffect", old.map(effect => effect.id));
        await item.update({ [`flags.${MODULE_ID}.${TARGET_FLAG}`]: spellId });
    } catch (error) {
        warn("Vínculo de poder de magia", error);
        ui.notifications.warn("Não foi possível vincular a magia ao poder.");
    } finally { configuring.delete(item); }
}

export function setupSpellPowers(): void {
    registerSpellDiscount(LABELS.focus, spell => {
        const actor = spell.actor as FoundryActor | undefined;
        return actor && spell.id && isKnownSpell(spell) && ownedSpellPowerTargets(actor).some(binding => binding.kind === "focus" && binding.spellId === spell.id) ? 1 : 0;
    }, { cumulative: true });
    Hooks.on("createItem", (doc, options, userId) => {
        const item = doc as OwnedPower;
        if (userId === game.user?.id && !(options as { t20CharacterBuilder?: boolean } | undefined)?.t20CharacterBuilder
            && spellPowerKind(item)) void configure(item);
    });
    Hooks.on("renderItemSheet", (sheet, html) => {
        const item = (sheet as { item?: OwnedPower }).item;
        if (!item?.actor || !spellPowerKind(item)) return;
        const root = html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
        const description = root?.querySelector('.tab[data-tab="description"] > .item-description');
        if (!description || description.querySelector("[data-t20-spell-power-target]")) return;
        const spells = (item.actor.items?.contents ?? []).filter(isKnownSpell);
        const linked = spells.find(spell => spell.id === targetId(item, spells));
        const section = document.createElement("p");
        section.dataset.t20SpellPowerTarget = "";
        if (linked) section.textContent = `Magia vinculada · ${spellDisplayName(linked.name)}`;
        else if (item.actor.isOwner) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = "Escolher magia";
            button.addEventListener("click", () => void configure(item));
            section.append(button);
        } else section.textContent = "Magia pendente";
        description.prepend(section);
    });
}
