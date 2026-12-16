import type { CatalogEntry } from "./catalog";
import { powerMinimums } from "./choices";
import type { Option } from "./dialog";
import { normalize } from "./rules";
import { tradeSkill } from "./origin-rules";
import { spellPowerKind } from "@/spell-powers";

export interface BenefitContext {
    attrs: Record<string, number>;
    skills: readonly Option[];
    trained: readonly string[];
    known: ReadonlySet<string>;
    names: ReadonlySet<string>;
    className: string;
    canCast: boolean;
    classLevel?: number;
    level?: number;
    spellPowerAvailability?: { focus: boolean; specialization: boolean; focusLimit: number };
}

// Avalia também perícias e poderes selecionados na mesma etapa.
export function benefitRestriction(entries: CatalogEntry[], context: BenefitContext) {
    const powers = new Map(entries.map(entry => [entry.uuid, {
        name: normalize(entry.name),
        repeatable: /pode escolher este poder (?:outras|mais) vezes|uma vez por patamar/i.test(entry.system.description?.value ?? ""),
        text: powerMinimums(entry),
        magic: entry.category === "geral" && normalize(entry.subtype) === "magia",
        spellPower: spellPowerKind(entry),
    }]));
    const trained = new Set(context.trained);
    const names = context.skills.map(skill => ({ key: skill.value, name: normalize(skill.label) }));
    return (id: string, selected: ReadonlySet<string>): string | undefined => {
        if (id.startsWith("skill:")) return trained.has(id.slice(6)) ? "Perícia já treinada." : undefined;
        const power = powers.get(id);
        if (!power) return;
        if (power.magic && !context.canCast) return "Requer uma classe que permita lançar magias.";
        if (context.known.has(power.name) && !power.repeatable) return "Poder já escolhido.";
        const availability = context.spellPowerAvailability;
        if (availability && power.spellPower === "focus" && !availability.focus) return "Requer uma magia que ainda possa receber Foco.";
        if (availability && power.spellPower === "specialization" && !availability.specialization
            && !(availability.focus && [...selected].some(other => powers.get(other)?.spellPower === "focus"))) return "Requer Foco em uma magia conhecida.";
        const requirement = normalize(power.text);
        if (!requirement) return;
        const hasSkill = (key: string) => trained.has(key) || selected.has(`skill:${key}`);
        const hasPower = (name: string) => context.known.has(name)
            || [...selected].some(other => other !== id && powers.get(other)?.name === name);
        const parts = requirement.split(/,\s*(?![^()]*\))/);
        for (const part of parts) {
            const attrs = [...part.matchAll(/\b(for|des|con|int|sab|car)\s+(\d+)\b/g)];
            const lacksAttribute = attrs.length > 0 && (part.includes(" ou ")
                ? attrs.every(([, attr, min]) => (context.attrs[attr] ?? 0) < Number(min))
                : attrs.some(([, attr, min]) => (context.attrs[attr] ?? 0) < Number(min)));
            const level = part.match(/(\d+)\s*(?:º|o|°)?\s+nivel(?:\s+de\s+(.+))?/);
            const currentLevel = level?.[2]
                ? (normalize(context.className) === level[2] ? context.classLevel ?? 1 : 0)
                : context.level ?? 1;
            const lacksLevel = level && Number(level[1]) > currentLevel;
            const skillText = part.match(/treinad[oa]\s+em\s+(.+)/)?.[1];
            const requiredSkills = skillText ? names.filter(({ name }) => new RegExp(`\\b${name}\\b`).test(skillText)).map(skill => {
                const specialty = skill.key === "ofic" ? skillText.match(/oficio\s*\(([^)]+)\)/) : undefined;
                return specialty ? tradeSkill(specialty[1]) : skill.key;
            }) : [];
            const lacksTraining = requiredSkills.length > 0 && (skillText!.includes(" ou ")
                ? requiredSkills.every(skill => !hasSkill(skill)) : requiredSkills.some(skill => !hasSkill(skill)));
            const lacksPower = context.names.has(part) && !hasPower(part);
            const lacksMagic = /\b(?:lancar|conjurar) magias\b/.test(part) && !context.canCast;
            if (lacksAttribute || lacksLevel || lacksTraining || lacksPower || lacksMagic) return `Pré-requisitos: ${power.text}.`;
        }
    };
}
