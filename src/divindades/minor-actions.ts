import { MODULE_ID } from "@/constants";
import { cardPicker, wireCardPickers, type CardOption } from "@/character-builder/cards";
import { CharacterCatalog, type ItemSource } from "@/character-builder/catalog";
import { CLASS_DECISIONS_FLAG, type ClassDecisions } from "@/character-builder/class-decisions";
import { stoneWeaponBonus } from "@/character-builder/class-proficiencies";
import { escapeHtml, step } from "@/character-builder/dialog";
import { normalize } from "@/character-builder/rules";
import { castingSpellId, registerActionDiscount, registerSpellDiscount, type UpgradeSpell } from "@/_shared/spell-upgrade-discounts";
import { getTokenCenterPx } from "@/_shared";
import { warn } from "@/utils/logging";
import { stepDie } from "@/adamante";
import { canResistWithGuard, guardConfiguration, type GuardConfiguration, type GuardItem } from "@/guarda/format";
import { isFearEffect, MINOR_FEATS, MINOR_SPELL } from "./minor-grants";
import { CAPTURED_DEVOTION, capturedDevotion } from "./effective-devotion";
import { castMarinaOnVessel, marAbertoSpell, marinaVessels, setupMarina } from "./marina";
import { isDivineSword, SWORD_GOD_POWER_KEY } from "./sword-god";

export const MINOR_SWARM = "tukalaSwarm";
export const MINOR_FORM = "zadbbleinForm";
const FRIEND = "minorFaithFriend";
const FAITH_LOSS = "minorFriendshipLoss";
const STICKY_CURSE = "minorStickyCurse";
const BLESSED_BULLETS = "blessedBullets";
const activeActions = new Set<string>();
export const SWARM_REACTION = "revoada de texugos";

interface Actor extends FoundryActor {
    isOwner?: boolean;
    getRollData?(): Record<string, unknown>;
    spendMana(cost: number, adjustment: number, recover: boolean): Promise<unknown>;
    rollPericia(skill: string, options: Record<string, unknown>): Promise<Roll | undefined>;
}
type Item = FoundryItem & { actor?: Actor; roll(...options: unknown[]): Promise<unknown>; update(data: Record<string, unknown>): Promise<unknown> };
interface WeaponCardArgs {
    createMessage?: boolean;
    options?: { rolls?: unknown[] };
}
interface WeaponCardData extends Record<string, unknown> {
    flags: Record<string, unknown>;
}
type DisplayWeaponCard = (this: Item, args?: WeaponCardArgs) => Promise<unknown>;

const gameActor = (id?: string) => id ? game.actors?.get(id) : undefined;
const powerKey = (item: Pick<FoundryItem, "name" | "flags">) => String(item.flags?.[MODULE_ID]?.[MINOR_FEATS] ?? normalize(item.name));
const items = (actor?: FoundryActor) => actor?.items?.contents ?? [];
const owned = (actor: FoundryActor | undefined, key: string) => items(actor).find(item => item.type === "poder" && powerKey(item) === key);
const powerEffectFlags = (item?: FoundryItemEffect) => item?.flags?.[MODULE_ID];

function patchDivineSwordChat(proto: { displayCard?: DisplayWeaponCard }): void {
    const display = proto.displayCard;
    if (!display) return;
    proto.displayCard = async function (args) {
        if (args?.createMessage !== true || !args.options?.rolls || !this.actor?.isOwner
            || !isDivineSword(this) || !owned(this.actor, SWORD_GOD_POWER_KEY)) return display.call(this, args);

        const card = await display.call(this, { ...args, createMessage: false }) as WeaponCardData;
        const item = card.flags["tormenta20.itemData"] as { toObject(): Record<string, unknown> };
        const source = item.toObject();
        // O Foundry serializa os dados-base da arma. Grave o bônus fixo aqui sem repetir os efeitos de uso.
        card.flags["tormenta20.itemData"] = { ...source, criticoX: Number(source.criticoX ?? 2) + 1 };
        return ChatMessage.create(card);
    };
}

async function oncePerAction(item: Item, use: () => Promise<unknown>): Promise<unknown> {
    const key = item.uuid ?? `${item.actor?.id}:${item.id}`;
    if (activeActions.has(key)) return;
    activeActions.add(key);
    try { return await use(); }
    finally { activeActions.delete(key); }
}

export function swarmEffect(actor?: Pick<FoundryActor, "effects">): FoundryItemEffect | undefined {
    return actor?.effects?.contents.find(effect => !effect.disabled && Number(powerEffectFlags(effect)?.[MINOR_SWARM]) > 0);
}

export async function spendSwarmCreature(actor: Pick<FoundryActor, "effects" | "deleteEmbeddedDocuments">): Promise<boolean> {
    const apply = async () => {
        const effect = swarmEffect(actor);
        if (!effect) return false;
        const left = Number(powerEffectFlags(effect)?.[MINOR_SWARM]) - 1;
        if (left) await effect.update({ [`flags.${MODULE_ID}.${MINOR_SWARM}`]: left, name: `Revoada de Texugos (${left})` });
        else await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
        return true;
    };
    const effect = swarmEffect(actor);
    return effect && navigator.locks ? navigator.locks.request(`${MODULE_ID}:${effect.id}:texugos`, apply) : apply();
}

export function activeMinorForm(actor?: Pick<FoundryActor, "effects">) {
    return actor?.effects?.contents.find(effect => !effect.disabled && powerEffectFlags(effect)?.[MINOR_FORM]);
}

function friendTarget(actor?: FoundryActor) {
    const id = owned(actor, "poder da amizade")?.flags?.[MODULE_ID]?.[FRIEND];
    return typeof id === "string" ? gameActor(id) : undefined;
}

export function friendshipLoss(actor?: FoundryActor): number {
    const friendship = owned(actor, "poder da amizade");
    return friendship?.flags?.[MODULE_ID]?.[FAITH_LOSS] ? Number((actor as { nivel?: number } | undefined)?.nivel ?? 0) : 0;
}

export function friendshipInRange(actor?: FoundryActor): boolean {
    const friend = friendTarget(actor);
    const tokens = canvas?.tokens?.placeables ?? [];
    if (!actor || !friend) return false;
    if (owned(actor, "poder da amizade")?.flags?.[MODULE_ID]?.[FAITH_LOSS]) return false;
    const own = tokens.find(token => token.actor?.id === actor.id);
    const ally = tokens.find(token => token.actor?.id === friend.id);
    if (!own || !ally || (ally.document as { hidden?: boolean } | undefined)?.hidden) return false;
    const grid = canvas?.scene?.grid;
    const a = getTokenCenterPx(own);
    const b = getTokenCenterPx(ally);
    const imperial = /^(ft|pes|feet)$/i.test(normalize(String((grid as { units?: string } | undefined)?.units ?? "")));
    if (!grid?.size || !grid.distance || Math.hypot(a.x - b.x, a.y - b.y) / grid.size * grid.distance > (imperial ? 100 : 30)) return false;
    const sight = (CONFIG as unknown as { Canvas?: { polygonBackends?: { sight?: { testCollision(a: unknown, b: unknown, options: object): boolean } } } }).Canvas?.polygonBackends?.sight;
    return !sight?.testCollision(a, b, { type: "sight", mode: "any" });
}

function friendshipDiscount(item: UpgradeSpell): number {
    if (item.hasAreaTarget || /^(?:voce|pessoal)(?:\.|$)/.test(normalize(item.system?.alvo ?? ""))) return 0;
    const actor = item.actor as FoundryActor | undefined;
    const targets = [...(game.user?.targets ?? [])];
    return Number(targets.length === 1 && targets[0].actor?.id === friendTarget(actor)?.id && friendshipInRange(actor));
}

function sameSpell(left: FoundryItem, right: FoundryItem): boolean {
    const l = left.flags?.[MODULE_ID]?.characterSource, r = right.flags?.[MODULE_ID]?.characterSource;
    return l && r ? l === r : normalize(left.name) === normalize(right.name);
}

export function carriesStickyCurse(item: FoundryItem | null | undefined): boolean {
    return item?.type === "magia" && normalize(item.name) === "infligir ferimentos" && Boolean(owned(item.parent ?? undefined, "toque pestilento"));
}

async function stickyCurseLoss(actor: FoundryActor, dice: number) {
    const roll = await new Roll(`${dice}d12`).evaluate();
    const lost = Number(roll.total ?? 0);
    const health = Number(actor.system?.attributes?.pv?.value ?? 0);
    await actor.update({ "system.attributes.pv.value": health - lost });
    await ChatMessage.create({ content: `<p>${escapeHtml(actor.name)} perde ${lost} PV por Maldição Pegajosa.</p>${await roll.render()}` });
    return lost;
}

export async function exposeStickyCurse(actor: FoundryActor): Promise<number> {
    if (actor.effects?.contents.some(effect => powerEffectFlags(effect)?.[STICKY_CURSE])) return 0;
    const traits = actor.system?.tracos as { imunidades?: { value?: string[] } } | undefined;
    if (traits?.imunidades?.value?.some(value => /doenca/.test(normalize(value)))) return 0;
    const day = Math.floor(Number(game.time?.worldTime ?? 0) / 86400);
    await actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Maldição Pegajosa", type: "base", transfer: false,
        flags: { [MODULE_ID]: { [STICKY_CURSE]: { day, severity: 1, successes: 0 } } } }]);
    return stickyCurseLoss(actor, 1);
}

async function progressStickyCurse(actor: Actor, day: number) {
    const effect = actor.effects?.contents.find(effect => powerEffectFlags(effect)?.[STICKY_CURSE]);
    const condition = powerEffectFlags(effect)?.[STICKY_CURSE] as { day: number; severity: number; successes: number } | undefined;
    if (!effect || !condition || condition.day >= day) return;
    const skipConfiguration = game.settings.get("tormenta20", "UsageConfig") === "default";
    const roll = await actor.rollPericia("fort", { message: true, event: { shiftKey: skipConfiguration } });
    if (!roll) return;
    const passed = Number(roll.total) >= 20;
    const successes = passed ? condition.successes + 1 : 0;
    const severity = Math.max(0, Math.min(3, condition.severity + (passed ? -1 : 1)));
    if (successes === 3) {
        await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
        return;
    }
    await effect.update({ [`flags.${MODULE_ID}.${STICKY_CURSE}`]: { day, severity, successes } });
    if (severity) await stickyCurseLoss(actor, 2 ** (severity - 1));
}

function spellManaDiscount(spell: UpgradeSpell): number {
    const actor = spell.actor as Actor | undefined;
    const known = items(actor).filter(item => item.type === "magia");
    const actual = known.find(item => item.id === castingSpellId(spell));
    if (!actual) return 0;
    const origin = known.find(item => sameSpell(actual, item)
        && (item.flags?.[MODULE_ID]?.[MINOR_SPELL] || item.flags?.[MODULE_ID]?.relearnableMinorSpell));
    if (!origin || !known.some(item => item.id !== origin.id && sameSpell(item, origin))) return 0;
    const restriction = (origin.flags?.[MODULE_ID]?.[MINOR_SPELL] as { restriction?: string } | undefined)?.restriction;
    if (restriction === "masked" && !masked(actor)) return 0;
    return 1;
}

function masked(actor?: FoundryActor): boolean {
    const slots = game.settings.get("tormenta20", "equipmentSlots");
    return items(actor).some(item => {
        if (item.type !== "equipamento" || !/\bmascara\b/.test(normalize(item.name))) return false;
        const equipped = item.system.equipado2 as { slot?: number } | undefined;
        return slots ? Number(equipped?.slot ?? 0) > 0 : Boolean(item.system.equipado);
    });
}

export function minorCastingAttribute(actor: FoundryActor, item: FoundryItem, stored?: string): string | undefined {
    const flags = item.flags?.[MODULE_ID];
    if (flags?.[MINOR_SPELL] || flags?.relearnableMinorSpell || flags?.mysticTattooSpell) return stored;
    if (flags?.builderSpellClass === "bardo" && owned(actor, "cancao divina")
        && Number(actor.system?.atributos?.sab?.value) > Number(actor.system?.atributos?.car?.value)) return "sab";
    return undefined;
}

function patchMinorSkillRolls() {
    const proto = (CONFIG as unknown as { Actor?: { documentClass?: { prototype: Actor } } }).Actor?.documentClass?.prototype;
    const original = proto?.rollPericia;
    if (!proto || !original) return;
    proto.rollPericia = function (key, options) {
        const skill = this.system?.pericias?.[key];
        if (!skill) return original.call(this, key, options);
        const attributes = this.system?.atributos;
        const performance = key === "atua" && owned(this, "cancao divina")
            ? Math.max(0, Number(attributes?.sab?.value ?? 0) - Number(attributes?.car?.value ?? 0)) : 0;
        const bonus = performance + (friendshipInRange(this) ? 2 : 0);
        if (!bonus) return original.call(this, key, options);
        const value = skill.value;
        try {
            skill.value = Number(value ?? 0) + bonus;
            return original.call(this, key, options);
        } finally { skill.value = value; }
    };
}

function giantManeuverBonus(actor?: FoundryActor): number {
    if (!actor?.effects?.contents.some(effect => !effect.disabled && normalize(effect.name) === "despertar do gigante")) return 0;
    const sizes = (CONFIG as unknown as { T20?: { tableSize?: { size: string[]; maneuver: number[] } } }).T20?.tableSize;
    const traits = actor.system?.tracos as { tamanho?: string } | undefined;
    const index = sizes?.size.indexOf(String(traits?.tamanho)) ?? -1;
    if (!sizes || index < 0 || index >= sizes.size.length - 1) return 0;
    return sizes.maneuver[index + 1] - sizes.maneuver[index];
}

function patchGiantManeuvers() {
    type UsageItem = GuardItem & { actor?: FoundryActor };
    type Usage = { create(item: UsageItem, ...args: unknown[]): Promise<GuardConfiguration | null> };
    const dialog = (game as unknown as { tormenta20?: { applications?: { AbilityUseDialog?: Usage } } }).tormenta20?.applications?.AbilityUseDialog;
    if (!dialog) return;
    const original = dialog.create.bind(dialog);
    dialog.create = async (item, ...args) => {
        const options = await original(item, ...args);
        if (!options?.t20GiantManeuver) return options;
        const applied = guardConfiguration(item, { ...options, t20GuardResistance: true }, giantManeuverBonus(item.actor));
        return { ...applied, t20GuardResistance: options.t20GuardResistance };
    };
    Hooks.on("renderAbilityUseDialog", (...args: unknown[]) => {
        const item = (args[0] as { item?: UsageItem }).item;
        const bonus = item && canResistWithGuard(item) ? giantManeuverBonus(item.actor) : 0;
        if (!bonus) return;
        const html = args[1];
        const root = html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
        const field = root?.querySelector('[name="bonus"]')?.closest(".form-group");
        if (!field || root?.querySelector('[name="t20GiantManeuver"]')) return;
        const row = document.createElement("div");
        row.className = "form-group";
        row.innerHTML = `<label><input type="checkbox" name="t20GiantManeuver"> Manobra de combate (Despertar do Gigante +${bonus})</label>`;
        field.after(row);
    });
}

function patchMinorDamage(proto: { rollDamage?: Item["roll"]; getAttackToHit?: (this: Item) => { parts: string[] } | undefined }) {
    const attack = proto.getAttackToHit;
    if (attack) proto.getAttackToHit = function () {
        const result = attack.call(this);
        const bonus = this.actor ? stoneWeaponBonus(this.actor, this) : 0;
        if (bonus) result?.parts.push(String(bonus));
        return result;
    };
    const original = proto.rollDamage;
    if (!original) return;
    proto.rollDamage = async function (this: Item, ...args: unknown[]) {
        const actor = this.actor;
        const step = (powerEffectFlags(activeMinorForm(actor))?.[MINOR_FORM] as { weapon?: string } | undefined)?.weapon === this.id;
        const rolls = this.system.rolls as Array<{ type: string; parts: string[][] }> | undefined;
        const melee = this.type === "arma" && String(this.system.proposito ?? "").startsWith("corpo-a-corpo")
            && rolls?.some(roll => roll.type === "ataque" && roll.parts[1]?.[0] === "luta");
        const bonus = (melee && swarmEffect(actor) ? 2 : 0) + (actor ? stoneWeaponBonus(actor, this) : 0);
        if (!rolls || !step && !bonus) return original.apply(this, args);
        const table = (CONFIG as unknown as { T20?: { passosDano?: string[][] } }).T20?.passosDano ?? [];
        this.system.rolls = rolls.map(roll => {
            if (roll.type !== "dano") return roll;
            const parts = roll.parts.map(part => [...part]);
            const main = parts.find(part => /^\d+d\d+/.test(part[0]));
            if (step && main) main[0] = stepDie(main[0], table);
            if (bonus && main) parts.push([String(bonus), main[1] ?? ""]);
            return { ...roll, parts };
        });
        try { return await original.apply(this, args); }
        finally { this.system.rolls = rolls; }
    };
}

async function chooseCards(title: string, label: string, options: CardOption[], count = 1): Promise<string[] | null> {
    let values: string[] = [];
    const result = await step({ title, confirm: "Confirmar", content: cardPicker("minorAction", label, options,
        count === 1 ? "" : { selected: [], limit: count }), setup: wireCardPickers,
    save(data) { values = data.getAll("minorAction").map(String); },
    validate() { if (new Set(values).size !== count || values.some(id => !options.some(option => option.value === id))) return "Complete a escolha."; } });
    return result === "next" ? values : null;
}

async function pay(actor: Actor, cost: number): Promise<boolean> {
    const pm = actor.system?.attributes?.pm as { value?: number; temp?: number } | undefined;
    if (Number(pm?.value ?? 0) + Number(pm?.temp ?? 0) < cost) {
        ui.notifications.warn("PM insuficientes.");
        return false;
    }
    await actor.spendMana(cost, 0, false);
    return true;
}

const effectChange = (key: string, value: string, mode = 2) => ({ key, value, mode });

async function replaceEffect(actor: Actor, flag: string, data: Record<string, unknown>): Promise<void> {
    const old = actor.effects?.contents.filter(effect => powerEffectFlags(effect)?.[flag]) ?? [];
    await actor.createEmbeddedDocuments("ActiveEffect", [data]);
    if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old.map(effect => effect.id));
}

async function summonSwarm(item: Item, actor: Actor): Promise<void> {
    if (!await pay(actor, 3)) return;
    const dice = await new Roll("1d4+1").evaluate();
    const count = Number(dice.total);
    await replaceEffect(actor, MINOR_SWARM, { name: `${item.name} (${count})`, origin: item.uuid, type: "base", transfer: false,
        changes: [effectChange("system.attributes.defesa.bonus", "2")],
        flags: { [MODULE_ID]: { [MINOR_SWARM]: count, dur: { managed: true, kind: "scene", source: "power" } }, tormenta20: { durationScene: true } } });
    await ChatMessage.create({ content: `<p>${escapeHtml(actor.name)} invoca ${count} texugos alados.</p>${await dice.render()}` });
}

const GIANT_FORM = "teldiskanGiant";

async function awakenGiant(item: Item, actor: Actor): Promise<void> {
    if (!await pay(actor, 3)) return;
    await replaceEffect(actor, GIANT_FORM, { name: item.name, origin: item.uuid, type: "base", transfer: false,
        changes: [effectChange("system.atributos.for.value", "1")],
        flags: { [MODULE_ID]: { [GIANT_FORM]: true, dur: { managed: true, kind: "scene", source: "power" } } } });
}

async function blessBullets(item: Item, actor: Actor): Promise<void> {
    const supplies = items(actor).filter(ammo => ["equipamento", "consumivel"].includes(ammo.type) && /^balas(?:\b|$)/.test(normalize(ammo.name)));
    const available = Math.min(10, supplies.reduce((total, ammo) => total + Number(ammo.system.qtd ?? 0), 0));
    if (!available) { ui.notifications.warn("É preciso ter balas no inventário."); return; }
    const choices = Array.from({ length: available }, (_, i) => ({ value: String(i + 1), label: `${i + 1} ${i ? "balas" : "bala"}` }));
    const count = Number((await chooseCards(item.name, "Quantidade de balas a abençoar", choices))?.[0]);
    if (!count || !await pay(actor, 1)) return;
    await replaceEffect(actor, BLESSED_BULLETS, { name: `Pólvora Sagrada (${count})`, origin: item.uuid, type: "base", transfer: false,
        flags: { [MODULE_ID]: { [BLESSED_BULLETS]: count, dur: { managed: true, kind: "scene", source: "power" } }, tormenta20: { durationScene: true } } });
}

async function fireBlessedBullet(item: Item, actor: Actor, effect: FoundryItemEffect, fire: (blessed: boolean) => Promise<unknown>) {
    const selected = (await chooseCards(item.name, "Munição", [{ value: "blessed", label: "Bala abençoada" }, { value: "regular", label: "Bala comum" }]))?.[0];
    if (!selected) return;
    if (selected === "regular") return fire(false);
    const result = await fire(true);
    if (result) {
        const left = Number(powerEffectFlags(effect)?.[BLESSED_BULLETS] ?? 0) - 1;
        if (left > 0) await effect.update({ [`flags.${MODULE_ID}.${BLESSED_BULLETS}`]: left, name: `Pólvora Sagrada (${left})` });
        else await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
    }
    return result;
}

const formBonuses: Record<string, { label: string; effect?: ReturnType<typeof effectChange> }> = {
    natural: { label: "Arma natural" }, damageStep: { label: "+1 passo de dano em uma arma natural" },
    defense: { label: "+2 na Defesa", effect: effectChange("system.attributes.defesa.bonus", "2") },
    speed: { label: "+6 m de deslocamento", effect: effectChange("system.attributes.movement.walk.bonus", "6") },
    swim: { label: "Natação 9 m", effect: effectChange("system.attributes.movement.swim.base", "9", 4) },
    scent: { label: "Faro", effect: effectChange("system.tracos.sentidos.value", "faro") },
    training: { label: "+5 em Atletismo e Fortitude" },
};

async function gloriousForm(item: Item, actor: Actor): Promise<void> {
    const current = activeMinorForm(actor);
    if (current) { await actor.deleteEmbeddedDocuments("ActiveEffect", [current.id]); return; }
    const natural = items(actor).filter(i => i.type === "arma" && i.system.proficiencia === "natural");
    const choices = await chooseCards(item.name, "Dois benefícios", Object.entries(formBonuses)
        .map(([value, data]) => ({ value, label: data.label })), 2);
    if (!choices) return;
    const damageType = choices.includes("natural") ? (await chooseCards(item.name, "Dano da arma natural", [
        { value: "corte", label: "Corte" }, { value: "impacto", label: "Impacto" }, { value: "perfuracao", label: "Perfuração" },
    ]))?.[0] : undefined;
    if (choices.includes("natural") && !damageType) return;
    const weaponId = damageType ? randomID() : undefined;
    const weaponOptions = natural.map(i => ({ value: i.id, label: i.name }));
    if (weaponId) weaponOptions.push({ value: weaponId, label: "Arma natural de Zadbblein" });
    if (choices.includes("damageStep") && !weaponOptions.length) {
        ui.notifications.warn("Escolha Arma natural junto ao passo de dano ou use uma arma natural que já possua.");
        return;
    }
    const weapon = choices.includes("damageStep") ? (await chooseCards(item.name, "Arma com o passo de dano", weaponOptions))?.[0] : undefined;
    if (choices.includes("damageStep") && !weapon || !await pay(actor, 2)) return;
    const changes = choices.flatMap(key => formBonuses[key].effect ? [formBonuses[key].effect!] : []);
    if (choices.includes("training")) changes.push(...["atle", "fort"].map(skill => effectChange(`system.pericias.${skill}.bonus`, "5")));
    const effectId = randomID();
    await actor.createEmbeddedDocuments("ActiveEffect", [{ _id: effectId, name: item.name, type: "base", origin: item.uuid, transfer: false, changes,
        flags: { [MODULE_ID]: { [MINOR_FORM]: { weapon, weaponId } } } }], { keepId: true });
    if (weaponId) {
        try {
            await actor.createEmbeddedDocuments("Item", [{ _id: weaponId, type: "arma", name: "Arma natural de Zadbblein",
                system: { proficiencia: "natural", proposito: "corpo-a-corpo", criticoM: 20, criticoX: 2,
                    rolls: [{ type: "ataque", name: "Ataque", parts: [["1d20"], ["luta", "for"]] },
                        { type: "dano", name: "Dano", parts: [["1d6", damageType], ["padrao", damageType]] }] } }], { keepId: true });
        } catch (error) {
            await actor.deleteEmbeddedDocuments("ActiveEffect", [effectId]);
            throw error;
        }
    }
}

async function capturePower(item: Item, actor: Actor): Promise<void> {
    const classData = actor.flags?.[MODULE_ID]?.[CLASS_DECISIONS_FLAG] as Record<string, ClassDecisions> | undefined;
    const config = Object.values(classData?.usurpador?.capturedPowers ?? {}).filter(pick => pick.power);
    if (!config.length) { ui.notifications.warn("Escolha uma divindade e seu poder na progressão de Usurpador."); return; }
    const catalog = new CharacterCatalog();
    await catalog.load();
    const selected = (await chooseCards(item.name, "Poder a usurpar após uma hora de preparação", config.map(pick => ({
        value: pick.power!, label: catalog.entries.get(pick.power!)?.name ?? pick.deity, source: catalog.deities.get(pick.deity)?.name,
    }))))?.[0];
    if (!selected) return;
    const prior = items(actor).filter(i => i.flags?.[MODULE_ID]?.[CAPTURED_DEVOTION]);
    const worldTime = Number(game.time?.worldTime ?? 0);
    const date = Math.floor(worldTime / 86400);
    const key = "capturedDeityAttempts";
    const attempts = actor.flags?.[MODULE_ID]?.[key] as { date?: number; count?: number } | undefined;
    const used = attempts?.date === date ? Number(attempts.count ?? 0) : 0;
    const cd = 20 + 5 * used;
    const roll = await actor.rollPericia("enga", { message: true, event: { shiftKey: game.settings.get("tormenta20", "UsageConfig") !== "default" } });
    if (!roll) return;
    await actor.update({ [`flags.${MODULE_ID}.${key}`]: { date, count: used + 1 } });
    if (prior.length) await actor.deleteEmbeddedDocuments("Item", prior.map(i => i.id), { t20BuilderDeity: true });
    if (Number(roll.total) < cd) {
        const reserves = actor.system?.attributes?.pm;
        const pm = Number(reserves?.value ?? 0) + Number(reserves?.temp ?? 0);
        await actor.spendMana(Math.min(3, pm), 0, false);
        ui.notifications.warn(`Poder Capturado · Enganação ${roll.total} contra CD ${cd}.`);
        return;
    }
    const power: ItemSource = await catalog.item(selected);
    const deity = config.find(pick => pick.power === selected)!.deity;
    ((power.flags ??= {})[MODULE_ID] ??= {})[CAPTURED_DEVOTION] = { expires: (date + 1) * 86400, deity, label: catalog.deities.get(deity)?.name };
    await actor.createEmbeddedDocuments("Item", [{ ...power }], { t20BuilderDeity: true });
}

export function setupMinorActions(): void {
    registerSpellDiscount("Magia aprendida por outra fonte", spellManaDiscount);
    registerActionDiscount("Poder da Amizade", friendshipDiscount);
    setupMarina();
    Hooks.once("ready", () => {
        patchMinorSkillRolls();
        patchGiantManeuvers();
        const proto = (CONFIG as unknown as { Item?: { documentClass?: { prototype: {
            roll?: Item["roll"]; rollDamage?: Item["roll"]; displayCard?: DisplayWeaponCard;
            getAttackToHit?: (this: Item) => { parts: string[] } | undefined;
        } } } }).Item?.documentClass?.prototype;
        const previous = proto?.roll;
        if (!proto || !previous) return;
        patchMinorDamage(proto);
        patchDivineSwordChat(proto);
        proto.roll = async function (this: Item, ...options: unknown[]) {
            const actor = this.actor;
            if (!actor?.isOwner) return previous.apply(this, options);
            const info = this.flags?.[MODULE_ID]?.[MINOR_SPELL] as { restriction?: string } | undefined;
            if (info?.restriction === "masked") {
                if (!masked(actor) || [...(game.user?.targets ?? [])].some(token => token.actor?.id !== actor.id)) {
                    ui.notifications.warn("A magia da Máscara Mística exige máscara equipada e tem você como alvo.");
                    return;
                }
            }
            const marina = marAbertoSpell(actor, this);
            if (marina) {
                const restricted = !items(actor).some(i => i.type === "magia" && i.id !== marina.id && sameSpell(i, marina));
                const vessels = marinaVessels(actor);
                if (restricted || vessels.length) {
                    const picked = (await chooseCards(this.name, "Ambiente da conjuração", [
                        { value: "noVessel", label: restricted ? "Ambiente aquático sem embarcação" : "Conjurar sem embarcação" },
                        ...vessels.map(vessel => ({ ...vessel, source: `Estou a bordo · ${vessel.source}` })),
                    ]))?.[0];
                    if (!picked) return;
                    return picked === "noVessel" ? previous.apply(this, options)
                        : castMarinaOnVessel(this, picked, () => previous.apply(this, options));
                }
            }
            const key = normalize(this.name);
            if (isDivineSword(this) && owned(actor, SWORD_GOD_POWER_KEY)) {
                const [roll, ...rest] = options;
                const config = (roll ?? {}) as { extra?: Record<string, string> };
                const damage = config.extra?.dano;
                const multiplier = String(config.extra?.multCritico ?? "");
                const increment = Number(multiplier.replace(/^=/, "")) || 0;
                options = [{ ...config, extra: { ...config.extra, dano: damage ? `${damage} + 1` : "1",
                    multCritico: `${multiplier.startsWith("=") ? "=" : ""}${increment + 1}` } }, ...rest];
            }
            if (this.type === "poder" && key === "natureza gloriosa") return oncePerAction(this, () => gloriousForm(this, actor));
            if (this.type === "poder" && key === "revoada de texugos") return oncePerAction(this, () => summonSwarm(this, actor));
            if (this.type === "poder" && key === "despertar do gigante") return oncePerAction(this, () => awakenGiant(this, actor));
            if (this.type === "poder" && key === "polvora sagrada") return oncePerAction(this, () => blessBullets(this, actor));
            const bullets = this.type === "arma" && this.system.proficiencia === "fogo"
                && actor.effects?.contents.find(effect => !effect.disabled && Number(powerEffectFlags(effect)?.[BLESSED_BULLETS]) > 0);
            if (bullets) return oncePerAction(this, () => fireBlessedBullet(this, actor, bullets, blessed => {
                if (!blessed) return previous.apply(this, options);
                const [roll, ...rest] = options;
                const config = (roll ?? {}) as { extra?: Record<string, string> };
                const damage = config.extra?.dano;
                const critical = config.extra?.margemCritico ?? "0";
                const margin = critical.startsWith("=") ? `=${Number(critical.slice(1)) - 1}` : String(Number(critical) - 1);
                return previous.call(this, { ...config, extra: { ...config.extra, dano: damage ? `${damage} + 2` : "2", margemCritico: margin } }, ...rest);
            }));
            if (this.type === "poder" && key === "poder capturado") return oncePerAction(this, () => capturePower(this, actor));
            if (this.type === "poder" && key === "poder da amizade") {
                if (game.user?.isGM && this.flags?.[MODULE_ID]?.[FAITH_LOSS]) {
                    const confirmation = await chooseCards(this.name, "Fim da aventura", [{ value: "new", label: "Encerrar a penalidade e liberar um novo vínculo" }]);
                    if (confirmation) await this.update({ [`flags.${MODULE_ID}.-=${FAITH_LOSS}`]: null, [`flags.${MODULE_ID}.-=${FRIEND}`]: null });
                    return;
                }
                if (friendTarget(actor)) {
                    ui.notifications.info(`Amigo de fé: ${friendTarget(actor)?.name}.`);
                    return;
                }
                const choices = (game.actors?.contents ?? []).filter(i => i.type === "character" && i.id !== actor.id)
                    .map(i => ({ value: i.id, label: i.name }));
                const friend = (await chooseCards(this.name, "Amigo de fé", choices))?.[0];
                if (friend) await this.update({ [`flags.${MODULE_ID}.${FRIEND}`]: friend });
                return;
            }
            const captured = capturedDevotion(this);
            if (captured && captured.expires <= Number(game.time?.worldTime ?? 0)) {
                ui.notifications.warn("O poder capturado expirou.");
                return;
            }
            return previous.apply(this, options);
        };
    });
    Hooks.on("createActiveEffect", (document, _options, userId) => {
        const effect = document as FoundryItemEffect & { statuses?: Set<string> };
        const actor = effect.parent as Actor | undefined;
        const form = activeMinorForm(actor);
        if (userId === game.user?.id && form && effect.statuses?.has("inconsciente")) {
            void actor?.deleteEmbeddedDocuments("ActiveEffect", [form.id]).catch(error => warn("Natureza Gloriosa", error));
        }
        if (actor && (effect.statuses?.has("morto") || effect.statuses?.has("dead"))) {
            const gm = game.users?.contents.find(user => user.isGM && user.active);
            if (game.user?.id !== gm?.id) return;
            for (const owner of game.actors?.contents ?? []) {
                const item = owned(owner, "poder da amizade");
                if (item?.flags?.[MODULE_ID]?.[FRIEND] !== actor.id) continue;
                void (item as Item).update({ [`flags.${MODULE_ID}.${FAITH_LOSS}`]: true }).catch(error => warn("Poder da Amizade", error));
            }
        }
    });
    Hooks.on("updateWorldTime", (time, _delta, _options, userId) => {
        if (!game.user?.isGM || userId !== game.user.id) return;
        for (const actor of game.actors?.contents ?? []) {
            void progressStickyCurse(actor as Actor, Math.floor(Number(time) / 86400)).catch(error => warn("Maldição Pegajosa", error));
            const expired = items(actor).filter(item => {
                const captured = capturedDevotion(item);
                return captured && captured.expires <= Number(time);
            });
            if (expired.length) void actor.deleteEmbeddedDocuments("Item", expired.map(item => item.id), { t20BuilderDeity: true })
                .catch(error => warn("Poder Capturado", error));
        }
    });
    Hooks.on("deleteActiveEffect", (document, _options, userId) => {
        const effect = document as FoundryItemEffect;
        const form = powerEffectFlags(effect)?.[MINOR_FORM] as { weaponId?: string } | undefined;
        const actor = effect.parent as Actor | undefined;
        if (userId === game.user?.id && form?.weaponId && actor?.items?.get(form.weaponId)) {
            void actor.deleteEmbeddedDocuments("Item", [form.weaponId]).catch(error => warn("Natureza Gloriosa", error));
        }
    });
}

export function minorFearCD(actor: FoundryActor | undefined, item: { system?: Record<string, any> }): number {
    return owned(actor, "dominio do medo") || owned(actor, "medo verdadeiro")
        ? Number(isFearEffect(item.system?.description?.value)) * 2 : 0;
}
