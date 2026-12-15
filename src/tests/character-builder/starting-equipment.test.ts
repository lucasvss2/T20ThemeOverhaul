import { describe, expect, it } from "vitest";
import type { CatalogEntry } from "@/character-builder/catalog";
import { emptyEquipment, equipmentCategory, equipmentForClass, selectedKit } from "@/character-builder/equipment-market";

const corePack = "Compendium.tormenta20.equipamentos.Item.";
const magicPack = "Compendium.tormenta20.equipamentos-magicos.Item.";

function weapon(name: string, uuid: string, system: CatalogEntry["system"] = {}, compendiumSource?: string): CatalogEntry & { compendiumSource?: string } {
    return { uuid, name, type: "arma", source: "Tormenta20 — Edição Jogo do Ano", category: "", subtype: "", compendiumSource,
        system: { proficiencia: "marcial", upgrades: { melhoria1: "", material: "", encanto1: "" }, ...system } };
}

describe("armas gratuitas na criação de personagens", () => {
    it("oferece armas comuns nos espaços de classe e origem, mesmo quando armas especiais citam o Jogo do Ano", () => {
        const common = weapon("Espada longa", `${corePack}espada`);
        const bow = weapon("Arco do Poder", `${magicPack}arco`, { upgrades: { encanto1: "formidable" } });
        const avalanche = weapon("Avalanche", `${magicPack}avalanche`, { upgrades: { material: "everlasting-ice", melhoria1: "specialmaterial" } });
        const superior = weapon("Dente do Leviatã", "Compendium.suplementos-de-arton.deuses-de-arton.Item.dente", { upgrades: { melhoria1: "balanced", melhoria2: "pungent" } });
        const untaggedMagic = weapon("Alabarda", `${magicPack}semEncanto`);
        const importedMagic = weapon("Arco longo", "Item.copia", {}, `${magicPack}semEncanto`);
        const shieldAttack = weapon("Escudo leve (Arma)", `${corePack}escudo`);
        const { slots, defaults } = equipmentForClass([bow, common, avalanche, superior, untaggedMagic, importedMagic, shieldAttack], "Guerreiro", false, "Soldado");

        expect(slots.map(({ key, entries }) => [key, entries.map(entry => entry.name)])).toEqual([
            ["martial", ["Espada longa"]], ["origin", ["Espada longa"]],
        ]);
        const draft = emptyEquipment();
        draft.picks.origin = bow.uuid;
        expect(selectedKit(slots, defaults, draft).map(line => line.entry.name)).toEqual(["Espada longa", "Espada longa"]);
    });

    it("preserva armas exóticas comuns do Gladiador e remove versões com material especial", () => {
        const katana = weapon("Katana", `${corePack}katana`, { proficiencia: "exotica" });
        const superior = weapon("Katana", "Item.katanaMitral", { proficiencia: "exotica", upgrades: { material: "mithril" } });
        const { slots } = equipmentForClass([katana, superior], "Lutador", false, "Gladiador");
        expect(slots.map(({ key, entries }) => [key, entries.map(entry => entry.name)])).toEqual([["origin", ["Katana"]]]);
    });

    it("usa a tabela 3-3 para separar armas comuns de esotéricos e itens improvisados", () => {
        const dagger = weapon("Adaga", `${corePack}adaga`, { proficiencia: "simples", alcance: "short" });
        const bow = weapon("Arco curto", `${corePack}arcoCurto`, { proficiencia: "simples", alcance: "medium" });
        const staff = weapon("Cajado Arcano", `${corePack}cajadoArcano`, { proficiencia: "simples" });
        const tool = weapon("Martelo de carne", `${corePack}marteloDeCarne`, { proficiencia: "simples" });
        const stock = [dagger, bow, staff, tool];
        const { slots } = equipmentForClass(stock, "Guerreiro", false, "Capanga");

        expect(slots.map(({ key, entries }) => [key, entries.map(entry => entry.name)])).toEqual([
            ["simple", ["Adaga", "Arco curto"]], ["origin", ["Adaga"]],
        ]);
        expect(equipmentCategory(staff)).toBe("Esotéricos");
    });

    it("limita as armaduras gratuitas às opções do kit e inclui escudo leve para a classe proficiente", () => {
        const names = ["Armadura acolchoada", "Armadura de couro", "Couro batido", "Gibão de peles", "Couraça",
            "Brunea", "Cota de malha", "Loriga segmentada", "Meia armadura", "Armadura completa", "Escudo leve", "Escudo pesado"];
        const armors = names.map((name, index): CatalogEntry => ({
            ...weapon(name, `${corePack}armor${index}`), type: "equipamento", category: index < 5 ? "leve" : index < 10 ? "pesada" : "escudo",
        }));
        const soldier = equipmentForClass(armors, "Guerreiro", false, "Soldado");
        const bard = equipmentForClass(armors, "Bardo", false, "Personalizada");

        expect(soldier.slots[0].entries.map(entry => entry.name)).toEqual(["Armadura de couro", "Couro batido", "Gibão de peles", "Brunea"]);
        expect(soldier.defaults.map(line => line.entry.name)).toEqual(["Escudo leve"]);
        expect(bard.slots[0].entries.map(entry => entry.name)).toEqual(["Armadura de couro", "Couro batido", "Gibão de peles"]);
        expect(equipmentForClass(armors, "Arcanista", false, "Personalizada").slots).toEqual([]);
    });
});
