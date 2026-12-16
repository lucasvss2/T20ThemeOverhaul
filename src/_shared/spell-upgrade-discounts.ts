import { warn } from "@/utils/logging";

interface UpgradeEffect {
    id?: string;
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
type DiscountScope = "upgrades" | "spell";
type Allowances = Array<[string, number, DiscountScope]>;
interface CastDiscount { allowances: Allowances; quick: boolean; spellId?: string }
const discounts = new Map<string, { evaluate: Discount; scope: DiscountScope }>();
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
    return Math.min(positiveCost(upgradeCost), allowances.reduce((sum, amount) => sum + positiveCost(amount), 0));
}

function available(item: UpgradeSpell): Allowances {
    const cast = castClones.get(item);
    if (cast) return cast.allowances;
    if (item?.type !== "magia") return [];
    const active: Allowances = [];
    for (const [label, { evaluate, scope }] of discounts) {
        const limit = positiveCost(evaluate(item));
        if (limit) active.push([label, limit, scope]);
    }
    return active;
}

export function spellCostReduction(total: number, upgrades: number, upgradeAllowances: readonly number[], spellAllowances: readonly number[]): number {
    return Math.min(Math.max(0, total - 1), upgradeDiscount(upgrades, upgradeAllowances) + spellAllowances.reduce((sum, amount) => sum + positiveCost(amount), 0));
}

function reductionFor(item: UpgradeSpell, total: number, upgradeCost: number): number {
    const allowances = available(item);
    return spellCostReduction(total, upgradeCost, allowances.filter(([, , scope]) => scope === "upgrades").map(([, amount]) => amount),
        allowances.filter(([, , scope]) => scope === "spell").map(([, amount]) => amount));
}

function applyDiscount(item: UpgradeSpell, cost: number): number {
    const activation = item.system?.ativacao;
    const total = positiveCost(activation?.custo);
    if (!activation || total <= 1) return 0;
    const reduction = reductionFor(item, total, cost);
    if (reduction > 0) activation.custo = total - reduction;
    return reduction;
}

function selectedUpgrades(form: HTMLElement): { cost: number; cantrip: boolean } {
    let cost = 0;
    let cantrip = false;
    for (const input of form.querySelectorAll<HTMLInputElement>(".aprimoramentos-list li input:not([type=hidden])")) {
        const amount = input.type === "checkbox" ? Number(input.checked) : positiveCost(input.value);
        if (!amount) continue;
        const unit = input.closest("div")?.querySelector<HTMLInputElement>('input[type="hidden"][name$=".custo"]');
        cost += amount * numericCost(unit?.value);
        cantrip ||= unit?.value === "Truque";
    }
    return { cost, cantrip };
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
    const applied = available(app.item);
    if (!form || !total || !applied.length || !applied.some(([, , scope]) => scope === "spell")
        && !form.querySelector(".aprimoramentos-list li input:not([type=hidden])")) return;
    const { cost, cantrip } = selectedUpgrades(form);
    let note = displayNotes.get(form);
    if (!note) {
        note = document.createElement("p");
        note.className = "notes t20-upgrade-discount";
        note.setAttribute("role", "status");
        total.closest(".total-cost")?.after(note);
        displayNotes.set(form, note);
    }
    const base = positiveCost(app.item.system?.ativacao?.custo);
    const before = cantrip || (!base && cost <= 0) ? 0 : Math.max(1, base + cost);
    const reduction = reductionFor(app.item, before, cost);
    total.value = String(before - reduction);
    const appliesToTotal = applied.some(([, , scope]) => scope === "spell");
    const message = reduction ? `−${reduction} PM${appliesToTotal ? "" : " em aprimoramentos"}`
        : appliesToTotal ? "desconto disponível acima de 1 PM" : "desconto aplicado ao selecionar aprimoramentos";
    note.textContent = `${applied.map(([label]) => label).join(" e ")} · ${message}.`;
}

function updateDiscountPreview(app: UseDialog): void {
    try { displayDiscount(app); } catch (error) { warn("Exibição de desconto de aprimoramentos", error); }
}

interface ItemPrototype {
    roll(this: UpgradeSpell, options?: { configureDialog?: boolean }, ...args: unknown[]): unknown;
    clone(this: UpgradeSpell, ...args: unknown[]): UpgradeSpell;
    prepareFinalAttributes(this: UpgradeSpell, ...args: unknown[]): unknown;
}

function patchCasting(): void {
    const proto = (CONFIG as unknown as { Item?: { documentClass?: { prototype: ItemPrototype } } }).Item?.documentClass?.prototype;
    if (!proto?.roll || !proto.clone || !proto.prepareFinalAttributes) return;
    const { roll, clone, prepareFinalAttributes } = proto;
    proto.roll = function (options, ...args) {
        const allowances = available(this);
        if (!allowances.length) return roll.call(this, options, ...args);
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
            const cost = (this.validOnUseEffects ?? []).reduce((sum, effect) => effect.disabled ? sum : sum + numericCost(effect.getFlag("tormenta20", "custo")), 0);
            applyDiscount(this, cost);
        }
        return prepareFinalAttributes.apply(this, args);
    };
}

function install(): void {
    const dlg = (game as unknown as { tormenta20?: { applications?: { AbilityUseDialog?: {
        create(item: UpgradeSpell, ...args: unknown[]): Promise<{ onUseEffects?: { cost?: unknown }[]; truque?: boolean } | null>;
        prototype: UseDialog;
    } } } }).tormenta20?.applications?.AbilityUseDialog;
    if (!dlg) return;
    const create = dlg.create;
    dlg.create = async function (item, ...args) {
        const result = await create.call(this, item, ...args);
        if (result && !result.truque && item?.type === "magia") {
            const cost = result.onUseEffects?.reduce((sum, effect) => sum + numericCost(effect.cost), 0) ?? 0;
            try { applyDiscount(item, cost); } catch (error) { warn("Desconto de aprimoramentos", error); }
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

export function registerUpgradeDiscount(label: string, discount: Discount): void {
    registerDiscount(label, discount, "upgrades");
}

export function registerSpellDiscount(label: string, discount: Discount): void {
    registerDiscount(label, discount, "spell");
}

function registerDiscount(label: string, evaluate: Discount, scope: DiscountScope): void {
    discounts.set(label, { evaluate, scope });
    if (installed) return;
    installed = true;
    Hooks.once("ready", install);
}
