import { MODULE_ID, SYSTEM_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";

const ARMAMENTO = "armamento aberrante";
const COUNTING_CLAUSE = /(?<!\bnao\s)\bcont(?:a|am|ando)\s+como\s+(?:um\s+|dois\s+)?poder(?:es)?\s+da\s+tormenta/;

interface CountingEffect {
    origin?: string;
    disabled?: boolean;
    flags?: Record<string, Record<string, unknown>>;
    changes?: readonly { key: string; value: string }[];
}

export interface TormentaItem {
    type?: string;
    name?: string;
    uuid?: string;
    system?: { subtipo?: string; rolltags?: readonly string[]; description?: { value?: string } };
    effects?: { contents?: readonly CountingEffect[] };
}

const tormentaTags = (item: TormentaItem): number =>
    (item.system?.rolltags ?? []).filter(tag => normalize(tag) === "tormenta").length;

export function isTormentaPower(item: TormentaItem | null | undefined): boolean {
    if (item?.type !== "poder" || normalize(item.name ?? "") === "linhagem rubra basica") return false;
    if (tormentaTags(item) || normalize(item.system?.subtipo ?? "") === "tormenta") return true;
    const description = item.system?.description?.value ?? "";
    return COUNTING_CLAUSE.test(normalize(description.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ")));
}

export function tormentaPowerWeight(
    item: TormentaItem, excluded: string | null = ARMAMENTO, actorEffects: readonly CountingEffect[] = [],
): number {
    const name = normalize(item.name ?? "");
    if (name === excluded || !isTormentaPower(item)) return 0;
    if (name !== "deformidade") return 1;
    const managed = [...actorEffects, ...(item.effects?.contents ?? [])].filter(effect =>
        item.uuid && effect.origin === item.uuid && effect.flags?.[MODULE_ID]?.deformidade === true);
    if (!managed.length) return Math.min(2, tormentaTags(item));
    const skills = managed.filter(effect => !effect.disabled).flatMap(effect => (effect.changes ?? [])
        .filter(change => /^system\.pericias\.[^.]+\.bonus$/.test(change.key) && Number(change.value) === 2)
        .map(change => change.key));
    return Math.min(2, new Set(skills).size);
}

export function countOtherTormentaPowers(
    items: readonly TormentaItem[], excluded: string | null = ARMAMENTO, effects: readonly CountingEffect[] = [],
): number {
    return items.reduce((count, item) => count + tormentaPowerWeight(item, excluded, effects), 0);
}

interface TormentaActor {
    type?: string;
    items?: { contents?: readonly TormentaItem[] };
    effects?: { contents?: readonly CountingEffect[] };
    getRollData(...args: unknown[]): Record<string, unknown>;
}

export function patchTormentaRollData(proto: Pick<TormentaActor, "getRollData">): void {
    const original = proto.getRollData;
    proto.getRollData = function (this: TormentaActor, ...args) {
        const data = original.apply(this, args);
        if (this.type !== "character") return data;
        const count = countOtherTormentaPowers(this.items?.contents ?? [], null, this.effects?.contents);
        if (!count && !("Tormenta" in data || "tormenta" in data)) return data;
        data.Tormenta = data.tormenta = count;
        for (const divisor of [2, 3, 4]) {
            const bonus = Math.floor(Math.max(0, count - 1) / divisor);
            data[`Tormenta${divisor}`] = data[`tormenta${divisor}`] = bonus;
        }
        return data;
    };
}

export function setupTormentaRollData(): void {
    Hooks.once("init", () => {
        if (game.system.id !== SYSTEM_ID) return;
        const proto = (CONFIG as unknown as {
            Actor?: { documentClass?: { prototype?: TormentaActor } };
        }).Actor?.documentClass?.prototype;
        if (proto?.getRollData) patchTormentaRollData(proto);
    });
}
