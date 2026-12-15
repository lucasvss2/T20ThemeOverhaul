import { describe, expect, it } from "vitest";
import { ageBand, classPowerGroup, spellAllowance } from "@/character-builder/rules";
import { validSchools } from "@/character-builder/spell-schools";
import { allowsMinorDevotee, minorDeities, minorDeity, minorDevotionMana } from "@/divindades/minor-catalog";
import { spellAllowedByDevotion } from "@/divindades/minor-runtime";
import { isBow } from "@/disparo-sublime";

describe("progressão de conjuradores", () => {
    it("usa a progressão do Bardo para o Magimarcialista", () => {
        expect(classPowerGroup("Magimarcialista")).toBe("bardo");
        expect(spellAllowance("Magimarcialista", 1)).toEqual({ type: "arc", circle: 1, count: 2, schools: true });
        expect(spellAllowance("Magimarcialista", 2)?.count).toBe(1);
        expect(spellAllowance("Magimarcialista", 5)).toMatchObject({ circle: 1, count: 0 });
        expect(spellAllowance("Magimarcialista", 6)).toMatchObject({ circle: 2, count: 1 });
        expect(spellAllowance("Druida", 14)).toMatchObject({ type: "div", circle: 4, schools: true });
        expect(validSchools(["adv", "adv", "nec", "inexistente", "abj"])).toEqual(["adv", "nec", "abj"]);
    });

    it("resolve a faixa de idade antes de somar os níveis adicionais", () => {
        expect(ageBand(160, "Anão")).toMatchObject({ name: "Ancião", levels: 3, complications: 4 });
        expect(ageBand(80, "Elfo")?.name).toBe("Jovem");
        expect(ageBand(125, "Elfo")?.name).toBe("Adulto");
        expect(ageBand(9, "Goblin")?.name).toBe("Adolescente");
    });
});

describe("devotos de deuses menores", () => {
    const cette = minorDeity("Cette, o Deus dos Arqueiros")!;
    const actor = { type: "character", system: { detalhes: { divindade: "Cette" } }, items: { contents: [{ type: "classe", name: "Clérigo" }] } };

    it("vincula o poder canônico, inclusive com o subtipo incorreto de Tukala", () => {
        expect(new Set(minorDeities.map(deity => deity.powerUuid)).size).toBe(minorDeities.length);
        expect(cette.powerUuid).toMatch(/\.tkRKSxbzrIQLkFlW$/);
        expect(minorDeity("Tukala")?.powerUuid).toMatch(/\.ut0KX9Q2RX78E58t$/);
        expect(minorDeity("Gwendolynn")?.powerUuid).toMatch(/\.GGvHrhs4iCFrJbsO$/);
    });

    it("aplica os devotos elegíveis e o limite de PM pela progressão", () => {
        expect(allowsMinorDevotee(cette, "Anão", "Caçador")).toBe(true);
        expect(allowsMinorDevotee(cette, "Anão", "Clérigo")).toBe(true);
        expect(allowsMinorDevotee(cette, "Anão", "Paladino")).toBe(true);
        expect(allowsMinorDevotee(cette, "Anão", "Ladino")).toBe(false);
        expect(allowsMinorDevotee(cette, "Elfo", "Druida")).toBe(false);
        expect(allowsMinorDevotee(minorDeity("Sartan")!, "Elfo", "Clérigo")).toBe(false);
        expect([1, 3, 6].map(level => minorDevotionMana(cette, level, true))).toEqual([1, 3, 4]);
        expect(minorDevotionMana(cette, 6, false)).toBe(0);
    });

    it("limita magias divinas e universais de origem divina sem limitar a magia arcana", () => {
        expect(spellAllowedByDevotion(actor, { type: "magia", system: { tipo: "div", circulo: 4 } })).toBe(false);
        expect(spellAllowedByDevotion(actor, { type: "magia", system: { tipo: "uni", circulo: 4 } })).toBe(false);
        expect(spellAllowedByDevotion(actor, { type: "magia", system: { tipo: "div", circulo: 3 } })).toBe(true);
        expect(spellAllowedByDevotion(actor, { type: "magia", system: { tipo: "arc", circulo: 4 } })).toBe(true);
    });

    it("distingue arco, besta e arma apenas nomeada como arco", () => {
        expect(isBow({ type: "arma", name: "Arco longo reforçado", system: { proposito: "disparo" } })).toBe(true);
        expect(isBow({ type: "arma", name: "Besta pesada", system: { proposito: "disparo" } })).toBe(false);
        expect(isBow({ type: "arma", name: "Arco lunar", system: { proposito: "corpo-a-corpo" } })).toBe(false);
    });
});
