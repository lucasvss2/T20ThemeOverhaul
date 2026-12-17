import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID } from "@/constants";
import { activeCapturedDevotion, allowsDevotionEffect, effectiveDevotionName, isDevotedTo, permanentDevotionName } from "@/divindades/effective-devotion";
import { marinaSpeed } from "@/divindades/marina";

afterEach(() => vi.unstubAllGlobals());

describe("efeitos das devoções", () => {
    it("reconhece a divindade do Usurpador até o prazo e preserva a devoção permanente", () => {
        vi.stubGlobal("game", { time: { worldTime: 123 } });
        const actor = {
            _source: { system: { detalhes: { divindade: "" } } },
            system: { detalhes: { divindade: "Arsenal" } },
            items: { contents: [
                { name: "Usurpador", type: "classe" },
                { name: "Coragem Total", type: "poder", flags: { [MODULE_ID]: { capturedDeityPower: { deity: "arsenal", expires: 200 } } } },
            ] },
        };
        expect(effectiveDevotionName(actor)).toBe("Arsenal");
        expect(permanentDevotionName(actor)).toBe("");
        expect(isDevotedTo(actor, "Arsenal")).toBe(true);
        expect(allowsDevotionEffect(actor, "(Apenas Devotos de Arsenal): você convoca a arma.")).toBe(true);
        expect(allowsDevotionEffect(actor, "(Apenas Devotos de Hyninn): você ganha Evasão.")).toBe(false);
        expect(allowsDevotionEffect(actor, "Você recupera 1 PV.")).toBe(true);
        expect(activeCapturedDevotion(actor, 200)).toBeUndefined();
        vi.stubGlobal("game", { time: { worldTime: 200 } });
        expect(isDevotedTo(actor, "Arsenal")).toBe(false);
    });

    it("lê o bônus de deslocamento da conjuração e ignora o Truque e o aprimoramento de rastreio", () => {
        expect(marinaSpeed([])).toBe(3);
        expect(marinaSpeed([{ description: "Aumenta a CD para rastrear os alvos em terreno natural." }])).toBe(3);
        expect(marinaSpeed([{ description: "aumenta o bônus de deslocamento em +3m.", cost: 4, qty: 2 }])).toBe(9);
        expect(marinaSpeed([{ description: "muda o alvo para você.", cost: "Truque", qty: 1 }])).toBe(0);
    });
});
