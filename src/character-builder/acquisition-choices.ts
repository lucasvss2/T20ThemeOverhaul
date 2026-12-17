import { MODULE_ID } from "@/constants";
import { isWeaponProficient } from "@/t20-fixes/proficiencia";
import { T20_SKILLS } from "@/hidden-test/skills";
import { cardPicker, entryCard, wireCardPickers, type CardOption } from "./cards";
import type { CatalogEntry, CharacterCatalog, ItemSource } from "./catalog";
import { escapeHtml, step, type Step } from "./dialog";
import { originTrades } from "./origin-rules";
import { normalize } from "./rules";
import { playerSpells } from "./spell-catalog";
import { ACQUIRED_SKILL_EFFECT, BEAR_TOTEM, MASTERY_EFFECT, POWER_SPELL_SOURCE, WEAPON_FOCUS } from "./acquisition-effects";

export const acquisitionKinds = ["expert", "mastery", "distortion", "totem", "weapon", "spark", "tattoo", "song", "resistance", "military", "friend"] as const;
type Kind = typeof acquisitionKinds[number];
export type AcquisitionSelections = Record<string, string[]>;

export interface AcquisitionSpell {
    id: string;
    name: string;
    circle: number;
    school: string;
}

export interface AcquisitionContext {
    trained: ReadonlySet<string>;
    skillLabels?: Record<string, string>;
    intelligence: number;
    proficiencies: readonly string[];
    namedWeapons?: string;
    powers?: readonly string[];
    spells: readonly AcquisitionSpell[];
    focusedWeapons?: readonly { id: string; name: string }[];
    actorId?: string;
}

const seaSpells = new Set(["amedrontar", "comando", "despedacar", "enfeiticar", "hipnotismo", "sono"]);
const resistanceOptions: CardOption[] = [
    { value: "frio", label: "Frio · Água" }, { value: "eletricidade", label: "Eletricidade · Ar" },
    { value: "fogo", label: "Fogo" }, { value: "acido", label: "Ácido · Terra" },
    { value: "luz", label: "Luz" }, { value: "trevas", label: "Trevas" },
];
const militaryOptions: CardOption[] = [
    { value: "pes", label: "Armaduras pesadas" }, { value: "fogo", label: "Armas de fogo" },
    { value: "marcial", label: "Armas marciais" }, { value: "esc", label: "Escudos" }, { value: "exotica", label: "Armas exóticas" },
];

const totems = {
    Coruja: "Orientação", Corvo: "Visão Mística", Falcão: "Detectar Ameaças", Grifo: "Primor Atlético",
    Lobo: "Concentração de Combate", Raposa: "Imagem Espelhada", Tartaruga: "Armadura Arcana", Urso: "Vitalidade Fantasma",
};

export function acquisitionKind(name: string, subtype = ""): Kind | undefined {
    switch (normalize(name)) {
        case "especialista": return "expert";
        case "maestria em pericia": return "mastery";
        case "distorcao necrotica": return "distortion";
        case "totem espiritual": return "totem";
        case "foco em arma": return "weapon";
        case "centelha magica": return "spark";
        case "tatuagem mistica": return "tattoo";
        case "cancao dos mares": return "song";
        case "resistencia elemental": return normalize(subtype) === "qareen" ? "resistance" : undefined;
        case "armas e espolios": return "military";
        case "poder da amizade": return "friend";
    }
}

export function catalogSpell(entry: CatalogEntry): AcquisitionSpell {
    return { id: entry.uuid, name: entry.name, circle: Number(entry.system.circulo), school: entry.system.escola };
}

function firstCircle(catalog: CharacterCatalog) {
    const spells = playerSpells(catalog.entries.values()).filter(entry => Number(entry.system.circulo) === 1
        && ["arc", "div", "uni"].includes(entry.category));
    return [...new Map(spells.map(entry => [normalize(entry.name), entry])).values()];
}

function spellCard(entry: CatalogEntry): CardOption {
    return entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry);
}

export function acquisitionOptions(kind: Kind, catalog: CharacterCatalog, context: AcquisitionContext): { label: string; count: number; options: CardOption[] } {
    switch (kind) {
        case "expert":
        case "mastery": {
            const skills = [...T20_SKILLS.map(({ key, label }) => ({ value: key, label })), ...originTrades];
            const labels = new Map(skills.map(skill => [skill.value, skill.label]));
            const options = [...context.trained].filter(id => !["luta", "pont", "ofic"].includes(id))
                .filter(id => labels.has(id) || id.startsWith("trade:") || context.skillLabels?.[id])
                .map(value => ({ value, label: labels.get(value) ?? context.skillLabels?.[value] ?? `Ofício: ${value.slice(6)}` }))
                .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
            const count = Math.min(options.length, Math.max(kind === "expert" ? 1 : 0, context.intelligence));
            return { label: "Perícias treinadas", count, options };
        }
        case "distortion": {
            const options = context.spells.filter(spell => spell.circle === 1 && spell.school !== "nec")
                .map(spell => ({ value: spell.id, label: spell.name }));
            return { label: "Magia de 1º círculo para transformar em Necromancia", count: options.length ? 1 : 0, options };
        }
        case "totem": {
            const entries = firstCircle(catalog);
            const options = Object.entries(totems).flatMap(([animal, name]) => {
                const entry = entries.find(spell => normalize(spell.name) === normalize(name));
                return entry ? [{ ...spellCard(entry), label: animal, source: entry.name }] : [];
            });
            return { label: "Animal do totem", count: 1, options };
        }
        case "weapon": {
            const actor = { type: "character", system: { tracos: { profArmas: { value: [...context.proficiencies], custom: context.namedWeapons } } },
                items: { contents: (context.powers ?? []).map(name => ({ name, type: "poder" })) } };
            const entries = catalog.list(entry => entry.type === "arma"
                && !entry.system.magico && !Object.values(entry.system.upgrades ?? {}).some(Boolean)
                && !/\.equipamentos-magicos\.Item\./.test(entry.compendiumSource ?? entry.uuid)
                && isWeaponProficient(actor, { ...entry, uuid: entry.uuid })
                && !context.focusedWeapons?.some(weapon => weapon.id === entry.uuid || weapon.name === normalize(entry.name)));
            const options = [...new Map(entries.map(entry => [normalize(entry.name), spellCard(entry)])).values()];
            return { label: "Arma com que você tem proficiência", count: 1, options };
        }
        case "spark": return { label: "Magia de 1º círculo", count: 1, options: firstCircle(catalog).map(spellCard) };
        case "tattoo": return { label: "Magia da tatuagem", count: 1, options: firstCircle(catalog).map(spellCard) };
        case "song": return { label: "Magias da Canção dos Mares", count: 2,
            options: firstCircle(catalog).filter(entry => seaSpells.has(normalize(entry.name))).map(spellCard) };
        case "resistance": return { label: "Resistência 10 ao elemento escolhido", count: 1, options: resistanceOptions };
        case "military": {
            const options = militaryOptions.filter(({ value }) => !context.proficiencies.includes(value)
                && (value !== "exotica" || context.proficiencies.includes("marcial")));
            return { label: "Proficiência concedida", count: Number(options.length > 0), options };
        }
        case "friend": {
            const options = (typeof game === "undefined" ? [] : game.actors?.contents ?? []).filter(actor => actor.type === "character" && actor.id !== context.actorId)
                .map(actor => ({ value: actor.id, label: actor.name }));
            return { label: "Amigo de fé", options: [...options, { value: "later", label: "Vincular pela ficha quando o amigo estiver disponível" }], count: 1 };
        }
    }
}

export function acquisitionSteps(catalog: CharacterCatalog, title: string, powers: () => readonly string[],
    context: () => AcquisitionContext, selections: () => AcquisitionSelections, save: () => void, close?: string): Step[] {
    return acquisitionKinds.flatMap(kind => (kind === "song" ? [0, 1] : [0]).map(position => ({ show: async (back: boolean) => {
        const power = [...new Set(powers())].filter(id => {
            const entry = catalog.entries.get(id);
            return entry?.type === "poder" && acquisitionKind(entry.name, entry.subtype) === kind;
        })[position];
        if (!power) return "skip";
        const entry = catalog.entries.get(power)!;
        const { label, count, options } = acquisitionOptions(kind, catalog, context());
        if (!count) { selections()[power] = []; save(); return "skip"; }
        const selected = selections()[power] ?? [];
        return step({ title: `${title} · ${entry.name}${position ? " · poder concedido" : ""}`, back, close,
            content: cardPicker("acquisition", label, options, count === 1 ? selected[0] ?? "" : { selected, limit: count }),
            setup: wireCardPickers,
            validate(data) {
                const values = new Set(data.getAll("acquisition"));
                if (values.size !== count || [...values].some(id => !options.some(option => option.value === id))) {
                    return `Selecione ${count} ${count === 1 ? "opção elegível" : "opções elegíveis"}.`;
                }
            },
            save(data) { selections()[power] = data.getAll("acquisition").map(String); save(); },
        });
    } })));
}

export interface SchoolChange { id: string; previous: string }

export async function configureAcquisition(args: {
    catalog: CharacterCatalog; power: ItemSource; selections: string[] | undefined; context: AcquisitionContext;
    grants: ItemSource[]; nextId(): string; findSpell(id: string): { id: string; school: string; pending?: ItemSource } | undefined;
}): Promise<SchoolChange | undefined> {
    const { catalog, power, selections, context, grants, findSpell, nextId } = args;
    const kind = acquisitionKind(power.name, power.system.subtipo);
    if (!kind) return;
    const { count, options } = acquisitionOptions(kind, catalog, context);
    const selected = [...new Set(selections)].map(id => options.find(option => option.value === id));
    if (selected.length !== count || selected.some(option => !option)) throw new Error(`Revise a escolha de ${power.name}.`);
    const picks = selected as CardOption[];
    const pick = picks[0];
    if (!pick) {
        if (kind === "expert" || kind === "mastery") power.effects = [];
        return;
    }
    const label = kind === "totem" ? `${pick.label} · ${pick.source}` : picks.map(option => option.label).join(", ");
    const flags = (power.flags ??= {})[MODULE_ID] ??= {};
    flags.powerOptionLabel = label;
    power.system.description = { ...power.system.description,
        value: `<p><strong>Escolha:</strong> ${escapeHtml(label)}</p>${power.system.description?.value ?? ""}` };
    if (kind === "expert" || kind === "mastery") {
        power.effects = [{
            name: kind === "mastery" ? MASTERY_EFFECT : power.name, type: "base", transfer: true, disabled: true,
            flags: { tormenta20: { onuse: true, skill: true, custo: "1", aumenta: false },
                [MODULE_ID]: { [ACQUIRED_SKILL_EFFECT]: picks.map(option => option.value) } },
            changes: [{ key: "roll", mode: kind === "expert" ? 2 : 5, value: kind === "expert" ? "@treino" : "10" }],
        }];
    }
    if (kind === "weapon") {
        power.effects = [];
        flags[WEAPON_FOCUS] = { id: pick.value, name: normalize(pick.label) };
    }
    if (kind === "distortion") {
        const target = findSpell(pick.value);
        if (!target) throw new Error("A magia de Distorção Necrótica deixou de estar disponível.");
        flags.distortedSpell = target.id;
        if (target.pending) target.pending.system.escola = "nec";
        else return { id: target.id, previous: target.school };
    }
    if (kind === "resistance") {
        flags.qareenResistanceElement = pick.value;
        power.effects = [{ name: power.name, type: "base", transfer: true, disabled: false,
            changes: [{ key: `system.tracos.resistencias.${pick.value}.bonus`, mode: 2, value: "10", priority: 20 }] }];
    }
    if (kind === "military") {
        const trait = ["pes", "esc"].includes(pick.value) ? "profArmaduras" : "profArmas";
        power.effects = [{ name: power.name, type: "base", transfer: true, disabled: false,
            changes: [{ key: `system.tracos.${trait}.value`, mode: 2, value: pick.value }] }];
    }
    if (kind === "friend") {
        power.effects = [];
        if (pick.value !== "later") flags.minorFaithFriend = pick.value;
    }
    if (kind === "spark" || kind === "totem" || kind === "tattoo" || kind === "song") {
        if (kind !== "totem") power.effects = [];
        for (const chosen of picks) {
            const spell = await catalog.item(chosen.value);
            spell._id = nextId();
            spell.system.resistencia = { ...spell.system.resistencia, atributo: kind === "tattoo" || kind === "song" ? "car" : "sab" };
            const spellFlags = (spell.flags ??= {})[MODULE_ID] ??= {};
            spellFlags[POWER_SPELL_SOURCE] = power._id;
            spellFlags.spellTradition = spell.system.tipo === "div" || chosen.label === "Coruja" ? "div" : "arc";
            if (kind === "totem" && chosen.label === "Urso") spellFlags[BEAR_TOTEM] = true;
            if (kind === "tattoo") {
                flags.mysticTattoo = { spellId: spell._id, relearned: false };
                spellFlags.mysticTattooSpell = true;
            }
            if (kind === "song") spellFlags.relearnableMinorSpell = true;
            grants.push(spell);
        }
    }
}
