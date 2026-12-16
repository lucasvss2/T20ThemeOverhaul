import { warn } from "@/utils/logging";
import { normalize } from "@/character-builder/rules";

interface UpgradeEffect {
    id?: string;
    name?: string;
    disabled?: boolean;
    getFlag(scope: string, key: string): unknown;
}

export interface UpgradeSpell {
    type?: string;
    name?: string;
    id?: string;
    actor?: unknown;
    flags?: FoundryItem["flags"];
    system?: { escola?: string; tipo?: string; circulo?: number; resistencia?: { atributo?: string }; ativacao?: { custo?: number } };
    validOnUseEffects?: UpgradeEffect[];
}

type Discount = (item: UpgradeSpell) => number;
type DiscountScope = "upgrades" | "spell" | "upgradeMana";
type Accumulation = "highest" | "cumulative" | "withBase";
interface Allowance { label: string; amount: number; scope: DiscountScope; accumulation: Accumulation; native?: UseCost }
interface UseCost { description?: unknown; cost?: unknown }
type NativeAllowance = Allowance & { native: UseCost };
interface CastDiscount { allowances: Allowance[]; quick: boolean; spellId?: string; nativeCredits?: Map<string, number> }
const discounts = new Map<string, { evaluate: Discount; scope: DiscountScope; accumulation: Accumulation }>();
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
    for (const [label, { evaluate, scope, accumulation }] of discounts) {
        const amount = positiveCost(evaluate(item));
        if (amount) active.push({ label, amount, scope, accumulation });
    }
    return active;
}

export function selectedDiscounts(total: number, upgradeCost: number, allowances: readonly Allowance[]): Allowance[] {
    let remaining = Math.max(0, total - 1);
    let remainingUpgrades = upgradeCost;
    const funding = allowances.filter(allowance => allowance.scope === "upgradeMana").flatMap(allowance => {
        const amount = Math.min(allowance.amount, remainingUpgrades, remaining);
        remaining -= amount;
        remainingUpgrades -= amount;
        return amount > 0 ? [{ ...allowance, amount }] : [];
    });
    let highest: Allowance | undefined;
    let base: Allowance | undefined;
    let withBase: Allowance | undefined;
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
            if (amount > (highest?.amount ?? 0)) highest = applicable;
            if (allowance.accumulation === "withBase" && amount > (withBase?.amount ?? 0)) withBase = applicable;
            const baseAmount = Math.min(amount, baseRoom);
            if (allowance.scope === "spell" && baseAmount > (base?.amount ?? 0)) base = { ...applicable, amount: baseAmount };
        }
    }
    const mutuallyCompatible = base && withBase && base.amount + withBase.amount > (highest?.amount ?? 0) ? [base, withBase]
        : highest ? [highest] : [];
    const reductions = [...mutuallyCompatible, ...cumulative].flatMap(allowance => {
        const amount = Math.min(allowance.amount, remaining);
        remaining -= amount;
        return amount ? [{ ...allowance, amount }] : [];
    });
    return [...funding, ...reductions];
}

const sumDiscounts = (allowances: readonly Allowance[]) => allowances.reduce((sum, allowance) => sum + allowance.amount, 0);

function nativeDiscounts(costs: readonly UseCost[]): NativeAllowance[] {
    return costs.flatMap((native): NativeAllowance[] => {
        const amount = -numericCost(native.cost);
        if (amount <= 0) return [];
        const label = String(native.description ?? "");
        const name = normalize(label);
        const accumulation = /^(foco em magia|bravado magimarcial|adepto mestre)\b|cumulativ[oa] com outras reducoes/.test(name) ? "cumulative" : "highest";
        return [{ label, amount, scope: "spell", accumulation, native }];
    });
}

function upgradeCost(costs: readonly UseCost[]): number {
    return costs.reduce((sum, cost) => sum + positiveCost(cost.cost), 0);
}

export function spellManaAdjustment(item: Pick<UpgradeSpell, "actor">): number {
    const actor = item.actor as { system?: { modificadores?: { custoPM?: number } } } | undefined;
    return numericCost(actor?.system?.modificadores?.custoPM);
}

function actorReduction(item: UpgradeSpell): Allowance[] {
    const amount = -spellManaAdjustment(item);
    return amount > 0 ? [{ label: "Redução de PM da ficha", amount, scope: "spell", accumulation: "highest" }] : [];
}

function applyDiscount(item: UpgradeSpell, costs: UseCost[]): void {
    const activation = item.system?.ativacao;
    if (!activation) return;
    const native = nativeDiscounts(costs);
    const total = numericCost(activation.custo) + sumDiscounts(native);
    if (total <= 0) return;
    const actor = actorReduction(item);
    const selected = selectedDiscounts(total, upgradeCost(costs), [...native, ...actor, ...available(item)]);
    // O T20 ainda subtrai o ajuste da ficha ao cobrar PM e montar o cartão.
    activation.custo = total - sumDiscounts(selected) + sumDiscounts(actor);
    for (const allowance of native) {
        const cost = allowance.native;
        const applied = selected.find(entry => entry.native === cost)?.amount ?? 0;
        cost.cost = applied ? -applied : 0;
    }
}

function selectedUpgrades(form: HTMLElement): { costs: UseCost[]; cantrip: boolean } {
    const costs: UseCost[] = [];
    let cantrip = false;
    for (const input of form.querySelectorAll<HTMLInputElement>(".aprimoramentos-list li input:not([type=hidden])")) {
        const amount = input.type === "checkbox" ? Number(input.checked) : positiveCost(input.value);
        if (!amount) continue;
        const unit = input.closest("div")?.querySelector<HTMLInputElement>('input[type="hidden"][name$=".custo"]');
        costs.push({ description: input.closest("li")?.querySelector(".item-name")?.textContent?.trim(), cost: amount * numericCost(unit?.value) });
        cantrip ||= unit?.value === "Truque";
    }
    return { costs, cantrip };
}

interface UseDialog {
    item: UpgradeSpell;
    element?: JQuery | HTMLElement;
    activateListeners(html: JQuery | HTMLElement): void;
    _onInputChange(html: JQuery | HTMLElement): unknown;
}

function displayDiscount(app: UseDialog): void {
    const root = app.element instanceof HTMLElement ? app.element : app.element?.[0];
    const form = root?.querySelector("form");
    const total = form?.querySelector<HTMLInputElement>(".total-cost .cost");
    if (!form || !total || app.item.type !== "magia") return;
    const { costs, cantrip } = selectedUpgrades(form);
    const native = nativeDiscounts(costs);
    const allowances = [...native, ...actorReduction(app.item), ...available(app.item)];
    let note = displayNotes.get(form);
    if (!allowances.length) {
        if (note) note.hidden = true;
        return;
    }
    if (!note) {
        note = document.createElement("p");
        note.className = "notes t20-upgrade-discount";
        note.setAttribute("role", "status");
        total.closest(".total-cost")?.after(note);
        displayNotes.set(form, note);
    }
    const cost = upgradeCost(costs);
    const before = cantrip ? 0 : positiveCost(app.item.system?.ativacao?.custo) + cost;
    const selected = selectedDiscounts(before, cost, allowances);
    const reduction = sumDiscounts(selected);
    total.value = String(before ? before - reduction + Math.max(0, spellManaAdjustment(app.item)) : 0);
    note.hidden = !reduction;
    note.textContent = selected.map(allowance => {
        const amount = allowance.scope === "upgradeMana" ? `${allowance.amount} PM em aprimoramentos` : `−${allowance.amount} PM`;
        return allowance.label ? `${allowance.label} · ${amount}` : amount;
    }).join(" · ");
}

function updateDiscountPreview(app: UseDialog): void {
    try { displayDiscount(app); } catch (error) { warn("Exibição de desconto de aprimoramentos", error); }
}

interface ItemPrototype {
    roll(this: UpgradeSpell, options?: { configureDialog?: boolean }, ...args: unknown[]): unknown;
    clone(this: UpgradeSpell, ...args: unknown[]): UpgradeSpell;
    prepareFinalAttributes(this: UpgradeSpell, ...args: unknown[]): unknown;
    displayCard?(this: UpgradeSpell, args?: { options?: { onUseEffects?: UseCost[] } }): unknown;
}

function patchCasting(): void {
    const proto = (CONFIG as unknown as { Item?: { documentClass?: { prototype: ItemPrototype } } }).Item?.documentClass?.prototype;
    if (!proto?.roll || !proto.clone || !proto.prepareFinalAttributes) return;
    const { roll, clone, prepareFinalAttributes, displayCard } = proto;
    proto.roll = function (options, ...args) {
        const allowances = available(this);
        if (!allowances.length && !(this.type === "magia" && options?.configureDialog === false)) return roll.call(this, options, ...args);
        // O clone da conjuração é criado antes do primeiro await e pode perder o ID da magia conhecida.
        preparingCast.set(this, { allowances, quick: options?.configureDialog === false, spellId: this.id });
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
            const costs = (this.validOnUseEffects ?? []).filter(effect => !effect.disabled)
                .map(effect => ({ description: effect.name, cost: effect.getFlag("tormenta20", "custo") }));
            if (!costs.some(effect => effect.cost === "Truque")) {
                const native = nativeDiscounts(costs);
                applyDiscount(this, costs);
                cast.nativeCredits = new Map();
                for (const { label, native: cost } of native) {
                    cast.nativeCredits.set(label, (cast.nativeCredits.get(label) ?? 0) + numericCost(cost?.cost));
                }
            }
        }
        return prepareFinalAttributes.apply(this, args);
    };
    if (displayCard) proto.displayCard = function (args) {
        const credits = castClones.get(this)?.nativeCredits;
        for (const cost of args?.options?.onUseEffects ?? []) {
            const applied = credits?.get(String(cost.description ?? ""));
            if (applied !== undefined && numericCost(cost.cost) < 0) cost.cost = applied;
        }
        return displayCard.call(this, args);
    };
}

function install(): void {
    const dlg = (game as unknown as { tormenta20?: { applications?: { AbilityUseDialog?: {
        create(item: UpgradeSpell, ...args: unknown[]): Promise<{ onUseEffects?: UseCost[]; truque?: boolean } | null>;
        prototype: UseDialog;
    } } } }).tormenta20?.applications?.AbilityUseDialog;
    if (!dlg) return;
    const create = dlg.create;
    dlg.create = async function (item, ...args) {
        const result = await create.call(this, item, ...args);
        if (result && !result.truque && item?.type === "magia") {
            try { applyDiscount(item, result.onUseEffects ?? []); } catch (error) { warn("Desconto para conjuração", error); }
        }
        return result;
    };
    const listen = dlg.prototype.activateListeners;
    dlg.prototype.activateListeners = function (html) {
        listen.call(this, html);
        updateDiscountPreview(this);
    };
    const inputChange = dlg.prototype._onInputChange;
    if (typeof inputChange === "function") dlg.prototype._onInputChange = function (html) {
        const result = inputChange.call(this, html);
        updateDiscountPreview(this);
        return result;
    };
    patchCasting();
}

export function registerUpgradeDiscount(label: string, discount: Discount, { withBase = false } = {}): void {
    registerDiscount(label, discount, "upgrades", withBase ? "withBase" : "highest");
}

export function registerUpgradeMana(label: string, allowance: Discount): void {
    registerDiscount(label, allowance, "upgradeMana");
}

export function registerSpellDiscount(label: string, discount: Discount, { cumulative = false } = {}): void {
    registerDiscount(label, discount, "spell", cumulative ? "cumulative" : "highest");
}

function registerDiscount(label: string, evaluate: Discount, scope: DiscountScope, accumulation: Accumulation = "highest"): void {
    discounts.set(label, { evaluate, scope, accumulation });
    if (installed) return;
    installed = true;
    Hooks.once("ready", install);
}
