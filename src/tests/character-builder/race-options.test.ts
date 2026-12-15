import { describe, expect, it } from "vitest";
import type { CatalogEntry, ItemSource } from "@/character-builder/catalog";
import { racialAttributeChoiceCount, uniqueRaceOptions } from "@/character-builder/race-options";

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
