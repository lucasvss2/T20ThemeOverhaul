import { describe, expect, it } from "vitest";
import { attributeFromRoll, attributePointsRemaining, generateAttributeRolls, usesRolledAttributes, zeroAttributes } from "@/character-builder/rules";

describe("geração de atributos do Jogo do Ano", () => {
    it("parte de zero com 10 pontos e aplica os custos da tabela aos seis atributos", () => {
        expect(attributePointsRemaining(Object.values(zeroAttributes()))).toBe(10);
        expect(attributePointsRemaining([4, 2, 1, 0, 0, 0])).toBe(0);
        expect(attributePointsRemaining([4, 3, -1, 0, 0, 0])).toBe(0);
        expect(attributePointsRemaining([4, 4, 0, 0, 0, 0])).toBe(-4);
        expect(attributePointsRemaining([-2, 0, 0, 0, 0, 0])).toBeUndefined();
        expect(attributePointsRemaining([5, 0, 0, 0, 0, 0])).toBeUndefined();
        expect(attributePointsRemaining([0, 0, 0, 0, 0])).toBeUndefined();
    });

    it("converte a soma dos três dados pela Tabela 1-1, inclusive o mínimo de –2", () => {
        expect(Array.from({ length: 16 }, (_, i) => attributeFromRoll(i + 3))).toEqual([
            -2, -2, -2, -2, -2, -1, -1, 0, 0, 1, 1, 2, 2, 3, 3, 4,
        ]);
    });

    it("rerrola o menor resultado até a soma convertida atingir o mínimo e valida valores repetidos", async () => {
        const totals = [13, 8, 15, 18, 10, 9, 4, 14];
        const pool = await generateAttributeRolls(async () => {
            const total = totals.shift();
            if (total === undefined) throw new Error("Rolagem inesperada");
            return { total, dice: [] };
        });
        expect(pool.results.map(result => result.total)).toEqual([13, 14, 15, 18, 10, 9]);
        expect(pool).toMatchObject({ sum: 8, rerolls: 2 });
        expect(usesRolledAttributes([2, 4, 2, 0, -1, 1], pool)).toBe(true);
        expect(usesRolledAttributes([4, 4, 2, 0, -1, 1], pool)).toBe(false);
        expect(usesRolledAttributes([2, 4, 2, 0, -1], pool)).toBe(false);
    });

    it("encerra ao atingir exatamente 6 sem pedir uma rolagem adicional", async () => {
        let calls = 0;
        const pool = await generateAttributeRolls(async () => { calls++; return { total: 12, dice: [] }; });
        expect(calls).toBe(6);
        expect(pool).toMatchObject({ sum: 6, rerolls: 0 });
    });
});
