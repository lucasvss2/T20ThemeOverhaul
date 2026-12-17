import { MODULE_ID } from "@/constants";
import type { CharacterCatalog, ItemSource } from "@/character-builder/catalog";
import { ACQUIRED_SKILL_EFFECT, POWER_SPELL_SOURCE } from "@/character-builder/acquisition-effects";
import { normalize } from "@/character-builder/rules";
import { minorDeity } from "./minor-catalog";
import { SWORD_GOD, SWORD_GOD_DESCRIPTION, SWORD_GOD_POWER_KEY } from "./sword-god";

export const MINOR_SPELL = "minorGrantedSpell";
export const MINOR_FEATS = "minorDevotionFeat";

export function relearnableGrantedSpells(items: readonly FoundryItem[]): Set<string> {
    const spells = items.filter(item => item.type === "magia");
    return new Set(spells.flatMap(spell => {
        const flags = spell.flags?.[MODULE_ID];
        const name = normalize(spell.name);
        const granted = flags?.[MINOR_SPELL] || flags?.relearnableMinorSpell || flags?.mysticTattooSpell;
        return granted && !spells.some(other => other.id !== spell.id && normalize(other.name) === name) ? [name] : [];
    }));
}

const spellGrants: Record<string, { names: string[]; attribute?: string; restriction?: "masked" | "aquatic" }> = {
    "mascara mistica": { names: ["Disfarce Ilusório", "Proteção Divina"], restriction: "masked" },
    "cancao divina": { names: ["Despedaçar"] },
    "alimento da alma": { names: ["Abençoar Alimentos"] },
    "fisgar coracoes": { names: ["Enfeitiçar"], attribute: "car" },
    "toque pestilento": { names: ["Infligir Ferimentos"] },
    "mar aberto": { names: ["Caminhos da Natureza"], restriction: "aquatic" },
};

function minorSource(item: ItemSource): boolean {
    return item.system.tipo === "concedido" && /\.guia-de-deuses-menores\.Item\./.test(String(item._stats?.compendiumSource ?? ""));
}

export function isFearEffect(description: string | undefined): boolean {
    const plain = normalize((description ?? "").replace(/<[^>]*>/g, " "));
    return /efeito(?:s)? de medo|\b(?:abalad|apavorad)[oa]s?\b|\b(?:amedronta|terror)\b/.test(plain);
}

export function normalizeMinorPower(item: ItemSource): void {
    const key = normalize(item.name);
    if (item.system.tipo === "concedido" && key === SWORD_GOD_POWER_KEY
        && (minorSource(item) || minorDeity(item.system.subtipo)?.name === SWORD_GOD)) {
        item.system.subtipo = SWORD_GOD;
        item.system.description = { ...item.system.description, value: `<p>${SWORD_GOD_DESCRIPTION}</p>` };
        item.effects = item.effects?.filter(effect => normalize(String(effect.name ?? "")) !== SWORD_GOD_POWER_KEY);
    }
    if (!minorSource(item)) return;
    if (key === "medo verdadeiro" || key === "dominio do medo") item.name = "Domínio do Medo";
    if (key === "despertar do gigante") {
        item.system.ativacao = { ...item.system.ativacao, execucao: "move", custo: 3 };
        item.effects = [];
    }
    if (key === "revoada de texugos") {
        item.system.subtipo = "Tukala";
        item.system.ativacao = { ...item.system.ativacao, execucao: "move", custo: 3 };
    }
    if (key === "manha da cidade") item.effects = [{
        name: "Manha da Cidade (em uma comunidade)", type: "base", transfer: true, disabled: true,
        flags: { tormenta20: { onuse: true, skill: true, custo: "0", aumenta: false },
            [MODULE_ID]: { [ACQUIRED_SKILL_EFFECT]: ["conh", "inve", "ladi", "nobr"], minimumSkillBonus: 1 } },
        changes: [{ key: "roll", mode: 2, value: "max(1, @sab)" }],
    }];
    if (spellGrants[key]) {
        item.effects = item.effects?.filter(effect => !Number((effect.flags as { tormenta20?: { custo?: number } } | undefined)?.tormenta20?.custo));
    }
    if (key === "natureza gloriosa") item.system.ativacao = { ...item.system.ativacao, custo: 2 };
    if (key === "polvora sagrada") {
        item.system.ativacao = { ...item.system.ativacao, custo: 1 };
        item.effects = [];
    }
    if (spellGrants[key] || ["dominio do medo", "medo verdadeiro", "despertar do gigante", "revoada de texugos", "natureza gloriosa"].includes(key)) {
        ((item.flags ??= {})[MODULE_ID] ??= {})[MINOR_FEATS] = key === "medo verdadeiro" ? "dominio do medo" : key;
    }
}

export function minorTraining(powers: readonly ItemSource[]): string[] {
    return powers.some(power => power.flags?.[MODULE_ID]?.[MINOR_FEATS] === "alimento da alma") ? ["cozi"] : [];
}

export async function appendMinorSpells(catalog: CharacterCatalog, power: ItemSource, grants: ItemSource[], nextId: () => string): Promise<void> {
    const config = spellGrants[power.flags?.[MODULE_ID]?.[MINOR_FEATS]];
    if (!config) return;
    for (const name of config.names) {
        const entry = catalog.list(candidate => candidate.type === "magia" && normalize(candidate.name) === normalize(name))[0];
        if (!entry) throw new Error(`A magia ${name} de ${power.name} não está disponível no catálogo.`);
        const spell = await catalog.item(entry.uuid);
        spell._id = nextId();
        spell.system.resistencia = { ...spell.system.resistencia, atributo: config.attribute ?? "sab" };
        if (config.restriction === "masked") spell.system.alvo = "você";
        if (config.attribute === "car") spell.system.ativacao = { ...spell.system.ativacao, condicao: "Apenas concentração, sem gestos ou palavras" };
        const flags = (spell.flags ??= {})[MODULE_ID] ??= {};
        flags[POWER_SPELL_SOURCE] = power._id;
        flags[MINOR_SPELL] = { power: power.flags![MODULE_ID][MINOR_FEATS], restriction: config.restriction };
        flags.spellTradition = spell.system.tipo === "arc" ? "arc" : "div";
        grants.push(spell);
    }
}
