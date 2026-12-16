import { normalize } from "@/character-builder/rules";

const powerNames = {
    master: "mestre em escola",
    specialist: "especialista em escola",
    focus: "foco em magia",
    specialization: "especializacao em magia",
} as const;

type LegacyPowerKind = keyof typeof powerNames;
export type SpellPowerOwner = Pick<FoundryActor, "items" | "effects">;

export interface LegacySpellPowerEffect {
    name?: unknown;
    changes?: unknown;
    flags?: FoundryItemEffect["flags"];
}

export function parseSpellPowerName(name: unknown): { kind: LegacyPowerKind; choice?: string } | undefined {
    if (typeof name !== "string") return;
    const text = normalize(name);
    for (const kind of Object.keys(powerNames) as LegacyPowerKind[]) {
        const base = powerNames[kind];
        if (!text.startsWith(base)) continue;
        const suffix = text.slice(base.length).trim();
        if (!suffix) return { kind };
        const choice = suffix.match(/^(?:[:–—-]\s*(.*)|\((.*)\)|\[(.*)\])$/s);
        if (choice) return { kind, choice: (choice[1] ?? choice[2] ?? choice[3]).trim() };
    }
}

export function legacySpellEffectKind(effect: LegacySpellPowerEffect): LegacyPowerKind | undefined {
    const native = effect.flags?.tormenta20;
    const power = parseSpellPowerName(effect.name);
    const changes = effect.changes;
    if (!power || native?.onuse !== true || !Array.isArray(changes)) return;
    const mana = power.kind === "master" || power.kind === "focus";
    if (mana && !changes.length) return Number(native.custo) === -1 ? power.kind : undefined;
    if (changes.length !== 1 || !changes[0]) return;
    const { key, value } = changes[0];
    const matches = mana
        ? ["custo", "pm", "custoPM", "system.ativacao.custo", "system.modificadores.custoPM"].includes(key) && Number(value) === -1
        : ["cd", "system.attributes.cd", "system.resistencia.bonus"].includes(key) && Number(value) === 2;
    return matches ? power.kind : undefined;
}

export function legacyEffectsForPower(item: FoundryItem, actor: SpellPowerOwner, kind: LegacyPowerKind): FoundryItemEffect[] {
    const copies = (actor.effects?.contents ?? []).filter(({ origin }) => item.uuid && origin
        && (origin === item.uuid || origin.startsWith(`${item.uuid}.ActiveEffect.`)));
    return [...(item.effects?.contents ?? []), ...copies].filter(effect => legacySpellEffectKind(effect) === kind);
}
