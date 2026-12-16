import { warn } from "@/utils/logging";
import { MODULE_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";
import { isArcaneSpell, type WynllaActor } from "@/atlas/wynlla-rules";
import { LINHAGEM_DRACONICA_ELEMENT_FLAG } from "@/linhagem-draconica/format";
import { replacedLineageEffect } from "@/spell-powers/lineage-rules";
import { legacySpellEffectKind, type LegacySpellPowerEffect } from "./legacy-spell-powers";
import { halfSpellCost, spellCatalyst, spellCostEffectApplies, type SpellDamageRoll } from "./spell-cost-rules";

interface UpgradeEffect extends LegacySpellPowerEffect {
    id?: string;
    name?: string;
    disabled?: boolean;
    changes?: readonly { key: string; value: unknown }[];
    getFlag(scope: string, key: string): unknown;
}

export interface UpgradeSpell {
    type?: string;
    name?: string;
    id?: string;
    actor?: unknown;
    flags?: FoundryItem["flags"];
    effects?: { contents: readonly UpgradeEffect[] };
    system?: { escola?: string; tipo?: string; circulo?: number; rolls?: readonly SpellDamageRoll[];
        resistencia?: { atributo?: string }; ativacao?: { custo?: number } };
    validOnUseEffects?: UpgradeEffect[];
}

type Discount = (item: UpgradeSpell) => number;
type DiscountScope = "upgrades" | "spell" | "upgradeMana";
type Accumulation = "highest" | "cumulative" | "withBase";
type DiscountSource = "masterOfSchool" | "staffOfPower";
interface Allowance { label: string; amount: number; scope: DiscountScope; accumulation: Accumulation; source?: DiscountSource; native?: UseCost }
interface UseCost { description?: unknown; cost?: unknown }
type NativeAllowance = Allowance & { native: UseCost };
interface CastDiscount { allowances: Allowance[]; quick: boolean; spellId?: string; nativeCredits?: Map<string, number>; bravado?: boolean }
const discounts = new Map<string, { evaluate: Discount; scope: DiscountScope; accumulation: Accumulation; source?: DiscountSource }>();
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
    const funding = allowances.filter(allowance => allowance.scope === "upgradeMana").flatMap(allowance => {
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

function nativeDiscounts(costs: readonly UseCost[]): NativeAllowance[] {
    return costs.flatMap((native): NativeAllowance[] => {
        const amount = -numericCost(native.cost);
        if (amount <= 0) return [];
        const label = String(native.description ?? "");
        const name = normalize(label);
        const cumulative = spellCatalyst(label)?.discount || /^(foco em magia|bravado magimarcial|adepto mestre)\b|cumulativ[oa] com outras reducoes/.test(name);
        const accumulation = cumulative ? "cumulative" : "highest";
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
    const activation = numericCost(item.system?.ativacao?.custo);
    const before = cost ?? (activation > 0 ? activation + spellManaAdjustment(item) : 0);
    const after = bravadoCost(before);
    return altaArcanaApplies(item) ? halfSpellCost(before) - halfSpellCost(after) : before - after;
}

export function applyBravadoManaReduction(item: UpgradeSpell): number {
    const activation = item.system?.ativacao;
    const saved = bravadoManaSaving(item);
    if (!activation || saved <= 0) return 0;
    const before = numericCost(activation.custo) + spellManaAdjustment(item);
    activation.custo = bravadoCost(before) - spellManaAdjustment(item);
    const cast = castClones.get(item);
    if (cast) cast.bravado = true;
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
const upgradeName = (input: HTMLInputElement) => input.closest("li")?.querySelector(".item-name")?.textContent?.trim() ?? "";

function syncSpellEffectChoices(form: HTMLElement, item: UpgradeSpell, preferred?: HTMLInputElement): boolean {
    const inputs = upgradeInputs(form);
    const actor = item.actor as Pick<FoundryActor, "effects"> | undefined;
    // O formulário nativo lê as duas coleções diretamente, sem passar pelo getter da conjuração.
    const legacyIds = new Set([...(item.effects?.contents ?? []), ...(actor?.effects?.contents ?? [])]
        .filter(legacySpellEffectKind).map(effect => effect.id));
    const excluded = inputs.filter(input => {
        const id = input.name.match(/^aprs\.([^.]+)\.aplica$/)?.[1];
        const name = upgradeName(input);
        return (id !== undefined && legacyIds.has(id)) || isAltaArcana(name) || !scopedCostEffectApplies(name, item);
    });
    for (const input of excluded) {
        input.checked = false;
        input.disabled = true;
        input.closest("li")!.hidden = true;
    }
    const catalysts = inputs.filter(input => spellCatalyst(upgradeName(input)));
    const eligible = catalysts.filter(input => availableCatalyst(upgradeName(input), item));
    const choice = preferred?.checked && eligible.includes(preferred) ? preferred : eligible.find(input => input.checked);
    for (const input of catalysts) {
        const allowed = eligible.includes(input);
        input.disabled = !allowed;
        input.checked = input === choice;
        input.closest("li")!.hidden = !allowed;
    }
    return catalysts.length > 0 || excluded.length > 0;
}

function selectedUpgrades(form: HTMLElement): { costs: UseCost[]; cantrip: boolean } {
    const costs: UseCost[] = [];
    let cantrip = false;
    for (const input of upgradeInputs(form)) {
        if (input.disabled) continue;
        const amount = input.type === "checkbox" ? Number(input.checked) : positiveCost(input.value);
        if (!amount) continue;
        const unit = input.closest("div")?.querySelector<HTMLInputElement>('input[type="hidden"][name$=".custo"]');
        costs.push({ description: upgradeName(input), cost: amount * numericCost(unit?.value) });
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

function dialogForm(app: UseDialog) {
    const root = app.element instanceof HTMLElement ? app.element : app.element?.[0];
    return root?.querySelector("form");
}

function displayDiscount(item: UpgradeSpell, form: HTMLFormElement): void {
    const total = form.querySelector<HTMLInputElement>(".total-cost .cost");
    if (!total || item.type !== "magia") return;
    const managedEffects = syncSpellEffectChoices(form, item);
    const half = altaArcanaApplies(item);
    const { costs, cantrip } = selectedUpgrades(form);
    const native = nativeDiscounts(costs);
    const allowances = [...native, ...actorReduction(item), ...available(item)];
    const bravado = form.querySelector<HTMLInputElement>("[data-bravado-marcial]");
    let note = displayNotes.get(form);
    if (!allowances.length && !half && !managedEffects && !bravado) {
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
    const before = cantrip ? 0 : positiveCost(item.system?.ativacao?.custo) + cost;
    const selected = selectedDiscounts(before, cost, allowances);
    const reduction = sumDiscounts(selected);
    const after = before ? before - reduction + Math.max(0, spellManaAdjustment(item)) : 0;
    if (bravado) {
        const otherSource = form.querySelector<HTMLInputElement>('[name="t20OtherSpellSource"]');
        bravado.disabled = !!otherSource?.checked || !bravadoManaSaving(item, after);
        if (bravado.disabled) bravado.checked = false;
    }
    const withBravado = bravado?.checked ? bravadoCost(after) : after;
    const final = half ? halfSpellCost(withBravado) : withBravado;
    total.value = String(final);
    const labels = selected.map(allowance => {
        const amount = allowance.scope === "upgradeMana" ? `${allowance.amount} PM em aprimoramentos` : `−${allowance.amount} PM`;
        const label = spellCatalyst(allowance.label) ? allowance.label.split(":", 1)[0].trim() : allowance.label;
        return label ? `${label} · ${amount}` : amount;
    });
    if (withBravado < after) labels.push("Bravado Magimarcial · −1 PM");
    if (half && final < withBravado) labels.push(`Alta Arcana · −${withBravado - final} PM`);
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
            const effects = validEffects.get!.call(this) as UpgradeEffect[];
            if (this.type !== "magia") return effects;
            let selected = false;
            const quick = castClones.get(this)?.quick;
            return effects.filter(effect => {
                const name = effect.name ?? "";
                if (legacySpellEffectKind(effect) || !scopedCostEffectApplies(name, this)) return false;
                if (isAltaArcana(name) && effect.changes?.some(change => change.key === "custo" && change.value === "/2")) return false;
                if (!spellCatalyst(name)) return true;
                if (!availableCatalyst(name, this)) return false;
                if (!quick) return true;
                if (effect.disabled || selected || !effect.getFlag("tormenta20", "spell") && !effect.getFlag("tormenta20", "self")) return false;
                selected = true;
                return true;
            });
        },
    });
    proto.roll = function (options, ...args) {
        if (this.type !== "magia") return roll.call(this, options, ...args);
        const allowances = available(this);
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
            const costs = (this.validOnUseEffects ?? []).filter(effect => !effect.disabled
                && (effect.getFlag("tormenta20", "spell") || effect.getFlag("tormenta20", "self")))
                .map(effect => ({ description: effect.name, cost: effect.getFlag("tormenta20", "custo") }));
            cast.quick = false;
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
    if (_getUsageUpdates) proto._getUsageUpdates = function (args) {
        const cast = castClones.get(this);
        if (!args.consumeMana || !cast) return _getUsageUpdates.call(this, args);
        const half = altaArcanaApplies(this);
        if (!half && !cast.bravado) return _getUsageUpdates.call(this, args);
        const modifier = spellManaAdjustment(this);
        // Com Bravado, o custo interno pode ser zero. O piso vale após somar a sobretaxa.
        const activation = cast.bravado ? numericCost(this.system?.ativacao?.custo) : Number(args.consumeMana);
        const before = Math.max(1, activation + modifier);
        const cost = half ? halfSpellCost(before) : before;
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
    if (displayCard) proto.displayCard = function (args) {
        const cast = castClones.get(this);
        const credits = cast?.nativeCredits;
        for (const cost of args?.options?.onUseEffects ?? []) {
            const applied = credits?.get(String(cost.description ?? ""));
            if (applied !== undefined && numericCost(cost.cost) < 0) cost.cost = applied;
        }
        if (args?.options && !args.options.truque && cast) {
            const cost = numericCost(this.system?.ativacao?.custo) + spellManaAdjustment(this);
            // O cartão soma a sobretaxa ao custo interno. Com Bravado ela pode ser o único PM cobrado.
            if (cast.bravado && !this.system?.ativacao?.custo && cost >= 1) args.options.hasManaCost = false;
            if (altaArcanaApplies(this)) args.options.halfCost = cost > 1;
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
        const form = dialogForm(this);
        if (form && this.item.type === "magia") form.addEventListener("click", event => {
            const input = event.target;
            if (input instanceof HTMLInputElement && spellCatalyst(upgradeName(input))) syncSpellEffectChoices(form, this.item, input);
        }, { capture: true });
        updateSpellCostPreview(this.item, form);
    };
    const inputChange = dlg.prototype._onInputChange;
    if (typeof inputChange === "function") dlg.prototype._onInputChange = function (html) {
        const result = inputChange.call(this, html);
        updateSpellCostPreview(this.item, dialogForm(this));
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

export function registerSpellDiscount(label: string, discount: Discount, { cumulative = false, source }: { cumulative?: boolean; source?: DiscountSource } = {}): void {
    registerDiscount(label, discount, "spell", cumulative ? "cumulative" : "highest", source);
}

function registerDiscount(label: string, evaluate: Discount, scope: DiscountScope, accumulation: Accumulation = "highest", source?: DiscountSource): void {
    discounts.set(label, { evaluate, scope, accumulation, source });
    if (installed) return;
    installed = true;
    Hooks.once("ready", install);
}
