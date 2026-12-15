import { describe, expect, it, vi } from "vitest";
import { CharacterCatalog, type CatalogEntry } from "@/character-builder/catalog";
import { emptyEquipment, equipmentAccount, itemPrice, startingCoins, tibar } from "@/character-builder/equipment-market";

const corePack = "Compendium.tormenta20.equipamentos.Item.";
const magicPack = "Compendium.tormenta20.equipamentos-magicos.Item.";

function entry(uuid: string, name: string, price: number, type = "tesouro"): CatalogEntry {
    return { uuid, name, type, category: "", subtype: "", source: "", system: { preco: price } };
}

describe("preços dos livros no criador", () => {
    it("usa a correção na venda do kit e na compra", () => {
        const boat = entry(corePack + "xBDLAT1D6cJp3Xgv", "Canoa", 50);
        const potion = entry("Compendium.tormenta20.pocoes.Item.cLTZXcoMq9C8oNpB", "Poção de Escudo da Fé (cena)", 30);
        const draft = emptyEquipment();
        draft.excluded.add("boat");
        draft.purchases.set("potion", { key: "potion", entry: potion, quantity: 1, initial: false });
        const totals = equipmentAccount(15_000, [{ key: "boat", entry: boat, quantity: 1, initial: true }], draft, () => 0);
        expect(totals).toMatchObject({ refund: 3500, costs: 12_000, balance: 6500 });
    });

    it("grava o preço corrigido na cópia do item sem mudar seu documento de origem", async () => {
        const canoe = entry(corePack + "xBDLAT1D6cJp3Xgv", "Canoa", 50);
        const catalog = new CharacterCatalog();
        catalog.entries.set(canoe.uuid, canoe);
        vi.stubGlobal("fromUuid", async () => ({ testUserPermission: () => true, toObject: () => structuredClone(canoe) }));
        try {
            const copy = await catalog.item(canoe.uuid);
            expect(copy.system.preco).toBe(70);
            expect(canoe.system.preco).toBe(50);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("distingue equipamento grátis, arma mágica tabelada e artefato sem preço", () => {
        const club = entry(corePack + "clava", "Clava", 0, "arma");
        const sword = entry(magicPack + "8BBFvJdLe3sCiX8f", "Vingadora Sagrada", 0, "arma");
        const artifact = entry("Compendium.suplementos-de-arton.ameacas-de-arton.Item.0Pd198qyz2iUY22e", "Amuleto do Abutre", 0);
        const freeCustom = entry("Item.brinde", "Brinde", 0);
        expect([club, sword, artifact, freeCustom].map(itemPrice)).toEqual([0, 20_000_000, undefined, 0]);
    });

    it("corrige cópias importadas com o valor antigo e preserva os preços de mesa", () => {
        const compendiumSource = corePack + "LhaPpB6EoYJAoor7";
        expect(itemPrice({ ...entry("Item.importado", "Carruagem", 200), compendiumSource })).toBe(50_000);
        expect(itemPrice({ ...entry("Item.personalizado", "Carruagem", 275), compendiumSource })).toBe(27_500);
    });
});

it("exibe o saldo fracionário em cobre e grava as mesmas moedas na ficha", () => {
    expect(tibar(63_250)).toBe("T$ 632 e 5 TC");
    expect(tibar(3250)).toBe("T$ 32 e 5 TC");
    expect(tibar(50)).toBe("5 TC");
    expect(tibar(25)).toBe("2,5 TC");
    expect(tibar(-150)).toBe("−(T$ 1 e 5 TC)");
    expect(tibar(60_000)).toBe("T$ 600");
    expect(startingCoins(63_250)).toEqual({ tp: 632, tc: 5 });
});
