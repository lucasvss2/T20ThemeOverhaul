import { describe, expect, it } from "vitest";
import { selectedDiscounts } from "@/_shared/spell-upgrade-discounts";
import { halfSpellCost, spellCatalyst } from "@/_shared/spell-cost-rules";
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

    it("aplica só a maior redução comum, soma Foco em Magia e preserva o mínimo", () => {
        const master = { label: "Mestre em Escola", amount: 1, scope: "spell", accumulation: "highest" } as const;
        const focus = { ...master, label: "Foco em Magia", accumulation: "cumulative" } as const;
        const native = { ...master, label: "Efeito de uso", amount: 2 } as const;
        expect(selectedDiscounts(5, 0, [master, native, focus])).toEqual([native, focus]);
        expect(selectedDiscounts(2, 0, [master, focus])).toEqual([master]);
        expect(selectedDiscounts(1, 0, [master, focus])).toEqual([]);
        expect(selectedDiscounts(0, 0, [master, focus])).toEqual([]);
    });

    it("acumula o Presente de Wynlla com reduções no custo básico e limita a Bolsa de Pó aos aprimoramentos", () => {
        const master = { label: "Mestre em Escola", amount: 1, scope: "spell", accumulation: "highest" } as const;
        const wynlla = { label: "Presente de Wynlla", amount: 2, scope: "upgrades", accumulation: "withBase" } as const;
        const bolsa = { label: "Bolsa de Pó", amount: 2, scope: "upgradeMana", accumulation: "highest" } as const;
        const other = { ...wynlla, label: "Outra redução de aprimoramento", accumulation: "highest" } as const;
        expect(selectedDiscounts(6, 3, [master, wynlla])).toEqual([master, wynlla]);
        expect(selectedDiscounts(4, 3, [master, wynlla, other])).toEqual([master, wynlla]);
        expect(selectedDiscounts(6, 3, [master, wynlla, bolsa])).toEqual([bolsa, master, { ...wynlla, amount: 1 }]);
        expect(selectedDiscounts(5, 2, [master, wynlla, bolsa])).toEqual([bolsa, master]);
    });

    it("permite descontar o último PM da base quando o total da magia aprimorada ainda cobre o mínimo", () => {
        const master = { label: "Mestre em Escola", amount: 1, scope: "spell", accumulation: "highest" } as const;
        const wynlla = { label: "Presente de Wynlla", amount: 1, scope: "upgrades", accumulation: "withBase" } as const;

        expect(selectedDiscounts(4, 3, [master, wynlla])).toEqual([master, wynlla]);
        expect(selectedDiscounts(2, 1, [master, wynlla]).reduce((total, entry) => total + entry.amount, 0)).toBe(1);
        expect(selectedDiscounts(1, 0, [master, wynlla])).toEqual([]);
    });
});

describe("regras de custo de Alta Arcana e catalisadores", () => {
    it("reduz o custo final à metade, com arredondamento para baixo e mínimo de 1 PM", () => {
        expect([0, 1, 2, 3, 5, 6].map(halfSpellCost)).toEqual([0, 1, 1, 1, 2, 3]);
    });

    it("reconhece os nomes dos efeitos de desconto dos catalisadores e suas escolas", () => {
        expect(spellCatalyst("Pó de Cristal: diminui o custo de magias de encantamento em -1 PM."))
            .toEqual({ school: "enc", discount: true });
        expect(spellCatalyst("Pó de Giz")).toEqual({ school: "con", discount: true });
        expect(spellCatalyst("Seixo de Âmbar")).toEqual({ school: "tra", discount: true });
        expect(spellCatalyst("Saco de Sal: aumenta a CD")).toEqual({ school: "abj" });
        expect(spellCatalyst("Baga-de-Fogo: adiciona dano")).toEqual({});
        expect(spellCatalyst("Redução de PM da ficha")).toBeUndefined();
    });
});
