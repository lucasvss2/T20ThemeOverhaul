import { MODULE_ID } from "@/constants";
import { T20_SKILLS } from "@/hidden-test/skills";
import type { ItemSource } from "./catalog";
import { cardPicker, wireCardPickers } from "./cards";
import { escapeHtml, step, type Option } from "./dialog";
import { originTrades } from "./origin-rules";
import { normalize } from "./rules";

export const FOCUSED_SKILL = "focusedSkill";
const OPTION_LABEL = "powerOptionLabel";

const skillOptions = [...T20_SKILLS.map(skill => ({ value: skill.key, label: skill.label })), ...originTrades];
const proficiencyOptions = [
    { value: "marcial", label: "Armas marciais" }, { value: "fogo", label: "Armas de fogo" },
    { value: "exotica", label: "Armas exóticas" }, { value: "pes", label: "Armaduras pesadas" },
    { value: "esc", label: "Escudos" },
];

export interface PowerOptionContext {
    trained: ReadonlySet<string>;
    proficiencies?: readonly string[];
    focused?: readonly string[];
}

export function powerOptionKind(name: string) {
    switch (normalize(name)) {
        case "treinamento em pericia": return "training";
        case "foco em pericia": return "focus";
        case "proficiencia": return "proficiency";
    }
}

export function powerOptionTargets(kind: NonNullable<ReturnType<typeof powerOptionKind>>, context: PowerOptionContext): Option[] {
    if (kind === "proficiency") return proficiencyOptions.filter(({ value }) => !context.proficiencies?.includes(value)
        && (value !== "exotica" || context.proficiencies?.includes("marcial")));
    if (kind === "training") return skillOptions.filter(({ value }) => !context.trained.has(value));
    return skillOptions.filter(({ value }) => context.trained.has(value) && !["luta", "pont"].includes(value) && !context.focused?.includes(value));
}

export function choosePowerOption(title: string, name: string, context: PowerOptionContext, selected: string | undefined,
    save: (value: string) => void, back?: boolean, close?: string) {
    const kind = powerOptionKind(name);
    if (!kind) return Promise.resolve("skip" as const);
    const options = powerOptionTargets(kind, context);
    return step({ title: `${title} · ${name}`, back, close,
        content: cardPicker("powerOption", kind === "proficiency" ? "Proficiência" : "Perícia", options, selected ?? ""),
        setup: wireCardPickers,
        save(data) { save(String(data.get("powerOption") ?? "")); },
        validate(data) { if (!options.some(option => option.value === data.get("powerOption"))) return "Escolha uma opção disponível."; },
    });
}

export function bindPowerOption(item: ItemSource, target: string | undefined): void {
    const kind = powerOptionKind(item.name);
    if (!kind) return;
    const option = (kind === "proficiency" ? proficiencyOptions : skillOptions).find(option => option.value === target);
    if (!option) throw new Error(`A escolha de ${item.name} precisa ser preenchida.`);
    const label = `${item.name} · ${option.label}`;
    (item.flags ??= {})[MODULE_ID] = { ...item.flags[MODULE_ID], [OPTION_LABEL]: option.label };
    item.system.description = { ...item.system.description,
        value: `<p><strong>Escolha:</strong> ${escapeHtml(option.label)}</p>${item.system.description?.value ?? ""}` };
    if (kind === "focus") {
        item.flags[MODULE_ID][FOCUSED_SKILL] = target;
        item.effects = item.effects?.map(effect => ({
            ...effect, name: label,
            flags: { ...(effect.flags as Record<string, unknown>), [MODULE_ID]: { [FOCUSED_SKILL]: target } },
        }));
        return;
    }
    const key = kind === "training" ? `system.pericias.${option.value}.treinado`
        : `system.tracos.${["pes", "esc"].includes(option.value) ? "profArmaduras" : "profArmas"}.value`;
    (item.effects ??= []).push({ name: label, type: "base", transfer: true, disabled: false,
        changes: [{ key, mode: kind === "training" ? 5 : 2, value: kind === "training" ? "true" : option.value }] });
}

export function powerOptionLabel(item: ItemSource): string | undefined {
    const label = item.flags?.[MODULE_ID]?.[OPTION_LABEL];
    return typeof label === "string" ? label : undefined;
}
