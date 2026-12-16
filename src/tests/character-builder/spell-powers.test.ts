import { describe, expect, it } from "vitest";
import { selectedDiscounts } from "@/_shared/spell-upgrade-discounts";
import { halfSpellCost, spellCatalyst, spellCostEffectApplies, spellUpgradeFunding } from "@/_shared/spell-cost-rules";
import { staffOfPowerDiscount } from "@/cajado-do-poder";
import { MODULE_ID } from "@/constants";
import { bindSpellPower, eligibleSpellPowerTargets, ownedSpellPowerTargets, spellSpecializationBonus, type SpellPowerTarget } from "@/spell-powers";
import { legacySpellEffectKind } from "@/_shared/legacy-spell-powers";
import { blessedLineageSpell, feyLineageSchool, replacedLineageEffect } from "@/spell-powers/lineage-rules";

const spells = [
    { value: "adaga", label: "Adaga Mental" },
    { value: "copia", label: "Adaga Mental" },
    { value: "bola", label: "Bola de Fogo" },
];

describe("escopo dos descontos nativos de magia", () => {
    it("reconhece os efeitos genéricos legados e limita a Linhagem Feérica a encantamento e ilusão", () => {
        expect(replacedLineageEffect("Feiticeiro Abençoado (Aprimorada): -1 PM")).toBe(true);
        expect(replacedLineageEffect("Linhagem Dracônica Aprimorada")).toBe(false);
        expect(["enc", "ilu", "abj", "evo", undefined].map(feyLineageSchool)).toEqual([true, true, false, false, false]);
    });

    it("exige tradição divina para o desconto da Linhagem Abençoada", () => {
        expect(blessedLineageSpell("div", undefined, 2, 2)).toBe(true);
        expect(blessedLineageSpell("div", undefined, 3, 2)).toBe(false);
        expect(blessedLineageSpell("arc", undefined, 1, 4)).toBe(false);
        expect(blessedLineageSpell("uni", "arc", 1, 4)).toBe(false);
        expect(blessedLineageSpell("uni", "div", 1, 4)).toBe(true);
        expect(blessedLineageSpell("uni", undefined, 1, 4)).toBe(false);
    });
    it("limita Adepto Mestre ao primeiro e segundo círculos", () => {
        const effect = "Adepto Mestre: reduz o custo da magia em 1 PM";
        expect([undefined, 0, 1, 2, 3, 4, 5].map(circle => spellCostEffectApplies(effect, circle)))
            .toEqual([false, false, true, true, false, false, false]);
    });

    it("limita Linhagem Dracônica ao dano do elemento escolhido", () => {
        const effect = "Linhagem Dracônica Aprimorada (Fogo): −1 PM";
        const damage = [{ type: "dano", parts: [["2d6", "frio"], ["1d8", "fogo"]] }];
        expect(spellCostEffectApplies(effect, 3, "fogo", damage)).toBe(true);
        expect(spellCostEffectApplies(effect, 3, "acido", damage)).toBe(false);
        expect(spellCostEffectApplies(effect, 3, undefined, damage)).toBe(false);
        expect(spellCostEffectApplies(effect, 3, "fogo", [{ type: "dano", parts: [["2d6[fogo]", ""]] }])).toBe(true);
        expect(spellCostEffectApplies(effect, 3, "fogo", [{ type: "dano", parts: [["2d6[fogo]", "frio"]] }])).toBe(false);
        expect(spellCostEffectApplies(effect, 3, "fogo", [{ type: "formula", parts: [["2d6", "fogo"]] }])).toBe(false);
        expect(spellCostEffectApplies("Linhagem Rubra Aprimorada", 3, "fogo")).toBe(true);
    });
});

describe("vínculos de Foco e Especialização em Magia", () => {
    it("recupera Foco da cópia do efeito na ficha e deixa o vínculo ambíguo para o jogador", () => {
        const focus = { id: "focus", name: "Foco em Magia", type: "poder", uuid: "Actor.a.Item.focus" };
        const spell = { id: "adaga", name: "Adaga Mental", type: "magia" };
        const other = { ...spell, id: "bola", name: "Bola de Fogo" };
        const copy = { ...spell, id: "copia" };
        const linked = { name: "Foco em Magia", origin: `${focus.uuid}.ActiveEffect.legado`, changes: [],
            flags: { tormenta20: { onuse: true, custo: "-1", items: "Adaga Mental" } } };
        const orphan = { ...linked, origin: undefined, flags: { tormenta20: { ...linked.flags.tormenta20, items: "Bola de Fogo" } } };
        const actor = { items: { contents: [focus, spell, other] }, effects: { contents: [linked, orphan] } } as unknown as FoundryActor;

        expect(ownedSpellPowerTargets(actor)).toEqual([{ kind: "focus", spellId: spell.id }]);
        actor.items!.contents.push(copy as FoundryItem);
        expect(ownedSpellPowerTargets(actor)).toEqual([]);
        expect(eligibleSpellPowerTargets("focus", spells, [], true)).toEqual(spells);
        bindSpellPower(focus, copy.id);
        expect(ownedSpellPowerTargets(actor)).toEqual([{ kind: "focus", spellId: copy.id }]);
    });

    it("filtra apenas o formato legado de desconto e preserva outros efeitos homônimos", () => {
        const flags = { tormenta20: { onuse: true, custo: "-1" } };
        expect(legacySpellEffectKind({ name: "Foco em Magia — Bola de Fogo", flags, changes: [] })).toBe("focus");
        expect(legacySpellEffectKind({ name: "Foco em Magia — Bola de Fogo", flags, changes: [{ key: "dano", value: "+1" }] })).toBeUndefined();
        expect(legacySpellEffectKind({ name: "Foco em Magia Selvagem", flags, changes: [] })).toBeUndefined();
    });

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

    it("soma reservas diferentes, evita duplicá-las e mantém a exceção de Magia Instintiva", () => {
        const master = { label: "Mestre em Escola", amount: 1, scope: "spell", accumulation: "highest" } as const;
        const bolsa = { label: "Bolsa de Pó", amount: 2, scope: "upgradeMana", accumulation: "cumulative" } as const;
        const oracle = { ...bolsa, label: "Oráculo da Natureza" };
        const instinct = { ...bolsa, label: "Magia Instintiva", amount: 1, exclusiveFunding: true };

        expect(selectedDiscounts(9, 4, [master, bolsa, oracle, oracle, instinct])).toEqual([bolsa, oracle, master]);
        expect(selectedDiscounts(9, 4, [master, instinct])).toEqual([instinct, master]);
        expect(selectedDiscounts(9, 0, [master, bolsa, oracle, instinct])).toEqual([master]);
        expect(spellUpgradeFunding("Familiar de Luz: você recebe +1 PM para gastar em aprimoramentos.")).toBe("stackable");
        expect(spellUpgradeFunding("Oráculo da Natureza")).toBe("stackable");
        expect(spellUpgradeFunding("Magia Instintiva: +1 PM para gastar em aprimoramentos.")).toBe("exclusive");
        expect(spellUpgradeFunding("Mestre em Escola: diminui o custo da magia em 1 PM")).toBeUndefined();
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

describe("Cajado do Poder", () => {
    const master = { label: "Mestre em Escola", amount: 1, scope: "spell", accumulation: "highest", source: "masterOfSchool" } as const;
    const staff = { label: "Cajado do Poder", amount: 1, scope: "spell", accumulation: "highest", source: "staffOfPower" } as const;

    it("acumula o Cajado com Mestre em Escola sem reduzir a magia a menos de 1 PM", () => {
        expect(selectedDiscounts(3, 0, [staff, master])).toEqual([master, staff]);
        expect(selectedDiscounts(2, 0, [staff, master])).toEqual([master]);
        expect(selectedDiscounts(1, 0, [staff, master])).toEqual([]);
    });

    it("compara a dupla com as reduções comuns e mantém as exceções de acumulação", () => {
        const ordinary = { label: "Outra redução", amount: 3, scope: "spell", accumulation: "highest" } as const;
        const focus = { ...ordinary, label: "Foco em Magia", amount: 1, accumulation: "cumulative" } as const;
        const wynlla = { ...ordinary, label: "Presente de Wynlla", amount: 1, scope: "upgrades", accumulation: "withBase" } as const;
        expect(selectedDiscounts(5, 0, [master, staff, ordinary])).toEqual([ordinary]);
        expect(selectedDiscounts(5, 0, [staff, ordinary])).toEqual([ordinary]);
        expect(selectedDiscounts(5, 0, [staff, master, focus])).toEqual([master, staff, focus]);
        expect(selectedDiscounts(5, 3, [staff, master, wynlla])).toEqual([master, staff, wynlla]);
        expect(selectedDiscounts(4, 3, [staff, master, wynlla])).toEqual([master, staff]);
    });

    it("requer uma magia arcana e um Cajado equipado, inclusive uma cópia renomeada do item", () => {
        const item = { name: "Cajado de Teste", type: "arma", areEffectsSuppressed: false,
            _stats: { compendiumSource: "Compendium.tormenta20.equipamentos-magicos.Item.LtG3azBFsLf4OkV1" } };
        const spell = { type: "magia", system: { tipo: "arc" }, actor: { items: { contents: [item, { ...item }] } } };
        expect(staffOfPowerDiscount(spell)).toBe(1);
        expect(staffOfPowerDiscount({ ...spell, system: { tipo: "div" } })).toBe(0);
        expect(staffOfPowerDiscount({ ...spell, system: { tipo: "uni" }, flags: { [MODULE_ID]: { spellTradition: "arc" } } })).toBe(1);
        expect(staffOfPowerDiscount({ ...spell, flags: { [MODULE_ID]: { builderSpellClass: "ventanista" } } })).toBe(0);
        expect(staffOfPowerDiscount({ ...spell, actor: { items: { contents: [{ ...item, areEffectsSuppressed: true }] } } })).toBe(0);
    });
});
