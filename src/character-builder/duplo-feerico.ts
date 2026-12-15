import { MODULE_ID } from "@/constants";
import type { CharacterCatalog, ItemSource } from "./catalog";
import { entryCard } from "./cards";
import { classPath } from "./class-decisions";
import { classAbilities, spellFitsClass } from "./choices";
import { normalize, type Attribute } from "./rules";

export const DUPLO_FEERICO_FLAG = "duploFeerico";

export const isDuploFeerico = (name: string) => normalize(name) === "duplo feerico";

// Variantes de Heróis de Arton e classes adicionais presentes nos compêndios.
const firstLevelAbilities: Record<string, string[]> = {
    alquimista: ["Engenhosidade", "Laboratório Pessoal"],
    atleta: ["Briga", "Façanha Atlética"],
    burgues: ["Meios de Produção", "Orgulho", "Poder Monetário"],
    capanga: ["Ataque Furtivo Brutal"],
    cruzado: ["Devoto Fiel", "Magias (Cruzado)", "Presente dos Deuses"],
    duelista: ["Duelo", "Insolência"],
    ermitao: ["Devoto Fiel", "Empatia Selvagem", "Magias (Ermitão)"],
    inovador: ["Do Bom e do Melhor", "Sequência Especial"],
    "machado de pedra": ["Fúria", "Grunhidos", "Machado de Pedra", "Tanga de Peles"],
    miragem: ["Dança da Areia", "Movimento Furtivo"],
    samurai: ["Arma Ancestral", "Código do Samurai", "Grito de Kiai"],
    santo: ["Abençoado", "Código do Herói", "Ladainha de Combate"],
    seteiro: ["Caminho do Atirador", "Marca da Presa", "Tiro de Supressão"],
    usurpador: ["Inimigo dos Deuses", "Magias (Usurpador)", "Usurpar"],
    vassalo: ["Baluarte", "Código de Honra", "Jovem Pajem", "Suserano"],
    ventanista: ["Charme", "Truques do Ofício"],
};

const donorCasting: Record<string, { type: "arc" | "div"; attribute: Attribute }> = {
    arcanista: { type: "arc", attribute: "int" },
    bardo: { type: "arc", attribute: "car" },
    clerigo: { type: "div", attribute: "sab" },
    cruzado: { type: "div", attribute: "sab" },
    druida: { type: "div", attribute: "sab" },
    ermitao: { type: "div", attribute: "sab" },
    frade: { type: "div", attribute: "sab" },
    magimarcialista: { type: "arc", attribute: "car" },
    mistico: { type: "arc", attribute: "sab" },
    necromante: { type: "arc", attribute: "int" },
    usurpador: { type: "div", attribute: "car" },
};

export function duploAbilities(catalog: CharacterCatalog, ownClass: string, ownPath: string) {
    const excluded = new Set([normalize(ownClass)]);
    if (normalize(catalog.entries.get(ownPath)?.name ?? "") === "caminho do arcanista: necromante") excluded.add("necromante");
    const classes = new Map(catalog.list(entry => entry.type === "classe").map(entry => [normalize(entry.name), entry.name]));
    const abilities = catalog.list(entry => entry.type === "poder" && entry.category === "ability");
    return [...classes].filter(([key]) => !excluded.has(key)).flatMap(([key, className]) => {
        const options = new Set(classAbilities(catalog, className, 1));
        for (const name of firstLevelAbilities[key] ?? []) {
            const entry = abilities.find(item => normalize(item.name) === normalize(name) && (normalize(item.subtype) === key
                || key === "samurai" && name === "Código do Samurai" && !item.subtype));
            if (entry) options.add(entry.uuid);
        }
        if (key === "mistico" && ![...options].some(id => normalize(catalog.entries.get(id)?.name ?? "") === "magias")) {
            const spells = abilities.find(entry => entry.name === "Magias" && !entry.subtype && /afinidade/i.test(entry.system.description?.value ?? ""));
            if (spells) options.add(spells.uuid);
        }
        if (key === "arcanista" || key === "necromante") {
            const paths = classPath(catalog, "Arcanista", 1)?.entries ?? [];
            for (const entry of paths) {
                const necromancer = normalize(entry.name).endsWith(": necromante");
                if (key === "arcanista" && (!necromancer || !classes.has("necromante")) || key === "necromante" && necromancer) options.add(entry.uuid);
            }
        }
        return [...options].map(id => {
            const entry = catalog.entries.get(id)!;
            const casting = /^magias(?: \(|$)/.test(normalize(entry.name)) ? donorCasting[key] : undefined;
            const label = entry.name.replace(/^Magias \(.+\)$/, "Magias");
            const card = entryCard({ value: id, label, source: `${className} · ${entry.source}` }, entry);
            return { id, className, casting, card: { ...card,
                name: `${label} ${className}`,
                description: casting ? "Aprenda uma magia de 1º círculo e ganhe +1 PM pelo Duplo Feérico." : card.description,
            } };
        });
    }).sort((a, b) => a.card.label.localeCompare(b.card.label, "pt-BR") || a.className.localeCompare(b.className, "pt-BR"));
}

export type DuploAbility = ReturnType<typeof duploAbilities>[number];

export function duploSpells(catalog: CharacterCatalog, ability: DuploAbility, ownClass: string) {
    const casting = ability.casting;
    if (!casting) return [];
    const necromancer = normalize(ability.className) === "necromante";
    const entries = catalog.list(entry => spellFitsClass(entry, casting.type, 1, "", "")
        || necromancer && entry.type === "magia" && Number(entry.system.circulo) === 1 && entry.category === "div" && entry.system.escola === "nec");
    const eligible = entries.filter(entry => (!necromancer || entry.system.escola === "nec")
        && (normalize(ownClass) !== "mistico" || normalize(entry.name) !== "criar elementos"));
    return [...new Map(eligible.map(entry => [normalize(entry.name), entry])).values()];
}

export function applyDuploAbility(item: ItemSource, ability: DuploAbility) {
    item.flags = { ...item.flags, [MODULE_ID]: {
        ...item.flags?.[MODULE_ID], [DUPLO_FEERICO_FLAG]: { className: ability.className, level: 1 },
    } };
    if (ability.casting) {
        item.system.description = { ...item.system.description, value: "<p>Duplo Feérico. Esta habilidade ensina uma magia de 1º círculo e concede +1 PM.</p>" };
        item.effects = [{
            name: "Duplo Feérico · Magias", type: "base", transfer: true, disabled: false, flags: { tormenta20: { onuse: false } },
            changes: [{ key: "system.attributes.pm.bonus.total", mode: 2, value: "1" }],
        }];
        return;
    }
    const classKey = normalize(ability.className).replace(/\s+/g, "-");
    for (const effect of item.effects ?? []) {
        if (!Array.isArray(effect.changes)) continue;
        for (const change of effect.changes) {
            if (typeof change.value === "string") change.value = change.value
                .replace(/@nvl\.([\w-]+)/g, (token: string, key: string) => key === classKey ? "1" : token)
                .replace(/@nivel\b/g, "1");
        }
    }
}
