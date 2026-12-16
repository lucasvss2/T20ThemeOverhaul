import { describe, expect, it } from "vitest";
import { spellCostReduction } from "@/_shared/spell-upgrade-discounts";
import { bindSpellPower, eligibleSpellPowerTargets, spellSpecializationBonus, type SpellPowerTarget } from "@/spell-powers";

const spells = [
    { value: "adaga", label: "Adaga Mental" },
    { value: "copia", label: "Adaga Mental" },
    { value: "bola", label: "Bola de Fogo" },
];

describe("vínculos de Foco e Especialização em Magia", () => {
    it("oferece apenas magias diferentes para outro Foco e apenas magias com Foco para Especialização", () => {
        const known: SpellPowerTarget[] = [{ kind: "focus", spellId: "adaga" }];
        expect(eligibleSpellPowerTargets("focus", spells, known)).toEqual([spells[2]]);
        expect(eligibleSpellPowerTargets("specialization", spells, [])).toEqual([]);
        expect(eligibleSpellPowerTargets("specialization", spells, known)).toEqual([spells[0]]);
    });

    it("aplica a CD à magia vinculada enquanto houver Foco nela e elimina o efeito de custo genérico", () => {
        const legacy = { name: "Foco em Magia", flags: { tormenta20: { onuse: true, custo: "-1" } }, changes: [] };
        const focus = { name: "Foco em Magia", type: "poder", effects: [legacy] };
        const specialization = { name: "Especialização em Magia", type: "poder" };
        const adaga = { id: "adaga", name: "Adaga Mental", type: "magia" };
        const bola = { id: "bola", name: "Bola de Fogo", type: "magia" };
        bindSpellPower(focus, adaga.id);
        bindSpellPower(specialization, adaga.id);
        expect(focus.effects).toEqual([]);
        const actor = { items: { contents: [focus, specialization, adaga, bola] } } as unknown as FoundryActor;
        expect(spellSpecializationBonus(actor, adaga)).toBe(2);
        expect(spellSpecializationBonus(actor, bola)).toBe(0);
        actor.items!.contents.shift();
        expect(spellSpecializationBonus(actor, adaga)).toBe(0);
    });

    it("reduz o custo total em 1 PM, soma descontos de aprimoramento e preserva o mínimo", () => {
        expect(spellCostReduction(3, 0, [2], [1])).toBe(1);
        expect(spellCostReduction(4, 3, [2], [1])).toBe(3);
        expect(spellCostReduction(1, 0, [], [1])).toBe(0);
        expect(spellCostReduction(0, 0, [], [1])).toBe(0);
    });
});
