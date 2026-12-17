/**
 * Reações — Parte 1a: reações de DEFESA contra um ataque.
 *
 * Quando um ataque acerta o alvo mas poderia ser bloqueado por uma reação que
 * eleva a Defesa (ex.: Armadura Arcana +5), o dono do alvo recebe a opção de
 * reagir. Se a nova Defesa passar a superar a rolagem de ataque, o ataque é
 * bloqueado (dano cancelado), gasta-se PM e consome-se a reação da rodada.
 *
 * Integra ao prompt de dano do `auto-damage` (mesmo padrão da Aura de
 * Invencibilidade): `getBlockingDefenseReactions` lista as reações utilizáveis;
 * `applyDefenseReaction` debita PM, marca o uso e posta o card de bloqueio.
 *
 * Conjunto curado (3 magias) — confirmado por varredura completa dos packs:
 * Armadura Arcana, Escudo da Fé (nativa) e Salto Dimensional (aprimoramento
 * só-texto, por isso registro curado em vez de parsing). Regra T20: 1 reação
 * por rodada — usar qualquer uma consome a reação da rodada.
 */

import { MODULE_ID } from "@/constants";
import { log, warn } from "@/utils/logging";
import { consumeNecromancySacrifice, isInitiate, necromancySacrifice } from "@/npc-necromancy";
import { spendSwarmCreature, swarmEffect, SWARM_REACTION } from "@/divindades/minor-actions";

export interface DefenseReaction {
    label:    string;
    bonus:    number;   // bônus na Defesa contra o ataque
    pm:       number;   // custo total em PM (base + aprimoramento)
    reflex?:  number;   // bônus em Reflexos (informativo / usado no modal de magia)
    moveM?:   number;   // deslocamento concedido em metros (informativo)
    circulo:  number;
    itemType?:            "magia" | "poder";  // tipo de item que concede (default magia)
    requiresShield?:      boolean;            // exige escudo equipado (Bloqueio Divino)
    requiresDancaMarcial?: boolean;           // exige estar sob Dança Marcial (Gingado Elusivo)
}

/** Chaves normalizadas (sem acento, minúsculas) → dados da reação. */
export const DEFENSE_REACTIONS: Record<string, DefenseReaction> = {
    "armadura arcana":   { label: "Armadura Arcana",   bonus: 5, pm: 2, circulo: 1 },
    "escudo da fe":      { label: "Escudo da Fé",      bonus: 2, pm: 1, circulo: 1 },
    "salto dimensional": { label: "Salto Dimensional", bonus: 5, pm: 5, reflex: 5, moveM: 1.5, circulo: 2 },
    "bloqueio divino":   { label: "Bloqueio Divino",   bonus: 5, pm: 2, circulo: 0, itemType: "poder", requiresShield: true },
    "gingado elusivo":   { label: "Gingado Elusivo",   bonus: 5, pm: 2, circulo: 0, itemType: "poder", requiresDancaMarcial: true, reflex: 5, moveM: 1.5 },
};

const REACTION_USED_FLAG = "reactionUsedRound";
const STYLE_ID = "t20-reactions-styles";

/* -------------------------------------------------------------------------- */
/*  Núcleo (puro / testável)                                                  */
/* -------------------------------------------------------------------------- */

export function normalizeName(s: string): string {
    return (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
}

/** O ataque acerta (>= Defesa) mas o bônus o transformaria em erro? */
export function canBlock(attackTotal: number, defesa: number, bonus: number): boolean {
    return attackTotal >= defesa && attackTotal < defesa + bonus;
}

/** A reação ainda está disponível nesta rodada? (fora de combate: sempre). */
export function reactionAvailable(usedKey: unknown, currentRoundKey: string | null): boolean {
    if (!currentRoundKey) return true;
    return usedKey !== currentRoundKey;
}

export interface BlockingReaction {
    key:     string;
    label:   string;
    bonus:   number;
    pm:      number;
    itemId:  string | null;
    reflex?: number;
    moveM?:  number;
}

interface ActorLike {
    system?: { attributes?: { pm?: { value?: number } } };
    items?:  { contents?: ItemLike[] } | ItemLike[];
    effects?: { contents?: EffectLike[] } | EffectLike[];
    getFlag?: (scope: string, key: string) => unknown;
    setFlag?: (scope: string, key: string, val: unknown) => Promise<unknown>;
    update?: (data: Record<string, unknown>) => Promise<unknown>;
    name?:   string;
}
interface ItemLike { type?: string; name?: string; id?: string | null; system?: Record<string, unknown> }
interface EffectLike { name?: string; disabled?: boolean }

function itemsOf(actor: ActorLike): ItemLike[] {
    const it = actor.items;
    if (!it) return [];
    if (Array.isArray(it)) return it;
    return it.contents ?? [];
}

function effectsOf(actor: ActorLike): EffectLike[] {
    const e = actor.effects;
    if (!e) return [];
    if (Array.isArray(e)) return e;
    return e.contents ?? [];
}

/** O ator tem um Active Effect ativo (não desabilitado) com este nome normalizado? */
export function actorHasActiveEffectNamed(actor: ActorLike, normalizedName: string): boolean {
    return effectsOf(actor).some((e) => !e.disabled && normalizeName(e.name ?? "") === normalizedName);
}

/** O ator tem um escudo equipado? (cobre system.equipado + tipo/subtipo/nome "escudo"). */
export function actorHasShieldEquipped(actor: ActorLike): boolean {
    for (const it of itemsOf(actor)) {
        if (it.type !== "equipamento") continue;
        const sys = (it.system ?? {}) as Record<string, unknown>;
        const equipado = sys["equipado"] === true
            || (sys["equipado2"] as Record<string, unknown> | undefined)?.["slot"] != null;
        if (!equipado) continue;
        const tipo = String(sys["tipo"] ?? "").toLowerCase();
        const subtipo = String(sys["subtipo"] ?? "").toLowerCase();
        if (tipo === "escudo" || subtipo === "escudo" || normalizeName(it.name ?? "").includes("escudo")) return true;
    }
    return false;
}

/**
 * Reações de defesa que o ator pode usar AGORA para bloquear este ataque:
 * conhece a magia, tem PM, ainda não reagiu nesta rodada, e o bônus bloqueia.
 * Ordenadas pela mais barata primeiro.
 */
export function getBlockingDefenseReactions(opts: {
    actor: ActorLike | null | undefined;
    attackTotal: number;
    defesa: number;
    currentRoundKey?: string | null;
}): BlockingReaction[] {
    const { actor, attackTotal, defesa } = opts;
    if (!actor) return [];
    const pmAvail = Number(actor.system?.attributes?.pm?.value ?? 0);
    const currentRoundKey = opts.currentRoundKey ?? roundKey();
    if (!reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey)) return [];

    const out: BlockingReaction[] = [];
    const seen = new Set<string>();
    for (const it of itemsOf(actor)) {
        if (it.type !== "magia" && it.type !== "poder") continue;
        const n = normalizeName(it.name ?? "");
        if (!Object.prototype.hasOwnProperty.call(DEFENSE_REACTIONS, n)) continue;
        if (seen.has(n)) continue;
        const reg = DEFENSE_REACTIONS[n] as DefenseReaction;
        if (reg.itemType && it.type !== reg.itemType) continue;
        if (pmAvail < reg.pm) continue;
        if (!canBlock(attackTotal, defesa, reg.bonus)) continue;
        if (reg.requiresShield && !actorHasShieldEquipped(actor)) continue;
        if (reg.requiresDancaMarcial && !actorHasActiveEffectNamed(actor, "danca marcial")) continue;
        seen.add(n);
        out.push({ key: n, label: reg.label, bonus: reg.bonus, pm: reg.pm, itemId: it.id ?? null, reflex: reg.reflex, moveM: reg.moveM });
    }
    out.sort((a, b) => a.pm - b.pm);
    return out;
}

/* -------------------------------------------------------------------------- */
/*  Runtime helpers                                                           */
/* -------------------------------------------------------------------------- */

type AnyObj = Record<string, unknown>;

/** Chave da rodada atual (`combatId:round`) ou null fora de combate. */
export function roundKey(): string | null {
    const c = (game as unknown as { combat?: { id?: string; round?: number; started?: boolean } }).combat;
    if (!c || !c.started) return null;
    return `${c.id}:${c.round}`;
}

function escHtml(s: string): string {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

/**
 * Aplica a reação de defesa: debita PM, marca a reação como usada na rodada e
 * posta o card de bloqueio. NÃO aplica dano (o ataque é bloqueado).
 */
export async function applyDefenseReaction(opts: {
    actor: ActorLike | null | undefined;
    key: string;
    attackTotal: number;
    defesa: number;
    attackerName: string;
    targetName: string;
}): Promise<void> {
    const reg = Object.prototype.hasOwnProperty.call(DEFENSE_REACTIONS, opts.key)
        ? DEFENSE_REACTIONS[opts.key]
        : undefined;
    const actor = opts.actor;
    if (!reg || !actor) return;

    try {
        const pm = Number(actor.system?.attributes?.pm?.value ?? 0);
        await actor.update?.({ "system.attributes.pm.value": Math.max(0, pm - reg.pm) });
        const curKey = roundKey();
        if (curKey) await actor.setFlag?.(MODULE_ID, REACTION_USED_FLAG, curKey);
    } catch (err) {
        warn(`reactions: falha ao debitar PM/marcar uso:`, err);
    }

    const newDef = opts.defesa + reg.bonus;
    const moveNote = reg.moveM ? `<div class="t20-reac-note">Salta ${reg.moveM}m (mova o token).</div>` : "";
    const reflexNote = reg.reflex ? `<div class="t20-reac-note">+${reg.reflex} em Reflexos contra o efeito.</div>` : "";
    const content = `
<div class="t20-reaction-block">
  <div class="t20-reac-title"><i class="fa-solid fa-shield-halved"></i> Ataque Bloqueado</div>
  <div class="t20-reac-line"><b>${escHtml(opts.targetName)}</b> reagiu com <b>${escHtml(reg.label)}</b> contra o ataque de ${escHtml(opts.attackerName)}.</div>
  <div class="t20-reac-stat">Defesa ${opts.defesa} <span class="t20-reac-arrow">→</span> <b>${newDef}</b> · ataque ${opts.attackTotal} — <b>errou</b>.</div>
  <div class="t20-reac-cost">−${reg.pm} PM</div>
  ${reflexNote}${moveNote}
</div>`;
    try {
        const ChatMessageCls = (globalThis as unknown as { ChatMessage?: { create: (d: AnyObj) => Promise<unknown> } }).ChatMessage;
        await ChatMessageCls?.create({ content, flags: { [MODULE_ID]: { reactionBlock: true } } });
    } catch (err) {
        warn(`reactions: falha ao postar card:`, err);
    }
    log(`Reação de defesa aplicada: ${reg.label} (${opts.targetName}) bloqueou ataque (${opts.attackTotal} vs ${newDef}).`);
}

/* -------------------------------------------------------------------------- */
/*  Reações PÓS-DANO (redução de dano após ser atingido)                      */
/* -------------------------------------------------------------------------- */

export type PostDamageKind = "half" | "flat" | "flat-attr" | "flat-per-pm" | "roll-reduce" | "roll-weapon" | "to-zero";

export interface PostDamageReaction {
    label:        string;
    kind:         PostDamageKind;
    pm:           number;   // custo fixo em PM (flat-per-pm calcula pelo perPmAmount/maxPmAttr)
    flat?:        number;   // redução fixa
    flatBase?:    number;   // base da redução por atributo (flat-attr: flatBase + atributo)
    flatAttr?:    string;   // atributo somado à base (flat-attr, ex.: "con")
    perPmAmount?: number;   // redução por PM (flat-per-pm)
    maxPmAttr?:   string;   // atributo que limita o PM gasto (ex.: "sab")
    rollSkill?:   string;   // perícia rolada para reduzir (ex.: "inti")
    status?:      string;   // condição aplicada após o uso (ex.: "caido")
    note?:        string;   // observação curta (ex.: "vs dano não mágico")
}

/** Reações pós-dano (poderes E magias), chave normalizada → dados. */
export const POSTDAMAGE_REACTIONS: Record<string, PostDamageReaction> = {
    "rolamento defensivo": { label: "Rolamento Defensivo", kind: "half",        pm: 2, status: "caido" },
    "heroi da realidade":  { label: "Herói da Realidade",  kind: "half",        pm: 5 },
    "duro na queda":       { label: "Duro na Queda",       kind: "flat",        pm: 1, flat: 5 },
    "forca dos penhascos": { label: "Força dos Penhascos", kind: "flat-per-pm", pm: 0, perPmAmount: 10, maxPmAttr: "sab" },
    "intimidar a morte":   { label: "Intimidar a Morte",   kind: "roll-reduce", pm: 2, rollSkill: "inti" },
    "sacrificar servo":    { label: "Sacrificar Servo",    kind: "to-zero",     pm: 0 },
    "instante estoico":    { label: "Instante Estoico",    kind: "flat",        pm: 1, flat: 10, note: "dano não mágico" },
    "campo de forca":      { label: "Campo de Força",      kind: "flat",        pm: 4, flat: 30 },
    "bloqueio brutal":     { label: "Bloqueio Brutal",     kind: "roll-weapon", pm: 2 },
    "rilhar os dentes":    { label: "Rilhar os Dentes",    kind: "flat-attr",   pm: 1, flatBase: 5, flatAttr: "con", note: "dano corpo a corpo" },
    [SWARM_REACTION]:      { label: "Gastar um texugo alado", kind: "flat", pm: 0, flat: 5 },
};

function pmOf(actor: ActorLike): number {
    return Number(actor.system?.attributes?.pm?.value ?? 0);
}
function attrMod(actor: AnyActor, key: string): number {
    return Number((actor?.system as AnyObj | undefined)?.["atributos"] && ((actor.system as AnyObj)["atributos"] as AnyObj)?.[key] && (((actor.system as AnyObj)["atributos"] as AnyObj)[key] as AnyObj)?.["value"] || 0);
}
function pericValue(actor: AnyActor, key: string): number {
    const per = (actor?.system as AnyObj | undefined)?.["pericias"] as AnyObj | undefined;
    return Number((per?.[key] as AnyObj | undefined)?.["value"] ?? 0);
}

type AnyActor = ActorLike & {
    toggleStatusEffect?: (id: string, opts?: { active?: boolean }) => Promise<unknown>;
};

/** Custo mínimo de PM para a reação aparecer como opção. */
function minPm(reg: PostDamageReaction): number {
    return reg.kind === "flat-per-pm" ? 1 : reg.pm;
}

export interface PostDamageOption {
    key:           string;
    label:         string;
    kind:          PostDamageKind;
    pmHint:        number | string;
    reductionHint: string;
}

/** Reações pós-dano que o ator conhece, pode pagar e não usou nesta rodada. */
export function getPostDamageReactions(opts: {
    actor: AnyActor | null | undefined;
    currentRoundKey?: string | null;
}): PostDamageOption[] {
    const { actor } = opts;
    if (!actor) return [];
    const pm = pmOf(actor);
    const currentRoundKey = opts.currentRoundKey ?? roundKey();
    const availableThisRound = reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey);

    const out: PostDamageOption[] = [];
    const seen = new Set<string>();
    for (const it of itemsOf(actor)) {
        if (it.type !== "poder" && it.type !== "magia") continue;
        const n = normalizeName(it.name ?? "");
        if (!Object.prototype.hasOwnProperty.call(POSTDAMAGE_REACTIONS, n) || seen.has(n)) continue;
        if (n === SWARM_REACTION ? !swarmEffect(actor as unknown as FoundryActor) : !availableThisRound) continue;
        const available = n === "sacrificar servo" && isInitiate(actor) ? necromancySacrifice(actor) : null;
        if (n === "sacrificar servo" && isInitiate(actor) && !available) continue;
        const reg: PostDamageReaction = available
            ? { ...POSTDAMAGE_REACTIONS[n]!, kind: "flat", flat: available.reduction }
            : POSTDAMAGE_REACTIONS[n]!;
        if (pm < minPm(reg)) continue;
        seen.add(n);
        out.push({
            key: n, label: reg.label, kind: reg.kind,
            pmHint: reg.kind === "flat-per-pm" ? `${reg.perPmAmount}/PM` : reg.pm,
            reductionHint: reductionHint(reg),
        });
    }
    return out;
}

function reductionHint(reg: PostDamageReaction): string {
    switch (reg.kind) {
        case "half":        return "dano à metade";
        case "flat":        return `−${reg.flat}${reg.note ? ` (${reg.note})` : ""}`;
        case "flat-attr":   return `−(${reg.flatBase}+${(reg.flatAttr ?? "").toUpperCase()})${reg.note ? ` (${reg.note})` : ""}`;
        case "to-zero":     return "anula o dano";
        case "flat-per-pm": return `−${reg.perPmAmount}/PM`;
        case "roll-reduce": return "−resultado de Intimidação";
        case "roll-weapon": return "−rolagem de dano corpo a corpo";
    }
}

/** Cálculo puro da redução para os tipos sem rolagem (testável). */
export function reduceDamage(kind: PostDamageKind, damage: number, params: { flat?: number; perPmAmount?: number; pmSpent?: number; rolled?: number } = {}): number {
    switch (kind) {
        case "half":        return Math.floor(damage / 2);
        case "flat":
        case "flat-attr":   return Math.max(0, damage - (params.flat ?? 0));
        case "to-zero":     return 0;
        case "flat-per-pm": return Math.max(0, damage - (params.perPmAmount ?? 0) * (params.pmSpent ?? 0));
        case "roll-reduce":
        case "roll-weapon": return Math.max(0, damage - (params.rolled ?? 0));
    }
}

/** Fórmula de dano corpo a corpo do ator (arma equipada ou desarmado 1d3). */
function meleeDamageFormula(actor: AnyActor): string {
    const items = itemsOf(actor) as Array<ItemLike & { system?: AnyObj }>;
    for (const it of items) {
        if (it.type !== "arma") continue;
        const sys = it.system as AnyObj | undefined;
        const prop = String(sys?.["proposito"] ?? "");
        const equip = sys?.["equipado"];
        if (!prop.includes("corpo-a-corpo")) continue;
        if (!equip) continue;
        const rolls = (sys?.["rolls"] as Array<AnyObj> | undefined) ?? [];
        const dano = rolls.find((r) => r["type"] === "dano");
        const parts = (dano?.["parts"] as Array<Array<unknown>> | undefined) ?? [];
        const f = String(parts[0]?.[0] ?? sys?.["dano"] ?? "").trim();
        if (f) return f;
    }
    return "1d3"; // desarmado
}

/** Quanto PM gastar e qual a redução final (resolve rolagem se necessário). */
export async function computePostDamageReduction(key: string, damage: number, actor: AnyActor): Promise<{ final: number; pmSpent: number; desc: string; rollHtml?: string }> {
    if (key === SWARM_REACTION) {
        const spent = damage > 0 && await spendSwarmCreature(actor as unknown as FoundryActor);
        return { final: spent ? Math.max(0, damage - 5) : damage, pmSpent: 0, desc: spent ? "RD 5 (um texugo)" : "nenhum texugo gasto" };
    }
    if (key === "sacrificar servo" && isInitiate(actor)) {
        if (damage <= 0) return { final: 0, pmSpent: 0, desc: "nenhum dano a reduzir" };
        const reduction = await consumeNecromancySacrifice(actor);
        return { final: Math.max(0, damage - reduction), pmSpent: 0, desc: reduction ? "−" + reduction + " (um servo sacrificado)" : "nenhum servo disponível" };
    }
    const reg = Object.prototype.hasOwnProperty.call(POSTDAMAGE_REACTIONS, key) ? POSTDAMAGE_REACTIONS[key] : undefined;
    if (!reg) return { final: damage, pmSpent: 0, desc: "" };
    switch (reg.kind) {
        case "half":    return { final: reduceDamage("half", damage), pmSpent: reg.pm, desc: "dano à metade" };
        case "flat":    return { final: reduceDamage("flat", damage, { flat: reg.flat }), pmSpent: reg.pm, desc: `−${reg.flat}` };
        case "flat-attr": {
            const flat = (reg.flatBase ?? 0) + attrMod(actor, reg.flatAttr ?? "con");
            return { final: reduceDamage("flat", damage, { flat }), pmSpent: reg.pm, desc: `−${flat} (RD ${reg.flatBase}+${(reg.flatAttr ?? "").toUpperCase()})` };
        }
        case "to-zero": return { final: 0, pmSpent: reg.pm, desc: "dano anulado" };
        case "flat-per-pm": {
            const maxByAttr = Math.max(0, attrMod(actor, reg.maxPmAttr ?? "sab"));
            const need = Math.ceil(damage / (reg.perPmAmount ?? 10));
            const pmSpent = Math.max(0, Math.min(maxByAttr, need, pmOf(actor)));
            const final = reduceDamage("flat-per-pm", damage, { perPmAmount: reg.perPmAmount, pmSpent });
            return { final, pmSpent, desc: `−${(reg.perPmAmount ?? 10) * pmSpent} (${pmSpent} PM)` };
        }
        case "roll-reduce": {
            const mod = pericValue(actor, reg.rollSkill ?? "inti");
            const { total, html } = await rollFormula(`1d20 + ${mod}`);
            return { final: reduceDamage("roll-reduce", damage, { rolled: total }), pmSpent: reg.pm, desc: `−${total} (Intimidação)`, rollHtml: html };
        }
        case "roll-weapon": {
            const { total, html } = await rollFormula(meleeDamageFormula(actor));
            return { final: reduceDamage("roll-weapon", damage, { rolled: total }), pmSpent: reg.pm, desc: `−${total} (dano corpo a corpo)`, rollHtml: html };
        }
    }
}

/** Rola uma fórmula e retorna total + HTML renderizado (helper compartilhado). */
async function rollFormula(formula: string): Promise<{ total: number; html?: string }> {
    const RollCls = (globalThis as unknown as { Roll?: new (f: string) => { evaluate: (o?: AnyObj) => Promise<unknown>; total?: number; render: () => Promise<string> } }).Roll;
    if (!RollCls) return { total: 0 };
    try {
        const roll = new RollCls(formula);
        await roll.evaluate({ async: true });
        let html: string | undefined;
        try { html = await roll.render(); } catch { /* ignore */ }
        return { total: roll.total ?? 0, html };
    } catch {
        return { total: 0 };
    }
}

/**
 * Finaliza uma reação pós-dano: marca o uso da rodada, aplica condição (se houver)
 * e posta o card. O DANO reduzido e o débito de PM são aplicados pelo chamador
 * (auto-damage) via applyDamage, para uma única atualização do ator.
 */
export async function finalizePostDamageReaction(opts: {
    actor: AnyActor | null | undefined;
    key: string;
    originalDamage: number;
    finalDamage: number;
    desc: string;
    pmSpent: number;
    rollHtml?: string;
    attackerName: string;
    targetName: string;
}): Promise<void> {
    const reg = Object.prototype.hasOwnProperty.call(POSTDAMAGE_REACTIONS, opts.key) ? POSTDAMAGE_REACTIONS[opts.key] : undefined;
    const actor = opts.actor;
    if (!reg || !actor) return;

    try {
        const curKey = roundKey();
        if (curKey && opts.key !== SWARM_REACTION) await actor.setFlag?.(MODULE_ID, REACTION_USED_FLAG, curKey);
        if (reg.status) await actor.toggleStatusEffect?.(reg.status, { active: true });
    } catch (err) {
        warn(`reactions: falha ao marcar uso/condição pós-dano:`, err);
    }

    const statusNote = reg.status === "caido" ? `<div class="t20-reac-note">Fica Caído.</div>` : "";
    const content = `
<div class="t20-reaction-block">
  <div class="t20-reac-title"><i class="fa-solid fa-shield-halved"></i> Dano Reduzido</div>
  <div class="t20-reac-line"><b>${escHtml(opts.targetName)}</b> reagiu com <b>${escHtml(reg.label)}</b> contra o ataque de ${escHtml(opts.attackerName)}.</div>
  <div class="t20-reac-stat">Dano ${opts.originalDamage} <span class="t20-reac-arrow">→</span> <b>${opts.finalDamage}</b> (${escHtml(opts.desc)}).</div>
  ${opts.pmSpent > 0 ? `<div class="t20-reac-cost">−${opts.pmSpent} PM</div>` : ""}
  ${statusNote}
</div>${opts.rollHtml ?? ""}`;
    try {
        const ChatMessageCls = (globalThis as unknown as { ChatMessage?: { create: (d: AnyObj) => Promise<unknown> } }).ChatMessage;
        await ChatMessageCls?.create({ content, flags: { [MODULE_ID]: { reactionReduce: true } } });
    } catch (err) {
        warn(`reactions: falha ao postar card pós-dano:`, err);
    }
    log(`Reação pós-dano: ${reg.label} (${opts.targetName}) reduziu dano ${opts.originalDamage} → ${opts.finalDamage}.`);
}

/* -------------------------------------------------------------------------- */
/*  Reações de CONTRA-ATAQUE (causa dano de volta no atacante)                */
/* -------------------------------------------------------------------------- */

export interface CounterReaction {
    label:  string;
    pm:     number;
    kind:   "melee-attack" | "fixed-damage";
    damage?: string;   // fixed-damage: fórmula (ex.: "2d6")
    note?:  string;
}
/** Contra-ataques que disparam ao SER ATINGIDO (aparecem no prompt de dano). */
export const COUNTER_REACTIONS: Record<string, CounterReaction> = {
    "revide":          { label: "Revide",          pm: 2, kind: "melee-attack", note: "ataque corpo a corpo no atacante" },
    "arma espiritual": { label: "Arma Espiritual", pm: 0, kind: "fixed-damage", damage: "2d6", note: "a arma fere o atacante (magia ativa)" },
};

/** Contra-ataques que disparam quando o inimigo ERRA (prompt próprio no erro). */
export const ONMISS_COUNTER_REACTIONS: Record<string, CounterReaction> = {
    "contra-ataque": { label: "Contra-Ataque", pm: 2, kind: "melee-attack", note: "ataque corpo a corpo no atacante" },
};

export interface CounterOption { key: string; label: string; pm: number; note?: string; }

function listCounters(registry: Record<string, CounterReaction>, actor: AnyActor | null | undefined, currentRoundKey: string | null): CounterOption[] {
    if (!actor) return [];
    const pm = pmOf(actor);
    if (!reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey)) return [];
    const out: CounterOption[] = [];
    const seen = new Set<string>();
    for (const it of itemsOf(actor)) {
        if (it.type !== "poder" && it.type !== "magia") continue;
        const n = normalizeName(it.name ?? "");
        if (!Object.prototype.hasOwnProperty.call(registry, n) || seen.has(n)) continue;
        const reg = registry[n] as CounterReaction;
        if (pm < reg.pm) continue;
        seen.add(n);
        out.push({ key: n, label: reg.label, pm: reg.pm, note: reg.note });
    }
    return out;
}

export function getCounterReactions(opts: { actor: AnyActor | null | undefined; currentRoundKey?: string | null }): CounterOption[] {
    return listCounters(COUNTER_REACTIONS, opts.actor, opts.currentRoundKey ?? roundKey());
}

/** Contra-ataques de "erro do inimigo" que o ator pode usar agora. */
export function getMissCounterReactions(opts: { actor: AnyActor | null | undefined; currentRoundKey?: string | null }): CounterOption[] {
    return listCounters(ONMISS_COUNTER_REACTIONS, opts.actor, opts.currentRoundKey ?? roundKey());
}

/**
 * Resolve um contra-ataque: debita PM, marca o uso, rola o ataque/dano e posta o
 * card. Retorna o DANO a aplicar no atacante (o chamador aplica no token do
 * atacante). melee-attack rola 1d20+Luta vs a Defesa do atacante; fixed-damage
 * causa o dano automaticamente.
 */
export async function resolveCounterAttack(opts: {
    actor: AnyActor | null | undefined; key: string; attackerDefesa: number; attackerName: string; targetName: string;
}): Promise<{ damageToAttacker: number }> {
    const reg = Object.prototype.hasOwnProperty.call(COUNTER_REACTIONS, opts.key)
        ? COUNTER_REACTIONS[opts.key]
        : (Object.prototype.hasOwnProperty.call(ONMISS_COUNTER_REACTIONS, opts.key) ? ONMISS_COUNTER_REACTIONS[opts.key] : undefined);
    const actor = opts.actor;
    if (!reg || !actor) return { damageToAttacker: 0 };

    await consumeReaction(actor, reg.pm);

    let damageToAttacker = 0;
    let bodyHtml = "";
    if (reg.kind === "fixed-damage") {
        const { total, html } = await rollFormula(reg.damage ?? "1d6");
        damageToAttacker = total;
        bodyHtml = `<div class="t20-reac-stat"><b>${total}</b> de dano em ${escHtml(opts.attackerName)} (${escHtml(reg.damage ?? "")}).</div>${html ?? ""}`;
    } else {
        const luta = pericValue(actor, "luta");
        const { total: atk, html: atkHtml } = await rollFormula(`1d20 + ${luta}`);
        const hit = atk >= opts.attackerDefesa;
        if (hit) {
            const { total: dmg, html: dmgHtml } = await rollFormula(meleeDamageFormula(actor));
            damageToAttacker = dmg;
            bodyHtml = `<div class="t20-reac-stat">Ataque ${atk} vs Defesa ${opts.attackerDefesa} — <b>acertou!</b> ${dmg} de dano.</div>${atkHtml ?? ""}${dmgHtml ?? ""}`;
        } else {
            bodyHtml = `<div class="t20-reac-stat">Ataque ${atk} vs Defesa ${opts.attackerDefesa} — <b>errou</b>.</div>${atkHtml ?? ""}`;
        }
    }
    const content = `
<div class="t20-reaction-block t20-reaction-counter">
  <div class="t20-reac-title"><i class="fa-solid fa-reply"></i> Contra-Ataque</div>
  <div class="t20-reac-line"><b>${escHtml(opts.targetName)}</b> revida com <b>${escHtml(reg.label)}</b> contra ${escHtml(opts.attackerName)}.</div>
  ${bodyHtml}
  ${reg.pm > 0 ? `<div class="t20-reac-cost">−${reg.pm} PM</div>` : ""}
</div>`;
    await postCard(content, { reactionCounter: true });
    return { damageToAttacker };
}

/* -------------------------------------------------------------------------- */
/*  Reação de APARAR (bloqueio por teste de ataque vs rolagem inimiga)        */
/* -------------------------------------------------------------------------- */

export interface ContestReaction { label: string; pm: number; }
export const CONTEST_REACTIONS: Record<string, ContestReaction> = {
    "aparar": { label: "Aparar", pm: 1 },
};

export function getContestReactions(opts: {
    actor: AnyActor | null | undefined; attackTotal: number; defesa: number; currentRoundKey?: string | null;
}): Array<{ key: string; label: string; pm: number }> {
    const { actor, attackTotal, defesa } = opts;
    if (!actor) return [];
    if (attackTotal < defesa) return []; // só quando o ataque acerta
    const pm = pmOf(actor);
    const currentRoundKey = opts.currentRoundKey ?? roundKey();
    if (!reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey)) return [];
    const out: Array<{ key: string; label: string; pm: number }> = [];
    const seen = new Set<string>();
    for (const it of itemsOf(actor)) {
        if (it.type !== "poder") continue;
        const n = normalizeName(it.name ?? "");
        if (!Object.prototype.hasOwnProperty.call(CONTEST_REACTIONS, n) || seen.has(n)) continue;
        const reg = CONTEST_REACTIONS[n] as ContestReaction;
        if (pm < reg.pm) continue;
        seen.add(n);
        out.push({ key: n, label: reg.label, pm: reg.pm });
    }
    return out;
}

function nivelOf(actor: AnyActor): number {
    return Number(((actor?.system as AnyObj | undefined)?.["nivel"] as AnyObj | undefined)?.["value"] ?? 0);
}

/**
 * Aparar: rola um teste de ataque (1d20 + Luta + nível) contra a rolagem do
 * inimigo. Retorna se bloqueou. Debita PM, marca o uso e posta o card.
 */
export async function applyContestReaction(opts: {
    actor: AnyActor | null | undefined; key: string; attackTotal: number; attackerName: string; targetName: string;
}): Promise<{ blocked: boolean }> {
    const reg = Object.prototype.hasOwnProperty.call(CONTEST_REACTIONS, opts.key) ? CONTEST_REACTIONS[opts.key] : undefined;
    const actor = opts.actor;
    if (!reg || !actor) return { blocked: false };

    const luta = pericValue(actor, "luta");
    const nivel = nivelOf(actor);
    const { total, html } = await rollFormula(`1d20 + ${luta} + ${nivel}`);
    const blocked = total > opts.attackTotal;

    try {
        const pm = pmOf(actor);
        await actor.update?.({ "system.attributes.pm.value": Math.max(0, pm - reg.pm) });
        const curKey = roundKey();
        if (curKey) await actor.setFlag?.(MODULE_ID, REACTION_USED_FLAG, curKey);
    } catch (err) { warn(`reactions: falha Aparar (PM/uso):`, err); }

    const content = `
<div class="t20-reaction-block ${blocked ? "" : "t20-reaction-fail"}">
  <div class="t20-reac-title"><i class="fa-solid fa-hand-back-fist"></i> Aparar — ${blocked ? "Bloqueado" : "Falhou"}</div>
  <div class="t20-reac-line"><b>${escHtml(opts.targetName)}</b> apara o ataque de ${escHtml(opts.attackerName)}.</div>
  <div class="t20-reac-stat">Teste ${total} vs ataque ${opts.attackTotal} — <b>${blocked ? "evitou o ataque" : "não evitou"}</b>.</div>
  <div class="t20-reac-cost">−${reg.pm} PM</div>
</div>${html ?? ""}`;
    await postCard(content, { reactionContest: true, blocked });
    return { blocked };
}

/* -------------------------------------------------------------------------- */
/*  Reações de REROLAR (força o atacante a repetir a rolagem de ataque)       */
/* -------------------------------------------------------------------------- */

export interface RerollReaction { label: string; pm: number; keepWorst: boolean; }
export const REROLL_REACTIONS: Record<string, RerollReaction> = {
    "reparar injustica": { label: "Reparar Injustiça", pm: 2,  keepWorst: true },   // pior dos dois
    "premonicao":        { label: "Premonição",        pm: 13, keepWorst: false },  // aceita o novo (base 10 + aprim 3)
};

export function getRerollReactions(opts: { actor: AnyActor | null | undefined; currentRoundKey?: string | null }): Array<{ key: string; label: string; pm: number; keepWorst: boolean }> {
    const { actor } = opts;
    if (!actor) return [];
    const pm = pmOf(actor);
    const currentRoundKey = opts.currentRoundKey ?? roundKey();
    if (!reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey)) return [];
    const out: Array<{ key: string; label: string; pm: number; keepWorst: boolean }> = [];
    const seen = new Set<string>();
    for (const it of itemsOf(actor)) {
        if (it.type !== "poder" && it.type !== "magia") continue;
        const n = normalizeName(it.name ?? "");
        if (!Object.prototype.hasOwnProperty.call(REROLL_REACTIONS, n) || seen.has(n)) continue;
        const reg = REROLL_REACTIONS[n] as RerollReaction;
        if (pm < reg.pm) continue;
        seen.add(n);
        out.push({ key: n, label: reg.label, pm: reg.pm, keepWorst: reg.keepWorst });
    }
    return out;
}

/** Debita o PM da reação e marca o uso da rodada (para a reação de rerolar). */
export async function consumeReaction(actor: AnyActor | null | undefined, pm: number): Promise<void> {
    if (!actor) return;
    try {
        const cur = pmOf(actor);
        if (pm > 0) await actor.update?.({ "system.attributes.pm.value": Math.max(0, cur - pm) });
        const curKey = roundKey();
        if (curKey) await actor.setFlag?.(MODULE_ID, REACTION_USED_FLAG, curKey);
    } catch (err) { warn(`reactions: falha consumeReaction:`, err); }
}

/* -------------------------------------------------------------------------- */
/*  Reações CONTRA MAGIA (no teste de resistência — Parte 2a)                  */
/* -------------------------------------------------------------------------- */

export type MagicReactionKind = "reroll" | "aparar" | "reflect" | "bonus";

export interface MagicReaction {
    label:       string;
    pm:          number;
    kind:        MagicReactionKind;
    rerollBonus?: number;  // reroll: bônus extra no novo teste (Alterar Destino +10)
    bonus?:      number;   // bonus: soma ao total já rolado (Futuro Melhor +2)
    note?:       string;
}

/** Reações contra magia, chave normalizada → dados. */
export const MAGIC_REACTIONS: Record<string, MagicReaction> = {
    "alterar destino":    { label: "Alterar Destino",    pm: 15, kind: "reroll", rerollBonus: 10, note: "rerola a resistência com +10" },
    "premonicao":         { label: "Premonição",         pm: 10, kind: "reroll", note: "rerola a resistência (aceita o novo)" },
    "heroi da realidade": { label: "Herói da Realidade", pm: 5,  kind: "reroll", note: "repete o teste de resistência" },
    "aparar magia":       { label: "Aparar Magia",       pm: 2,  kind: "aparar", note: "rola ataque como resistência; reflete se superar a CD por 10" },
    "refletir magia":     { label: "Refletir Magia",     pm: 6,  kind: "reflect", note: "reflete o efeito de volta ao conjurador" },
    "futuro melhor":      { label: "Futuro Melhor",      pm: 1,  kind: "bonus", bonus: 2, note: "+2 no teste já rolado" },
};

/* -------------------------------------------------------------------------- */
/*  Evasão / Evasão Aprimorada (modifica o resultado de "metade" em Reflexos) */
/* -------------------------------------------------------------------------- */

export type EvasaoLevel = "none" | "evasao" | "aprimorada";

/**
 * Nível de Evasão do ator (poderes Evasão / Evasão Aprimorada, inclusive variantes
 * do Ladino). Exige liberdade de movimento e armadura leve ou nenhuma.
 *  - "evasao": Reflexos que reduz à metade → passou: 0 dano; falhou: dano cheio.
 *  - "aprimorada": passou: 0 dano; falhou: metade do dano.
 */
export function getEvasaoLevel(actor: ActorLike | null | undefined): EvasaoLevel {
    if (!actor) return "none";
    if (actorHasActiveEffectNamed(actor, "imovel")) return "none";
    const equipmentSlots = !!game.settings.get("tormenta20", "equipmentSlots");
    if (itemsOf(actor).some((item) => {
        if (item.type !== "equipamento" || item.system?.["tipo"] !== "pesada") return false;
        const system = item.system;
        return equipmentSlots
            ? !!(system["equipado2"] as { slot?: unknown } | undefined)?.slot
            : !!system["equipado"];
    })) return "none";
    let level: EvasaoLevel = "none";
    for (const it of itemsOf(actor)) {
        if (it.type !== "poder") continue;
        const n = normalizeName(it.name ?? "");
        if (!n.includes("evasao")) continue;
        if (n.includes("aprimorada")) return "aprimorada"; // melhor nível vence
        level = "evasao";
    }
    return level;
}

/** Dano efetivo após Evasão num efeito de Reflexos-reduz-à-metade. */
export function applyEvasao(level: EvasaoLevel, passed: boolean, full: number, half: number): number {
    if (level === "none") return passed ? half : full;
    if (passed) return 0;                                   // evasão e aprimorada: 0 ao passar
    return level === "aprimorada" ? half : full;            // ao falhar: aprimorada=metade, evasão=cheio
}

export interface MagicReactionOption { key: string; label: string; pm: number; kind: MagicReactionKind; rerollBonus?: number; note?: string; }

/**
 * Reações contra magia que o ator pode usar agora, dado o resultado do teste:
 *  - reação de rerolar/aparar → só quando FALHOU (tenta reverter);
 *  - reflexão (Refletir Magia) → só quando PASSOU.
 */
export function getMagicReactions(opts: {
    actor: AnyActor | null | undefined;
    passed: boolean;
    currentRoundKey?: string | null;
}): MagicReactionOption[] {
    const { actor, passed } = opts;
    if (!actor) return [];
    const pm = pmOf(actor);
    const currentRoundKey = opts.currentRoundKey ?? roundKey();
    if (!reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey)) return [];
    const out: MagicReactionOption[] = [];
    const seen = new Set<string>();
    for (const it of itemsOf(actor)) {
        if (it.type !== "poder" && it.type !== "magia") continue;
        const n = normalizeName(it.name ?? "");
        if (!Object.prototype.hasOwnProperty.call(MAGIC_REACTIONS, n) || seen.has(n)) continue;
        const reg = MAGIC_REACTIONS[n] as MagicReaction;
        // reflexão exige PASSAR; rerolar/aparar exigem ter FALHADO
        if (reg.kind === "reflect" ? !passed : passed) continue;
        if (pm < reg.pm) continue;
        seen.add(n);
        out.push({ key: n, label: reg.label, pm: reg.pm, kind: reg.kind, rerollBonus: reg.rerollBonus, note: reg.note });
    }
    return out;
}

async function postCard(content: string, flags: AnyObj): Promise<void> {
    try {
        const ChatMessageCls = (globalThis as unknown as { ChatMessage?: { create: (d: AnyObj) => Promise<unknown> } }).ChatMessage;
        await ChatMessageCls?.create({ content, flags: { [MODULE_ID]: flags } });
    } catch (err) { warn(`reactions: falha ao postar card:`, err); }
}

/* -------------------------------------------------------------------------- */
/*  Bloqueio Desconcertante — atacante fica Desprevenido ao errar/aparar      */
/* -------------------------------------------------------------------------- */

export interface MissDebuffReaction { label: string; pm: number; status: string; }
export const MISS_DEBUFF_REACTIONS: Record<string, MissDebuffReaction> = {
    "bloqueio desconcertante": { label: "Bloqueio Desconcertante", pm: 1, status: "desprevenido" },
};

/** Reações de debuff (poder) disponíveis ao errar/aparar: conhece, paga, reação livre. */
export function getMissDebuffReactions(opts: { actor: AnyActor | null | undefined; currentRoundKey?: string | null }): Array<{ key: string; label: string; pm: number }> {
    const { actor } = opts;
    if (!actor) return [];
    const pm = pmOf(actor);
    const currentRoundKey = opts.currentRoundKey ?? roundKey();
    if (!reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey)) return [];
    const out: Array<{ key: string; label: string; pm: number }> = [];
    const seen = new Set<string>();
    for (const it of itemsOf(actor)) {
        if (it.type !== "poder") continue;
        const n = normalizeName(it.name ?? "");
        if (!Object.prototype.hasOwnProperty.call(MISS_DEBUFF_REACTIONS, n) || seen.has(n)) continue;
        const reg = MISS_DEBUFF_REACTIONS[n] as MissDebuffReaction;
        if (pm < reg.pm) continue;
        seen.add(n);
        out.push({ key: n, label: reg.label, pm: reg.pm });
    }
    return out;
}

/**
 * Aplica Bloqueio Desconcertante: debita PM do portador, consome a reação e
 * aplica a condição (Desprevenido) no ATACANTE. Posta o card.
 */
export async function applyMissDebuff(opts: {
    holderActor: AnyActor | null | undefined;
    attackerActor: AnyActor | null | undefined;
    key: string;
    attackerName: string;
    targetName: string;
}): Promise<void> {
    const reg = Object.prototype.hasOwnProperty.call(MISS_DEBUFF_REACTIONS, opts.key) ? MISS_DEBUFF_REACTIONS[opts.key] : undefined;
    if (!reg || !opts.holderActor) return;
    await consumeReaction(opts.holderActor, reg.pm);
    try { await opts.attackerActor?.toggleStatusEffect?.(reg.status, { active: true }); }
    catch (err) { warn("reactions: falha ao aplicar status do debuff:", err); }
    const content = `
<div class="t20-reaction-block t20-reaction-counter">
  <div class="t20-reac-title"><i class="fa-solid fa-bullseye"></i> ${escHtml(reg.label)}</div>
  <div class="t20-reac-line"><b>${escHtml(opts.targetName)}</b> deixa <b>${escHtml(opts.attackerName)}</b> Desprevenido até o fim do próximo turno.</div>
  <div class="t20-reac-cost">−${reg.pm} PM</div>
</div>`;
    await postCard(content, { reactionMissDebuff: true });
}

/* -------------------------------------------------------------------------- */
/*  Amigo Protetor — divide o dano com um aliado próximo                      */
/* -------------------------------------------------------------------------- */

const AMIGO_PROTETOR_NAME = "amigo protetor";
const AMIGO_PROTETOR_PM = 2;

/** Amigo Protetor disponível: conhece o poder, ≥2 PM, reação disponível. */
export function getAmigoProtetorOption(opts: { actor: AnyActor | null | undefined; currentRoundKey?: string | null }): { pm: number } | null {
    const { actor } = opts;
    if (!actor) return null;
    const names = itemsOf(actor).filter((i) => i.type === "poder").map((i) => i.name ?? "");
    if (!names.some((nm) => normalizeName(nm).includes(AMIGO_PROTETOR_NAME))) return null;
    if (pmOf(actor) < AMIGO_PROTETOR_PM) return null;
    const currentRoundKey = opts.currentRoundKey ?? roundKey();
    if (!reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey)) return null;
    return { pm: AMIGO_PROTETOR_PM };
}

/** Divide o dano: metade ao portador, metade ao aliado (chamado por quem rola). */
export function splitAmigoProtetor(damage: number): { toHolder: number; toAlly: number } {
    const toHolder = Math.floor(damage / 2);
    return { toHolder, toAlly: Math.max(0, damage - toHolder) };
}

/**
 * Consome PM/reação do portador e posta o card do Amigo Protetor. A aplicação do
 * dano (metade no portador, metade no aliado) é feita pelo chamador (auto-damage).
 */
export async function resolveAmigoProtetor(opts: {
    holderActor: AnyActor | null | undefined;
    allyName: string;
    targetName: string;
    attackerName: string;
    toHolder: number;
    toAlly: number;
}): Promise<void> {
    if (!opts.holderActor) return;
    await consumeReaction(opts.holderActor, AMIGO_PROTETOR_PM);
    const content = `
<div class="t20-reaction-block">
  <div class="t20-reac-title"><i class="fa-solid fa-people-arrows"></i> Amigo Protetor</div>
  <div class="t20-reac-line"><b>${escHtml(opts.allyName)}</b> salta em defesa de <b>${escHtml(opts.targetName)}</b> contra ${escHtml(opts.attackerName)}.</div>
  <div class="t20-reac-stat">${escHtml(opts.targetName)}: <b>${opts.toHolder}</b> · ${escHtml(opts.allyName)}: <b>${opts.toAlly}</b>.</div>
  <div class="t20-reac-cost">−${AMIGO_PROTETOR_PM} PM</div>
</div>`;
    await postCard(content, { reactionAmigoProtetor: true });
}

/* -------------------------------------------------------------------------- */
/*  Presença Aristocrática (Parte 2b) — atacante faz Vontade ou perde a ação  */
/* -------------------------------------------------------------------------- */

const PRESENCA_NAME = "presenca aristocratica";
const PRESENCA_PM = 2;
const PRESENCA_USED_FLAG = "presencaUsedScene";

/** O ator conhece Presença Aristocrática? (lista de nomes de itens) */
export function hasPresenca(itemNames: string[]): boolean {
    return itemNames.some((n) => normalizeName(n).includes(PRESENCA_NAME));
}

/** CD da habilidade do portador: 10 + ½ nível + Carisma. */
export function presencaCD(holderLevel: number, carMod: number): number {
    return 10 + Math.floor(holderLevel / 2) + carMod;
}

/** A Presença ANULA quando o atacante FALHA na Vontade (total < CD). */
export function presencaNegates(attackerVont: number, cd: number): boolean {
    return attackerVont < cd;
}

/** Já usou Presença contra esta criatura nesta cena? */
export function presencaAlreadyUsedThisScene(usedMap: unknown, attackerKey: string, sceneId: string): boolean {
    if (!usedMap || typeof usedMap !== "object") return false;
    return (usedMap as Record<string, unknown>)[attackerKey] === sceneId;
}

/**
 * Presença disponível para o portador AGORA: conhece o poder, tem ≥2 PM, reação
 * disponível na rodada e ainda não usou contra esta criatura nesta cena.
 * Retorna `{ pm, cd }` ou null.
 */
export function getPresencaOption(opts: {
    actor: AnyActor | null | undefined;
    attackerKey: string;
    sceneId: string;
    holderLevel: number;
    carMod: number;
    currentRoundKey?: string | null;
}): { pm: number; cd: number } | null {
    const { actor } = opts;
    if (!actor) return null;
    const names = itemsOf(actor).filter((i) => i.type === "poder").map((i) => i.name ?? "");
    if (!hasPresenca(names)) return null;
    if (pmOf(actor) < PRESENCA_PM) return null;
    const currentRoundKey = opts.currentRoundKey ?? roundKey();
    if (!reactionAvailable(actor.getFlag?.(MODULE_ID, REACTION_USED_FLAG), currentRoundKey)) return null;
    const usedMap = actor.getFlag?.(MODULE_ID, PRESENCA_USED_FLAG);
    if (presencaAlreadyUsedThisScene(usedMap, opts.attackerKey, opts.sceneId)) return null;
    return { pm: PRESENCA_PM, cd: presencaCD(opts.holderLevel, opts.carMod) };
}

/**
 * Resolve a Presença Aristocrática: rola a Vontade do ATACANTE contra a CD do
 * portador. Debita 2 PM do portador, consome a reação da rodada, marca o uso
 * contra esta criatura nesta cena e posta o card. Retorna se ANULOU (atacante
 * falhou). NÃO modifica o atacante — o "perde a ação" é informativo (o mestre
 * aplica na iniciativa). O chamador aplica/ignora o dano conforme `negated`.
 */
export async function resolvePresenca(opts: {
    holderActor: AnyActor | null | undefined;
    attackerActor: AnyActor | null | undefined;
    attackerKey: string;
    sceneId: string;
    cd: number;
    attackerName: string;
    targetName: string;
    contextLabel: string;   // "o ataque" | "a magia" etc.
}): Promise<{ negated: boolean }> {
    const holder = opts.holderActor;
    if (!holder) return { negated: false };

    const vontMod = opts.attackerActor ? pericValue(opts.attackerActor, "vont") : 0;
    const { total, html } = await rollFormula(`1d20 + ${vontMod}`);
    const negated = presencaNegates(total, opts.cd);

    // Débito de PM + consumo da reação da rodada + marca uso por cena/criatura.
    try {
        const pm = pmOf(holder);
        await holder.update?.({ "system.attributes.pm.value": Math.max(0, pm - PRESENCA_PM) });
        const curKey = roundKey();
        if (curKey) await holder.setFlag?.(MODULE_ID, REACTION_USED_FLAG, curKey);
        const usedMap = { ...((holder.getFlag?.(MODULE_ID, PRESENCA_USED_FLAG) as Record<string, string> | undefined) ?? {}) };
        usedMap[opts.attackerKey] = opts.sceneId;
        await holder.setFlag?.(MODULE_ID, PRESENCA_USED_FLAG, usedMap);
    } catch (err) { warn("reactions: falha Presença (PM/uso):", err); }

    const content = `
<div class="t20-reaction-block ${negated ? "" : "t20-reaction-fail"}">
  <div class="t20-reac-title"><i class="fa-solid fa-crown"></i> Presença Aristocrática — ${negated ? "Anulado" : "Resistido"}</div>
  <div class="t20-reac-line"><b>${escHtml(opts.attackerName)}</b> tenta machucar <b>${escHtml(opts.targetName)}</b> e faz Vontade (CD ${opts.cd}).</div>
  <div class="t20-reac-stat">Vontade ${total} vs CD ${opts.cd} — <b>${negated ? "falhou" : "passou"}</b>.${negated ? ` Não consegue machucar ${escHtml(opts.targetName)} e <b>perde a ação</b>.` : ""}</div>
  <div class="t20-reac-cost">−${PRESENCA_PM} PM</div>
</div>${html ?? ""}`;
    await postCard(content, { reactionPresenca: true, negated });
    return { negated };
}

/* -------------------------------------------------------------------------- */

function injectStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
.t20-reaction-block { border: 1px solid var(--t20-btn-border, #8b6914); border-left: 4px solid var(--t20-accent, #c8a96e);
  border-radius: 5px; padding: 8px 12px; background: linear-gradient(to right, rgba(200,169,110,0.10), rgba(0,0,0,0.15));
  color: var(--t20-text-primary, #f0ebe0); font-family: "Palatino Linotype", serif; }
.t20-reaction-block .t20-reac-title { color: var(--t20-accent, #c8a96e); font-weight: 700; letter-spacing: 0.06em;
  text-transform: uppercase; font-size: 0.9rem; margin-bottom: 4px; }
.t20-reaction-block .t20-reac-title i { margin-right: 6px; }
.t20-reaction-block .t20-reac-line { font-size: 0.9rem; }
.t20-reaction-block .t20-reac-stat { font-size: 0.95rem; margin-top: 4px; }
.t20-reaction-block .t20-reac-arrow { color: var(--t20-accent, #c8a96e); }
.t20-reaction-block .t20-reac-cost { color: #8fc8ff; font-size: 0.82rem; margin-top: 3px; }
.t20-reaction-block .t20-reac-note { color: var(--t20-text-muted, #9a8e7a); font-size: 0.8rem; margin-top: 2px; }
.t20-reaction-counter { border-left-color: #ff8a4a; }
.t20-reaction-counter .t20-reac-title { color: #ff8a4a; }
.t20-reaction-fail { border-left-color: #cc4444; }
.t20-reaction-fail .t20-reac-title { color: #e06666; }
`;
    document.head.appendChild(style);
}

export function setupReactions(): void {
    Hooks.once("ready", () => {
        injectStyles();
        log(`Reações (defesa) ativas — ${Object.keys(DEFENSE_REACTIONS).length} magias no registro.`);
    });
}
