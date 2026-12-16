import { describe, expect, it } from "vitest";
import type { CatalogEntry, ItemSource } from "@/character-builder/catalog";
import { raceAttributeSummary, racialAllocationValid, racialAttributeChoiceCount, racialAttributeRule, uniqueRaceOptions } from "@/character-builder/race-options";
import { dragonPracticeMatches, extraRaceAttribute } from "@/character-builder/race-steps";

function candidate(uuid: string, data: Record<string, unknown> = {}, flags: Record<string, unknown> = {}) {
    const system = { atributos: { for: 0, des: -1, con: 2, sab: 1 }, ...data };
    const item: ItemSource = { name: "Anão", type: "race", system, flags };
    const entry: CatalogEntry = { uuid, name: item.name, type: item.type, system, source: "Raças", subtype: "", category: "" };
    return { entry, item };
}

const grant = (uuid: string, title = "") => [{ title, desc: "", type: "multi", choices: [{ uuid }] }];

describe("quantidade de bônus raciais no criador", () => {
    it.each([
        ["Moreau - Herança do Lobo", "+1 em dois atributos", 6, 2],
        ["Vampiro", "Distribua +1 em exatamente dois atributos diferentes, exceto Constituição.", 5, 2],
        ["Osteon", "+1 em Três Atributos Diferentes", 5, 3],
        ["Humano", "", 6, 3],
        ["Meio-Orc", "+1 em outro atributo (exceto Carisma)", 5, 1],
        ["Anão", "+1 em Três Atributos Diferentes", 0, 0],
        ["Personalizada", "+1 em 3 atributos", 2, 2],
        ["Raça do mundo", "Escolha um atributo", 6, 1],
    ])("aplica o limite de %s", (race, description, eligible, expected) => {
        expect(racialAttributeChoiceCount(race, description, eligible)).toBe(expected);
    });
    it("deixa concentrar os bônus apenas quando a regra da raça permite", () => {
        const kallyanach = candidate("Item.kallyanach", { atributosDinamicos: { value: ["for", "des", "con"], description: "" } }).entry;
        kallyanach.name = "Kallyanach";
        const moreau = candidate("Item.moreau", { atributosDinamicos: { value: ["for", "des", "con"], description: "+1 em dois atributos" } }).entry;
        moreau.name = "Moreau - Herança do Lobo";
        const custom = candidate("Item.custom", { atributosDinamicos: { value: ["for", "des", "con"], description: "+2 em um atributo ou +1 em dois atributos" } }).entry;
        for (const race of [kallyanach, custom]) {
            expect(racialAllocationValid(racialAttributeRule(race), ["con", "con"])).toBe(true);
            expect(racialAllocationValid(racialAttributeRule(race), ["des", "con"])).toBe(true);
            expect(racialAllocationValid(racialAttributeRule(race), ["sab", "sab"])).toBe(false);
        }
        expect(racialAllocationValid(racialAttributeRule(moreau), ["con", "con"])).toBe(false);
        expect(racialAllocationValid(racialAttributeRule(moreau), ["des", "con"])).toBe(true);
    });
    it("mantém atributos estruturados quando a raça também tem descrição", () => {
        const salamander = candidate("Item.salamandra", { atributos: { con: 2, des: 1, car: -1 }, description: { value: "Espírito do fogo." } }).entry;
        salamander.name = "Salamandra";
        expect(raceAttributeSummary(salamander)).toBe("Destreza +1 · Constituição +2 · Carisma −1");
    });
    it("soma um Dom e o bônus animal e aplica a penalidade de tamanho do Duende", () => {
        const duende = candidate("Item.duende").entry;
        duende.name = "Duende";
        const selection = { nature: "Natureza Animal", size: "Duende Minúsculo", dons: ["des", "con"], animal: "con" };
        expect(extraRaceAttribute(duende, selection, "con")).toBe(2);
        expect(extraRaceAttribute(duende, selection, "des")).toBe(1);
        expect(extraRaceAttribute(duende, selection, "for")).toBe(-1);
    });

    it("restringe a Prática Arcana a magias de primeiro círculo que causam dano do elemento", () => {
        const fire = candidate("Item.fire", { circulo: 1, rolls: [{ type: "dano", parts: [["2d6", "fogo", ""]] }] }).entry;
        fire.type = "magia";
        fire.category = "arc";
        expect(dragonPracticeMatches(fire, "fogo")).toBe(true);
        expect(dragonPracticeMatches(fire, "frio")).toBe(false);
        expect(dragonPracticeMatches({ ...fire, category: "div" }, "fogo")).toBe(false);
        expect(dragonPracticeMatches({ ...fire, system: { ...fire.system, circulo: 2 } }, "fogo")).toBe(false);
    });
});

describe("opções de raça do criador", () => {
    it("unifica cópias com os mesmos dados e mantém a referência do livro", () => {
        const copy = candidate("Item.copy");
        const cited = candidate("Item.cited", { source: "Jogo do Ano, p. 20" });
        expect(uniqueRaceOptions([copy, cited], new Map())).toEqual([cited.entry]);
    });

    it("preserva variantes com mudanças nos atributos, nas regras do texto ou nas automações", () => {
        const base = candidate("Item.base");
        const attributes = candidate("Item.attributes", { atributos: { for: 1, des: -1, con: 2, sab: 1 } });
        const prose = candidate("Item.prose", { description: { value: "Pode respirar debaixo d'água." } });
        const flags = candidate("Item.flags", {}, { customRules: { feat: true } });
        const candidates = [base, attributes, prose, flags];
        expect(uniqueRaceOptions(candidates, new Map())).toEqual(candidates.map(({ entry }) => entry));
    });

    it("prefere a versão automatizada do Anão quando o jogador pode acessar seus poderes", () => {
        const nativePower = "Compendium.tormenta20.poderes.Item.ZfvrgyuDZB7CAptc";
        const modulePower = "Compendium.t20-theme-overhaul.poderes.Item.1cf575d9a0c7cbbc";
        const native = candidate("Compendium.tormenta20.racas.Item.VZd0kqQaLQzoISfB", {
            atributosDinamicos: { value: [], description: "+1 em Três Atributos Diferentes" },
            description: { value: "" }, grants: grant(nativePower),
        });
        const automated = candidate("Compendium.t20-theme-overhaul.racas.Item.d58ae3d35d250be1", {
            atributosDinamicos: { value: [], description: "" },
            description: { value: "Anões são ligados à tradição." }, grants: grant(modulePower, "Habilidades de Anão"),
        });
        const accessible = new Map([[nativePower, native.entry], [modulePower, automated.entry]]);
        expect(uniqueRaceOptions([native, automated], accessible)).toEqual([automated.entry]);
        accessible.delete(modulePower);
        expect(uniqueRaceOptions([native, automated], accessible)).toEqual([native.entry]);
    });
});
