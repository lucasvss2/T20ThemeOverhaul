import { describe, expect, it } from "vitest";
import { organizedStackWeight } from "@/sheet/inventory-weight";

describe("Inventário Organizado na ficha", () => {
    it("mostra a contribuição real das pilhas de itens leves", () => {
        expect(organizedStackWeight({ espacos: 0.5, qtd: 2, carregado: true })).toBe(0.5);
        expect(organizedStackWeight({ espacos: 0.5, qtd: 6, carregado: true })).toBe(1.5);
        expect(organizedStackWeight({ espacos: 0.5, qtd: 0, carregado: true })).toBe(0);
    });

    it("deixa as demais linhas com os valores calculados pelo sistema", () => {
        expect(organizedStackWeight({ espacos: 1, qtd: 2, carregado: true })).toBeNull();
        expect(organizedStackWeight({ espacos: 0.5, qtd: 2, carregado: false })).toBeNull();
        expect(organizedStackWeight({ espacos: 0.5, qtd: 2, carregado: true, container: "mochila" })).toBeNull();
    });
});
