import { describe, expect, it } from "vitest";
import { CharacterCatalog, type CatalogEntry } from "@/character-builder/catalog";
import { cardPicker } from "@/character-builder/cards";
import { fixedOriginSkills, originPowers, standardOrigins } from "@/character-builder/origin-rules";
import { fixedOriginGrants } from "@/character-builder/special-origin-choices";

function power(name: string, subtype: string, category: string): CatalogEntry {
    return { uuid: name, name, subtype, category, type: "poder", source: "Jogo do Ano", system: {} };
}

describe("benefícios de origem", () => {
    it("resolve tanto o poder próprio de Charlatão quanto os poderes gerais listados no livro", () => {
        const origin = standardOrigins.Charlatão;
        const more = [
            power("Alpinista Social", "Charlatão", "origem"),
            power("Aparência Inofensiva", "Destino", "geral"),
            power("Sortudo", "Destino", "geral"),
            power("Punguista", "Criminoso", "origem"),
        ];
        expect(origin.skills).toEqual(["enga", "joga"]);
        expect(originPowers("Charlatão", origin.powers, more)).toEqual(["Alpinista Social", "Aparência Inofensiva", "Sortudo"]);
        expect(standardOrigins["Assistente de Laboratório"].group).toBe("tormenta");
        for (const origin of ["Capanga", "Gladiador", "Guarda", "Soldado"]) expect(standardOrigins[origin].group).toBe("combate");
    });

    it("reconhece os treinos fixos com e sem Ofício especializado", () => {
        const options = [{ value: "conh", label: "Conhecimento" }, { value: "cura", label: "Cura" }, { value: "ofic", label: "Ofício" }];
        expect(fixedOriginSkills("Você é treinada em Cura e Ofício (alquimista).", options)).toEqual(["cura", "alqu"]);
        expect(fixedOriginSkills("Você é treinado em Conhecimento e Ofício (escriba).", options)).toEqual(["conh", "trade:escriba"]);
        expect(fixedOriginSkills("Você é treinado em um Ofício a sua escolha.", options)).toEqual(["ofic"]);
    });

    it("concede ao Escriba o poder Lendas e Histórias mesmo quando há uma magia homônima", () => {
        const catalog = new CharacterCatalog();
        const song = power("Lendas e Histórias", "Bardo", "classe");
        catalog.entries.set("spell", { ...song, uuid: "spell", type: "magia" });
        catalog.entries.set(song.uuid, song);
        expect(fixedOriginGrants(catalog, "Escriba")).toEqual([song.uuid]);
    });

    it("restaura no máximo um poder e dois benefícios em Versátil", () => {
        const html = cardPicker("versatile", "Versátil", [
            { value: "one", label: "Poder 1", group: "power" },
            { value: "two", label: "Poder 2", group: "power" },
            { value: "skill", label: "Perícia", group: "skill" },
        ], { selected: ["one", "two", "skill"], limit: 2, groupLimits: { power: 1 } });
        expect(html.match(/\bchecked\b/g)).toHaveLength(2);
        expect(html).not.toMatch(/value="two"[^>]*\bchecked\b/);
    });
});
