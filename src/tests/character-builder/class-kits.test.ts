import { describe, expect, it } from "vitest";
import type { CatalogEntry } from "@/character-builder/catalog";
import { alchemySelection, classEquipmentLines } from "@/character-builder/class-equipment";
import { abilityProficiencies, classProficiencies, initialClass, proficiencyUpdates, STONE_WEAPONS } from "@/character-builder/class-proficiencies";
import { emptyEquipment, equipmentAccount, equipmentForClass, equipmentLineUpgradeCost } from "@/character-builder/equipment-market";

const stockEntry = (name: string, type: string, category: string, price: number): CatalogEntry => ({
    uuid: `Compendium.tormenta20.equipamentos.Item.${name}`, name, type, category, subtype: "", source: "Jogo do Ano",
    system: { preco: price, qtd: 1 },
});

describe("proficiências da classe inicial", () => {
    it.each([
        ["Arcanista,Inventor,Ladino,Lutador,Frade,Alquimista,Atleta,Burguês,Capanga,Ermitão,Necromante,Treinador,Usurpador,Ventanista", "", ""],
        ["Bardo,Bucaneiro,Duelista,Magimarcialista,Místico,Seteiro", "marcial", ""],
        ["Bárbaro,Caçador,Miragem,Vassalo", "marcial", "esc"],
        ["Cavaleiro,Guerreiro,Nobre,Paladino,Cruzado,Inovador,Santo", "marcial", "pes,esc"],
        ["Clérigo", "", "pes,esc"],
        ["Druida", "", "esc"],
        ["Samurai", "marcial", "pes"],
    ])("confere as categorias de %s", (classes, weapons, armor) => {
        for (const name of classes.split(",")) {
            expect(classProficiencies(name)).toMatchObject({
                weapons: ["simples", ...weapons.split(",").filter(Boolean)],
                armor: ["lev", ...armor.split(",").filter(Boolean)],
            });
        }
    });

    it("distingue proficiências específicas, escudo e armadura inicial", () => {
        expect(classProficiencies("Machado de Pedra")).toMatchObject({ weapons: [], armor: ["esc"], namedWeapons: STONE_WEAPONS });
        const stock = [
            stockEntry("Adaga", "arma", "", 2), stockEntry("Arco curto", "arma", "", 30), stockEntry("Florete", "arma", "", 20),
            stockEntry("Armadura de couro", "equipamento", "leve", 20), stockEntry("Brunea", "equipamento", "pesada", 50),
            stockEntry("Escudo leve", "equipamento", "escudo", 5),
        ];
        const stone = equipmentForClass(stock, "Machado de Pedra", false, "");
        expect(stone.slots.find(slot => slot.key === "simple")?.entries.map(entry => entry.name)).toEqual(["Adaga", "Arco curto"]);
        expect(stone.defaults.map(line => line.entry.name)).toEqual(["Escudo leve"]);
        expect(equipmentForClass(stock, "Necromante", false, "").slots.map(slot => slot.key)).toEqual(["simple"]);
        expect(equipmentForClass(stock, "Duelista", false, "").slots.map(slot => slot.key)).toEqual(["simple", "martial", "armor"]);
        expect(equipmentForClass(stock, "Samurai", false, "").defaults).toEqual([]);
        expect(equipmentForClass(stock, "Vassalo", false, "").defaults.map(line => line.entry.name)).toEqual(["Escudo leve"]);
    });

    it("identifica a classe inicial e só acrescenta as proficiências explícitas das habilidades adquiridas", () => {
        expect(initialClass([
            { name: "Cruzado", type: "classe", system: { inicial: false } },
            { name: "Capanga", type: "classe", system: { inicial: true } },
        ])?.name).toBe("Capanga");
        const traits = { profArmas: { value: ["simples"], custom: "Chicote" }, profArmaduras: { value: ["lev"] } };
        expect(proficiencyUpdates(traits, abilityProficiencies(["Ataque Especial"]))).toEqual({});
        expect(proficiencyUpdates(traits, abilityProficiencies(["Arma Ancestral", "Escudeiro Aprendiz", "Escola de Duelo: Tiro"]))).toEqual({
            "system.tracos.profArmaduras.value": ["lev", "pes"],
            "system.tracos.profArmas.custom": "Chicote; Katana; Pistola",
        });
    });
});

describe("concessões do equipamento inicial", () => {
    it("mantém as melhorias da classe gratuitas e usa metade do preço do item superior na venda", () => {
        const entry = stockEntry("Katana", "arma", "", 100);
        const draft = emptyEquipment();
        draft.classKit = { owner: "samurai", item: entry.uuid, modifier: "accurate" };
        const kit = classEquipmentLines([entry], "Samurai", draft);
        expect(kit).toHaveLength(1);
        expect(kit[0].includedUpgrades).toEqual({ modifiers: ["accurate"], material: "" });
        expect(equipmentAccount(600, kit, draft).balance).toBe(600);
        expect(equipmentLineUpgradeCost(kit[0], { modifiers: ["accurate", "balanced"], material: "" })).toBe(270_000);
        draft.excluded.add(kit[0].key);
        expect(equipmentAccount(600, kit, draft).refund).toBe(20_000);
        expect(classEquipmentLines([entry], "Cruzado", draft)).toEqual([]);
    });

    it("conta as doses de alquimia e inclui os instrumentos aprimorados do Alquimista", () => {
        const acid = stockEntry("Ácido", "consumivel", "alchemy", 10);
        const tools = stockEntry("Instrumentos de Ofício", "equipamento", "ferramenta", 30);
        const draft = emptyEquipment();
        draft.classKit = { owner: "alquimista", alchemy: { [acid.uuid]: 10 } };
        expect(alchemySelection([acid], draft.classKit.alchemy!)).toEqual({ count: 10, total: 10_000 });
        const lines = classEquipmentLines([acid, tools], "Alquimista", draft);
        expect(lines.map(line => [line.label ?? line.entry.name, line.quantity])).toEqual([["Ácido", 10], ["Instrumentos de alquimista", 1]]);
        expect(lines[1].includedUpgrades?.modifiers).toEqual(["enhanced"]);
    });
});
