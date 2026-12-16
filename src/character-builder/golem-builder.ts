import { MODULE_ID } from "@/constants";
import type { CatalogEntry, CharacterCatalog, ItemSource } from "./catalog";
import { cardPicker, entryCard, wireCardPickers, type CardOption } from "./cards";
import { spellCards } from "./choices";
import { escapeHtml, select, step, type Option, type Step } from "./dialog";
import { ATTRIBUTE_KEYS, ATTRIBUTES, normalize, type Attribute } from "./rules";
import {
    allowedGolemEnergy, AWAKENED_GOLEM_SOURCE, awakenGolemKind, chassisAttributeText, chassisSource, elementalEnergy, flexibleChassis,
    GOLEM_CHASSIS, GOLEM_ENERGIES, GOLEM_PURPOSE, GOLEM_SELECTION_FLAG, GOLDEN_CHASSIS_FLAG, golemMovement, golemSize, type GolemChassis,
    type GolemEnergy, type GolemSelection, type GolemSize,
} from "./golem-rules";

export const GOLEM_SACRED_SPELL = "golemSacredSpell";
const FERRO_FALLBACK = "builder:golem-ferro";
const DOURADO_FALLBACK = "builder:golem-dourado";
const CHASSIS_NAMES: Record<GolemChassis, string> = {
    barro: "Barro", bronze: "Bronze", carne: "Carne", espelhos: "Espelhos", ferro: "Ferro", gelo: "Gelo",
    pedra: "Pedra", sucata: "Sucata", mashin: "Chassi - Mashin", dourado: "Chassi Dourado",
};
const SIZE_OPTIONS = [
    { value: "peq", label: "Pequeno", description: "Destreza +1." },
    { value: "med", label: "Médio", description: "Sem ajuste de atributo." },
    { value: "gra", label: "Grande", description: "Destreza −1." },
] as const;
const WONDERS = ["Adaptação Elemental", "Arma Acoplada", "Arma Elemental", "Auxílio de Mira", "Caminho da Perfeição", "Canalizar Reparos",
    "Canhão Energético", "Dínamo de Mana", "Pernas Aprimoradas", "Reservatório Alquímico"];

const against = (type: string, property: "bonus" | "imunidade", value: string) => ({
    key: `system.tracos.resistencias.${type}.${property}`, value, mode: property === "bonus" ? 2 : 5,
});
const add = (key: string, value: string) => ({ key, value, mode: 2 });

function fallbackChassis(id: string, chassis: "ferro" | "dourado"): CatalogEntry {
    const name = `Chassi ${GOLEM_CHASSIS[chassis].name}`;
    const source = chassisSource(chassis);
    const system = { tipo: "racial", subtipo: "Golem", source, description: { value: "" } };
    return { uuid: id, name, type: "poder", source, subtype: "Golem", category: "racial", system, data: { name, type: "poder", system } };
}

export function addGolemCreationOptions(catalog: CharacterCatalog): void {
    catalog.origins.set(GOLEM_PURPOSE, { name: "Propósito de Criação", source: AWAKENED_GOLEM_SOURCE, skills: [], powers: [], regional: false });
    catalog.entries.set(FERRO_FALLBACK, fallbackChassis(FERRO_FALLBACK, "ferro"));
    catalog.entries.set(DOURADO_FALLBACK, fallbackChassis(DOURADO_FALLBACK, "dourado"));
}

function racialEntry(catalog: CharacterCatalog, name: string, subtype = "Golem") {
    return catalog.list(entry => entry.type === "poder" && entry.category === "racial" && normalize(entry.name) === normalize(name)
        && normalize(entry.subtype) === normalize(subtype) && /ameacas de arton|deuses de arton/.test(normalize(entry.source)) && !entry.data)[0];
}

function chassisEntry(catalog: CharacterCatalog, chassis: GolemChassis) {
    return racialEntry(catalog, CHASSIS_NAMES[chassis], chassis === "mashin" ? "Mashin" : "Golem")
        ?? catalog.entries.get(chassis === "dourado" ? DOURADO_FALLBACK : chassis === "ferro" ? FERRO_FALLBACK : "");
}

function energyEntry(catalog: CharacterCatalog, energy: GolemEnergy) {
    return racialEntry(catalog, elementalEnergy(energy) ? "Elemental" : GOLEM_ENERGIES[energy].name);
}

function cards(title: string, label: string, name: string, choices: CardOption[], selection: string | { selected: string[]; limit: number; groupLimits?: Record<string, number> },
    save: (picks: string[]) => void, back: boolean, validate?: (picks: string[]) => string | undefined) {
    return step({
        title: `Criar personagem · ${title}`, back,
        content: cardPicker(name, label, choices, selection), setup: wireCardPickers,
        save(data) { save(data.getAll(name).map(String)); },
        validate(data) {
            const picks = data.getAll(name).map(String);
            const count = typeof selection === "string" ? 1 : selection.limit;
            if (picks.length !== count || new Set(picks).size !== count
                || picks.some(id => !choices.some(option => option.value === id && !option.restriction))) {
                return count === 1 ? "Escolha uma opção disponível." : `Escolha ${count} opções diferentes disponíveis.`;
            }
            return validate?.(picks);
        },
    });
}

const sacredSpells = (catalog: CharacterCatalog) => [...new Map(catalog.list(entry => entry.type === "magia"
    && Number(entry.system.circulo) === 1 && ["div", "uni"].includes(entry.category))
    .map(entry => [normalize(entry.name), entry])).values()];

export function golemSteps(catalog: CharacterCatalog, race: () => CatalogEntry, selection: () => GolemSelection): Step[] {
    const when = (show: (back: boolean, choice: GolemSelection, kind: "golem" | "mashin") => ReturnType<Step["show"]>): Step => ({
        show(back) {
            const kind = awakenGolemKind(race());
            return kind ? show(back, selection(), kind) : Promise.resolve("skip");
        },
    });
    return [
        when((back, choice, kind) => {
            if (kind === "mashin") { choice.chassis = "mashin"; choice.size = "med"; return Promise.resolve("skip"); }
            const options = (Object.entries(GOLEM_CHASSIS) as [GolemChassis, typeof GOLEM_CHASSIS[GolemChassis]][])
                .map(([value, chassi]) => ({ value, label: chassi.name, source: chassisSource(value), powerType: "racial",
                    description: `${chassisAttributeText(value)}\n\n${chassi.description}`,
                    restriction: chassisEntry(catalog, value) ? undefined : "O documento deste chassi não está disponível no catálogo." }));
            return cards("Chassi do Golem", "Chassi", "golemChassis", options, choice.chassis ?? "", ([id]) => {
                if (choice.chassis === id) return;
                choice.chassis = id as GolemChassis;
                choice.attributes = undefined;
                choice.size = id === "mashin" ? "med" : undefined;
                if (choice.energy && !allowedGolemEnergy(choice.chassis, choice.energy)) choice.energy = undefined;
            }, back);
        }),
        when((back, choice) => choice.chassis === "mashin" ? Promise.resolve("skip") : cards("Tamanho do Golem", "Tamanho",
            "golemSize", [...SIZE_OPTIONS], choice.size ?? "med", ([id]) => { choice.size = id as GolemSize; }, back)),
        when((back, choice) => !flexibleChassis(choice.chassis) ? Promise.resolve("skip") : cards("Atributos do Chassi", "Bônus de +1",
            "golemAttributes", ATTRIBUTE_KEYS.map(value => ({ value, label: ATTRIBUTES[value] })),
            { selected: choice.attributes ?? [], limit: 2 }, ids => { choice.attributes = ids as Attribute[]; }, back)),
        when((back, choice) => cards("Fonte de Energia do Golem", "Fonte de energia", "golemEnergy",
            (Object.entries(GOLEM_ENERGIES) as [GolemEnergy, typeof GOLEM_ENERGIES[GolemEnergy]][]).map(([value, energy]) => ({
                value, label: energy.name, source: AWAKENED_GOLEM_SOURCE, description: energy.description, powerType: "racial",
                restriction: allowedGolemEnergy(choice.chassis, value) && energyEntry(catalog, value) ? undefined : "Fonte indisponível para este chassi.",
            })), choice.energy ?? "", ([id]) => {
                choice.energy = id as GolemEnergy;
                if (choice.energy !== "sagrada") choice.spell = undefined;
            }, back)),
        when((back, choice) => choice.energy !== "sagrada" ? Promise.resolve("skip") : cards("Magia da Fonte Sagrada", "Magia divina de 1º círculo",
            "golemSpell", spellCards(sacredSpells(catalog)), choice.spell ?? "", ([id]) => { choice.spell = id; }, back)),
    ];
}

export async function golemMashinStep(catalog: CharacterCatalog, choice: GolemSelection, skills: Option[], trained: string[], back: boolean) {
    if (choice.chassis !== "mashin") return "skip" as const;
    const options = skills.filter(skill => !trained.includes(skill.value)).map(skill => ({
        value: `skill:${skill.value}`, label: skill.label, group: "skill", source: "Perícia",
    }));
    const powers = WONDERS.flatMap(name => {
        const entry = racialEntry(catalog, name, "Mashin");
        if (!entry) return [];
        const unavailable = name === "Arma Elemental" && !elementalEnergy(choice.energy)
            || name === "Reservatório Alquímico" && choice.energy !== "alquimica" || name === "Canhão Energético";
        return [{ ...entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry), group: "power",
            restriction: unavailable ? "Requer uma fonte de energia compatível ou Arma Acoplada." : undefined }];
    });
    return cards("Perícias e Maravilhas do Mashin", "Perícias e maravilhas", "golemBenefits", [...options, ...powers], {
        selected: [...(choice.skills ?? []).map(key => `skill:${key}`), ...(choice.wonder ? [choice.wonder] : [])], limit: 2, groupLimits: { power: 1 },
    }, ids => {
        choice.skills = ids.filter(id => id.startsWith("skill:")).map(id => id.slice(6));
        choice.wonder = ids.find(id => !id.startsWith("skill:"));
    }, back, ids => ids.some(id => id.startsWith("skill:")) ? undefined : "Escolha pelo menos uma perícia.");
}

export function golemWonderStep(catalog: CharacterCatalog, choice: GolemSelection, trained: Option[], back: boolean) {
    if (normalize(catalog.entries.get(choice.wonder ?? "")?.name ?? "") !== "caminho da perfeicao") return Promise.resolve("skip" as const);
    return step({
        title: "Criar personagem · Caminho da Perfeição", back,
        content: select("golemWonderSkill", "Perícia treinada (+2)", trained, choice.wonderSkill ?? "", { required: true }),
        save(data) { choice.wonderSkill = String(data.get("golemWonderSkill") ?? ""); },
        validate() { if (!trained.some(skill => skill.value === choice.wonderSkill)) return "Escolha uma perícia treinada."; },
    });
}

export function golemGrants(catalog: CharacterCatalog, choice: GolemSelection): string[] {
    if (!choice.chassis) return [];
    return [chassisEntry(catalog, choice.chassis)?.uuid, choice.energy ? energyEntry(catalog, choice.energy)?.uuid : undefined, choice.wonder]
        .filter((id): id is string => Boolean(id));
}

export function golemReview(catalog: CharacterCatalog, choice: GolemSelection): string {
    if (!choice.chassis || !choice.energy) return "";
    return [`Chassi ${GOLEM_CHASSIS[choice.chassis].name}`, SIZE_OPTIONS.find(option => option.value === golemSize(choice))?.label,
        GOLEM_ENERGIES[choice.energy].name, catalog.entries.get(choice.spell ?? "")?.name].filter(Boolean).join(" · ");
}

function effect(item: ItemSource, changes: { key: string; value: string; mode: number }[]) {
    if (changes.length) (item.effects ??= []).push({ name: item.name, type: "base", transfer: true, disabled: false, flags: { tormenta20: { onuse: false } }, changes });
}

export function configureGolemGrant(item: ItemSource, id: string, race: CatalogEntry, choice: GolemSelection, catalog: CharacterCatalog): void {
    if (!awakenGolemKind(race) || !choice.chassis || item.type !== "poder") return;
    const chassis = choice.chassis;
    if (id === chassisEntry(catalog, chassis)?.uuid) {
        const profile = GOLEM_CHASSIS[chassis];
        item.name = `Chassi ${profile.name}`;
        item.system.source = chassisSource(chassis);
        item.system.description = { ...item.system.description, value: `<p><strong>${escapeHtml(chassisAttributeText(chassis))}</strong></p><p>${escapeHtml(profile.description)}</p>` };
        item.effects = [];
        if (golemMovement(chassis).ignoreEquipment) effect(item, ["ignora-armadura", "ignora-carga"].map(tag => add("system.attributes.movement.tags", tag)));
        if (chassis === "carne") effect(item, [add("system.tracos.ic.value", "metamorfose"), against("trevas", "imunidade", "true")]);
        if (chassis === "ferro") effect(item, [add("system.attributes.defesa.bonus", "2"), add("system.attributes.defesa.pda", "-2")]);
        if (chassis === "gelo") effect(item, [against("frio", "imunidade", "true"), against("fogo", "bonus", "10")]);
        if (chassis === "pedra") effect(item, ["corte", "fogo", "perfuracao"].map(type => against(type, "bonus", "5")));
        if (chassis === "dourado") {
            item.system.ativacao = { ...item.system.ativacao, custo: 1, execucao: "free" };
            item.system.alcance = "short";
            item.system.alvo = "1 criatura";
            item.system.rolls = [];
            (item.flags ??= {})[MODULE_ID] = { ...item.flags[MODULE_ID], [GOLDEN_CHASSIS_FLAG]: true };
        }
    }
    if (normalize(item.name) === "criatura artificial" && !item.effects?.length) {
        effect(item, [add("system.attributes.sentidos.value", "escuro"), ...["cansaco", "exausto", "fatigado", "metabolismo", "doente",
            "enjoado", "sangrando", "envenenado"].map(status => add("system.tracos.ic.value", status))]);
    }
    if (choice.energy && id === energyEntry(catalog, choice.energy)?.uuid) {
        const energy = choice.energy;
        item.name = `Fonte de Energia — ${GOLEM_ENERGIES[energy].name}`;
        if (elementalEnergy(energy) || energy === "vapor") effect(item, [against(energy === "vapor" ? "fogo" : energy, "imunidade", "true")]);
        if (choice.spell && energy === "sagrada") {
            const spell = catalog.entries.get(choice.spell);
            if (spell) {
                item.system.description = { ...item.system.description,
                    value: `<p><strong>Magia escolhida</strong> · ${escapeHtml(spell.name)}</p>${item.system.description?.value ?? ""}` };
                (item.flags ??= {})[MODULE_ID] = { ...item.flags[MODULE_ID], [GOLEM_SACRED_SPELL]: spell.name };
            }
        }
    }
    if (id === choice.wonder && choice.wonderSkill && normalize(item.name) === "caminho da perfeicao") {
        effect(item, [add(`system.pericias.${choice.wonderSkill}.bonus`, "2")]);
    }
}

export async function appendGolemSpell(catalog: CharacterCatalog, choice: GolemSelection, grants: ItemSource[]) {
    if (choice.energy !== "sagrada" || !choice.spell) return;
    const spell = await catalog.item(choice.spell);
    if (grants.some(item => item.type === "magia" && normalize(item.name) === normalize(spell.name))) return;
    spell._id = randomID();
    if (spell.system.resistencia) spell.system.resistencia.atributo = "sab";
    (spell.flags ??= {})[MODULE_ID] = { ...spell.flags[MODULE_ID], [GOLEM_SACRED_SPELL]: true, spellTradition: "div" };
    grants.push(spell);
}

export function storeGolemSelection(item: ItemSource, choice: GolemSelection) {
    if (choice.chassis) (item.flags ??= {})[MODULE_ID] = { ...item.flags[MODULE_ID], [GOLEM_SELECTION_FLAG]: choice };
}
