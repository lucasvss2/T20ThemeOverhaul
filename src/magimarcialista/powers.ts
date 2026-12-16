import { MODULE_ID } from "@/constants";
import { normalizeCondName as norm } from "@/spell-resistance/index";
import { registerExpectedCondition } from "@/duration-manager";
import { classLevel, currentCharges, hasPower, isAttack, type Actor, type Configuration, type Effect, type Item, type RollPart, type TestRoll } from "./index";
import { isMagicPower } from "./tracker";

const ESTRELISMO_FLAG = "estrelismoEffect";
const VICTORY = "vitoria a qualquer custo";
const RESISTANCES = new Set(["fort", "refl", "vont"]);
const VICTORY_SKILLS = new Set([...RESISTANCES, "guer"]);

export function legacyEffect(actor: Actor, name: string): boolean {
    const key = norm(name.trim());
    if (classLevel(actor) && /^(carga marcial:|carga arcana:|magificacao:)/.test(key)) return true;
    return (key === "taticas de matilha" && hasPower(actor, key))
        || (["estilo de 1 arma", "estilo de uma arma"].includes(key) && hasPower(actor, "estilo de uma arma"))
        || (key === "inspiracao (esgrima magica)" && hasPower(actor, "esgrima magica"));
}

export function filterLegacyEffects(item: Item, effects: Effect[]): Effect[] {
    if (!item.actor || !effects.some(effect => legacyEffect(item.actor!, effect.name ?? ""))) return effects;
    return effects.filter(effect => !legacyEffect(item.actor!, effect.name ?? ""));
}

function equipped(item: Item, slots: boolean): boolean {
    return slots ? Number(item.system.equipado2?.slot) > 0 : Boolean(item.system.equipado);
}

export function styleWeapon(actor: Actor, slots: boolean): Item | undefined {
    if (!hasPower(actor, "estilo de uma arma")) return undefined;
    const allInHand = actor.items.contents.filter(item => {
        if (!equipped(item, slots)) return false;
        if (slots) return [1, 2, 12].includes(Math.floor(Number(item.system.equipado2?.slot)))
            && ["hand", "both"].includes(item.system.equipado2?.type ?? (item.type === "arma" ? "hand" : ""));
        return item.type === "arma" || item.system.tipo === "escudo" || item.system.equipado2?.type === "hand";
    });
    const weapon = allInHand.length === 1 ? allInHand[0] : undefined;
    if (weapon?.type !== "arma" || !["leve", "uma"].includes(weapon.system.empunhadura ?? "")) return undefined;
    if (!weapon.system.proposito?.includes("corpo-a-corpo") || weapon.system.grupo === "natural" || /^(mordida|ataque desarmado|desarmado)$/.test(norm(weapon.name ?? ""))) return undefined;
    const twoHands = slots ? Math.floor(Number(weapon.system.equipado2?.slot)) === 12 : Number(weapon.system.equipado) === 2;
    return twoHands ? undefined : weapon;
}

export function insolenceActive(actor: Actor, slots: boolean): boolean {
    const immobile = actor.statuses?.has("imovel") || actor.effects?.contents.some(effect => effect.active !== false && !effect.disabled && effect.statuses?.has("imovel"));
    return !immobile && !actor.items.contents.some(item => item.type === "equipamento" && item.system.tipo === "pesada" && equipped(item, slots));
}

function realInspiration(actor: Actor): boolean {
    return Boolean(actor.effects?.contents.some(effect => !effect.disabled && effect.active !== false && !legacyEffect(actor, effect.name ?? "") && (
        effect.flags?.[MODULE_ID]?.["inspiracao"] || /^inspiracao\b/.test(norm(effect.name ?? ""))
    )));
}

export function esgrimaAvailable(item: Item, empowered = false, source = item): boolean {
    const actor = item.actor;
    if (!actor || !hasPower(actor, "esgrima magica") || source.type !== "arma" || !["leve", "uma"].includes(source.system.empunhadura ?? "")) return false;
    if (!source.system.proposito?.startsWith("corpo-a-corpo")) return false;
    const slots = Boolean(game.settings.get("tormenta20", "equipmentSlots"));
    const twoHands = slots ? Math.floor(Number(source.system.equipado2?.slot)) === 12 : Number(source.system.equipado) === 2;
    if (!equipped(source, slots) || twoHands) return false;
    return Boolean(item.system.rolls?.some(roll => roll.type === "ataque" && roll.parts[1]?.[0] === "luta"))
        && (empowered || realInspiration(actor));
}

function label(config: Configuration, description: string, cost = 0): void {
    config.onUseEffects ??= [];
    if (!config.onUseEffects.some(entry => entry.description === description)) config.onUseEffects.push({ description, cost, qty: 1 });
}

interface AttackModifiers {
    source?: Item;
    empowered?: boolean;
    spendArcane?: boolean;
    damage?: boolean;
}

export function attackModifiers(item: Item, config: Configuration, { source = item, empowered, spendArcane, damage }: AttackModifiers = {}): () => void {
    const actor = item.actor;
    if (!actor?.isOwner) return () => {};
    const charges = currentCharges(actor);
    const level = classLevel(actor);
    const magification = level > 0 && (empowered ?? (charges.martial > 0 && charges.arcane > 0));
    const magificationBonus = magification ? 2 + Math.floor((level - 1) / 5) : 0;
    const pack = isAttack(item) && config.t20Flanking && hasPower(actor, "taticas de matilha");
    const style = !damage && source.type === "arma" && !!source.id && styleWeapon(actor, Boolean(game.settings.get("tormenta20", "equipmentSlots")))?.id === source.id;
    const esgrima = !damage && (config.t20Esgrima ?? (level > 0)) && esgrimaAvailable(item, magification, source);
    const rollData = esgrima ? actor.getRollData?.() : undefined;
    // A Atuação da ficha inclui modificadores exclusivos de testes fora de ataque.
    const attackAdjustment = (Number(rollData?.ataque) || 0) - (Number(rollData?.semataque) || 0);
    const restore: Array<[RollPart, string[][]]> = [];
    for (const roll of item.system.rolls ?? []) {
        if (roll.type !== (damage ? "dano" : "ataque") || !roll.parts[0]?.[0]) continue;
        const type = roll.parts[0]?.[1] ?? "";
        if (damage && /^(cura|perda)/.test(type)) continue;
        const flat = magificationBonus + (damage && pack ? 2 : 0) + (style ? 2 : 0);
        const usePerformance = esgrima && roll.parts[1]?.[0] === "luta";
        if (!flat && !(damage && spendArcane) && !usePerformance) continue;
        restore.push([roll, roll.parts]);
        roll.parts = roll.parts.map(part => [...part]);
        if (flat) roll.parts.push([String(flat), damage ? type : ""]);
        if (damage && spendArcane) roll.parts.push(["1d6", type]);
        if (usePerformance) {
            roll.parts[1] = ["atua", actor.system.pericias?.atua?.atributo ?? "car", ""];
            if (attackAdjustment) roll.parts.push([String(attackAdjustment), ""]);
        }
    }
    const margin = item.system.criticoM;
    if (!damage && pack && item.type === "arma" && margin) item.system.criticoM = Math.max(1, Number(margin) - 2);
    if (restore.length && magification) label(config, "Magificação");
    if (restore.length && style) label(config, "Estilo de Uma Arma");
    if (restore.length && esgrima) label(config, "Esgrima Mágica");
    if (pack) label(config, "Táticas de Matilha — dano e ameaça");
    if (restore.length && damage && spendArcane) label(config, "Bravado Magimarcial — carga arcana");
    return () => {
        for (const [roll, parts] of restore) roll.parts = parts;
        if (!damage && pack && margin) item.system.criticoM = margin;
    };
}

export function confirm(title: string, text: string, yes: string, no: string): Promise<boolean> {
    return new Promise(resolve => new Dialog({
        title, content: `<p>${text}</p>`, buttons: {
            yes: { label: yes, callback: () => resolve(true) },
            no: { label: no, callback: () => resolve(false) },
        }, default: "no", close: () => resolve(false),
    }, { classes: ["t20-dialog", "t20-magimarcial-choice-dialog"] }).render(true));
}

function availableMana(actor: Actor): number {
    const pm = actor.system.attributes?.pm;
    return Number(pm?.value ?? 0) + Number(pm?.temp ?? 0);
}

export async function victoryReroll(actor: Actor, roll: TestRoll, critical?: number): Promise<TestRoll> {
    if (!actor.isOwner || !hasPower(actor, VICTORY)) return roll;
    let result = roll;
    for (let cost = 2; availableMana(actor) >= cost; cost++) {
        if (!await confirm("Vitória a Qualquer Custo", `O teste ficou em <strong>${result.total}</strong>. Rolar novamente por ${cost} PM?`, `Rolar por ${cost} PM`, "Manter resultado")) break;
        if (availableMana(actor) < cost) break;
        const next = await result.reroll();
        await actor.spendMana(cost);
        for (const [i, rolledDie] of next.dice.entries()) Object.assign(rolledDie.options, result.dice[i]?.options);
        Object.assign(next.options, result.options);
        if (critical != null) {
            const die = next.terms[0]?.total;
            next._critical = die >= critical;
            next._fumble = die === 1;
        }
        result = next;
    }
    return result;
}

function isBite(item: Item): boolean {
    return item.type === "arma" && norm(item.name ?? "") === "mordida";
}

const biteBusy = new WeakSet<Actor>();
const BITE_FLAG = "moreauMordidaRodada";
export async function offerBite(item: Item, contextIsAggress: boolean): Promise<void> {
    const actor = item.actor;
    if (!actor?.isOwner || !contextIsAggress || isBite(item) || biteBusy.has(actor) || !hasPower(actor, "mordida") || !hasPower(actor, "taticas de matilha")) return;
    const bite = actor.items.contents.find(isBite);
    if (!bite || availableMana(actor) < 1) return;
    const combat = game.combat as { id?: string; round?: number; started?: boolean } | undefined;
    const key = combat?.started ? `${combat.id}:${combat.round}` : undefined;
    if (key && actor.getFlag(MODULE_ID, BITE_FLAG) === key) return;
    biteBusy.add(actor);
    try {
        if (!await confirm("Mordida", "Fazer o ataque extra de Mordida por 1 PM?", "Morder (1 PM)", "Continuar") || availableMana(actor) < 1) return;
        const result = await bite.roll({ t20ExtraAttack: true });
        if (!result) return;
        await actor.spendMana(1);
        if (key) await actor.update({ [`flags.${MODULE_ID}.${BITE_FLAG}`]: key });
    } finally { biteBusy.delete(actor); }
}

async function applyEstrelismo(actor: Actor): Promise<void> {
    if (actor.statuses?.has("alquebrado")) return;
    registerExpectedCondition(actor.id, "alquebrado", { managed: true, kind: "scene", source: "spell", label: "Estrelismo" });
    await actor.toggleStatusEffect("alquebrado", { active: true });
    const effect = actor.effects?.contents.find(entry => entry.statuses?.has("alquebrado"));
    if (effect?.id) await actor.update({ [`flags.${MODULE_ID}.${ESTRELISMO_FLAG}`]: effect.id });
}

interface TestCard {
    options?: Configuration & { itemData?: { type?: string; id?: string; rolled?: TestRoll } };
    rollMode?: string;
    createMessage?: boolean;
}

async function applyFaro(item: Item, config: Configuration): Promise<void> {
    const actor = item.actor;
    if (!actor?.isOwner || !config.t20Faro || !hasPower(actor, "faro")) return;
    for (const attack of item.system.rolls?.filter(roll => roll.type === "ataque") ?? []) {
        const roll = item.system.rolled?.[attack.name];
        if (!roll) continue;
        const concealment = await new Roll("1d100").evaluate();
        const missed = (concealment.total ?? 100) <= 20;
        roll.options["t20FaroMiss"] = missed;
        label(config, `Faro — d100 ${concealment.total} (${missed ? "errou por camuflagem" : "superou a camuflagem"})`);
    }
}

/** O T20 registra Desprevenido de Cego como um efeito filho. Ignore só essa
 * origem, durante a comparação com o agressor próximo, e conserve a ficha. */
export function faroDefenseBonus(actor: Actor, distance: number): number {
    if (!(distance >= 0 && distance <= 9) || !hasPower(actor, "faro")) return 0;
    const effects = actor.effects?.contents.filter(effect => !effect.disabled && effect.active !== false) ?? [];
    const blindness = new Set(effects.filter(effect => effect.statuses?.has("cego")).map(effect => effect.uuid).filter(Boolean));
    const modifiers = effects.filter(effect => effect.changes?.some(change => change.key === "system.attributes.defesa.condi"));
    if (modifiers.length && modifiers.every(effect => effect.statuses?.has("desprevenido") && blindness.has(effect.origin))) return 5;
    return 0;
}
interface ActorPrototype {
    allApplicableEffects(): Iterable<Effect>;
    displayCard(data: TestCard): Promise<unknown>;
    rollPericia(key: string, options?: object): Promise<unknown>;
    rollAtributo(key: string, options?: object): Promise<unknown>;
}

function patchActor(proto: ActorPrototype): void {
    const nativeEffects = proto.allApplicableEffects;
    if (nativeEffects) proto.allApplicableEffects = function* (this: Actor) {
        const slots = Boolean(game.settings.get("tormenta20", "equipmentSlots"));
        for (const effect of nativeEffects.call(this)) {
            const key = norm(effect.name ?? "");
            if (key === "insolencia" && hasPower(this, key) && !insolenceActive(this, slots)) continue;
            if (key === "estilo de uma arma" && hasPower(this, key) && !styleWeapon(this, slots)) continue;
            yield effect;
        }
    };
    const nativeDisplay = proto.displayCard;
    const retrying = new WeakSet<Actor>();
    proto.displayCard = async function (this: Actor, data: TestCard) {
        const options = data.options;
        const test = options?.itemData;
        if (!this.isOwner || !test?.id || !test.rolled || data.createMessage === false) return nativeDisplay.call(this, data);
        if (test.type === "pericia" && VICTORY_SKILLS.has(test.id)) test.rolled = await victoryReroll(this, test.rolled);
        const result = await nativeDisplay.call(this, data);
        const dc = Number(options?.t20PerformDC);
        const failed = didFailTest(test.rolled, dc);
        if (failed && test.type === "pericia" && test.id === "atua" && hasPower(this, "estrelismo")) await applyEstrelismo(this);
        if (failed && options?.t20Retryable && hasPower(this, "teimoso") && !retrying.has(this)) {
            retrying.add(this);
            try {
                ui.notifications.info("Teimoso: o teste falhou e precisa ser tentado mais uma vez.");
                const rollAgain = test.type === "atributo" ? proto.rollAtributo : proto.rollPericia;
                await rollAgain.call(this, test.id);
            } finally { retrying.delete(this); }
        }
        return result;
    };
}

export function didFailTest(roll: Pick<TestRoll, "total" | "terms">, dc: number): boolean {
    const keptD20 = roll.terms[0]?.total;
    if (keptD20 === 1) return true;
    if (keptD20 === 20) return false;
    return Number.isFinite(dc) && dc > 0 && roll.total < dc;
}

export function setupFlorianPowers(item: { rollAttack: (options: { options?: Configuration }) => Promise<unknown> }): void {
    const config = CONFIG as unknown as { Actor?: { documentClass?: { prototype: ActorPrototype } } };
    const actor = config.Actor?.documentClass?.prototype;
    if (actor) patchActor(actor);
    const nativeAttack = item.rollAttack;
    item.rollAttack = async function (this: Item, data) {
        const result = await nativeAttack.call(this, data);
        if (this.actor?.isOwner && hasPower(this.actor, VICTORY)) {
            for (const attack of this.system.rolls?.filter(roll => roll.type === "ataque") ?? []) {
                const rolled = this.system.rolled?.[attack.name];
                if (rolled && this.system.rolled) {
                    const margin = rolled.dice[0]?.options.critical ?? this.system.criticoM ?? 20;
                    this.system.rolled[attack.name] = await victoryReroll(this.actor, rolled, margin);
                }
            }
        }
        if (data.options) await applyFaro(this, data.options);
        return result;
    };
}

export function castingPatch(actor: Actor): Record<string, unknown> {
    if (!classLevel(actor) || !actor.items.contents.some(isMagicPower)) return {};
    const patch: Record<string, unknown> = {};
    if (!actor.system.attributes?.pm?.atributos?.car) patch["system.attributes.pm.atributos.car"] = true;
    const otherCaster = actor.items.contents.some(item => item.type === "classe"
        && /^(arcanista|bardo|clerigo|druida|inventor)$/.test(norm(item.name ?? "")));
    if (!otherCaster && actor.system.attributes?.conjuracao !== "car") patch["system.attributes.conjuracao"] = "car";
    return patch;
}
