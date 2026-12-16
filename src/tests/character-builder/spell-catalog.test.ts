import { describe, expect, it } from "vitest";
import type { CatalogEntry } from "@/character-builder/catalog";
import { playerSpells, spellDisplayName } from "@/character-builder/spell-catalog";

function spell(name: string, pack: string, source: string, system = { tipo: "arc", escola: "evo" }): CatalogEntry {
    return { name, uuid: `Compendium.${pack}.Item.${name}`, source, type: "magia",
        subtype: "", category: system.tipo, system: { circulo: 1, ...system } };
}

describe("catálogo de magias do criador", () => {
    it("descarta habilidades de ameaça mesmo com fonte do livro e mantém magias publicadas em Ameaças de Arton", () => {
        const cospeChamas = spell("Cospe-chamas", "tormenta20.habilidades-de-criaturas", "Tormenta20 — Edição Jogo do Ano");
        const copiedThreat = { ...spell("Bola de Fogo", "tormenta20.habilidades-de-criaturas", "Jogo do Ano"), uuid: "Item.duplicate",
            compendiumSource: "Compendium.tormenta20.habilidades-de-criaturas.Item.Original" };
        const dart = spell("Dardo Gélido", "suplementos-de-arton.ameacas-de-arton", "Ameaças de Arton");
        const controlWind = spell("Controlar Ar", "tormenta20.magias", "Jogo do Ano");
        expect(playerSpells([cospeChamas, copiedThreat, dart, controlWind])).toEqual([dart]);
    });

    it("prefere a magia base a cópias e mantém o nome nativo necessário à automação", () => {
        const alternate = spell("Conjurar Mortos-Vivos", "suplementos-de-arton.ameacas-de-arton", "Ameaças de Arton");
        const necromancy = spell("Conjurar Mortos-Vivos", "tormenta20.magias", "Jogo do Ano");
        const dart = spell("Seta Infalível", "tormenta20.magias", "Jogo do Ano");
        expect(playerSpells([alternate, necromancy, dart])).toEqual([necromancy, dart]);
        expect(spellDisplayName(dart.name)).toBe("Seta Infalível de Talude");
    });

    it("corrige escola e tradição no catálogo sem alterar o documento original", () => {
        const distraction = spell("Distração Fugaz", "suplementos-de-arton.herois-de-arton", "Heróis de Arton", { tipo: "uni", escola: "ilu" });
        const destiny = spell("Alterar Destino", "tormenta20.magias", "Jogo do Ano", { tipo: "arc", escola: "abj" });
        const [illusion, divination] = playerSpells([distraction, destiny]);
        expect(illusion).toMatchObject({ category: "arc", system: { tipo: "arc", escola: "ilu" } });
        expect(divination).toMatchObject({ system: { escola: "adv" } });
        expect(distraction.category).toBe("uni");
        expect(destiny.system.escola).toBe("abj");
    });
});
