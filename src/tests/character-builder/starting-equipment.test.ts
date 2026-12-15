import { describe, expect, it } from "vitest";
import type { CatalogEntry } from "@/character-builder/catalog";
import { emptyEquipment, equipmentForClass, selectedKit } from "@/character-builder/equipment-market";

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
        const untaggedMagic = weapon("Arma do compêndio mágico", `${magicPack}semEncanto`);
        const importedMagic = weapon("Cópia de arma mágica", "Item.copia", {}, `${magicPack}semEncanto`);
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
        const superior = weapon("Katana de mitral", "Item.katanaMitral", { proficiencia: "exotica", upgrades: { material: "mithril" } });
        const { slots } = equipmentForClass([katana, superior], "Lutador", false, "Gladiador");
        expect(slots.map(({ key, entries }) => [key, entries.map(entry => entry.name)])).toEqual([["origin", ["Katana"]]]);
    });
});
