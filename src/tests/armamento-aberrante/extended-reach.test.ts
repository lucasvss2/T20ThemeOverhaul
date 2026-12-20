import { describe, expect, it } from "vitest";
import { extendedMeleeReach, patchExtendedRange } from "@/armamento-aberrante/extended-reach";

function aller() {
    const items = [
        "Carapaça", "Carapaça Corrompida", "Corpo Aberrante", "Empunhadura Rubra",
        "Membros Extras", "Membros Estendidos", "Visco Rubro",
    ].map((name, index) => ({ id: String(index), name, type: "poder", system: { rolltags: ["Tormenta"] } }));
    items.push({ id: "deformidade", name: "Deformidade", type: "poder", system: { rolltags: ["Tormenta"] } });
    return {
        type: "character",
        system: { tracos: { tamanho: "med" } },
        items: { contents: [...items, {
            id: "rubro", name: "Linhagem Rubra Aprimorada", type: "poder",
            system: { description: { value: "Esta herança conta como um poder da Tormenta." } },
        }], get: () => null },
    };
}

describe("Membros Estendidos", () => {
    it("soma 4,5 m ao alcance de Aller a partir dos oito outros poderes e recalcula quando ele perde um", () => {
        const actor = aller();
        expect(extendedMeleeReach(actor)).toEqual({ base: 1.5, bonus: 4.5, total: 6 });
        actor.items.contents = actor.items.contents.filter(item => item.id !== "rubro");
        expect(extendedMeleeReach(actor)).toEqual({ base: 1.5, bonus: 3, total: 4.5 });
        actor.system.tracos.tamanho = "gra";
        expect(extendedMeleeReach(actor)).toEqual({ base: 3, bonus: 3, total: 6 });
        actor.items.contents = actor.items.contents.filter(item => item.name !== "Membros Estendidos");
        expect(extendedMeleeReach(actor)).toBeUndefined();
    });

    it("mantém os anéis nativos e atualiza apenas o alcance corpo a corpo da ficha na ferramenta Alcances", () => {
        const actor = aller();
        let unit = "m";
        let active = true;
        const token = {
            actor, controlled: true, T20Ranges: [] as { text: string }[],
            drawRanges(force?: boolean) {
                if (force || !active || !this.controlled) this.T20Ranges = [];
                if (active && this.controlled && unit === "m" && !this.T20Ranges.some(shape => shape.text === "Curto")) {
                    this.T20Ranges.push({ text: "Curto" });
                }
            },
            _drawRange(distance: number) { this.T20Ranges.push({ text: String(distance) }); },
            removeChild() {},
        };
        patchExtendedRange(token, () => unit, () => active);
        token.drawRanges();
        token.drawRanges();
        expect(token.T20Ranges.map(shape => shape.text)).toEqual(["Curto", "6 m\nCorpo a corpo"]);
        token.drawRanges(true);
        expect(token.T20Ranges.map(shape => shape.text)).toEqual(["Curto", "6 m\nCorpo a corpo"]);
        unit = "ft";
        token.drawRanges(true);
        expect(token.T20Ranges.map(shape => shape.text)).toEqual(["20 ft\nCorpo a corpo"]);
        active = false;
        token.drawRanges();
        expect(token.T20Ranges).toEqual([]);
    });
});
