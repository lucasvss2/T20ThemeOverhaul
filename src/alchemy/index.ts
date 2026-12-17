import { MODULE_ID } from "@/constants";
import { getTokenCenterPx } from "@/_shared";
import { autoApplyBuffEffects, dispatchSpellResistanceToTarget, getTargetUserId } from "@/spell-resistance";
import { log, warn } from "@/utils/logging";
import { alchemyBonuses, alchemyName, getThrow, hasPower, medicineDice, throwDifficulty, throwRange, throwTargets } from "./rules";
import type { AlchemyActor, ThrowRule } from "./rules";
import { chooseThrowArea, distanceTo } from "./placement";
import { SLIPPERY_AREA_FLAG, slipperyAreaFlag } from "./slippery-area";
import { FOCUSED_SKILL } from "@/character-builder/power-option";
import { ACQUIRED_SKILL_EFFECT, applySkillMastery, BEAR_TOTEM, bearTotemCircle, bearTotemEffectAllowed, skillEffectApplies } from "@/character-builder/acquisition-effects";

type RollPart = [string, string?, string?];
type RollModel = { type: string; parts: RollPart[] };
type Effect = { name?: string; description?: string; origin?: string; flags?: Record<string, Record<string, unknown>> };
type Actor = FoundryActor & {
    isOwner?: boolean;
    statuses?: Set<string>;
    token?: { id?: string };
    rollPericia?(key: string, options?: object): Promise<ChatMessage | undefined>;
    spendMana?(amount: number, adjustment: number, recover: boolean): Promise<unknown>;
    effects?: { contents: FoundryItemEffect[]; filter(predicate: (effect: Effect) => boolean): Effect[] };
};
type Item = FoundryItem & {
    actor?: Actor;
    roll(options?: RollOptions): Promise<ChatMessage | undefined>;
    clone(...args: unknown[]): Item | Promise<Item>;
    rollDamage(...args: unknown[]): Promise<unknown>;
    getAttackToHit(...args: unknown[]): { parts: string[] } | undefined;
    updateSource(data: Record<string, unknown>): void;
    prepareFinalAttributes?(): void;
};
type RollOptions = { createMessage?: boolean; configureDialog?: boolean };

export const ALCHEMICAL_POTION = "alchemicalPotion";
const throwClones = new WeakMap<Item, ThrowRule>();
const busy = new WeakSet<Item>();
const activePairs = new WeakSet<Actor>();
const POWDER_REVEALED = "t20-po-do-aparecimento";

function actorRules(actor: Actor): AlchemyActor {
    const level = actor.system?.attributes?.nivel as { value?: number } | undefined;
    return {
        level: Number(level?.value ?? actor.system?.nivel?.value ?? 0),
        intelligence: Number(actor.system?.atributos?.int?.value ?? 0),
        dexterity: Number(actor.system?.atributos?.des?.value ?? 0),
        powers: new Set(actor.items?.contents.filter(item => item.type === "poder").map(item => item.name)),
    };
}

function firearm(item: Item) {
    return item.type === "arma" && item.system["proficiencia"] === "fogo";
}

function alchemical(item: Item) {
    return item.type === "consumivel" && ["alchemy", "potion"].includes(String(item.system["tipo"]))
        || item.flags?.[MODULE_ID]?.[ALCHEMICAL_POTION] === true;
}

function escapeHtml(value: string) {
    return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]!));
}

function casterToken(actor: Actor): FoundryToken | undefined {
    const tokens = canvas?.tokens?.placeables ?? [];
    const matches = (token: FoundryToken) => token.actor?.uuid === actor.uuid;
    return tokens.find(token => token.id === actor.token?.id && matches(token))
        ?? canvas?.tokens?.controlled?.find(matches)
        ?? tokens.find(matches);
}

async function prepareThrow(item: Item, actor: Actor, rule: ThrowRule) {
    if (Number(item.system["qtd"] ?? 0) < 1) {
        ui.notifications.warn(`${item.name}: nenhuma dose disponível.`);
        return null;
    }
    const origin = casterToken(actor);
    if (!origin) {
        ui.notifications.warn(`${item.name}: coloque o token de ${actor.name} na cena.`);
        return null;
    }
    const range = throwRange(actorRules(actor));
    if (rule.area) {
        const placement = await chooseThrowArea(actor, item.name, rule.area, origin, range);
        if (!placement) return null;
        const template = rule.slipperyArea ? { ...placement.data, flags: { [MODULE_ID]: { [SLIPPERY_AREA_FLAG]: slipperyAreaFlag(placement.bounds, placement.elevation) } } } : placement.data;
        return { scene: placement.scene, template, targets: throwTargets(rule, [], placement.inside) };
    }
    const marked = [...(game.user?.targets ?? [])].filter(token => token.actor);
    const targets = throwTargets(rule, marked, []);
    if (!targets.length || distanceTo(origin, getTokenCenterPx(targets[0]!)) > range + 1e-6) {
        ui.notifications.warn(`${item.name}: marque um único alvo a até ${range} m.`);
        return null;
    }
    return { scene: canvas?.scene, template: undefined, targets };
}

function openItemResolution(message: ChatMessage, actor: Actor, target: FoundryActor, data: {
    name: string; skill: ThrowRule["skill"]; outcome: ThrowRule["outcome"]; cd?: number;
    damage: number; formula: string; damageType?: string; condition?: ThrowRule["condition"]; note?: string; heal?: boolean; magical?: boolean;
}) {
    const targetUserId = getTargetUserId(target);
    if (!targetUserId) {
        ui.notifications.warn(`${data.name}: nenhum usuário ativo para resolver o efeito em ${target.name}.`);
        return;
    }
    const skill = data.skill === "refl" ? "Reflexos" : data.skill === "fort" ? "Fortitude" : "Vontade";
    const outcome = data.outcome === "parcial" ? "reduz à metade e evita a condição" : data.outcome === "metade" ? "reduz à metade" : data.outcome === "texto" ? "(veja texto)" : "anula";
    dispatchSpellResistanceToTarget({
        type: "spell-resist-preroll", requestId: randomID(), targetUserId, casterUserId: game.user?.id ?? "",
        targetActorId: target.id, targetActorUuid: target.uuid, casterName: actor.name,
        spellName: data.name, resistTxt: data.skill ? `${skill} ${outcome}` : "Sem resistência",
        resistSkill: data.skill, resistOutcome: data.outcome, cd: data.cd ?? 0,
        messageId: message.id, damageTotal: data.damage, damageFormula: data.formula, damageType: data.damageType,
        isHeal: data.heal ?? false, maxHealValue: data.damage, conditions: [], customEffectNames: [],
        magical: data.magical ?? false, autoRoll: true, itemConditions: data.condition ? [data.condition] : [], itemNote: data.note,
    });
}

async function useThrow(item: Item, actor: Actor, rule: ThrowRule, roll: Item["roll"], options: RollOptions, prepared?: NonNullable<Awaited<ReturnType<typeof prepareThrow>>>) {
    const use = prepared ?? await prepareThrow(item, actor, rule);
    if (!use || use.scene !== canvas?.scene || Number(item.system["qtd"] ?? 0) < 1) return;
    throwClones.set(item, rule);
    let result: ReturnType<Item["roll"]>;
    try { result = roll.call(item, options); }
    finally { throwClones.delete(item); }
    const message = await result;
    if (!message || use.scene !== canvas?.scene) return message;
    if (use.template) {
        const templates = await use.scene?.createEmbeddedDocuments("MeasuredTemplate", [use.template]);
        const placed = templates?.[0] as MeasuredTemplateDocument | undefined;
        if (placed && placed.delete && !rule.slipperyArea) {
            setTimeout(() => { void placed.delete().catch(error => warn(`${item.name}: falha ao limpar o molde`, error)); }, 3_500);
        }
    }

    if (rule.powder) {
        const invisible = use.targets.filter(token => (token.actor as Actor | null)?.statuses?.has("invisivel"));
        const unique = [...new Map(invisible.map(token => [token.actor!.uuid, token])).values()];
        if (unique.length) await autoApplyBuffEffects([[{
            name: "Pó do Aparecimento — Camuflagem leve", img: "icons/svg/aura.svg",
            statuses: [POWDER_REVEALED], disabled: false, transfer: false, changes: [],
            description: "O alvo fica com camuflagem leve. Remover o pó leva 1 minuto.",
        }]], unique, actor.name);
        const labels = unique.map(token => escapeHtml(token.name)).join(", ");
        await ChatMessage.create({ speaker: message.speaker, content: labels
            ? `<p><b>Pó do Aparecimento</b> — ${labels}: a invisibilidade concede apenas camuflagem leve até removerem o pó (1 minuto).</p>`
            : "<p><b>Pó do Aparecimento</b> — nenhuma criatura invisível na área.</p>" });
        return message;
    }
    const damage = (message.rolls ?? []).filter(die => die.options["type"] === "damage");
    const stats = message.getFlag("tormenta20", "itemData") as { resistencia?: { cd?: number }; rolls?: RollModel[] } | undefined;
    const damageType = stats?.rolls?.find(model => model.type === "dano")?.parts[0]?.[1];
    const cd = Number(stats?.resistencia?.cd) || throwDifficulty(actorRules(actor), rule);
    for (const target of use.targets) if (target.actor) openItemResolution(message, actor, target.actor, {
        name: item.name, skill: rule.skill, outcome: rule.outcome, cd, condition: rule.condition, note: rule.note,
        damage: damage.reduce((total, die) => total + Number(die.total ?? 0), 0),
        formula: damage.map(die => die.formula).join(" + "), damageType, magical: item.system["tipo"] === "potion",
    });
    if (!use.targets.some(token => token.actor)) ui.notifications.info(`${item.name}: nenhuma criatura na área.`);
    return message;
}

export function applyPowderVisibility(statuses: Set<string>) {
    if (statuses.has(POWDER_REVEALED)) statuses.delete("invisivel");
}

async function medicine(actor: Actor, item: Item) {
    const marked = [...(game.user?.targets ?? [])].filter(token => token.actor);
    if (marked.length !== 1) { ui.notifications.warn("Medicina: marque uma criatura como alvo."); return; }
    const target = marked[0]!.actor!;
    const day = Math.floor((game.time?.worldTime ?? 0) / 86_400);
    const previous = actor.flags?.[MODULE_ID]?.["medicineUses"] as { day?: number; targets?: string[] } | undefined;
    const uses = previous?.day === day ? previous.targets ?? [] : [];
    if (uses.includes(target.uuid)) { ui.notifications.warn(`Medicina já foi usada em ${target.name} hoje.`); return; }
    const test = await actor.rollPericia?.("cura", { message: true });
    const total = test?.rolls?.[0]?.total;
    if (total == null) return;
    await actor.update({ [`flags.${MODULE_ID}.medicineUses`]: { day, targets: [...uses, target.uuid] } });
    const dice = medicineDice(total);
    if (!dice) { ui.notifications.info(`Medicina: ${total} contra CD 15.`); return test; }
    const wisdom = hasPower(actorRules(actor), "Médico de Campo") ? Number(actor.system?.atributos?.sab?.value ?? 0) : 0;
    const healing = await new Roll(`${dice}d6 + (${wisdom})`).evaluate();
    const message = await ChatMessage.create({ speaker: test!.speaker, rolls: [healing.toJSON()],
        content: await healing.render({ flavor: `${item.name} — Cura CD 15 (${total})` }) });
    if (message) openItemResolution(message, actor, target, {
        name: item.name, skill: null, outcome: "none", damage: Math.max(0, healing.total ?? 0), formula: healing.formula, heal: true,
    });
    return message;
}

function choosePair(items: Item[]): Promise<[Item, Item] | null> {
    const options = items.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)} (${Number(item.system["qtd"])})</option>`).join("");
    return new Promise(resolve => new Dialog({ title: "Aplicação Rápida", content: `<form><div class="form-group"><label>Primeiro preparado</label><select name="first">${options}</select></div><div class="form-group"><label>Segundo preparado</label><select name="second">${options}</select></div></form>`,
        buttons: { use: { label: "Usar por 2 PM", callback: html => {
            const root = (html as unknown as { 0?: HTMLElement })[0];
            const first = items.find(item => item.id === root?.querySelector<HTMLSelectElement>("[name=first]")?.value);
            const second = items.find(item => item.id === root?.querySelector<HTMLSelectElement>("[name=second]")?.value);
            resolve(first && second ? [first, second] : null);
        } } }, close: () => resolve(null),
    }, { classes: ["dialog", "t20-dialog"] }).render(true));
}

export async function preparePotionInfusion(owner: FoundryActor, spell: Record<string, unknown>): Promise<false | { spend(): Promise<unknown> }> {
    const actor = owner as Actor;
    const rules = actorRules(actor);
    const normal = { spend: async () => undefined };
    const selected = [...(game.user?.targets ?? [])].filter(token => token.actor);
    if (!hasPower(rules, "Infusão Distante") || spell["alcance"] !== "touch" || spell["area"] || selected.length !== 1) return normal;
    const origin = casterToken(actor);
    if (!origin || selected[0] === origin) return normal;
    const distance = distanceTo(origin, getTokenCenterPx(selected[0]!));
    if (distance <= (canvas?.scene?.grid?.distance ?? 1.5)) return normal;
    const max = throwRange(rules);
    if (distance > max + 1e-6) { ui.notifications.warn(`Infusão Distante alcança até ${max} m.`); return false; }
    const pm = actor.system?.attributes?.pm;
    if (!actor.spendMana || Number(pm?.value ?? 0) + Number(pm?.temp ?? 0) < 1) {
        ui.notifications.warn("Infusão Distante exige 1 PM.");
        return false;
    }
    const accepted = await new Promise<boolean>(resolve => new Dialog({ title: "Infusão Distante",
        content: `<p>Gastar 1 PM para aplicar a poção em ${escapeHtml(selected[0]!.name)}?</p>`,
        buttons: { use: { label: "Gastar 1 PM", callback: () => resolve(true) }, cancel: { label: "Cancelar", callback: () => resolve(false) } },
        default: "cancel", close: () => resolve(false),
    }, { classes: ["dialog", "t20-dialog"] }).render(true));
    if (!accepted) return false;
    spell["alcance"] = max > 9 ? "medium" : "short";
    return { spend: () => actor.spendMana!(1, 0, false) };
}

async function quickApplication(actor: Actor, nativeRoll: Item["roll"]): Promise<undefined> {
    const items = (actor.items?.contents ?? []).filter(item => item.type === "consumivel" && item.system["tipo"] === "alchemy" && Number(item.system["qtd"]) > 0) as Item[];
    const mana = () => Number(actor.system?.attributes?.pm?.value ?? 0) + Number(actor.system?.attributes?.pm?.temp ?? 0);
    if (items.reduce((total, item) => total + Number(item.system["qtd"]), 0) < 2 || mana() < 2) {
        ui.notifications.warn("Aplicação Rápida exige dois preparados disponíveis e 2 PM."); return;
    }
    if (activePairs.has(actor)) return;
    activePairs.add(actor);
    try {
        const pair = await choosePair(items);
        if (!pair) return;
        if (pair[0] === pair[1] && Number(pair[0].system["qtd"]) < 2) {
            ui.notifications.warn("Aplicação Rápida: escolha dois preparados ou duas doses do mesmo preparado."); return;
        }
        const uses = [];
        for (const chosen of pair) {
            const rule = getThrow(chosen);
            const prepared = rule && await prepareThrow(chosen, actor, rule);
            if (rule && !prepared) return;
            uses.push({ chosen, rule, prepared });
        }
        if (mana() < 2 || !actor.spendMana) return;
        await actor.spendMana(2, 0, false);
        for (const { chosen, rule, prepared } of uses) {
            const options = { configureDialog: false };
            if (rule && prepared) await useThrow(chosen, actor, rule, nativeRoll, options, prepared);
            else await nativeRoll.call(chosen, options);
        }
    } finally { activePairs.delete(actor); }
}

function powerEffectAllowed(actor: Actor, effect: Effect, application: { id?: string; type: string }) {
    const key = alchemyName(effect.name ?? "");
    const focus = effect.flags?.[MODULE_ID]?.[FOCUSED_SKILL];
    if (typeof focus === "string") return application.type === "pericia" && application.id === focus;
    const selected = effect.flags?.[MODULE_ID]?.[ACQUIRED_SKILL_EFFECT];
    if (Array.isArray(selected)) {
        const skill = actor.system?.pericias?.[application.id ?? ""];
        const trade = skill?.label?.match(/^Ofício:\s*(.+)$/i)?.[1];
        if (effect.flags?.[MODULE_ID]?.minimumSkillBonus) return application.type === "pericia" && selected.includes(application.id);
        return application.type === "pericia" && (skillEffectApplies(selected, application.id, skill?.treinado === true)
            || Boolean(trade && skillEffectApplies(selected, `trade:${trade}`, skill?.treinado === true)));
    }
    if (["alquimista de batalha", "alquimista eximio:", "atracao pela polvora:"].some(name => key.startsWith(name))) return false;
    if (key.startsWith("infusao distante:")) return false;
    if (key === "foco em pericia" && application.type === "pericia") {
        const originId = effect.origin?.split(".").at(-1);
        const source = actor.items?.contents.find(item => item.id === originId);
        if (source && alchemyName(source.name) === "foco em pericia - cura") return application.id === "cura";
    }
    if (key === "vanguardista" && application.type === "pericia") {
        if (actor.flags?.[MODULE_ID]?.["vanguardistaSkill"]) return false;
        const skill = actor.system?.pericias?.[application.id ?? ""];
        return alchemyName(skill?.label ?? "").startsWith("oficio");
    }
    return true;
}

async function chooseVanguardSkill(actor: Actor) {
    const crafts = Object.entries(actor.system?.pericias ?? {}).filter(([, skill]) => alchemyName(skill.label ?? "").startsWith("oficio"));
    if (!crafts.length) { ui.notifications.warn("Vanguardista: cadastre um Ofício na ficha."); return; }
    const current = actor.flags?.[MODULE_ID]?.["vanguardistaSkill"];
    const options = crafts.map(([id, skill]) => `<option value="${escapeHtml(id)}" ${current === id ? "selected" : ""}>${escapeHtml(skill.label ?? id)}</option>`).join("");
    const chosen = await new Promise<string | null>(resolve => new Dialog({ title: "Vanguardista",
        content: `<div class="form-group"><label>Ofício com +2</label><select name="craft">${options}</select></div>`,
        buttons: { save: { label: "Vincular", callback: html => resolve((html as unknown as { 0?: HTMLElement })[0]?.querySelector<HTMLSelectElement>("[name=craft]")?.value ?? null) } },
        close: () => resolve(null),
    }, { classes: ["dialog", "t20-dialog"] }).render(true));
    if (chosen && crafts.some(([id]) => id === chosen)) await actor.update({ [`flags.${MODULE_ID}.vanguardistaSkill`]: chosen });
}

function patchVanguardSkill() {
    const proto = (CONFIG as unknown as { Actor?: { documentClass?: { prototype: Actor } } }).Actor?.documentClass?.prototype;
    const original = proto?.rollPericia;
    if (!proto || !original) return;
    proto.rollPericia = function (key, options) {
        const skill = this.system?.pericias?.[key];
        if (!skill || this.flags?.[MODULE_ID]?.["vanguardistaSkill"] !== key || !hasPower(actorRules(this), "Vanguardista")) {
            return original.call(this, key, options);
        }
        const originalValue = skill.value;
        skill.value = Number(originalValue ?? 0) + 2;
        try { return original.call(this, key, options); }
        finally { skill.value = originalValue; }
    };
}

function withFilteredEffects<T>(effects: Actor["effects"], allowed: (effect: Effect) => boolean, use: () => T): T {
    if (typeof effects?.filter !== "function") return use();
    const original = effects.filter;
    const descriptor = Object.getOwnPropertyDescriptor(effects, "filter");
    effects.filter = function (predicate) {
        return original.call(this, effect => allowed(effect) && predicate(effect));
    };
    try { return use(); }
    finally {
        if (descriptor) Object.defineProperty(effects, "filter", descriptor);
        else Reflect.deleteProperty(effects, "filter");
    }
}

function withPowerEffects<T>(actor: Actor | undefined, application: { id?: string; type: string }, use: () => T): T {
    return actor ? withFilteredEffects(actor.effects, effect => powerEffectAllowed(actor, effect, application), use) : use();
}

function patchPowerDialog() {
    type Application = { id?: string; type: string; actor?: Actor; parts?: unknown[]; effects?: Actor["effects"];
        flags?: Record<string, Record<string, unknown>> };
    const dialog = (game as unknown as { tormenta20?: { applications?: { AbilityUseDialog?: { create(item: Application, ...args: unknown[]): Promise<unknown> } } } }).tormenta20?.applications?.AbilityUseDialog;
    if (!dialog) return;
    const original = dialog.create.bind(dialog);
    dialog.create = async (item, ...args) => {
        const use = () => withPowerEffects(item.actor, item, () => original(item, ...args));
        const circle = item.flags?.[MODULE_ID]?.[BEAR_TOTEM] && bearTotemCircle(item.actor?.items?.contents ?? []);
        const result = await (typeof circle === "number"
            ? withFilteredEffects(item.effects, effect => bearTotemEffectAllowed(effect, circle), use) : use());
        if (item.type === "pericia") applySkillMastery(item, result);
        return result;
    };
}

function patchRolls(proto: Item) {
    const originalClone = proto.clone;
    proto.clone = function (...args) {
        const clone = originalClone.apply(this, args);
        if (clone instanceof Promise) return clone;
        const rule = throwClones.get(this);
        const actor = this.actor;
        if (!actor) return clone;
        const stats = actorRules(actor);
        if (rule) {
            const skill = rule.skill === "refl" ? "Reflexos" : rule.skill === "fort" ? "Fortitude" : rule.skill === "vont" ? "Vontade" : "";
            const base = rule.resistanceAttribute ?? "des";
            const attribute = base === "des" && hasPower(stats, "Granadeiro") && stats.intelligence > stats.dexterity ? "int" : base;
            clone.updateSource({ "system.resistencia.atributo": rule.skill ? attribute : "", "system.resistencia.txt": skill,
                "system.resistencia.bonus": (rule.resistanceBonus ?? 0) + (hasPower(stats, "Alquimista Exímio") ? 2 : 0) });
            clone.prepareFinalAttributes?.();
            Object.defineProperty(clone, "hasAreaTarget", { value: false });
        } else if (clone.flags?.[MODULE_ID]?.[ALCHEMICAL_POTION] && hasPower(stats, "Alquimista Exímio")) {
            const save = clone.system["resistencia"] as { atributo?: string; txt?: string; bonus?: number } | undefined;
            if (save?.txt) {
                clone.updateSource({ "system.resistencia.atributo": save.atributo || "int", "system.resistencia.bonus": Number(save.bonus ?? 0) + 2 });
                clone.prepareFinalAttributes?.();
            }
        }
        return clone;
    };

    const originalDamage = proto.rollDamage;
    proto.rollDamage = async function (...args) {
        const actor = this.actor;
        const raw = this.system["rolls"] as RollModel[] | undefined;
        if (!actor || !raw) return originalDamage.apply(this, args);
        const stats = actorRules(actor);
        const chemistry = alchemical(this);
        const powder = firearm(this) && hasPower(stats, "Atração pela Pólvora");
        const fieldMedic = hasPower(stats, "Médico de Campo");
        const changed: RollModel[] = [];
        for (const model of raw) {
            if (model.type !== "dano" || !model.parts[0]?.[0]) continue;
            const type = model.parts[0]?.[1] ?? "";
            const heal = ["curapv", "curapm", "curatpv", "curatpm"].includes(type);
            let bonus = chemistry && type !== "perda"
                ? alchemyBonuses(stats, model.parts.map(part => part[0]).join(" + "), heal ? "heal" : "damage", !!getThrow(this)?.gunpowder)
                : 0;
            if (powder && !heal && type !== "perda") bonus += 2;
            if (fieldMedic && type === "curapv" && this.type === "consumivel" && this.system["tipo"] !== "potion") bonus += Number(actor.system?.atributos?.sab?.value ?? 0);
            if (!bonus) continue;
            model.parts.push([String(bonus), type, ""]);
            changed.push(model);
        }
        try { return await originalDamage.apply(this, args); }
        finally { changed.forEach(model => model.parts.pop()); }
    };

    const originalAttack = proto.getAttackToHit;
    proto.getAttackToHit = function (...args) {
        const result = originalAttack.apply(this, args);
        if (result && this.actor && firearm(this) && hasPower(actorRules(this.actor), "Atração pela Pólvora")) result.parts.push("1");
        return result;
    };

    const originalRoll = proto.roll;
    const nativeRoll: Item["roll"] = function (this: Item, options) {
        return withPowerEffects(this.actor, this, () => originalRoll.call(this, options));
    };
    proto.roll = async function (options = {}) {
        const actor = this.actor;
        const rule = getThrow(this);
        const name = this.type === "poder" ? alchemyName(this.name) : "";
        if (!actor || options.createMessage === false || (!rule && !["medicina", "aplicacao rapida", "infusao distante", "vanguardista"].includes(name))) return nativeRoll.call(this, options);
        if (busy.has(this) || activePairs.has(actor)) return;
        busy.add(this);
        try {
            if (rule) return await useThrow(this, actor, rule, nativeRoll, options);
            if (name === "medicina") return await medicine(actor, this);
            if (name === "aplicacao rapida") return await quickApplication(actor, nativeRoll);
            if (name === "vanguardista") { await chooseVanguardSkill(actor); return; }
            ui.notifications.info("Infusão Distante é usada junto de um consumível de toque.");
            return;
        } catch (error) {
            warn(`${this.name}: falha ao executar o uso`, error);
            ui.notifications.error(`${this.name}: falha ao executar o uso.`);
            return;
        } finally { busy.delete(this); }
    };
}

export function setupAlchemy(): void {
    const actorProto = (CONFIG as unknown as { Actor?: { documentClass?: { prototype: { applyActiveEffects(): unknown; statuses: Set<string> } } } }).Actor?.documentClass?.prototype;
    if (actorProto?.applyActiveEffects) {
        const apply = actorProto.applyActiveEffects;
        actorProto.applyActiveEffects = function () {
            const result = apply.call(this);
            applyPowderVisibility(this.statuses);
            return result;
        };
    }
    Hooks.once("ready", () => {
        const proto = (CONFIG as unknown as { Item?: { documentClass?: { prototype: Item } } }).Item?.documentClass?.prototype;
        if (proto) patchRolls(proto);
        patchPowerDialog();
        patchVanguardSkill();
        log("Alquimia: preparados arremessáveis e poderes configurados.");
    });
}
