import { MODULE_ID } from "@/constants";
import { normalizeCondName as norm } from "@/spell-resistance/index";
import { isActiveGM } from "@/_shared/gm";
import { applyBravadoManaReduction, bravadoManaSaving } from "@/_shared/spell-upgrade-discounts";
import { TEMP_SPELL_FLAG } from "@/pocoes-pergaminhos";
import { warn } from "@/utils/logging";
import { chargeUse, normalizeCharges, type Charge, type Charges } from "./charges";
import { addChargeControls, injectTrackerStyles, isMagicPower, refreshPowerPanels, renderPowerItemSheet, renderPowerSummaries, selectedSchools } from "./tracker";
import { attackModifiers, castingPatch, confirm, filterLegacyEffects, offerBite, setupFlorianPowers } from "./powers";

export const CHARGES_FLAG = "magimarcialistaCargas";
const FLAG_PATH = `flags.${MODULE_ID}.${CHARGES_FLAG}`;

export interface Effect {
    id?: string;
    uuid?: string;
    name?: string;
    origin?: string;
    statuses?: Set<string>;
    disabled?: boolean;
    active?: boolean;
    flags?: Record<string, Record<string, unknown>>;
    changes?: { key: string; mode: number; value: string | number }[];
}
export interface RollPart {
    name: string;
    type: string;
    parts: string[][];
}
export interface TestRoll {
    total: number;
    terms: Array<{ total: number }>;
    dice: Array<{ options: { critical?: number; fumble?: number } }>;
    _critical?: boolean;
    _fumble?: boolean;
    options: Record<string, unknown>;
    reroll(): Promise<TestRoll>;
}
export interface Item {
    id?: string;
    uuid?: string;
    name?: string;
    type?: string;
    actor?: Actor;
    flags?: Record<string, Record<string, unknown>>;
    sheet?: { render(force: boolean): unknown };
    system: {
        niveis?: number;
        rolls?: RollPart[];
        rolled?: Record<string, TestRoll>;
        criticoM?: number;
        ativacao?: { custo?: number; execucao?: string };
        resistencia?: { atributo?: string };
        tipo?: string;
        escola?: string;
        circulo?: number;
        subtipo?: string;
        origin?: string;
        proposito?: string;
        empunhadura?: string;
        equipado?: number | boolean;
        equipado2?: { slot?: number; type?: string };
        grupo?: string;
        description?: { value?: string };
    };
    roll(options?: ItemUse): Promise<unknown>;
    update(changes: Record<string, unknown>): Promise<unknown>;
}
export interface Actor {
    id: string;
    uuid: string;
    name: string;
    isOwner?: boolean;
    items: { contents: Item[] };
    effects?: { contents: Effect[] };
    statuses?: Set<string>;
    system: {
        atributos?: { car?: { value?: number } };
        pericias?: { atua?: { atributo?: string } };
        attributes?: { conjuracao?: string; pm?: { value?: number; temp?: number; atributos?: { car?: boolean } } };
    };
    getFlag(scope: string, key: string): unknown;
    getRollData?(): { ataque?: string | number; semataque?: string | number };
    update(changes: Record<string, unknown>): Promise<unknown>;
    spendMana(amount: number): Promise<unknown>;
    toggleStatusEffect(id: string, options: { active: boolean }): Promise<unknown>;
    deleteEmbeddedDocuments(type: string, ids: string[]): Promise<unknown>;
}
export interface ItemUse {
    configureDialog?: boolean;
    createMessage?: boolean;
    extra?: Record<string, unknown>;
    t20ExtraAttack?: boolean;
}
export interface Configuration {
    t20Aggress?: boolean;
    t20NotAggress?: boolean;
    t20OtherSpellSource?: boolean;
    t20SpendCharge?: boolean;
    t20Flanking?: boolean;
    t20Esgrima?: boolean;
    t20Faro?: boolean;
    t20PerformDC?: string | number;
    t20Retryable?: boolean;
    truque?: boolean;
    brew?: boolean;
    onUseEffects?: { description: string; cost: number; qty: number }[];
}

interface UseContext {
    source: Item;
    rollItem?: Item;
    action: ItemUse;
    gain?: Charge;
    spend?: Charge;
    empowered: boolean;
    validAttack: boolean;
    sawDialog?: boolean;
    aggress?: boolean;
}
const queues = new Map<string, Promise<unknown>>();
const contexts = new WeakMap<Actor, UseContext>();

export function hasPower(actor: Actor, power: string): boolean {
    return Boolean(actor.items?.contents.some(item => item.type === "poder" && norm(item.name ?? "") === power));
}

export function classLevel(actor: Actor): number {
    return Number(actor.items?.contents.find(item => item.type === "classe" && norm(item.name ?? "") === "magimarcialista")?.system.niveis ?? 0);
}

export function maxCharges(actor: Actor): number {
    return Math.max(0, Math.floor(Number(actor.system.atributos?.car?.value) || 0));
}

export function currentCharges(actor: Actor): Charges {
    return normalizeCharges(actor.getFlag(MODULE_ID, CHARGES_FLAG) as Partial<Charges> | undefined, maxCharges(actor));
}

export function isAttack(item: Item): boolean {
    return Boolean(item.system.rolls?.some(r => r.type === "ataque" && r.parts[0]?.[0]));
}

export function classSpell(item: Item): boolean {
    const flags = item.flags?.[MODULE_ID];
    if (item.type !== "magia" || !item.actor || flags?.[TEMP_SPELL_FLAG]) return false;
    if (item.system.tipo !== "arc" && !(item.system.tipo === "uni" && flags?.spellTradition === "arc")) return false;
    if (flags?.builderSpellClass && flags.builderSpellClass !== "magimarcialista") return false;
    const level = classLevel(item.actor);
    if (!level || !item.actor.items.contents.some(spell => spell.id === item.id && spell.type === "magia")) return false;
    const schools = selectedSchools(item.actor);
    const circle = level >= 14 ? 4 : level >= 10 ? 3 : level >= 6 ? 2 : 1;
    return schools.length === 3 && schools.includes(item.system.escola ?? "") && Number(item.system.circulo ?? 1) <= circle;
}

export function runForActor<T>(actor: Actor, operation: () => Promise<T>): Promise<T> {
    const pending = queues.get(actor.uuid) ?? Promise.resolve();
    const result = pending.then(operation);
    const tail = result.catch(() => undefined);
    queues.set(actor.uuid, tail);
    void tail.then(() => { if (queues.get(actor.uuid) === tail) queues.delete(actor.uuid); });
    return result;
}

async function saveCharges(actor: Actor, charges: Charges): Promise<void> {
    const current = currentCharges(actor);
    if (current.martial === charges.martial && current.arcane === charges.arcane) return;
    await actor.update({ [FLAG_PATH]: charges });
}

export function changeCharge(actor: Actor, kind?: Charge, delta = 0): Promise<void> {
    return runForActor(actor, async () => {
        if (!actor.isOwner || !classLevel(actor)) return;
        const charges = kind ? currentCharges(actor) : { martial: 0, arcane: 0 };
        if (kind) charges[kind] += delta;
        await saveCharges(actor, normalizeCharges(charges, maxCharges(actor)));
        if (!kind) await clearEstrelismo(actor);
    });
}

async function clearEstrelismo(actor: Actor): Promise<void> {
    const marked = actor.getFlag(MODULE_ID, "estrelismoEffect") as string | undefined;
    if (!marked) return;
    if (actor.effects?.contents.some(effect => effect.id === marked)) {
        await actor.deleteEmbeddedDocuments("ActiveEffect", [marked]);
    }
    await actor.update({ [`flags.${MODULE_ID}.-=estrelismoEffect`]: null });
}

function plan(item: Item, use: UseContext, config?: Configuration) {
    const actor = use.source.actor!;
    const level = classLevel(actor);
    const arcane = !config?.brew && !config?.t20OtherSpellSource && classSpell(use.source);
    const aggress = !config?.brew && !use.action.t20ExtraAttack && !config?.t20NotAggress
        && (use.source.type === "arma" || config?.t20Aggress === true) && isAttack(item);
    use.aggress = aggress;
    use.gain = level && arcane ? "arcane" : level && aggress ? "martial" : undefined;
    const desired = config?.t20SpendCharge && level >= 2 && !config.brew
        ? arcane && !config.truque && bravadoManaSaving(item) > 0 ? "martial"
            : !arcane && isAttack(item) && item.system.rolls?.some(roll => roll.type === "dano" && roll.parts[0]?.[0]) ? "arcane" : undefined
        : undefined;
    const outcome = chargeUse(currentCharges(actor), maxCharges(actor), { gain: use.gain, spend: desired });
    use.spend = outcome.spent ? desired : undefined;
    use.empowered = outcome.empowered;
}

type DialogApp = { item?: Item; options?: unknown };
type DialogClass = { create(item: Item, ...args: unknown[]): Promise<Configuration | null> };
type ItemPrototype = {
    clone(data?: object, context?: { keepId?: boolean; save?: boolean }): Item | Promise<Item>;
    roll: Item["roll"];
    rollAttack(options: { options?: Configuration }): Promise<unknown>;
    rollDamage(options?: { options?: Configuration }): Promise<unknown>;
};

function contextFor(item: Item): UseContext | undefined {
    const context = item.actor && contexts.get(item.actor);
    return context && (context.source === item || context.rollItem === item) ? context : undefined;
}

export function patchRolls(proto: ItemPrototype, dialog: DialogClass): void {
    const nativeClone = proto.clone;
    proto.clone = function (this: Item, ...args) {
        const clone = nativeClone.apply(this, args);
        const context = contextFor(this);
        // ItemT20 usa um clone efêmero sem id. Vincula só o clone do uso que o criou.
        if (context?.source === this && !context.rollItem && !(clone instanceof Promise)) context.rollItem = clone;
        return clone;
    };

    const nativeRoll = proto.roll;
    proto.roll = function (this: Item, action: ItemUse = {}) {
        const actor = this.actor;
        if (actor?.isOwner && this.type === "poder" && norm(this.name ?? "") === "mordida" && hasPower(actor, "taticas de matilha") && actor.items.contents.some(item => item.type === "arma" && norm(item.name ?? "") === "mordida")) {
            ui.notifications.info("Use a arma natural Mordida para o ataque normal. O ataque extra é oferecido após Agredir com outra arma.");
            return Promise.resolve(undefined);
        }
        if (!actor?.isOwner || (!isAttack(this) && this.type !== "magia")
            || (!classLevel(actor) && !["taticas de matilha", "estilo de uma arma", "esgrima magica"].some(power => hasPower(actor, power)))) {
            return nativeRoll.call(this, action);
        }
        return runForActor(actor, async () => {
            const context: UseContext = { source: this, action, empowered: false, validAttack: false };
            plan(this, context);
            contexts.set(actor, context);
            try {
                const result = await nativeRoll.call(this, action);
                if (result && action.createMessage !== false) {
                    const gain = context.gain === "martial" && !context.validAttack ? undefined : context.gain;
                    const spend = context.spend === "arcane" && !context.validAttack ? undefined : context.spend;
                    if (gain || spend) await saveCharges(actor, chargeUse(currentCharges(actor), maxCharges(actor), { gain, spend }).remaining);
                    if (context.validAttack && context.aggress) void offerBite(this, true).catch(error => warn("Moreau: Mordida", error));
                }
                return result;
            } finally {
                contexts.delete(actor);
            }
        });
    };

    const nativeCreate = dialog.create.bind(dialog);
    dialog.create = async (item, ...args) => {
        const config = await nativeCreate(item, ...args);
        const context = contextFor(item);
        const actor = context?.source.actor;
        if (!config || !context || !actor) return config;
        if (!context.sawDialog && config.t20SpendCharge === undefined && !config.t20OtherSpellSource && !config.brew && !config.truque && classSpell(context.source) && classLevel(actor) >= 2
            && currentCharges(actor).martial && bravadoManaSaving(item) > 0) {
            config.t20SpendCharge = await confirm("Bravado Magimarcial", "Gastar 1 carga marcial para reduzir o custo da magia em 1 PM?", "Gastar uma carga", "Conjurar sem gastar");
        }
        plan(item, context, config);
        if (context.spend === "martial") {
            const savings = applyBravadoManaReduction(item);
            if (savings > 0) (config.onUseEffects ??= []).push({ description: "Bravado Magimarcial — carga marcial", cost: -savings, qty: 1 });
            else context.spend = undefined;
        }
        return config;
    };

    const nativeAttack = proto.rollAttack;
    proto.rollAttack = async function (this: Item, data: { options?: Configuration }) {
        const actor = this.actor;
        const ownUse = contextFor(this);
        const configured = data.options ?? {};
        const restore = attackModifiers(this, configured, { empowered: ownUse?.empowered, source: ownUse?.source });
        try {
            const result = await nativeAttack.call(this, data);
            if (configured.t20Flanking && actor && this.type === "arma" && hasPower(actor, "taticas de matilha")) {
                for (const roll of Object.values(this.system.rolled ?? {})) roll.options["t20PackFlank"] = 2;
            }
            if (ownUse) ownUse.validAttack = (this.system.rolls ?? []).some(roll => roll.type === "ataque" && this.system.rolled?.[roll.name]);
            return result;
        } finally {
            restore();
        }
    };

    const nativeDamage = proto.rollDamage;
    proto.rollDamage = async function (this: Item, data?: { options?: Configuration }) {
        const ownUse = contextFor(this);
        const restore = attackModifiers(this, data?.options ?? {}, { empowered: ownUse?.empowered, spendArcane: ownUse?.spend === "arcane", damage: true });
        try { return await nativeDamage.call(this, data); }
        finally { restore(); }
    };

    const effects = Object.getOwnPropertyDescriptor(proto, "validOnUseEffects");
    if (effects?.get && effects.configurable) {
        Object.defineProperty(proto, "validOnUseEffects", { ...effects, get(this: Item) {
            return filterLegacyEffects(this, effects.get!.call(this) as Effect[]);
        } });
    }
}

function resetScene(combat: { combatants?: { contents: { actor?: Actor }[] } }): void {
    if (!isActiveGM()) return;
    const actors = new Set(combat.combatants?.contents.flatMap(({ actor }) => actor ? [actor] : []) ?? []);
    for (const actor of actors) {
        if (!classLevel(actor) && !actor.getFlag(MODULE_ID, "estrelismoEffect")) continue;
        void runForActor(actor, async () => {
            if (classLevel(actor)) await saveCharges(actor, { martial: 0, arcane: 0 });
            await clearEstrelismo(actor);
        }).catch(error => warn("Magimarcialista: fim da cena", error));
    }
}

function rootOf(html: unknown): HTMLElement | undefined {
    return html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
}

export function setupMagimarcialista(): void {
    injectTrackerStyles();
    Hooks.on("renderAbilityUseDialog", (...args: unknown[]) => {
        const { item } = args[0] as DialogApp;
        const root = rootOf(args[1]);
        if (item?.actor && root) {
            const context = contextFor(item);
            if (context) context.sawDialog = true;
            addChargeControls(item, root, context?.action.t20ExtraAttack, context?.source);
        }
    });
    for (const event of ["renderActorSheet", "renderActorSheetT20"]) Hooks.on(event, (...args: unknown[]) => {
        const sheet = args[0] as { actor?: Actor };
        const root = rootOf(args[1]);
        if (sheet.actor && root) renderPowerSummaries(sheet, sheet.actor, root);
    });
    Hooks.on("renderItemSheet", (...args: unknown[]) => {
        const { item } = args[0] as { item?: Item };
        const root = rootOf(args[1]);
        if (item && root) renderPowerItemSheet(item, root);
    });
    Hooks.on("updateActor", (...args: unknown[]) => {
        refreshPowerPanels(args[0] as Actor);
    });
    Hooks.on("deleteCombat", (...args: unknown[]) => resetScene(args[0] as Parameters<typeof resetScene>[0]));
    Hooks.on("createItem", (...args: unknown[]) => {
        const item = args[0] as Item;
        if (args[2] !== game.user?.id || !item.actor?.isOwner) return;
        if (isMagicPower(item)) {
            if (classLevel(item.actor) && selectedSchools(item.actor).length !== 3) item.sheet?.render(true);
            void syncActorRules(item.actor).catch(error => warn("Magimarcialista: conjuração", error));
        } else if (item.type === "poder" && norm(item.name ?? "") === "teimoso") {
            void syncTeimoso(item).catch(error => warn("Teimoso: descrição", error));
        }
    });
    Hooks.once("ready", () => {
        const item = (CONFIG as unknown as { Item?: { documentClass?: { prototype: ItemPrototype } } }).Item?.documentClass?.prototype;
        const dialog = (game as unknown as { tormenta20?: { applications?: { AbilityUseDialog?: DialogClass } } }).tormenta20?.applications?.AbilityUseDialog;
        if (!item || !dialog) return;
        patchRolls(item, dialog);
        setupFlorianPowers(item);
        if (isActiveGM()) for (const actor of (game.actors?.contents ?? []) as unknown as Actor[]) {
            void syncActorRules(actor).catch(error => warn("Florian: configuração dos poderes", error));
        }
    });
}

async function syncActorRules(actor: Actor): Promise<void> {
    const changes = castingPatch(actor);
    if (Object.keys(changes).length) await actor.update(changes);
    for (const item of actor.items.contents) if (item.type === "poder" && norm(item.name ?? "") === "teimoso") await syncTeimoso(item);
}

async function syncTeimoso(item: Item): Promise<void> {
    if (item.system.tipo !== "complicacao" || item.system.description?.value?.replace(/<[^>]*>/g, "").trim()) return;
    await item.update({ "system.description.value": "<p>Ao falhar em um teste de atributo ou perícia que admita repetição, faça pelo menos mais uma tentativa, mesmo que isso possa prejudicá-lo.</p>",
        "system.source": "Tormenta20 — Heróis de Arton, p. 291" });
}
