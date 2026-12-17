import { MODULE_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";
import { minorDeity } from "./minor-catalog";

export const CAPTURED_DEVOTION = "capturedDeityPower";

interface DevotionSource {
    type?: string;
    name?: string;
    flags?: Record<string, Record<string, unknown> | undefined>;
}

interface DevotionDetails { divindade?: string }
export interface DevotionCarrier {
    items?: { contents: readonly DevotionSource[] };
    system?: Record<string, unknown>;
    _source?: { system?: { detalhes?: DevotionDetails } };
}

interface CapturedDevotion { deity: string; label?: string; expires: number }
const majorPatrons = new Set(["aharadak", "allihanna", "arsenal", "azgher", "hyninn", "kallyadranoch", "khalmyr", "lena", "lin-wu",
    "marah", "megalokk", "nimb", "oceano", "sszzaas", "tanna-toh", "tenebra", "thwor", "thyatis", "valkaria", "wynna"]);

export function faithKey(name: string): string {
    return normalize(name).replace(/^(lin|tanna)\s+(?=wu$|toh$)/, "$1-");
}

export function capturedDevotion(item: DevotionSource): CapturedDevotion | undefined {
    const flag = item.flags?.[MODULE_ID]?.[CAPTURED_DEVOTION] as Partial<CapturedDevotion> | undefined;
    if (item.type === "poder" && typeof flag?.deity === "string" && majorPatrons.has(faithKey(flag.deity))
        && typeof flag.expires === "number" && Number.isFinite(flag.expires)) return flag as CapturedDevotion;
}

export function activeCapturedDevotion(actor?: DevotionCarrier, time = typeof game === "undefined" ? 0 : Number(game.time?.worldTime ?? 0)): CapturedDevotion | undefined {
    const items = actor?.items?.contents ?? [];
    if (!items.some(item => item.type === "classe" && normalize(item.name ?? "") === "usurpador")) return;
    return items.map(capturedDevotion).find(flag => flag && flag.expires > time);
}

export function permanentDevotionName(actor?: DevotionCarrier, details?: DevotionDetails): string {
    if (!actor) return "";
    const patron = actor.items?.contents.map(item => item.flags?.[MODULE_ID]?.divindade as { nome?: string } | undefined).find(item => item?.nome);
    return patron?.nome ?? actor._source?.system?.detalhes?.divindade ?? details?.divindade
        ?? (actor.system?.detalhes as DevotionDetails | undefined)?.divindade ?? "";
}

export function effectiveDevotionName(actor?: DevotionCarrier): string {
    const temporary = activeCapturedDevotion(actor);
    if (temporary) return temporary.label ?? temporary.deity.replace(/(^|-)(\w)/g, (_, prefix: string, first: string) => prefix + first.toUpperCase());
    return permanentDevotionName(actor);
}

export function isDevotedTo(actor: DevotionCarrier | undefined, deity: string): boolean {
    const key = faithKey(deity);
    return !!key && faithKey(effectiveDevotionName(actor)) === key;
}

export function allowsDevotionEffect(actor: DevotionCarrier | undefined, effectName: string): boolean {
    const restriction = normalize(effectName).match(/^\s*\(?apenas\s+devot[oa]s?\s+d[eoas]+\s+([^)\n:]+)[):]/)?.[1];
    if (!restriction) return true;
    const patrons = restriction.split(/\s+(?:ou|e)\s+|,\s*/).map(entry => faithKey(entry.replace(/^(?:de|do|da)\s+/, "")));
    if (!patrons.every(patron => majorPatrons.has(patron) || minorDeity(patron))) return true;
    return patrons.some(patron => isDevotedTo(actor, patron));
}
