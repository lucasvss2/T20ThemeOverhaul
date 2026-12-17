import { warn } from "@/utils/logging";
import { MODULE_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";
import { isArcaneSpell, type WynllaActor } from "@/atlas/wynlla-rules";
import { LINHAGEM_DRACONICA_ELEMENT_FLAG } from "@/linhagem-draconica/format";
import { replacedLineageEffect } from "@/spell-powers/lineage-rules";
import { legacySpellEffectKind, type LegacySpellPowerEffect } from "./legacy-spell-powers";
import { halfSpellCost, isBolsaMarker, spellCatalyst, spellCostEffectApplies, spellUpgradeFunding, type SpellDamageRoll } from "./spell-cost-rules";
import { allowsDevotionEffect, type DevotionCarrier } from "@/divindades/effective-devotion";
import { SWORD_GOD_POWER_KEY } from "@/divindades/sword-god";

interface UpgradeEffect extends LegacySpellPowerEffect {
    id?: string;
    name?: string;
    disabled?: boolean;
    isSuppressed?: boolean;
    changes?: readonly { key: string; value: unknown }[];
    getFlag(scope: string, key: string): unknown;
}

export interface UpgradeSpell {
    type?: string;
    name?: string;
    id?: string;
    hasAreaTarget?: boolean;
    actor?: unknown;
    flags?: FoundryItem["flags"];
    effects?: { contents: readonly UpgradeEffect[] };
    system?: { escola?: string; tipo?: string; circulo?: number; rolls?: readonly SpellDamageRoll[];
        alvo?: string; resistencia?: { atributo?: string }; ativacao?: { custo?: number } };
    validOnUseEffects?: UpgradeEffect[];
}

type Discount = (item: UpgradeSpell) => number;
type DiscountScope = "upgrades" | "spell" | "upgradeMana";
type Accumulation = "highest" | "cumulative" | "withBase";
type DiscountSource = "masterOfSchool" | "staffOfPower";
interface Allowance { label: string; amount: number; scope: DiscountScope; accumulation: Accumulation; source?: DiscountSource; native?: SelectedEffect; exclusiveFunding?: boolean }
interface UseCost { description?: unknown; cost?: unknown; qty?: number }
interface SelectedEffect { effect: UpgradeEffect; cost: number; upgrade: boolean; cantrip: boolean }
interface CostPlan { cost: number; discounts: Allowance[]; half: boolean; cantrip: boolean }
interface CastDiscount { allowances: Allowance[]; quick: boolean; base: number; spellId?: string; plan?: CostPlan; credits?: Map<string, number> }
const discounts = new Map<string, { evaluate: Discount; scope: DiscountScope; accumulation: Accumulation; source?: DiscountSource }>();
const actionDiscounts = new Map<string, Discount>();
const abilityTypes = new Set(["poder", "arma", "equipamento", "consumivel"]);
const abilityUse = (item: UpgradeSpell) => actionDiscounts.size > 0 && abilityTypes.has(item.type ?? "");
const preparingCast = new WeakMap<UpgradeSpell, CastDiscount>();
const castClones = new WeakMap<UpgradeSpell, CastDiscount>();
const displayNotes = new WeakMap<HTMLElement, HTMLParagraphElement>();
let installed = false;

export function castingSpellId(item: Pick<UpgradeSpell, "id">): string | undefined {
    return castClones.get(item)?.spellId ?? item.id;
}

const numericCost = (input: unknown): number => {
    const value = Number(input);
    return Number.isFinite(value) ? value : 0;
};
const positiveCost = (input: unknown): number => Math.max(0, numericCost(input));

export function upgradeDiscount(upgradeCost: number, allowances: readonly number[]): number {
    return Math.min(positiveCost(upgradeCost), Math.max(0, ...allowances.map(positiveCost)));
}

function available(item: UpgradeSpell): Allowance[] {
    const cast = castClones.get(item);
    if (cast) return cast.allowances;
    if (item?.type !== "magia") return [];
    const active: Allowance[] = [];
    for (const [label, { evaluate, scope, accumulation, source }] of discounts) {
        const amount = positiveCost(evaluate(item));
        if (amount) active.push({ label, amount, scope, accumulation, source });
    }
    return active;
}

function cappedDiscounts(allowances: readonly Allowance[], remaining: number): Allowance[] {
    return allowances.flatMap(allowance => {
        const amount = Math.min(allowance.amount, remaining);
        remaining -= amount;
        return amount > 0 ? [{ ...allowance, amount }] : [];
    });
}

export function selectedDiscounts(total: number, upgradeCost: number, allowances: readonly Allowance[]): Allowance[] {
    let remaining = Math.max(0, total - 1);
    let remainingUpgrades = upgradeCost;
    const pools = new Map<string, Allowance>();
    for (const allowance of allowances) {
        if (allowance.scope !== "upgradeMana") continue;
        const source = normalize(allowance.label.split(":", 1)[0]);
        if (allowance.amount > (pools.get(source)?.amount ?? 0)) pools.set(source, allowance);
    }
    const stackable = [...pools.values()].filter(allowance => !allowance.exclusiveFunding);
    const strongestExclusive = [...pools.values()].reduce<Allowance | undefined>((best, pool) =>
        pool.exclusiveFunding && pool.amount > (best?.amount ?? 0) ? pool : best, undefined);
    const availableFunding = strongestExclusive && strongestExclusive.amount > sumDiscounts(stackable) ? [strongestExclusive] : stackable;
    const funding = availableFunding.flatMap(allowance => {
        const amount = Math.min(allowance.amount, remainingUpgrades, remaining);
        remaining -= amount;
        remainingUpgrades -= amount;
        return amount > 0 ? [{ ...allowance, amount }] : [];
    });
    let highest: Allowance | undefined;
    let base: Allowance | undefined;
    let withBase: Allowance | undefined;
    let schoolMaster: Allowance | undefined;
    let powerStaff: Allowance | undefined;
    const cumulative: Allowance[] = [];
    // O mínimo de 1 PM vale para a conjuração inteira, inclusive os aprimoramentos.
    const baseRoom = Math.max(0, total - upgradeCost);
    for (const allowance of allowances) {
        if (allowance.scope === "upgradeMana") continue;
        const amount = allowance.scope === "upgrades" ? upgradeDiscount(remainingUpgrades, [allowance.amount]) : positiveCost(allowance.amount);
        if (!amount) continue;
        const applicable = { ...allowance, amount };
        if (allowance.accumulation === "cumulative") cumulative.push(applicable);
        else {
            if (allowance.source === "masterOfSchool") schoolMaster = applicable;
            if (allowance.source === "staffOfPower") powerStaff = applicable;
            if (amount > (highest?.amount ?? 0)) highest = applicable;
            if (allowance.accumulation === "withBase" && amount > (withBase?.amount ?? 0)) withBase = applicable;
            const baseAmount = Math.min(amount, baseRoom);
            if (allowance.scope === "spell" && baseAmount > (base?.amount ?? 0)) base = { ...applicable, amount: baseAmount };
        }
    }
    // Jogo do Ano, p. 337: o Cajado do Poder acumula especificamente com Mestre em Escola.
    const staffPair = schoolMaster && powerStaff ? [schoolMaster, powerStaff] : [];
    const alternatives = [highest ? [highest] : [], staffPair];
    if (base && withBase) alternatives.push([base, withBase], [...cappedDiscounts(staffPair, baseRoom), withBase]);
    const compatible = alternatives.reduce((best, candidate) => sumDiscounts(candidate) > sumDiscounts(best) ? candidate : best);
    return [...funding, ...cappedDiscounts([...compatible, ...cumulative], remaining)];
}

const sumDiscounts = (allowances: readonly Allowance[]) => allowances.reduce((sum, allowance) => sum + allowance.amount, 0);

function nativeDiscounts(effects: readonly SelectedEffect[]): Allowance[] {
    return effects.flatMap((native): Allowance[] => {
        const amount = -native.cost;
        if (amount <= 0) return [];
        const label = native.effect.name ?? "";
        const name = normalize(label);
        const funding = spellUpgradeFunding(label);
        if (funding) {
            return [{ label, amount, scope: "upgradeMana", accumulation: "cumulative", native, exclusiveFunding: funding === "exclusive" }];
        }
        const cumulative = spellCatalyst(label)?.discount || /^(foco em magia|bravado magimarcial|adepto mestre)\b|cumulativ[oa] com outras reducoes/.test(name);
        const accumulation = cumulative ? "cumulative" : "highest";
        return [{ label, amount, scope: "spell", accumulation, native }];
    });
}

export function spellManaAdjustment(item: Pick<UpgradeSpell, "actor">): number {
    const actor = item.actor as { system?: { modificadores?: { custoPM?: number } } } | undefined;
    return numericCost(actor?.system?.modificadores?.custoPM);
}

function actorReduction(item: UpgradeSpell): Allowance[] {
    const amount = -spellManaAdjustment(item);
    return amount > 0 ? [{ label: "Redução de PM da ficha", amount, scope: "spell", accumulation: "highest" }] : [];
}

function actionAllowances(item: UpgradeSpell): Allowance[] {
    return [...actionDiscounts].flatMap(([label, evaluate]): Allowance[] => {
        const amount = positiveCost(evaluate(item));
        return amount ? [{ label, amount, scope: "spell", accumulation: "cumulative" }] : [];
    });
}

function planCost(item: UpgradeSpell, base: number, effects: readonly SelectedEffect[]): CostPlan {
    const cantrip = effects.some(entry => entry.cantrip);
    const half = altaArcanaApplies(item) || effects.some(entry => entry.effect.changes?.some(change => change.key === "custo" && change.value === "/2"));
    const total = positiveCost(base) + effects.reduce((sum, entry) => sum + positiveCost(entry.cost), 0);
    if (cantrip || !total) return { cost: 0, discounts: [], half, cantrip };
    const upgrades = effects.reduce((sum, entry) => sum + (entry.upgrade ? positiveCost(entry.cost) : 0), 0);
    const discounts = selectedDiscounts(total, upgrades, [...nativeDiscounts(effects), ...actorReduction(item), ...available(item), ...actionAllowances(item)]);
    const cost = total - sumDiscounts(discounts) + positiveCost(spellManaAdjustment(item));
    return { cost, discounts, half, cantrip };
}

function applyCost(item: UpgradeSpell, base: number, effects: readonly SelectedEffect[]): { plan: CostPlan; credits: Map<string, number> } {
    const plan = planCost(item, base, effects);
    const activation = item.system?.ativacao;
    if (activation) activation.custo = plan.cost ? plan.cost - spellManaAdjustment(item) : 0;
    // O T20 agrupa os efeitos no cartão pelo nome. Faça a soma depois de decidir os custos por documento.
    const credits = new Map<string, number>();
    for (const entry of effects) {
        const label = entry.effect.name ?? "";
        const applied = plan.discounts.find(discount => discount.native === entry)?.amount ?? 0;
        credits.set(label, (credits.get(label) ?? 0) + positiveCost(entry.cost) - applied);
    }
    const cast = castClones.get(item);
    if (cast) Object.assign(cast, { plan, credits });
    return { plan, credits };
}

function abilityPlan(item: UpgradeSpell, nativeCost: number): CostPlan | undefined {
    if (nativeCost <= 0) return;
    const modifier = spellManaAdjustment(item);
    const total = Math.max(1, nativeCost + Math.min(0, modifier));
    const applied = cappedDiscounts(actionAllowances(item), total - 1);
    if (applied.length) return { cost: total - sumDiscounts(applied) + Math.max(0, modifier), discounts: applied, half: false, cantrip: false };
}

function applyAbilityCost(item: UpgradeSpell, nativeCost: number, uses: UseCost[]): void {
    const plan = abilityPlan(item, nativeCost);
    const activation = item.system?.ativacao;
    if (!plan || !activation) return;
    activation.custo = Math.max(1, plan.cost - spellManaAdjustment(item));
    const cast = castClones.get(item);
    if (cast) cast.plan = plan;
    else appendAbilityDiscountNotes(uses, plan);
}

function appendAbilityDiscountNotes(uses: UseCost[], plan: CostPlan): void {
    uses.push(...plan.discounts.map(({ label, amount }) => ({ description: label, cost: -amount, qty: 1 })));
}

const isAltaArcana = (name: string) => normalize(name) === "alta arcana";

function altaArcanaApplies(item: UpgradeSpell): boolean {
    const actor = item.actor as WynllaActor | undefined;
    const items = actor?.items?.contents ?? [];
    if (!items.some(entry => entry.type === "poder" && isAltaArcana(entry.name ?? ""))) return false;
    if (item.flags?.[MODULE_ID]?.builderSpellClass === "ventanista") return false;
    return isArcaneSpell(item, items.filter(entry => entry.type === "classe").map(entry => entry.name ?? ""));
}

const bravadoCost = (cost: number) => cost > 1 ? Math.max(1, cost - 1) : cost;

export function bravadoManaSaving(item: UpgradeSpell, cost?: number): number {
    const plan = castClones.get(item)?.plan;
    const activation = numericCost(item.system?.ativacao?.custo);
    const before = cost ?? plan?.cost ?? (activation > 0 ? activation + spellManaAdjustment(item) : 0);
    const after = bravadoCost(before);
    return (plan?.half ?? altaArcanaApplies(item)) ? halfSpellCost(before) - halfSpellCost(after) : before - after;
}

export function applyBravadoManaReduction(item: UpgradeSpell): number {
    const activation = item.system?.ativacao;
    const saved = bravadoManaSaving(item);
    if (!activation || saved <= 0) return 0;
    const before = numericCost(activation.custo) + spellManaAdjustment(item);
    const after = bravadoCost(before);
    activation.custo = after - spellManaAdjustment(item);
    const plan = castClones.get(item)?.plan;
    if (plan) plan.cost = after;
    return saved;
}

function availableCatalyst(name: string, item: UpgradeSpell): boolean {
    const school = spellCatalyst(name)?.school;
    return !school || school === item.system?.escola;
}

function scopedCostEffectApplies(name: string, item: UpgradeSpell): boolean {
    const actor = item.actor as Pick<FoundryActor, "flags" | "type"> | undefined;
    if (actor?.type === "character" && replacedLineageEffect(name)) return false;
    const element = actor?.flags?.[MODULE_ID]?.[LINHAGEM_DRACONICA_ELEMENT_FLAG];
    return spellCostEffectApplies(name, item.system?.circulo, element, item.system?.rolls);
}

const upgradeInputs = (form: HTMLElement) => [...form.querySelectorAll<HTMLInputElement>(".aprimoramentos-list li input:not([type=hidden])")];
const effectId = (input: HTMLInputElement) => input.name.match(/^aprs\.([^.]+)\.aplica$/)?.[1];
const flag = (effect: UpgradeEffect, key: string) => effect.getFlag("tormenta20", key);

function spellEffectChoices(item: UpgradeSpell): Map<string, UpgradeEffect> {
    return new Map((item.validOnUseEffects ?? []).flatMap(effect => effect.id ? [[effect.id, effect]] : []));
}

function syncSpellEffectChoices(form: HTMLElement, choices: Map<string, UpgradeEffect>, preferred?: HTMLInputElement): void {
    const inputs = upgradeInputs(form);
    const catalysts: HTMLInputElement[] = [];
    for (const input of inputs) {
        const id = effectId(input);
        if (!id) continue;
        const effect = choices.get(id);
        if (!effect) {
            input.checked = false;
            input.disabled = true;
            input.closest("li")!.hidden = true;
        } else if (spellCatalyst(effect.name ?? "")) catalysts.push(input);
    }
    const chosen = preferred?.checked && catalysts.includes(preferred) ? preferred : catalysts.find(input => input.checked);
    for (const input of catalysts) input.checked = input === chosen;
}

interface EffectChoice { aplica?: unknown; custo?: unknown }
type EffectSelection = Record<string, EffectChoice>;

function selectedEffects(item: UpgradeSpell, choices: Map<string, UpgradeEffect>, selected: EffectSelection): SelectedEffect[] {
    const spellEffects = new Set(item.effects?.contents ?? []);
    return [...choices].flatMap(([id, effect]) => {
        const entry = selected[id];
        const qty = positiveCost(entry?.aplica);
        if (!qty) return [];
        return [{ effect, cost: numericCost(entry.custo) * qty, upgrade: spellEffects.has(effect), cantrip: entry.custo === "Truque" }];
    });
}

function previewSelection(form: HTMLElement): EffectSelection {
    return Object.fromEntries(upgradeInputs(form).flatMap(input => {
        const id = effectId(input);
        if (!id || input.disabled) return [];
        const aplica = input.type === "checkbox" ? Number(input.checked) : positiveCost(input.value);
        const custo = input.closest("div")?.querySelector<HTMLInputElement>('input[type="hidden"][name$=".custo"]')?.value;
        return [[id, { aplica, custo }]];
    }));
}

function quickSelection(item: UpgradeSpell, choices: Map<string, UpgradeEffect>): EffectSelection {
    const spellEffects = new Set(item.effects?.contents ?? []);
    return Object.fromEntries([...choices].map(([id, effect]) => {
        const unit = flag(effect, "custo");
        const custo = unit === "" && spellEffects.has(effect) ? "Truque" : unit;
        return [id, { aplica: 1, custo }];
    }));
}

interface UseDialog {
    item: UpgradeSpell;
    element?: JQuery | HTMLElement;
    activateListeners(html: JQuery | HTMLElement): void;
    _onInputChange(html: JQuery | HTMLElement): unknown;
}

function dialogForm(app: UseDialog) {
    const root = app.element instanceof HTMLElement ? app.element : app.element?.[0];
    return root?.querySelector("form");
}

function displayDiscount(item: UpgradeSpell, form: HTMLFormElement): void {
    const total = form.querySelector<HTMLInputElement>(".total-cost .cost");
    if (!total || item.type !== "magia" && !abilityUse(item)) return;
    const choices = spellEffectChoices(item);
    if (item.type !== "magia") {
        const effects = selectedEffects(item, choices, previewSelection(form));
        const native = numericCost(item.system?.ativacao?.custo) + effects.reduce((sum, effect) => sum + effect.cost, 0);
        const plan = abilityPlan(item, native);
        if (plan || displayNotes.has(form)) total.value = String(plan?.cost ?? (native > 0 ? Math.max(1, native + spellManaAdjustment(item)) : 0));
        displayDiscountNotes(form, total, plan?.discounts.map(({ label, amount }) => `${label} · −${amount} PM`) ?? []);
        return;
    }
    syncSpellEffectChoices(form, choices);
    const effects = selectedEffects(item, choices, previewSelection(form));
    const plan = planCost(item, numericCost(item.system?.ativacao?.custo), effects);
    const bravado = form.querySelector<HTMLInputElement>("[data-bravado-marcial]");
    const after = plan.cost;
    if (bravado) {
        const otherSource = form.querySelector<HTMLInputElement>('[name="t20OtherSpellSource"]');
        const reduced = bravadoCost(after);
        bravado.disabled = !!otherSource?.checked || (plan.half ? halfSpellCost(after) <= halfSpellCost(reduced) : after <= reduced);
        if (bravado.disabled) bravado.checked = false;
    }
    const withBravado = bravado?.checked ? bravadoCost(after) : after;
    const final = plan.half ? halfSpellCost(withBravado) : withBravado;
    total.value = String(final);
    const labels = plan.discounts.map(allowance => {
        const amount = allowance.scope === "upgradeMana" ? `${allowance.amount} PM em aprimoramentos` : `−${allowance.amount} PM`;
        const label = spellCatalyst(allowance.label) ? allowance.label.split(":", 1)[0].trim() : allowance.label;
        return label ? `${label} · ${amount}` : amount;
    });
    if (withBravado < after) labels.push("Bravado Magimarcial · −1 PM");
    if (plan.half && final < withBravado) labels.push(`${altaArcanaApplies(item) ? "Alta Arcana" : "Metade do custo"} · −${withBravado - final} PM`);
    displayDiscountNotes(form, total, labels);
}

function displayDiscountNotes(form: HTMLFormElement, total: HTMLInputElement, labels: string[]): void {
    let note = displayNotes.get(form);
    if (!note && !labels.length) return;
    if (!note) {
        note = document.createElement("p");
        note.className = "notes t20-upgrade-discount";
        note.setAttribute("role", "status");
        total.closest(".total-cost")?.after(note);
        displayNotes.set(form, note);
    }
    note.hidden = !labels.length;
    note.textContent = labels.join(" · ");
}

export function updateSpellCostPreview(item: UpgradeSpell, form: HTMLFormElement | null | undefined): void {
    if (!form) return;
    try { displayDiscount(item, form); } catch (error) { warn("Exibição de desconto de aprimoramentos", error); }
}

interface ItemPrototype {
    roll(this: UpgradeSpell, options?: { configureDialog?: boolean }, ...args: unknown[]): unknown;
    clone(this: UpgradeSpell, ...args: unknown[]): UpgradeSpell;
    prepareFinalAttributes(this: UpgradeSpell, ...args: unknown[]): unknown;
    displayCard?(this: UpgradeSpell, args?: { options?: { onUseEffects?: UseCost[]; halfCost?: boolean; truque?: boolean; hasManaCost?: boolean } }): unknown;
    _getUsageUpdates?(this: UpgradeSpell, args: { consumeMana?: number | boolean }): { manaUpdate: { value?: number } } | false;
}

function patchCasting(): void {
    const proto = (CONFIG as unknown as { Item?: { documentClass?: { prototype: ItemPrototype } } }).Item?.documentClass?.prototype;
    if (!proto?.roll || !proto.clone || !proto.prepareFinalAttributes) return;
    const { roll, clone, prepareFinalAttributes, displayCard, _getUsageUpdates } = proto;
    const validEffects = Object.getOwnPropertyDescriptor(proto, "validOnUseEffects");
    if (validEffects?.configurable && validEffects.get) Object.defineProperty(proto, "validOnUseEffects", {
        ...validEffects,
        get(this: UpgradeSpell) {
            const effects = (validEffects.get!.call(this) as UpgradeEffect[]).filter(effect =>
                normalize(effect.name ?? "") !== SWORD_GOD_POWER_KEY
                && allowsDevotionEffect(this.actor as DevotionCarrier | undefined, effect.name ?? ""));
            if (this.type !== "magia") return effects;
            let selected = false;
            const quick = castClones.get(this)?.quick;
            const spellEffects = new Set(this.effects?.contents ?? []);
            return effects.filter(effect => {
                const name = effect.name ?? "";
                const target = flag(effect, "items");
                if (typeof target === "string" && target.trim() && !target.split(";").some(item => item.trim() === this.name)) return false;
                if (!flag(effect, spellEffects.has(effect) ? "self" : "spell")) return false;
                if (effect.isSuppressed || legacySpellEffectKind(effect) || isAltaArcana(name) || isBolsaMarker(name) || !scopedCostEffectApplies(name, this)) return false;
                if (quick && (effect.disabled || flag(effect, "aumenta"))) return false;
                if (!spellCatalyst(name)) return true;
                if (!availableCatalyst(name, this)) return false;
                if (!quick) return true;
                if (selected) return false;
                selected = true;
                return true;
            });
        },
    });
    proto.roll = function (options, ...args) {
        if (this.type !== "magia" && !abilityUse(this)) return roll.call(this, options, ...args);
        const allowances = available(this);
        // O clone da conjuração é criado antes do primeiro await e pode perder o ID da magia conhecida.
        preparingCast.set(this, { allowances, quick: options?.configureDialog === false, base: numericCost(this.system?.ativacao?.custo), spellId: this.id });
        try { return roll.call(this, options, ...args); }
        finally { preparingCast.delete(this); }
    };
    proto.clone = function (...args) {
        const result = clone.apply(this, args);
        const cast = preparingCast.get(this);
        if (cast && result && result !== this) {
            castClones.set(result, cast);
            preparingCast.delete(this);
        }
        return result;
    };
    proto.prepareFinalAttributes = function (...args) {
        // applyOnUseEffects chama este método depois de somar os efeitos ativos.
        const cast = castClones.get(this);
        if (cast?.quick) {
            cast.quick = false;
            if (this.type === "magia") {
                const choices = spellEffectChoices(this);
                applyCost(this, cast.base, selectedEffects(this, choices, quickSelection(this, choices)));
            } else applyAbilityCost(this, numericCost(this.system?.ativacao?.custo), []);
        }
        return prepareFinalAttributes.apply(this, args);
    };
    if (_getUsageUpdates) proto._getUsageUpdates = function (args) {
        const plan = castClones.get(this)?.plan;
        if (!args.consumeMana || !plan) return _getUsageUpdates.call(this, args);
        if (!plan.cost) return _getUsageUpdates.call(this, { ...args, consumeMana: false });
        const modifier = spellManaAdjustment(this);
        const cost = plan.half ? halfSpellCost(plan.cost) : plan.cost;
        const adjusted = cost - modifier;
        // O método nativo soma o modificador da ficha. Para zero, seu teste de verdade pularia a cobrança.
        if (adjusted) return _getUsageUpdates.call(this, { ...args, consumeMana: adjusted });
        const usage = _getUsageUpdates.call(this, { ...args, consumeMana: false });
        if (usage && game.settings.get("tormenta20", "automaticManaSpend")) {
            const actor = this.actor as { system: { attributes: { pm: { value: number; temp: number } } } };
            const pm = actor.system.attributes.pm;
            if (numericCost(pm.value) + numericCost(pm.temp) < cost) {
                ui.notifications.warn(game.i18n.format("T20.InsufficientMana", { name: this.name }));
                return false;
            }
            usage.manaUpdate.value = cost;
        }
        return usage;
    };
    if (displayCard) proto.displayCard = async function (args) {
        const cast = castClones.get(this);
        const options = args?.options;
        const plan = cast?.plan;
        if (options && plan && this.type !== "magia" && this.system?.ativacao) {
            const original = this.system.ativacao.custo;
            this.system.ativacao.custo = plan.cost - spellManaAdjustment(this);
            options.hasManaCost = false;
            appendAbilityDiscountNotes(options.onUseEffects ??= [], plan);
            try { return await displayCard.call(this, args); }
            finally { this.system.ativacao.custo = original; }
        }
        if (options && plan && cast.credits) {
            const costs = options.onUseEffects ??= [];
            syncChatCosts(costs, plan, cast.credits);
            options.truque ||= plan.cantrip;
            options.halfCost = plan.half && plan.cost > 1;
            // O cartão soma o modificador da ficha. Com Bravado ele pode ser o único PM cobrado.
            if (!this.system?.ativacao?.custo) options.hasManaCost = false;
        }
        return displayCard.call(this, args);
    };
}

function syncChatCosts(costs: UseCost[], plan: CostPlan, credits: Map<string, number>): void {
    for (const cost of costs) {
        const applied = credits.get(String(cost.description ?? ""));
        if (applied !== undefined && cost.cost !== "Truque") cost.cost = applied;
    }
    for (const { label, scope, amount, native } of plan.discounts) {
        if (scope === "upgradeMana" && !native) costs.push({ description: `${label} (aprimoramentos)`, cost: -amount, qty: 1 });
    }
}

interface CastConfiguration { aprs?: EffectSelection; onUseEffects?: UseCost[]; truque?: boolean }

function install(): void {
    const dlg = (game as unknown as { tormenta20?: { applications?: { AbilityUseDialog?: {
        create(item: UpgradeSpell, ...args: unknown[]): Promise<CastConfiguration | null>;
        prototype: UseDialog;
    } } } }).tormenta20?.applications?.AbilityUseDialog;
    if (!dlg) return;
    const create = dlg.create;
    dlg.create = async function (item, ...args) {
        const base = numericCost(item?.system?.ativacao?.custo);
        const choices = item?.type === "magia" ? spellEffectChoices(item) : undefined;
        const result = await create.call(this, item, ...args);
        if (result && choices) {
            try {
                const utils = (foundry as unknown as { utils: { expandObject(value: object): CastConfiguration } }).utils;
                const config = utils.expandObject(result);
                const effects = selectedEffects(item, choices, config.aprs ?? {});
                const { plan, credits } = applyCost(item, base, effects);
                if (!castClones.has(item)) syncChatCosts(result.onUseEffects ??= [], plan, credits);
            } catch (error) { warn("Desconto para conjuração", error); }
        } else if (result && abilityUse(item)) {
            applyAbilityCost(item, numericCost(item.system?.ativacao?.custo), result.onUseEffects ??= []);
        }
        return result;
    };
    const listen = dlg.prototype.activateListeners;
    dlg.prototype.activateListeners = function (html) {
        listen.call(this, html);
        const form = dialogForm(this);
        if (form && this.item.type === "magia") {
            form.addEventListener("click", event => {
                const input = event.target;
                if (input instanceof HTMLInputElement && effectId(input)) syncSpellEffectChoices(form, spellEffectChoices(this.item), input);
            }, { capture: true });
        }
        updateSpellCostPreview(this.item, form);
    };
    const inputChange = dlg.prototype._onInputChange;
    if (typeof inputChange === "function") dlg.prototype._onInputChange = function (html) {
        const result = inputChange.call(this, html);
        updateSpellCostPreview(this.item, dialogForm(this));
        return result;
    };
    Hooks.on("targetToken", user => {
        if ((user as FoundryUser | undefined)?.id !== game.user?.id) return;
        const windows = (ui as unknown as { windows?: Record<string, UseDialog> }).windows ?? {};
        for (const app of Object.values(windows)) {
            if (app instanceof (dlg as unknown as new (...args: never[]) => UseDialog)) updateSpellCostPreview(app.item, dialogForm(app));
        }
    });
    patchCasting();
}

export function registerUpgradeDiscount(label: string, discount: Discount, { withBase = false } = {}): void {
    registerDiscount(label, discount, "upgrades", withBase ? "withBase" : "highest");
}

export function registerUpgradeMana(label: string, allowance: Discount): void {
    registerDiscount(label, allowance, "upgradeMana");
}

export function registerSpellDiscount(label: string, discount: Discount, { cumulative = false, source }: { cumulative?: boolean; source?: DiscountSource } = {}): void {
    registerDiscount(label, discount, "spell", cumulative ? "cumulative" : "highest", source);
}

/** Redução cumulativa recalculada para o alvo atual de magias e outras habilidades. */
export function registerActionDiscount(label: string, discount: Discount): void {
    actionDiscounts.set(label, discount);
    if (installed) return;
    installed = true;
    Hooks.once("ready", install);
}

function registerDiscount(label: string, evaluate: Discount, scope: DiscountScope, accumulation: Accumulation = "highest", source?: DiscountSource): void {
    discounts.set(label, { evaluate, scope, accumulation, source });
    if (installed) return;
    installed = true;
    Hooks.once("ready", install);
}
