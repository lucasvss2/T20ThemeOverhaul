import { MODULE_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";

export const WYNLLA_SPELL_FLAG = "wynllaSpellId";
export const WYNLLA_SCENE_FLAG = "sceneInWynlla";
export const WYNLLA_ORIGINS = new Set([
    "acolito", "aristocrata", "artesao", "artista", "assistente", "assistente de laboratorio", "curandeiro", "estudioso", "guarda",
    "marujo", "membro", "membro de guilda", "mercador", "minerador", "soldado", "trabalhador",
]);

interface RuleItem {
    type?: string;
    id?: string;
    name?: string;
    system?: { tipo?: string; circulo?: number; resistencia?: { atributo?: string } };
    flags?: Record<string, Record<string, unknown> | undefined>;
}

interface RuleScene { getFlag(scope: string, key: string): unknown }
export interface WynllaActor {
    type?: string;
    name?: string;
    token?: { parent?: RuleScene | null } | null;
    items?: { contents: RuleItem[] };
    system?: { attributes?: { conjuracao?: string }; atributos?: Record<string, { value?: number }> };
}

const arcaneClasses = new Set(["arcanista", "bardo", "magimarcialista", "mistico", "necromante"]);
const divineClasses = new Set(["clerigo", "druida", "frade", "paladino"]);

export function isWynllaPower(item: RuleItem | undefined): boolean {
    return item?.type === "poder" && normalize(item.name ?? "") === "presente de wynlla";
}

export function canCastArcaneClass(name: string): boolean {
    return arcaneClasses.has(normalize(name));
}

export function isArcaneSpell(item: RuleItem, classNames: readonly string[] = []): boolean {
    if (item.type !== "magia") return false;
    const acquiredAs = item.flags?.[MODULE_ID]?.spellTradition;
    if (acquiredAs === "arc" || acquiredAs === "div") return acquiredAs === "arc";
    if (item.system?.tipo === "arc") return true;
    if (item.system?.tipo !== "uni") return false;
    return classNames.some(canCastArcaneClass) && !classNames.some(name => divineClasses.has(normalize(name)));
}

export function isWynllaSpellChoice(item: RuleItem, classNames: readonly string[] = []): boolean {
    return isArcaneSpell(item, classNames) && Number(item.system?.circulo) === 1;
}

function arcaneModifier(actor: WynllaActor, item: RuleItem, names: readonly string[]): number {
    const main = normalize(names.find(canCastArcaneClass) ?? "");
    const sorcerer = actor.items?.contents.some(entry => normalize(entry.name ?? "") === "caminho do arcanista: feiticeiro");
    const defaultAbility = main === "mistico" ? "sab" : main === "necromante" || main === "arcanista" && !sorcerer ? "int" : main ? "car" : undefined;
    const mixed = names.some(canCastArcaneClass) && names.some(name => divineClasses.has(normalize(name)));
    const configured = actor.system?.attributes?.conjuracao;
    const ability = mixed ? defaultAbility ?? configured : configured || item.system?.resistencia?.atributo || defaultAbility;
    return Math.max(0, Number(actor.system?.atributos?.[ability ?? ""]?.value) || 0);
}

export function wynllaAllowance(actor: WynllaActor | null | undefined, item: RuleItem, inWynlla: boolean): number {
    if (!actor || actor.type !== "character") return 0;
    const powers = actor.items?.contents.filter(isWynllaPower) ?? [];
    if (!powers.length) return 0;
    const classNames = (actor.items?.contents ?? []).filter(entry => entry.type === "classe").map(entry => entry.name ?? "");
    if (inWynlla && isArcaneSpell(item, classNames)) return arcaneModifier(actor, item, classNames);
    if (!item.id || !isWynllaSpellChoice(item, classNames)) return 0;
    return powers.some(power => power.flags?.[MODULE_ID]?.[WYNLLA_SPELL_FLAG] === item.id) ? 1 : 0;
}
