import type { AutoDamageRequest, AttackRerollRequest, AttackMissNotify, MissCounterRequest } from "./types";
import { MODULE_ID } from "@/constants";
import { fragileBonesDamage } from "@/alchemy/rules";
import { distanceTo } from "@/alchemy/placement";
import { getTokenCenterPx } from "@/_shared";
import { faroDefenseBonus } from "@/magimarcialista/powers";
import { consumeAssassinar, ROLL_ASSASSINAR, type AssassinarPayload } from "@/ataque-furtivo";
import { getSocket, onSocketReady } from "@/socket";
import {
    getAuraInvencibilidadeContextForActor,
    markAuraInvencibilidadeUsed,
} from "@/area-spells/aura-sagrada";
import {
    getBlockingDefenseReactions, applyDefenseReaction,
    getPostDamageReactions, computePostDamageReduction, finalizePostDamageReaction,
    getCounterReactions, resolveCounterAttack, getMissCounterReactions,
    getContestReactions, applyContestReaction,
    getRerollReactions, consumeReaction,
    getPresencaOption, resolvePresenca,
    getMissDebuffReactions, applyMissDebuff,
    getAmigoProtetorOption, resolveAmigoProtetor, splitAmigoProtetor,
} from "@/reactions";
import { dispatchSpellResistanceToTarget, getMsgAuthorId } from "@/spell-resistance/index";
import { claimNpcUse, getNpcTraits, npcHitPreparation, npcShield, qualifiesNpcSneak, useNpcShield } from "@/npc-combat";
import { isInitiate } from "@/npc-necromancy";
import { getAcoRubiContextForActor } from "@/inspiracao/index";
import { getGolpePayloadForMessage, handleGolpePostDamage } from "@/golpe-pessoal/index";
import { acoRubiNegatesCrit } from "@/inspiracao/format";
import { isGritoOnUseActive, getSamuraiLevel, getBonusDie, getBonusDieMax, computeEffectiveCriticoX, computeEffectiveCriticoM, getKeptD20Natural } from "@/grito-kiai/index";
import { extractDamageType, computeTargetRd } from "./rd";
import AUTO_DAMAGE_STYLES from "./auto-damage.css?inline";

// ── socketlib handler names ──────────────────────────────────────────────────

const SOCKET_DAMAGE_REQUEST  = "auto-damage/request";
const SOCKET_REROLL_REQUEST  = "auto-damage/reroll-request";
const SOCKET_MISS_NOTIFY     = "auto-damage/miss-notify";
const SOCKET_MISS_COUNTER    = "auto-damage/miss-counter";

// ── CSS ───────────────────────────────────────────────────────────────────────

const AUTO_DAMAGE_STYLES_ID = "t20-auto-damage-styles";

function ensureStyles(): void {
    if (!document.getElementById(AUTO_DAMAGE_STYLES_ID)) {
        const el = document.createElement("style");
        el.id = AUTO_DAMAGE_STYLES_ID;
        el.textContent = AUTO_DAMAGE_STYLES;
        document.head.appendChild(el);
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function esc(s: string): string {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function findPlayerOwner(actor: FoundryActor): FoundryUser | undefined {
    const owners = Object.entries(actor.ownership ?? {})
        .filter(([, level]) => (level as number) >= 3)
        .map(([userId]) => userId);
    return (game.users?.contents ?? []).find(
        (u) => !u.isGM && u.active && owners.includes(u.id),
    );
}

function findActiveGM(): FoundryUser | undefined {
    return (game.users?.contents ?? []).find((u) => u.isGM && u.active);
}

function getTargetUserId(actor: FoundryActor): string | null {
    const player = findPlayerOwner(actor);
    if (player) return player.id;
    const gm = findActiveGM();
    return gm?.id ?? null;
}

function getDef(actor: FoundryActor): number {
    return actor.system?.attributes?.defesa?.value ?? 10;
}

function readPmInput(root: HTMLElement): number {
    return parseInt(root.querySelector<HTMLInputElement>('[name="pmCost"]')?.value ?? "", 10) || 0;
}

function readRdInput(root: HTMLElement): number {
    return Math.max(0, parseInt(root.querySelector<HTMLInputElement>('[name="rd"]')?.value ?? "", 10) || 0);
}

/** Aplica RD ao dano, garantindo mínimo 0 (nunca negativo). */
function applyRd(amount: number, rd: number): number {
    return Math.max(0, amount - rd);
}

// ── Token actor resolution ────────────────────────────────────────────────────
//
// game.actors.get(id) returns the PROTOTYPE (pv = 0 base value).
// For unlinked NPC tokens the real per-token HP lives in the canvas Token.
// canvas.tokens.get(tokenId).actor is the live synthetic actor whose
// update() proxies through the TokenDocument — the correct target.

function resolveActor(targetTokenId: string, targetActorId: string): FoundryActor | null {
    type CanvasTokenLayer = { get(id: string): { actor: FoundryActor | null } | undefined };
    const layer = (canvas as unknown as { tokens?: CanvasTokenLayer }).tokens;
    const canvasActor = layer?.get(targetTokenId)?.actor ?? null;
    return canvasActor ?? game.actors?.get(targetActorId) ?? null;
}

/** Pequeno seletor de aliado (Amigo Protetor). Resolve no token escolhido ou null. */
async function pickAllyDialog<T extends { id?: string; name?: string }>(allies: T[]): Promise<T | null> {
    return new Promise<T | null>((resolve) => {
        const btns = allies.map((t, i) =>
            `<button type="button" class="aad-skill-btn aad-skill-block" data-idx="${i}">
                <span class="aad-skill-name"><i class="fas fa-user-shield"></i> ${esc(t.name ?? "Aliado")}</span></button>`).join("");
        let picked: T | null = null;
        void foundry.applications.api.DialogV2.wait({
            classes: ["t20-dialog", "aad-dialog"],
            window:  { title: "Amigo Protetor — escolher aliado" },
            position: { width: 320 },
            content: `<div class="aad-body"><div class="aad-skills"><div class="aad-skills-title"><i class="fas fa-people-arrows"></i> Quem salta em sua defesa?</div>${btns}</div></div>`,
            buttons: [{ type: "submit", action: "cancel", label: "Cancelar", icon: "fas fa-ban", default: true }],
            render: (_e, dialog) => {
                dialog.element.querySelectorAll<HTMLButtonElement>(".aad-skill-btn").forEach((b) => {
                    b.addEventListener("click", () => {
                        const idx = parseInt(b.dataset["idx"] ?? "-1", 10);
                        picked = allies[idx] ?? null;
                        try { (dialog as unknown as { close: () => void }).close(); } catch { /* ignore */ }
                    });
                });
            },
            rejectClose: false,
        }).finally(() => resolve(picked));
    });
}

// ── Damage & PM application ───────────────────────────────────────────────────

const damageQueue = new Map<string, Promise<void>>();

function applyDamage(
    ...args: Parameters<typeof applyDamageNow>
): Promise<void> {
    const key = resolveActor(args[0], args[1])?.uuid ?? (args[0] || args[1]);
    const next = (damageQueue.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => applyDamageNow(...args));
    damageQueue.set(key, next);
    const clear = () => { if (damageQueue.get(key) === next) damageQueue.delete(key); };
    void next.then(clear, clear);
    return next;
}

async function applyDamageNow(
    targetTokenId: string,
    targetActorId: string,
    amount: number,
    pmCost: number,
    origin?: { kind: string; source?: string; type?: string; assassinar?: AssassinarPayload },
): Promise<void> {
    const actor = resolveActor(targetTokenId, targetActorId);
    if (!actor) return;

    const pv         = actor.system?.attributes?.pv;
    const currentTemp = pv?.temp  ?? 0;
    const currentHp   = pv?.value ?? 0;

    let remaining = Math.max(0, amount);
    let newTemp   = currentTemp;

    if (newTemp > 0) {
        const used = Math.min(newTemp, remaining);
        remaining -= used;
        newTemp   -= used;
    }

    const newHp = Math.max(0, currentHp - remaining);

    const update: Record<string, unknown> = {
        "system.attributes.pv.temp":  newTemp,
        "system.attributes.pv.value": newHp,
    };

    if (pmCost > 0) {
        const currentPm = actor.system?.attributes?.pm?.value ?? 0;
        update["system.attributes.pm.value"] = Math.max(0, currentPm - pmCost);
    }

    // Origin hint consumed by the sheet-log audit feature (sheet-log/index.ts)
    // to attribute the PV/PM change to its cause (dano de X, custo de PM, …).
    const opts = origin ? { [MODULE_ID]: { origin } } : undefined;
    await actor.update(update, opts);
    if (newHp + newTemp < currentHp + currentTemp) await consumeAssassinar(origin?.assassinar, actor.uuid);
}

// ── Reroll handling (runs on attacker's client) ───────────────────────────────

async function buildRerollContent(rollLabel: string, attackRoll: Roll, damageRoll?: Roll): Promise<string> {
    const attackHtml = await attackRoll.render({ flavor: "Ataque" });
    const damageHtml = damageRoll ? await damageRoll.render({ flavor: "Dano" }) : "";
    return `<div class="t20-reroll-header">↺ Rerolagem — ${esc(rollLabel)}</div>${attackHtml}${damageHtml}`;
}

/**
 * Detecta se um Roll já avaliado foi rolado com maximize (todos os dados na face
 * máxima). Usado para descobrir post-hoc se Kiai Divino (ou outro AE com value:"max")
 * foi aplicado na rolagem original — essa flag é necessária pra reroll respeitar
 * a mesma semântica.
 *
 * Heurística: cada Die term tem .results[].result === .faces para TODOS os
 * resultados ativos, E há ≥2 dados no total (evita falso positivo de 1d20=20
 * natural). Maximize por aprimoramento sempre envolve múltiplos dados de dano.
 */
export function isRollMaximized(roll: Roll): boolean {
    let totalDice = 0;
    for (const term of roll.terms) {
        const t = term as unknown as { faces?: number; results?: Array<{ result: number; active: boolean }> };
        if (!t.faces || !t.results) continue;
        for (const r of t.results) {
            if (r.active === false) continue;
            totalDice++;
            if (r.result !== t.faces) return false;
        }
    }
    return totalDice >= 2;
}

/**
 * Decomposes a critted damage formula into two parts:
 *
 *  base      — weapon dice (each ÷ criticoX) + flat modifiers.
 *              To re-crit: apply critifyFormula(base, criticoX).
 *
 *  critOnly  — crit-only bonus dice whose count is NOT divisible by criticoX.
 *              T20 adds these AFTER its crit multiplication (e.g. Cruel's
 *              1d6[danoCritico], reverberante post-crit dice). They must be
 *              re-added as-is when the reroll also crits, and omitted otherwise.
 *
 * Example: "12d6 + 5 + 1 + 1d6 + 2" with criticoX=3
 *   → base "4d6 + 5 + 1 + 2", critOnly "1d6"
 */
export function deriveBaseDamageFormula(dmgRoll: Roll, criticoX: number): { base: string; critOnly: string } {
    const allExpr = dmgRoll.terms.map(t => (t as { expression?: string }).expression ?? "").join(" ").trim();
    if (criticoX <= 1) return { base: allExpr, critOnly: "" };

    type Term = { expression?: string; faces?: number; number?: number };
    const terms = dmgRoll.terms as unknown as Term[];

    // Indices of non-divisible dice (crit-only) AND their preceding operator
    const skipForBase = new Set<number>();
    const critOnlyDiceIndices = new Set<number>();
    terms.forEach((t, i) => {
        if (typeof t.faces === "number" && typeof t.number === "number") {
            if (t.number % criticoX !== 0) {
                critOnlyDiceIndices.add(i);
                skipForBase.add(i);
                if (i > 0) skipForBase.add(i - 1); // operator before this die
            }
        }
    });

    const baseParts: string[] = [];
    const critOnlyParts: string[] = [];

    terms.forEach((t, i) => {
        if (typeof t.faces === "number" && typeof t.number === "number") {
            if (critOnlyDiceIndices.has(i)) {
                // Collect just the dice expression (operator stripped — joined with " + " below)
                critOnlyParts.push(t.expression ?? `${t.number}d${t.faces}`);
            } else if (!skipForBase.has(i)) {
                baseParts.push(`${t.number / criticoX}d${t.faces}`);
            }
        } else if (!skipForBase.has(i)) {
            const expr = (t.expression ?? "").trim();
            if (expr) baseParts.push(expr);
        }
    });

    return {
        base:     baseParts.join(" ").trim(),
        critOnly: critOnlyParts.join(" + ").trim(),
    };
}

/**
 * Re-applies a critical multiplier to a base damage formula string.
 * "4d6 + 5" with criticoX=3 → "12d6 + 5"
 */
export function critifyFormula(baseFormula: string, criticoX: number): string {
    if (criticoX <= 1) return baseFormula;
    return baseFormula.replace(/(\d+)d(\d+)/g, (_, n, f) => `${parseInt(n, 10) * criticoX}d${f}`);
}

async function handleReroll(req: AttackRerollRequest): Promise<void> {
    const speaker = { alias: req.attackerName };
    const gritoActive   = req.gritoActive ?? false;
    const samuraiLvl    = req.samuraiLevel ?? 1;
    const critX         = req.effectiveCriticoX ?? 2;
    const critM         = req.npcNoCritical ? 21 : req.effectiveCriticoM ?? 20;

    // Primary attack roll. If the formula already carries native advantage (2d20kh),
    // the single roll IS the advantage roll — read the kept d20, no separate 2nd die.
    const attackRoll = new Roll(req.attackFormula);
    await attackRoll.evaluate({ async: true });

    const isNativeAdvantage = /kh/i.test(req.attackFormula);
    let grito2Roll: Roll | null = null;
    let effectiveNatural = getKeptD20Natural(attackRoll);
    let newAttackTotal = attackRoll.total ?? 0;

    if (gritoActive && !isNativeAdvantage) {
        // Legacy fallback: roll a separate second d20 and take the better
        grito2Roll = new Roll(req.attackFormula);
        await grito2Roll.evaluate({ async: true });
        const t2 = grito2Roll.total ?? 0;
        if (t2 > newAttackTotal) {
            newAttackTotal   = t2;
            effectiveNatural = getKeptD20Natural(grito2Roll);
        }
    }

    // Reparar Injustiça: mantém o PIOR entre a rolagem original e a nova.
    if (req.keepWorst && typeof req.originalAttackTotal === "number" && req.originalAttackTotal < newAttackTotal) {
        newAttackTotal = req.originalAttackTotal;
    }

    // Missed on reroll — post attack rolls to chat, notify both sides
    if (newAttackTotal < req.targetDef) {
        const rollsForMiss: object[] = [attackRoll.toJSON()];
        if (grito2Roll) rollsForMiss.push(grito2Roll.toJSON());
        const atkHtml  = await attackRoll.render({ flavor: "Ataque" });
        const g2Html   = grito2Roll
            ? await grito2Roll.render({ flavor: "Grito de Kiai — Segundo Dado" })
            : "";
        await ChatMessage.create({
            content: await buildRerollContent(req.rollLabel, attackRoll) + g2Html,
            rolls:   rollsForMiss,
            type:    5,
            speaker,
            flavor:  "Rerolagem - Ataque",
            flags:   { [MODULE_ID]: { critThreshold: critM } },
        });
        void atkHtml; // suppress unused warning — buildRerollContent renders it

        const missPayload: AttackMissNotify = {
            type:         "attack-miss-notify",
            targetUserId: req.targetUserId,
            attackerName: req.attackerName,
            attackTotal:  newAttackTotal,
            targetDef:    req.targetDef,
        };

        if (req.targetUserId === game.user?.id) {
            ui.notifications.info(
                `Ataque de ${req.attackerName} errou no reroll! (${newAttackTotal} vs DEF ${req.targetDef})`,
            );
        } else {
            void getSocket()?.executeAsUser(
                SOCKET_MISS_NOTIFY,
                req.targetUserId,
                missPayload,
            );
        }
        return;
    }

    // Still hits — rebuild damage formula correctly.
    // baseDamageFormula is the non-critted weapon formula (set when original attack was a crit).
    // If not present, damageFormula already is the base (original was not a crit).
    // Then re-apply crit only if the NEW roll actually crits.
    const isCritReroll   = effectiveNatural >= critM;
    const critMultReroll = isCritReroll ? critX : 1;

    const baseDmgFormula   = req.baseDamageFormula ?? req.damageFormula;
    // Re-apply crit to weapon dice; then re-append crit-only bonus dice (Cruel, reverberante, etc.)
    // that T20 injects AFTER its own crit multiplier — they appear only when a crit actually lands.
    const crittedWeapon    = isCritReroll ? critifyFormula(baseDmgFormula, critX) : baseDmgFormula;
    const critOnly         = req.critOnlyDmgFormula ?? "";
    const weaponDmgFormula = (isCritReroll && critOnly) ? `${crittedWeapon} + ${critOnly}` : crittedWeapon;

    let rerollDmgFormula = weaponDmgFormula;
    if (gritoActive) {
        const bonusDieStr  = getBonusDie(samuraiLvl);
        const bonusFaces   = getBonusDieMax(bonusDieStr);
        const bonusExpr    = critMultReroll > 1 ? `${critMultReroll}d${bonusFaces}` : bonusDieStr;
        rerollDmgFormula   = `${rerollDmgFormula} + ${bonusExpr}`;
    }

    const damageRoll = new Roll(rerollDmgFormula);
    if (req.assassinar) damageRoll.options[ROLL_ASSASSINAR] = req.assassinar;
    await damageRoll.evaluate({ maximize: req.damageMaximized });

    const rerollRolls: object[] = [attackRoll.toJSON()];
    if (grito2Roll) rerollRolls.push(grito2Roll.toJSON());
    rerollRolls.push(damageRoll.toJSON());

    const g2HtmlHit = grito2Roll
        ? await grito2Roll.render({ flavor: "Grito de Kiai — Segundo Dado" })
        : "";
    await ChatMessage.create({
        content: await buildRerollContent(req.rollLabel, attackRoll, damageRoll) + g2HtmlHit,
        rolls:   rerollRolls,
        type:    5,
        speaker,
        flavor:  "Rerolagem - Ataque",
        flags:   { [MODULE_ID]: { critThreshold: critM } },
    });

    const newPayload: AutoDamageRequest = {
        type:           "auto-damage-request",
        requestId:      randomID(),
        targetUserId:   req.targetUserId,
        attackerUserId: game.user?.id ?? "",
        targetActorId:  req.targetActorId,
        targetTokenId:  req.targetTokenId,
        attackerName:   req.attackerName,
        rollLabel:      req.rollLabel,
        attackTotal:    newAttackTotal,
        targetDef:      req.targetDef,
        damageTotal:    ((damageRoll.total ?? 0) + (req.npcExtraDamage ?? 0)) * (req.npcDamageMultiplier ?? 1)
            + fragileBonesDamage(canvas?.tokens?.get(req.targetTokenId)?.actor ?? game.actors?.get(req.targetActorId), [damageRoll], req.damageType),
        npcDamageMultiplier: req.npcDamageMultiplier,
        npcExtraDamage: req.npcExtraDamage,
        npcNoCritical: req.npcNoCritical,
        npcIgnoreRd: req.npcIgnoreRd,
        damageType:     req.damageType,
        assassinar:     req.assassinar,
        attackFormula:  req.attackFormula,
        damageFormula:      rerollDmgFormula,
        damageMaximized:    req.damageMaximized,
        baseDamageFormula:  baseDmgFormula,
        critOnlyDmgFormula: critOnly || undefined,
        gritoActive,
        samuraiLevel:       samuraiLvl,
        effectiveCriticoX:  critX,
        effectiveCriticoM:  critM,
    };

    if (req.targetUserId === game.user?.id) {
        openDamagePrompt(newPayload);
    } else {
        void getSocket()?.executeAsUser(
            SOCKET_DAMAGE_REQUEST,
            req.targetUserId,
            newPayload,
        );
    }
}

// ── Damage prompt dialog ──────────────────────────────────────────────────────

async function postAcoRubiCard(
    negated: boolean, d4: number, critDmg: number, finalDmg: number,
    targetName: string, casters: string,
): Promise<void> {
    const border = negated ? "#c8a96e" : "#9a8e7a";
    const title = `💎 Aço-Rubi — ${esc(targetName)}`;
    const body = negated
        ? `Rolou <b>1</b> no 1d4 — dano extra do crítico <b>ignorado</b> (${critDmg} → <b>${finalDmg}</b>). <i>${esc(casters)}</i>`
        : `Rolou <b>${d4}</b> no 1d4 — não evitou; o crítico causa dano normal (${critDmg}).`;
    const content =
        `<div class="t20-inspiracao-card"${negated ? "" : ' style="border-color:' + border + '"'}>` +
        `<div class="insp-card-title">${title}</div>` +
        `<div class="insp-card-sub">${body}</div>` +
        `</div>`;
    try {
        await ChatMessage.create({ speaker: { alias: targetName }, content, flags: { [MODULE_ID]: { acoRubiCard: true } } } as Record<string, unknown>);
    } catch { /* ignore */ }
}

function openDamagePrompt(req: AutoDamageRequest): void {
    ensureStyles();

    const targetActor = resolveActor(req.targetTokenId, req.targetActorId);
    const targetName  = targetActor?.name ?? "Alvo";
    const halfDmg     = Math.floor(req.damageTotal / 2);

    // Golpe Pessoal — pós-dano (Sifão/Atordoante/Impactante/Sequencial/Truque)
    const golpePost = (applied: number): void => {
        if (!req.golpe) return;
        void handleGolpePostDamage({
            golpe: req.golpe,
            targetActor: targetActor as never,
            targetTokenId: req.targetTokenId,
            targetName,
            appliedDamage: applied,
            rolledDamage: req.damageTotal,
        });
    };

    // ── RD automática por tipo de dano ──────────────────────────────────────────
    const tsys   = targetActor?.system as {
        tracos?: { resistencias?: Record<string, { value?: number | string; base?: number | string; imunidade?: boolean } | undefined> };
        detalhes?: { resistencias?: string };
    } | undefined;
    const { rd: rawAutoRd, immune } = computeTargetRd(
        tsys?.tracos?.resistencias, tsys?.detalhes?.resistencias, req.damageType ?? null,
    );
    // Golpe Pessoal — Penetrante: ignora 10 pontos de RD (imunidade prevalece).
    const golpeRdCut = req.golpe?.penetrante ? Math.min(10, rawAutoRd) : 0;
    const autoRd = req.npcIgnoreRd ? 0 : Math.max(0, rawAutoRd - golpeRdCut);
    const typeLabel = req.damageType
        ? ((CONFIG as unknown as { T20?: { damageTypes?: Record<string, string> } }).T20?.damageTypes?.[req.damageType] ?? req.damageType)
        : "";
    const rdDefault = immune ? req.damageTotal : autoRd;
    const golpeRdNote = req.npcIgnoreRd
        ? `<div class="aad-rd-note">Ácido Corrosivo ignora RD. Resolva o dano residual no próximo turno se o alvo não se limpar.</div>`
        : golpeRdCut > 0
        ? `<div class="aad-rd-note">Golpe Pessoal — Penetrante: ignora ${golpeRdCut} de RD.</div>` : "";
    const rdNote = immune
        ? `<div class="aad-rd-note aad-rd-immune">Imune${typeLabel ? ` a ${esc(typeLabel)}` : ""} — dano anulado.</div>`
        : autoRd > 0 || golpeRdCut > 0
            ? `<div class="aad-rd-note">RD automática: −${autoRd}${typeLabel ? ` (${esc(typeLabel)})` : ""}.</div>${golpeRdNote}`
            : "";

    // Aura de Invencibilidade — quando o alvo está dentro de uma aura cujo
    // caster tem o aprimoramento E ainda não usou nesta cena, oferecemos um
    // botão extra que ignora 100% do dano (e do RD) e marca o uso.
    const invencContext = getAuraInvencibilidadeContextForActor(req.targetActorId, req.targetTokenId);
    const hasInvenc     = invencContext.length > 0;
    const invencCasters = invencContext.map(c => c.casterName).join(" + ");

    // Aço-Rubi (Inspiração do Bardo) — só em CRÍTICO (req.baseDamageFormula só é
    // setado quando o ataque original foi crítico). No 1d4, um 1 ignora o dano
    // EXTRA do crítico (o alvo sofre só o dano base, não-multiplicado).
    const acoRubiCtx     = getAcoRubiContextForActor(req.targetActorId, req.targetTokenId);
    const wasCrit        = !!req.baseDamageFormula;
    const hasAcoRubi     = wasCrit && acoRubiCtx.length > 0;
    const acoRubiCasters = acoRubiCtx.map(c => c.casterName).join(" + ");

    // Reações de defesa (bloqueio pré-rolagem) — só quando o bônus transformaria
    // o acerto em erro. E reações pós-dano (redução) que o alvo possa usar.
    const blockReactions = getBlockingDefenseReactions({
        actor:       targetActor as unknown as Parameters<typeof getBlockingDefenseReactions>[0]["actor"],
        attackTotal: req.attackTotal,
        defesa:      req.targetDef,
    });
    const postReactions = getPostDamageReactions({
        actor: targetActor as unknown as Parameters<typeof getPostDamageReactions>[0]["actor"],
    });
    const contestReactions = getContestReactions({
        actor: targetActor as unknown as Parameters<typeof getContestReactions>[0]["actor"],
        attackTotal: req.attackTotal, defesa: req.targetDef,
    });
    const counterReactions = getCounterReactions({
        actor: targetActor as unknown as Parameters<typeof getCounterReactions>[0]["actor"],
    });
    const rerollReactions = getRerollReactions({
        actor: targetActor as unknown as Parameters<typeof getRerollReactions>[0]["actor"],
    });
    // Presença Aristocrática: atacante faz Vontade (CD Car do portador) ou perde
    // a ação. Disponível só fora-de-uso desta criatura nesta cena.
    const attackerActorForPresenca = resolveActor(req.attackerTokenId ?? "", req.attackerActorId ?? "");
    const presencaKey = req.attackerTokenId || req.attackerActorId || "";
    const presencaSceneId = (canvas as unknown as { scene?: { id?: string } }).scene?.id ?? "";
    const presencaOption = getPresencaOption({
        actor: targetActor as unknown as Parameters<typeof getPresencaOption>[0]["actor"],
        attackerKey: presencaKey, sceneId: presencaSceneId,
        holderLevel: Number(((targetActor?.system as { attributes?: { nivel?: { value?: number } } } | undefined)?.attributes?.nivel?.value) ?? 0),
        carMod: Number(((targetActor?.system as { atributos?: { car?: { value?: number } } } | undefined)?.atributos?.car?.value) ?? 0),
    });
    // Amigo Protetor: divide o dano com um aliado próximo (metade/metade).
    const amigoOption = getAmigoProtetorOption({
        actor: targetActor as unknown as Parameters<typeof getAmigoProtetorOption>[0]["actor"],
    });

    // Painel "Reações & Habilidades" — separa as ações de skill/reação dos
    // botões padrão de aplicar dano (que ficam no rodapé).
    const skillBtns: string[] = [];
    for (const r of blockReactions) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-block" data-skill="block:${r.key}">
            <span class="aad-skill-name"><i class="fas fa-shield-halved"></i> ${esc(r.label)}</span>
            <span class="aad-skill-sub">+${r.bonus} Def → bloqueia · ${r.pm} PM</span></button>`);
    }
    for (const r of contestReactions) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-block" data-skill="aparar:${r.key}">
            <span class="aad-skill-name"><i class="fas fa-hand-back-fist"></i> ${esc(r.label)}</span>
            <span class="aad-skill-sub">teste de ataque vs rolagem · ${r.pm} PM</span></button>`);
    }
    for (const r of postReactions) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-reduce" data-skill="reduce:${r.key}">
            <span class="aad-skill-name"><i class="fas fa-hand-fist"></i> ${esc(r.label)}</span>
            <span class="aad-skill-sub">${esc(r.reductionHint)} · ${esc(String(r.pmHint))} PM</span></button>`);
    }
    for (const r of counterReactions) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-counter" data-skill="counter:${r.key}">
            <span class="aad-skill-name"><i class="fas fa-reply"></i> ${esc(r.label)}</span>
            <span class="aad-skill-sub">contra-ataque${r.note ? ` · ${esc(r.note)}` : ""}${r.pm > 0 ? ` · ${r.pm} PM` : ""}</span></button>`);
    }
    for (const r of rerollReactions) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-util" data-skill="rerollreact:${r.key}">
            <span class="aad-skill-name"><i class="fas fa-dice-d20"></i> ${esc(r.label)}</span>
            <span class="aad-skill-sub">força o atacante a rerolar${r.keepWorst ? " (pior dos dois)" : " (aceita o novo)"} · ${r.pm} PM</span></button>`);
    }
    if (hasInvenc) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-invenc" data-skill="invenc">
            <span class="aad-skill-name"><i class="fas fa-shield-heart"></i> Aura de Invencibilidade</span>
            <span class="aad-skill-sub">ignora o dano · ${esc(invencCasters)}</span></button>`);
    }
    if (hasAcoRubi) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-reduce" data-skill="acorubi">
            <span class="aad-skill-name"><i class="fas fa-gem"></i> Aço-Rubi (crítico)</span>
            <span class="aad-skill-sub">1d4 → no 1, ignora o dano extra do crítico · ${esc(acoRubiCasters)}</span></button>`);
    }
    if (presencaOption) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-counter" data-skill="presenca">
            <span class="aad-skill-name"><i class="fas fa-crown"></i> Presença Aristocrática</span>
            <span class="aad-skill-sub">atacante faz Vontade (CD ${presencaOption.cd}) ou perde a ação · ${presencaOption.pm} PM</span></button>`);
    }
    if (amigoOption) {
        skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-reduce" data-skill="amigo">
            <span class="aad-skill-name"><i class="fas fa-people-arrows"></i> Amigo Protetor</span>
            <span class="aad-skill-sub">divide o dano (metade) com um aliado próximo · ${amigoOption.pm} PM</span></button>`);
    }
    skillBtns.push(`<button type="button" class="aad-skill-btn aad-skill-util" data-skill="reroll">
        <span class="aad-skill-name"><i class="fas fa-dice-d20"></i> Forçar Rerolar Ataque</span></button>`);

    const skillsPanelHtml = `
        <div class="aad-divider"></div>
        <div class="aad-skills">
            <div class="aad-skills-title"><i class="fas fa-bolt"></i> Reações & Habilidades</div>
            ${skillBtns.join("")}
        </div>`;

    const content = `
        <div class="aad-body">
            <div class="aad-banner">
                <div class="aad-label-sm">ALVO ATINGIDO</div>
                <div class="aad-target-name">${esc(targetName)}</div>
            </div>
            <div class="aad-divider"></div>
            <div class="aad-row">
                <span class="aad-label-sm">ATACANTE</span>
                <span class="aad-value-lg">${esc(req.attackerName)}</span>
            </div>
            <div class="aad-row">
                <span class="aad-label-sm">ATAQUE</span>
                <span class="aad-attack-val">${req.attackTotal}</span>
                <span class="aad-label-sm">vs DEF</span>
                <span class="aad-def-val">${req.targetDef}</span>
            </div>
            <div class="aad-divider"></div>
            <div class="aad-damage-display">
                <div class="aad-label-sm">DANO${typeLabel ? ` · ${esc(typeLabel)}` : ""}</div>
                <div class="aad-damage-total">${req.damageTotal}</div>
            </div>
            <div class="aad-pm-row">
                <span class="aad-label-sm">RD${typeLabel ? ` (${esc(typeLabel)})` : ""}</span>
                <input type="number" name="rd" value="${rdDefault}" min="0" max="999" class="aad-pm-input" />
            </div>
            ${rdNote}
            <div class="aad-pm-row">
                <span class="aad-label-sm">CUSTO DE MANA (PM)</span>
                <input type="number" name="pmCost" value="0" min="0" max="999" class="aad-pm-input" />
            </div>
            ${skillsPanelHtml}
        </div>
    `;

    const buttons: foundry.applications.api.DialogV2Button[] = [
        {
            type:    "submit",
            action:  "full",
            label:   `Aplicar Integral (${req.damageTotal})`,
            icon:    "fas fa-sword",
            default: true,
            callback: (_event, _button, dialog) => {
                const root     = dialog.element;
                const finalDmg = applyRd(req.damageTotal, readRdInput(root));
                void applyDamage(req.targetTokenId, req.targetActorId, finalDmg, readPmInput(root),
                    { kind: "damage", source: req.attackerName, type: req.damageType ?? undefined, assassinar: req.assassinar });
                golpePost(finalDmg);
            },
        },
        {
            type:   "submit",
            action: "half",
            label:  `Aplicar Metade (${halfDmg})`,
            icon:   "fas fa-shield-halved",
            callback: (_event, _button, dialog) => {
                const root     = dialog.element;
                const finalDmg = applyRd(halfDmg, readRdInput(root));
                void applyDamage(req.targetTokenId, req.targetActorId, finalDmg, readPmInput(root),
                    { kind: "damage", source: req.attackerName, type: req.damageType ?? undefined, assassinar: req.assassinar });
                golpePost(finalDmg);
            },
        },
        {
            type:   "submit",
            action: "none",
            label:  "Não Aplicar",
            icon:   "fas fa-ban",
            callback: (_event, _button, dialog) => {
                const root = dialog.element;
                const pm   = readPmInput(root);
                if (pm > 0) void applyDamage(req.targetTokenId, req.targetActorId, 0, pm,
                    { kind: "pm-cost", source: req.attackerName });
            },
        },
    ];

    const shield = npcShield(targetActor);
    if (targetActor && shield) buttons.push({
        type: "submit", action: "npc-shield", label: `${shield.name} (${shield.cost} PM)`, icon: "fas fa-shield-halved",
        callback: async (_event, _button, dialog) => {
            if (!await useNpcShield(targetActor)) {
                ui.notifications.warn("O escudo já foi usado nesta rodada ou não há PM suficientes.");
                return;
            }
            const finalDmg = applyRd(halfDmg, readRdInput(dialog.element));
            await applyDamage(req.targetTokenId, req.targetActorId, finalDmg, readPmInput(dialog.element),
                { kind: "damage", source: req.attackerName, type: req.damageType ?? undefined, assassinar: req.assassinar });
            golpePost(finalDmg);
        },
    });

    // ── Handlers das ações de skill/reação (botões no corpo do modal) ──────────
    const doInvenc = (root: HTMLElement): void => {
        const pm = readPmInput(root);
        void markAuraInvencibilidadeUsed({
            actorId: req.targetActorId, tokenId: req.targetTokenId,
            casterName: invencCasters, targetName, damageIgnored: req.damageTotal,
        });
        if (pm > 0) void applyDamage(req.targetTokenId, req.targetActorId, 0, pm,
            { kind: "pm-cost", source: req.attackerName });
    };

    // Aço-Rubi: rola 1d4; no 1, o alvo sofre só o dano BASE (não-crítico) —
    // ignora o dano extra do crítico. Fora do 1, não muda nada (o rodapé aplica
    // o dano do crítico normalmente).
    const doAcoRubi = async (root: HTMLElement): Promise<void> => {
        const d4 = new Roll("1d4");
        await d4.evaluate();
        const r = d4.total ?? 0;
        const negates = acoRubiNegatesCrit(r);
        if (negates) {
            const baseRoll = new Roll(req.baseDamageFormula ?? req.damageFormula);
            await baseRoll.evaluate();
            const baseDmg = applyRd(Math.max(0, baseRoll.total ?? 0), readRdInput(root));
            await applyDamage(req.targetTokenId, req.targetActorId, baseDmg, readPmInput(root),
                { kind: "damage", source: req.attackerName, type: req.damageType ?? undefined, assassinar: req.assassinar });
            golpePost(baseDmg);
            // trava o rodapé — o dano já foi aplicado (base, sem o extra do crítico).
            root.querySelectorAll<HTMLButtonElement>('button[data-action="full"], button[data-action="half"], button[data-action="none"]')
                .forEach((b) => { b.disabled = true; });
            await postAcoRubiCard(true, r, req.damageTotal, baseDmg, targetName, acoRubiCasters);
        } else {
            await postAcoRubiCard(false, r, req.damageTotal, req.damageTotal, targetName, acoRubiCasters);
        }
    };

    const doBlock = (key: string): void => {
        void applyDefenseReaction({
            actor: targetActor as unknown as Parameters<typeof applyDefenseReaction>[0]["actor"],
            key, attackTotal: req.attackTotal, defesa: req.targetDef,
            attackerName: req.attackerName, targetName,
        });
    };

    const doReduce = async (key: string, root: HTMLElement): Promise<void> => {
        const dmgAfterRd = applyRd(req.damageTotal, readRdInput(root));
        const r = await computePostDamageReduction(
            key, dmgAfterRd, targetActor as unknown as Parameters<typeof computePostDamageReduction>[2],
        );
        await applyDamage(req.targetTokenId, req.targetActorId, r.final, r.pmSpent,
            { kind: "damage", source: req.attackerName, type: req.damageType ?? undefined, assassinar: req.assassinar });
        golpePost(r.final);
        await finalizePostDamageReaction({
            actor: targetActor as unknown as Parameters<typeof finalizePostDamageReaction>[0]["actor"],
            key, originalDamage: dmgAfterRd, finalDamage: r.final, desc: r.desc,
            pmSpent: r.pmSpent, rollHtml: r.rollHtml, attackerName: req.attackerName, targetName,
        });
    };

    const buildRerollReq = (extra?: { keepWorst?: boolean; originalAttackTotal?: number }): AttackRerollRequest => ({
        type: "attack-reroll-request",
        requestId: req.requestId, attackerUserId: req.attackerUserId, targetUserId: req.targetUserId,
        targetActorId: req.targetActorId, targetTokenId: req.targetTokenId,
        attackFormula: req.attackFormula, damageFormula: req.damageFormula,
        attackerName: req.attackerName, rollLabel: req.rollLabel, targetDef: req.targetDef,
        damageType: req.damageType, damageMaximized: req.damageMaximized, assassinar: req.assassinar,
        baseDamageFormula: req.baseDamageFormula, critOnlyDmgFormula: req.critOnlyDmgFormula,
        gritoActive: req.gritoActive, samuraiLevel: req.samuraiLevel,
        effectiveCriticoX: req.effectiveCriticoX, effectiveCriticoM: req.effectiveCriticoM,
        npcDamageMultiplier: req.npcDamageMultiplier, npcExtraDamage: req.npcExtraDamage, npcNoCritical: req.npcNoCritical,
        npcIgnoreRd: req.npcIgnoreRd,
        keepWorst: extra?.keepWorst, originalAttackTotal: extra?.originalAttackTotal,
    });
    const dispatchReroll = (rr: AttackRerollRequest): void => {
        if (req.attackerUserId === game.user?.id) void handleReroll(rr);
        else void getSocket()?.executeAsUser(SOCKET_REROLL_REQUEST, req.attackerUserId, rr);
    };
    const doReroll = (): void => dispatchReroll(buildRerollReq());

    const doCounter = async (key: string): Promise<void> => {
        const attackerActor = resolveActor(req.attackerTokenId ?? "", req.attackerActorId ?? "");
        const attackerDefesa = attackerActor ? getDef(attackerActor) : 0;
        const { damageToAttacker } = await resolveCounterAttack({
            actor: targetActor as unknown as Parameters<typeof resolveCounterAttack>[0]["actor"],
            key, attackerDefesa, attackerName: req.attackerName, targetName,
        });
        if (damageToAttacker > 0 && (req.attackerTokenId || req.attackerActorId)) {
            await applyDamage(req.attackerTokenId ?? "", req.attackerActorId ?? "", damageToAttacker, 0,
                { kind: "damage", source: targetName });
        }
    };

    const doAparar = async (key: string, root: HTMLElement): Promise<void> => {
        const res = await applyContestReaction({
            actor: targetActor as unknown as Parameters<typeof applyContestReaction>[0]["actor"],
            key, attackTotal: req.attackTotal, attackerName: req.attackerName, targetName,
        });
        // Falhou em aparar → o ataque acerta normalmente, aplica o dano (com RD).
        if (!res.blocked) {
            const finalDmg = applyRd(req.damageTotal, readRdInput(root));
            await applyDamage(req.targetTokenId, req.targetActorId, finalDmg, 0,
                { kind: "damage", source: req.attackerName, type: req.damageType ?? undefined, assassinar: req.assassinar });
        }
    };

    const doRerollReaction = async (key: string, keepWorst: boolean, pm: number): Promise<void> => {
        await consumeReaction(targetActor as unknown as Parameters<typeof consumeReaction>[0], pm);
        dispatchReroll(buildRerollReq({ keepWorst, originalAttackTotal: req.attackTotal }));
        void key;
    };

    // Amigo Protetor: escolhe um aliado próximo (mesma disposição) e divide o
    // dano (metade no alvo, metade no aliado). Aplica e trava o rodapé.
    const doAmigoProtetor = async (root: HTMLElement): Promise<void> => {
        type TokLike = { id?: string; name?: string; actor?: { id?: string } | null; document?: { disposition?: number } };
        const cvs = canvas as unknown as { tokens?: { get(id: string): TokLike | undefined; placeables?: TokLike[] } };
        const holderTok = cvs.tokens?.get(req.targetTokenId);
        const holderDisp = holderTok?.document?.disposition;
        const allies = (cvs.tokens?.placeables ?? []).filter(
            (t) => t.id !== req.targetTokenId && t.actor && t.document?.disposition === holderDisp,
        );
        if (!allies.length) { ui.notifications.warn("Amigo Protetor: nenhum aliado na cena."); return; }

        const ally = allies.length === 1 ? allies[0] : await pickAllyDialog(allies);
        if (!ally || !ally.id || !ally.actor?.id) return; // cancelado

        const dmgAfterRd = applyRd(req.damageTotal, readRdInput(root));
        const { toHolder, toAlly } = splitAmigoProtetor(dmgAfterRd);
        await applyDamage(req.targetTokenId, req.targetActorId, toHolder, readPmInput(root),
            { kind: "damage", source: req.attackerName, type: req.damageType ?? undefined, assassinar: req.assassinar });
        await applyDamage(ally.id, ally.actor.id, toAlly, 0,
            { kind: "damage", source: `Amigo Protetor (${req.attackerName})` });
        await resolveAmigoProtetor({
            holderActor: targetActor as unknown as Parameters<typeof resolveAmigoProtetor>[0]["holderActor"],
            allyName: ally.name ?? "Aliado", targetName, attackerName: req.attackerName, toHolder, toAlly,
        });
        root.querySelectorAll<HTMLButtonElement>('button[data-action="full"], button[data-action="half"], button[data-action="none"]')
            .forEach((b) => { b.disabled = true; });
    };

    // Presença Aristocrática: rola a Vontade do atacante. Se ANULAR (atacante
    // falha), trava os botões de aplicar (sem dano). Se o atacante passa, o
    // ataque acerta normalmente — o rodapé permanece ativo para aplicar o dano.
    const doPresenca = async (root: HTMLElement): Promise<void> => {
        if (!presencaOption) return;
        const { negated } = await resolvePresenca({
            holderActor:   targetActor as unknown as Parameters<typeof resolvePresenca>[0]["holderActor"],
            attackerActor: attackerActorForPresenca as unknown as Parameters<typeof resolvePresenca>[0]["attackerActor"],
            attackerKey:   presencaKey, sceneId: presencaSceneId, cd: presencaOption.cd,
            attackerName:  req.attackerName, targetName, contextLabel: "o ataque",
        });
        if (negated) {
            root.querySelectorAll<HTMLButtonElement>('button[data-action="full"], button[data-action="half"], button[data-action="none"]')
                .forEach((b) => { b.disabled = true; });
        }
    };

    void foundry.applications.api.DialogV2.wait({
        id:      `auto-damage-${req.requestId}`,
        classes: ["t20-dialog", "aad-dialog"],
        window:  { title: `Dano — ${targetName}` },
        position: { width: 380 },
        content,
        buttons,
        render: (_event, dialog) => {
            const root    = dialog.element;
            const rdInput = root.querySelector<HTMLInputElement>('[name="rd"]');
            const fullBtn = root.querySelector<HTMLButtonElement>('button[data-action="full"]');
            const halfBtn = root.querySelector<HTMLButtonElement>('button[data-action="half"]');

            const refresh = (): void => {
                const rd        = readRdInput(root);
                const fullDmg   = applyRd(req.damageTotal, rd);
                const halfFinal = applyRd(halfDmg, rd);
                if (fullBtn) fullBtn.innerHTML = `<i class="fas fa-sword"></i> Aplicar Integral (${fullDmg})`;
                if (halfBtn) halfBtn.innerHTML = `<i class="fas fa-shield-halved"></i> Aplicar Metade (${halfFinal})`;
            };

            rdInput?.addEventListener("input", refresh);
            refresh(); // sincroniza os botões com a RD automática pré-preenchida

            // Wire dos botões de skill/reação (painel no corpo) — cada um executa
            // a ação e fecha o modal.
            root.querySelectorAll<HTMLButtonElement>(".aad-skill-btn").forEach((btn) => {
                btn.addEventListener("click", (ev) => {
                    ev.preventDefault();
                    if (btn.disabled) return;
                    const skill = btn.dataset["skill"] ?? "";
                    if (skill === "reduce:sacrificar servo" && isInitiate(targetActor)) {
                        // Lock damage/reaction controls, preserving native window controls.
                        root.querySelectorAll<HTMLButtonElement>('.aad-skill-btn, button[data-action="full"], button[data-action="half"], button[data-action="none"]')
                            .forEach(b => { b.disabled = true; });
                    }
                    if (skill === "reroll") doReroll();
                    else if (skill === "presenca") void doPresenca(root);
                    else if (skill === "amigo") void doAmigoProtetor(root);
                    else if (skill === "invenc") doInvenc(root);
                    else if (skill === "acorubi") void doAcoRubi(root);
                    else if (skill.startsWith("block:")) doBlock(skill.slice(6));
                    else if (skill.startsWith("reduce:")) void doReduce(skill.slice(7), root);
                    else if (skill.startsWith("aparar:")) void doAparar(skill.slice(7), root);
                    else if (skill.startsWith("counter:")) void doCounter(skill.slice(8));
                    else if (skill.startsWith("rerollreact:")) {
                        const k = skill.slice(12);
                        const rr = rerollReactions.find((x) => x.key === k);
                        if (rr) void doRerollReaction(rr.key, rr.keepWorst, rr.pm);
                    }
                    // NÃO fecha o modal — contra-ataques exigem aplicar o dano recebido
                    // depois. 1 reação/rodada: desabilita o painel após o uso.
                    root.querySelectorAll<HTMLButtonElement>(".aad-skill-btn").forEach((b) => {
                        b.disabled = true; b.classList.add("aad-skill-used");
                    });
                    // Reações que JÁ resolvem o dano recebido (bloqueio/redução/aparar/
                    // invencibilidade/rerolar) travam os botões de aplicar para evitar
                    // dupla aplicação. Contra-ataques mantêm o rodapé ativo; a Presença
                    // controla o rodapé sozinha (trava só se anular).
                    if (!skill.startsWith("counter:") && skill !== "presenca" && skill !== "amigo" && skill !== "acorubi") {
                        root.querySelectorAll<HTMLButtonElement>('button[data-action="full"], button[data-action="half"], button[data-action="none"]')
                            .forEach((b) => { b.disabled = true; });
                    }
                });
            });
        },
        rejectClose: false,
    });
}

// ── Prompt de Contra-Ataque no ERRO ───────────────────────────────────────────

function openMissCounterPrompt(req: MissCounterRequest): void {
    ensureStyles();
    const targetActor = resolveActor(req.targetTokenId, req.targetActorId);
    const targetName  = targetActor?.name ?? "Alvo";

    const skillBtns = req.options.map((o) => {
        const kind = o.kind ?? "counter";
        if (kind === "debuff") {
            return `<button type="button" class="aad-skill-btn aad-skill-block" data-skill="debuff:${o.key}">
                <span class="aad-skill-name"><i class="fas fa-bullseye"></i> ${esc(o.label)}</span>
                <span class="aad-skill-sub">deixa o atacante Desprevenido · ${o.pm} PM</span></button>`;
        }
        return `<button type="button" class="aad-skill-btn aad-skill-counter" data-skill="counter:${o.key}">
            <span class="aad-skill-name"><i class="fas fa-reply"></i> ${esc(o.label)}</span>
            <span class="aad-skill-sub">ataque corpo a corpo no atacante · ${o.pm} PM</span></button>`;
    }).join("");

    const content = `
        <div class="aad-body">
            <div class="aad-banner">
                <div class="aad-label-sm">ATAQUE ERROU</div>
                <div class="aad-target-name">${esc(targetName)}</div>
            </div>
            <div class="aad-row">
                <span class="aad-label-sm">ATACANTE</span>
                <span class="aad-value-lg">${esc(req.attackerName)}</span>
            </div>
            <div class="aad-row">
                <span class="aad-label-sm">ATAQUE</span>
                <span class="aad-attack-val">${req.attackTotal}</span>
                <span class="aad-label-sm">vs DEF</span>
                <span class="aad-def-val">${req.targetDef}</span>
            </div>
            <div class="aad-divider"></div>
            <div class="aad-skills">
                <div class="aad-skills-title"><i class="fas fa-bolt"></i> Reação de Contra-Ataque</div>
                ${skillBtns}
            </div>
        </div>`;

    const doCounter = async (key: string): Promise<void> => {
        const attackerActor = resolveActor(req.attackerTokenId ?? "", req.attackerActorId ?? "");
        const attackerDefesa = attackerActor ? getDef(attackerActor) : 0;
        const { damageToAttacker } = await resolveCounterAttack({
            actor: targetActor as unknown as Parameters<typeof resolveCounterAttack>[0]["actor"],
            key, attackerDefesa, attackerName: req.attackerName, targetName,
        });
        if (damageToAttacker > 0 && (req.attackerTokenId || req.attackerActorId)) {
            await applyDamage(req.attackerTokenId ?? "", req.attackerActorId ?? "", damageToAttacker, 0,
                { kind: "damage", source: targetName });
        }
    };

    const doMissDebuff = async (key: string): Promise<void> => {
        const attackerActor = resolveActor(req.attackerTokenId ?? "", req.attackerActorId ?? "");
        await applyMissDebuff({
            holderActor:   targetActor as unknown as Parameters<typeof applyMissDebuff>[0]["holderActor"],
            attackerActor: attackerActor as unknown as Parameters<typeof applyMissDebuff>[0]["attackerActor"],
            key, attackerName: req.attackerName, targetName,
        });
    };

    void foundry.applications.api.DialogV2.wait({
        id:      `miss-counter-${req.requestId}`,
        classes: ["t20-dialog", "aad-dialog"],
        window:  { title: `Contra-Ataque — ${targetName}` },
        position: { width: 360 },
        content,
        buttons: [{ type: "submit", action: "ignore", label: "Ignorar", icon: "fas fa-ban", default: true }],
        render: (_event, dialog) => {
            const root = dialog.element;
            root.querySelectorAll<HTMLButtonElement>(".aad-skill-btn").forEach((btn) => {
                btn.addEventListener("click", (ev) => {
                    ev.preventDefault();
                    if (btn.disabled) return;
                    const skill = btn.dataset["skill"] ?? "";
                    if (skill.startsWith("counter:")) void doCounter(skill.slice(8));
                    else if (skill.startsWith("debuff:")) void doMissDebuff(skill.slice(7));
                    // NÃO fecha — pode haver outras ações; só desabilita após o uso.
                    root.querySelectorAll<HTMLButtonElement>(".aad-skill-btn").forEach((b) => {
                        b.disabled = true; b.classList.add("aad-skill-used");
                    });
                });
            });
        },
        rejectClose: false,
    });
}

// ── Socket handler ────────────────────────────────────────────────────────────

function setupSocket(): void {
    onSocketReady((socket) => {
        socket.register(SOCKET_DAMAGE_REQUEST, (...args: unknown[]) => {
            openDamagePrompt(args[0] as AutoDamageRequest);
        });
        socket.register(SOCKET_REROLL_REQUEST, (...args: unknown[]) => {
            void handleReroll(args[0] as AttackRerollRequest);
        });
        socket.register(SOCKET_MISS_NOTIFY, (...args: unknown[]) => {
            const data = args[0] as AttackMissNotify;
            ui.notifications.info(
                `Ataque de ${data.attackerName} errou no reroll! (${data.attackTotal} vs DEF ${data.targetDef})`,
            );
        });
        socket.register(SOCKET_MISS_COUNTER, (...args: unknown[]) => {
            openMissCounterPrompt(args[0] as MissCounterRequest);
        });
    });
}

// ── createChatMessage hook ────────────────────────────────────────────────────

function setupCreateChatHook(): void {
    Hooks.on("createChatMessage", async (...args: unknown[]): Promise<void> => {
        const message = args[0] as ChatMessage;

        // Require attack + damage rolls — sufficient to identify a weapon attack.
        // We intentionally do NOT check itemData here: for weapon attacks in T20 v13
        // the itemData flag may be null or empty even for valid attack messages.
        const rolls = message.rolls;
        if (!rolls?.length) return;

        const attackRoll = rolls.find((r) => (r.options as Record<string, unknown>)?.["type"] === "attack");
        const damageRoll = rolls.find((r) => (r.options as Record<string, unknown>)?.["type"] === "damage");
        if (!attackRoll || !damageRoll) return;
        if ((attackRoll.options as Record<string, unknown>)?.["t20FaroMiss"]) return;

        const attackTotal   = attackRoll.total ?? 0;
        const damageTotal   = damageRoll.total ?? 0;
        // roll.formula returns cached _formula (pre-crit value) — T20's alter() on
        // terms[0] modifies the Die's .number but doesn't update _formula.
        // Reconstruct from terms so critical multiplier (e.g. 4d6→20d6) is preserved.
        const attackFormula = attackRoll.terms.map((t) => t.expression).join(" ").trim()
            || attackRoll.formula || "1d20";
        const damageFormula = damageRoll.terms.map((t) => t.expression).join(" ").trim()
            || damageRoll.formula || "";
        // Detecta se o dano foi maximizado (Kiai Divino seleciona AE com value:"max"
        // → T20 chama roll.evaluate({maximize:true}) → todos os dados saem na face
        // máxima). Reroll precisa preservar essa semântica.
        const damageMaximized = isRollMaximized(damageRoll);
        // Tipo de dano primário (flavor dos termos) para auto-RD no modal.
        const damageType = extractDamageType(damageRoll);

        // Resolve attacker actor once for Grito-related computations
        const spkTokenId = (message.speaker as Record<string, unknown>)?.token as string | undefined ?? "";
        const spkActorId = (message.speaker as Record<string, unknown>)?.actor as string | undefined ?? "";
        type CanvasTokenLyrAD = { get(id: string): FoundryToken | undefined };
        const tokenLyrAD = (canvas as unknown as { tokens?: CanvasTokenLyrAD }).tokens;
        const attackerToken = tokenLyrAD?.get(spkTokenId);
        const atkActor = attackerToken?.actor ?? game.actors?.get(spkActorId) ?? null;

        type ItemDataFlagsAD = { criticoX?: number };
        const iFlags = message.getFlag("tormenta20", "itemData") as ItemDataFlagsAD | null | undefined;
        const gritoActive = isGritoOnUseActive(message);
        const samuraiLvl  = gritoActive && atkActor ? getSamuraiLevel(atkActor) : 1;
        // Resolve weapon item so computeEffectiveCriticoM can factor in weapon AEs (e.g. Medalhão)
        const msgItemIdAD = (message.content as string | undefined)?.match(/data-item-id="([^"]+)"/)?.[1] ?? "";
        const weaponItemAD = msgItemIdAD && atkActor ? atkActor.items?.get(msgItemIdAD) ?? null : null;
        // Always compute both — effCriticoX is also needed for deriveBaseDamageFormula
        const effCriticoX = computeEffectiveCriticoX(message, atkActor, typeof iFlags?.criticoX === "number" ? iFlags.criticoX : 2);
        const npcPreparation = npcHitPreparation(atkActor, msgItemIdAD);
        const npcTraits = getNpcTraits(atkActor);
        const effCriticoM = npcPreparation === "fatal" ? 1 : computeEffectiveCriticoM(message, atkActor, weaponItemAD);

        // Natural die result for crit detection — read the KEPT d20 (advantage rolls
        // are 2d20kh; results[0] may be the discarded die).
        const naturalDieVal = getKeptD20Natural(attackRoll);
        const originalIsCrit = naturalDieVal >= effCriticoM;

        // Kiai Divino + Grito de Kiai simultâneos: o dado bônus do Grito é
        // maximizado e somado ao total. O Grito card mostra "incluído no dano auto".
        let effectiveDamageTotal = damageTotal;
        if (damageMaximized && gritoActive) {
            effectiveDamageTotal += getBonusDieMax(getBonusDie(samuraiLvl)) * (originalIsCrit ? effCriticoX : 1);
        }

        // Decompose critted formula: weapon base (÷ criticoX) + crit-only bonus dice.
        // Stored so reroll can re-evaluate with correct crit status.
        const derived = originalIsCrit ? deriveBaseDamageFormula(damageRoll, effCriticoX) : undefined;
        const baseDamageFormula  = derived?.base;
        const critOnlyDmgFormula = derived?.critOnly || undefined;

        const attackerName  = message.speaker?.alias ?? "Atacante";
        const rollLabel = (message.flavor || "Ataque") + (npcPreparation === "fury" ? " · Fúria de Batalha" : "");

        // ── Apenas o autor da mensagem processa (usa os targets de quem lançou) ──
        // Garante que o GM com T em algum token não interfere no roll do jogador.
        if (getMsgAuthorId(message) !== game.user?.id) return;

        const targets = game.user?.targets;
        if (!targets?.size) return;

        const attackerUserId = game.user?.id ?? "";

        for (const token of [...targets]) {
            const targetActor = token.actor;
            if (!targetActor) continue;

            const faro = attackerToken ? faroDefenseBonus(targetActor as unknown as Parameters<typeof faroDefenseBonus>[0], distanceTo(token, getTokenCenterPx(attackerToken))) : 0;
            const targetDef = getDef(targetActor) + faro;
            const npcNaturalRule = atkActor?.type === "npc";
            if (npcNaturalRule ? (naturalDieVal === 1 || (naturalDieVal !== 20 && attackTotal < targetDef)) : attackTotal < targetDef) {
                ui.notifications.info(
                    `${attackerName} errou ${targetActor.name}! (${attackTotal} vs DEF ${targetDef})`,
                );
                // Reações no ERRO: Contra-Ataque (counter) + Bloqueio Desconcertante (debuff).
                const missCounters = getMissCounterReactions({
                    actor: targetActor as unknown as Parameters<typeof getMissCounterReactions>[0]["actor"],
                });
                const missDebuffs = getMissDebuffReactions({
                    actor: targetActor as unknown as Parameters<typeof getMissDebuffReactions>[0]["actor"],
                });
                if (missCounters.length || missDebuffs.length) {
                    const muid = getTargetUserId(targetActor);
                    if (muid) {
                        const missReq: MissCounterRequest = {
                            type: "miss-counter-request", requestId: randomID(),
                            targetUserId: muid, targetActorId: targetActor.id, targetTokenId: token.id,
                            attackerName, attackerTokenId: spkTokenId, attackerActorId: spkActorId,
                            attackTotal, targetDef,
                            options: [
                                ...missCounters.map((c) => ({ key: c.key, label: c.label, pm: c.pm, kind: "counter" as const })),
                                ...missDebuffs.map((c) => ({ key: c.key, label: c.label, pm: c.pm, kind: "debuff" as const })),
                            ],
                        };
                        if (muid === game.user?.id) openMissCounterPrompt(missReq);
                        else void getSocket()?.executeAsUser(SOCKET_MISS_COUNTER, muid, missReq);
                    }
                }
                continue;
            }

            const targetUserId = getTargetUserId(targetActor);
            if (!targetUserId) {
                ui.notifications.warn(
                    `Nenhum usuário ativo para receber o dano de ${targetActor.name}.`,
                );
                continue;
            }

            let npcExtraDamage = 0;
            if (atkActor && npcTraits?.sneakDice && qualifiesNpcSneak(targetActor, spkTokenId, token.id)
                && await claimNpcUse(atkActor, "sneak", "round")) {
                const sneak = new Roll(`${npcTraits.sneakDice}d6`);
                await sneak.evaluate({ async: true });
                npcExtraDamage = sneak.total ?? 0;
            }
            const npcNoCritical = getNpcTraits(targetActor)?.immuneCritical;
            let perTargetDamage = effectiveDamageTotal;
            let appliedDamageRoll = damageRoll;
            if (npcNoCritical && originalIsCrit && baseDamageFormula) {
                const uncritical = new Roll(baseDamageFormula);
                await uncritical.evaluate({ async: true, maximize: damageMaximized });
                perTargetDamage = uncritical.total ?? 0;
                appliedDamageRoll = uncritical;
            }
            const npcDamageMultiplier = npcPreparation === "fury" ? 2 : 1;
            const payload: AutoDamageRequest = {
                type:          "auto-damage-request",
                requestId:     randomID(),
                targetUserId,
                attackerUserId,
                targetActorId: targetActor.id,
                targetTokenId: token.id,
                attackerName,
                attackerTokenId: spkTokenId,
                attackerActorId: spkActorId,
                rollLabel,
                attackTotal,
                targetDef,
                damageTotal:       (perTargetDamage + npcExtraDamage) * npcDamageMultiplier + fragileBonesDamage(targetActor, [appliedDamageRoll], damageType),
                npcExtraDamage,
                npcNoCritical,
                npcIgnoreRd: npcTraits?.acid && damageType === "acido",
                npcDamageMultiplier,
                assassinar:        damageRoll.options[ROLL_ASSASSINAR] as AssassinarPayload | undefined,
                damageType,
                attackFormula,
                damageFormula,
                damageMaximized,
                baseDamageFormula,
                critOnlyDmgFormula,
                gritoActive,
                samuraiLevel:       samuraiLvl,
                effectiveCriticoX:  effCriticoX,
                effectiveCriticoM:  effCriticoM,
                golpe:              getGolpePayloadForMessage(message) ?? undefined,
            };

            if (targetUserId === game.user?.id) {
                openDamagePrompt(payload);
            } else {
                void getSocket()?.executeAsUser(
                    SOCKET_DAMAGE_REQUEST,
                    targetUserId,
                    payload,
                );
            }

            const size = (targetActor.system as { tracos?: { tamanho?: string } } | undefined)?.tracos?.tamanho;
            const trip = npcPreparation === "trip" && !["gra", "eno", "col"].includes(size ?? "");
            const poison = atkActor && npcTraits?.poison && weaponItemAD?.name === "Adagas Gêmeas"
                && await claimNpcUse(atkActor, "poison:" + token.id, "scene");
            if (trip || poison) {
                const cd = trip ? 17 : 33;
                dispatchSpellResistanceToTarget({
                    type: "spell-resist-preroll", requestId: randomID(), targetUserId, casterUserId: attackerUserId,
                    targetActorId: targetActor.id, targetActorUuid: targetActor.uuid, casterName: attackerName,
                    spellName: trip ? "Golpe Derrubador" : "Veneno Paralisante", resistTxt: `Fortitude CD ${cd} evita`,
                    resistSkill: "fort", resistOutcome: "anula", cd, messageId: message.id, damageTotal: 0,
                    damageFormula: "", isHeal: false, maxHealValue: 0, conditions: [], customEffectNames: [],
                    npcPower: { conditions: [trip ? "caido" : "paralisado"], rounds: 1 },
                });
            }
        }
    });
}

// ── Public entry ──────────────────────────────────────────────────────────────

export function setupAutoDamage(): void {
    ensureStyles();
    setupSocket();
    setupCreateChatHook();
}
