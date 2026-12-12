import { describe, expect, it } from "vitest";
import { alchemyBonuses, fragileBonesDamage, getThrow, medicineDice, throwDifficulty, throwTargets } from "@/alchemy/rules";

describe("preparados de Veldrik", () => {
    const item = (name: string) => ({ name, type: "consumivel", system: { tipo: "alchemy" } });

    it("usa a resistência da regra quando o cadastro tem apenas dano", () => {
        expect(getThrow(item("Extrato de Gelo Eterno"))).toMatchObject({ skill: "refl", condition: { statusId: "lento", rounds: 1 } });
        expect(getThrow(item("Visco Persistente"))).toMatchObject({ skill: "fort", condition: { statusId: "enredado" } });
        expect(getThrow(item("Ácido concentrado"))).toMatchObject({ skill: "refl", condition: { statusId: "vulneravel", durKind: "scene" } });
    });

    it("usa a área para Bomba e Granada e a seleção para os frascos de alvo único", () => {
        const marked = [{ id: "marcado" }, { id: "outro" }];
        const inside = [{ id: "dentro" }, { id: "aliado" }];
        expect(throwTargets(getThrow(item("Bomba"))!, marked, inside)).toEqual(inside);
        expect(getThrow({ ...item("Granada de Área Escorregadia"), system: { tipo: "potion" } })).toMatchObject({ area: "Quadrado de 3m", skill: "refl", outcome: "anula" });
        expect(throwTargets(getThrow(item("Visco Persistente"))!, marked, inside)).toEqual([]);
        expect(throwTargets(getThrow(item("Visco Persistente"))!, marked.slice(0, 1), inside)).toEqual(marked.slice(0, 1));
        expect(getThrow(item("Pó do Aparecimento"))).toMatchObject({ area: "Explosão 3m", skill: null });
        expect(getThrow({ name: "Bomba", type: "arma", system: {} })).toBeNull();
    });

    it("calcula CD 22 e os bônus por dado sem empilhar poderes duplicados", () => {
        const powers = ["Granadeiro", "Alquimista Exímio", "Alquimista de Batalha", "Atração pela Pólvora (Kliren)"];
        const actor = { level: 6, intelligence: 7, dexterity: 2, powers: new Set(powers) };
        expect(throwDifficulty(actor, getThrow(item("Bomba"))!)).toBe(22);
        expect(alchemyBonuses(actor, "2d12", "damage", false)).toBe(9);
        expect(alchemyBonuses(actor, "6d6", "damage", true)).toBe(19);
        expect(alchemyBonuses(actor, "2d8+2", "heal", false)).toBe(2);
        expect(throwDifficulty({ ...actor, intelligence: 0 }, getThrow(item("Bomba"))!)).toBe(17);
    });
});

describe("Ossos Frágeis", () => {
    it("conta somente dados de impacto numa rolagem de dano misto", () => {
        const actor = { items: { contents: [{ type: "poder", name: "Ossos Frágeis" }] } } as FoundryActor;
        const roll = { dice: [{ number: 3, options: { flavor: "impacto" } }, { number: 2, options: { flavor: "fogo" } }] };
        expect(fragileBonesDamage(actor, [roll], "impacto")).toBe(3);
        expect(fragileBonesDamage(null, [roll], "impacto")).toBe(0);
    });
});

describe("Medicina", () => {
    it.each([[14, 0], [15, 1], [19, 1], [20, 2], [25, 3]])("resultado %i cura %id6", (total, dice) => {
        expect(medicineDice(total)).toBe(dice);
    });
});
