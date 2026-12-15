import { describe, expect, it } from "vitest";
import { chargeUse, normalizeCharges } from "@/magimarcialista/charges";

describe("Cadência, Bravado e Magificação", () => {
    it("limita cada carga separadamente pelo Carisma", () => {
        expect(chargeUse({ martial: 2, arcane: 0 }, 2, { gain: "martial" }).remaining)
            .toEqual({ martial: 2, arcane: 0 });
        expect(chargeUse({ martial: 2, arcane: 0 }, 2, { gain: "arcane" }).remaining)
            .toEqual({ martial: 2, arcane: 1 });
    });

    it("usa a carga marcial de Agredir naquele ataque e gasta a arcana uma vez", () => {
        expect(chargeUse({ martial: 0, arcane: 1 }, 3, { gain: "martial", spend: "arcane" }))
            .toEqual({ empowered: true, spent: true, remaining: { martial: 1, arcane: 0 } });
    });

    it("gasta marcial na conjuração e ganha arcana separadamente", () => {
        expect(chargeUse({ martial: 1, arcane: 0 }, 3, { gain: "arcane", spend: "martial" }).remaining)
            .toEqual({ martial: 0, arcane: 1 });
    });

    it("inicializa fichas antigas em zero e bloqueia gasto sem saldo", () => {
        expect(normalizeCharges(undefined, 3)).toEqual({ martial: 0, arcane: 0 });
        expect(chargeUse({ martial: 0, arcane: 1 }, 3, { spend: "martial" }).spent).toBe(false);
        expect(normalizeCharges({ martial: 9, arcane: 2 }, -1)).toEqual({ martial: 0, arcane: 0 });
    });
});
