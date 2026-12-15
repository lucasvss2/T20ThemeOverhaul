import { describe, expect, it } from "vitest";
import { MODULE_ID } from "@/constants";
import { CharacterCatalog, type CatalogEntry, type ItemSource } from "@/character-builder/catalog";
import { applyDuploAbility, DUPLO_FEERICO_FLAG, duploAbilities, duploSpells } from "@/character-builder/duplo-feerico";

function item(name: string, type: string, subtype = "", category = ""): CatalogEntry {
    return { uuid: `${type}:${subtype}:${name}`, name, type, subtype, category, source: "Compêndio", system: {} };
}

function spell(name: string, tradition: string, circle: number): CatalogEntry {
    return { ...item(name, "magia", "", tradition), system: { circulo: circle, escola: "abj" } };
}

function makeCatalog(...entries: CatalogEntry[]) {
    const catalog = new CharacterCatalog();
    for (const entry of entries) catalog.entries.set(entry.uuid, entry);
    return catalog;
}

describe("Duplo Feérico", () => {
    it("oferece habilidades de 1º nível de outras classes e variantes", () => {
        const path = item("Caminho do Arcanista: Feiticeiro", "poder", "Arcanista", "ability");
        const catalog = makeCatalog(...["Arcanista", "Bucaneiro", "Guerreiro", "Duelista", "Vassalo", "Treinador"].map(name => item(name, "classe")),
            path, item("Magias (Arcanista)", "poder", "Arcanista", "ability"),
            item("Audácia", "poder", "Bucaneiro", "ability"), item("Insolência", "poder", "Bucaneiro", "ability"),
            item("Esquiva Sagaz", "poder", "Bucaneiro", "ability"), item("Ataque Especial", "poder", "Guerreiro", "ability"),
            item("Duelo", "poder", "Duelista", "ability"), item("Baluarte", "poder", "Vassalo", "ability"),
            item("Lorde: Caminho do Governante", "poder", "Vassalo", "ability"), item("Melhor Amigo", "poder", "Treinador", "ability"),
            item("Tipo: Animal", "poder", "Treinador", "ability"), item("Poder Genérico", "poder", "Bucaneiro", "classe"));
        expect(duploAbilities(catalog, "Arcanista", path.uuid).map(ability => ability.card.label))
            .toEqual(["Ataque Especial", "Audácia", "Baluarte", "Duelo", "Insolência", "Melhor Amigo"]);
        expect(duploAbilities(catalog, "Bucaneiro", "").map(ability => ability.card.label)).toContain(path.name);
    });

    it("oferece apenas as magias de 1º círculo da tradição emprestada e troca o bônus de atributo por +1 PM", () => {
        const divine = item("Magias (Clérigo)", "poder", "Clérigo", "ability");
        const catalog = makeCatalog(item("Clérigo", "classe"), divine, spell("Curar Ferimentos", "div", 1),
            spell("Escudo da Fé", "uni", 1), spell("Adaga Mental", "arc", 1), spell("Segunda", "div", 2));
        const [ability] = duploAbilities(catalog, "Arcanista", "");
        expect(ability.casting).toEqual({ type: "div", attribute: "sab" });
        expect(duploSpells(catalog, ability, "Arcanista").map(entry => entry.name)).toEqual(["Curar Ferimentos", "Escudo da Fé"]);
        const source: ItemSource = { ...divine, effects: [{ changes: [{ key: "system.attributes.pm.atributos.sab", value: "true" }] }] };
        applyDuploAbility(source, ability);
        expect(source.effects).toMatchObject([{ transfer: true, changes: [{ key: "system.attributes.pm.bonus.total", value: "1" }] }]);
        expect(source.flags?.[MODULE_ID]?.[DUPLO_FEERICO_FLAG]).toEqual({ className: "Clérigo", level: 1 });
    });

    it("usa o nível 1 para o doador e preserva outras referências nas fórmulas da habilidade", () => {
        const attack = item("Ataque Especial", "poder", "Guerreiro", "ability");
        const [ability] = duploAbilities(makeCatalog(item("Guerreiro", "classe"), attack), "Bucaneiro", "");
        const source: ItemSource = { ...attack, effects: [{ changes: [{ key: "roll", value: "@nvl.guerreiro + @for + @nivel + @nvl.bucaneiro" }] }] };
        applyDuploAbility(source, ability);
        expect(source.effects).toEqual([{ changes: [{ key: "roll", value: "1 + @for + 1 + @nvl.bucaneiro" }] }]);
    });
});
