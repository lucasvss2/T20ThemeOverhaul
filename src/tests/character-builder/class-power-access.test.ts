import { describe, expect, it, vi } from "vitest";
import { CharacterCatalog, type CatalogEntry } from "@/character-builder/catalog";
import { grantedClassPowerChoices, grantedClassPowerOptions, koboldTalents, levelGrantedItems, powerChoices, powerOptions } from "@/character-builder/choices";
import { almaLivreLevel, classPowerGrant } from "@/character-builder/class-power-access";
import { actorAttributeIncreases, availableAttributeIncreases, LEGACY_INCREASE_LEVELS_FLAG } from "@/character-builder/attribute-increase";
import { MODULE_ID } from "@/constants";

vi.mock("@/character-builder/cards", async importOriginal => ({
    ...await importOriginal<typeof import("@/character-builder/cards")>(),
    descriptionText: (html?: string) => html?.replace(/<[^>]+>/g, "") ?? "",
}));

const catalog = new CharacterCatalog();
for (const [name, donor, category, requirements] of [
    ["Mestre em Escola", "Arcanista", "classe", "Especialista em Escola com a escola escolhida, 8º nível de Arcanista"],
    ["Vitalidade", "Destino", "geral", ""],
    ["Acuidade com Arma", "Bucaneiro", "classe", ""],
    ["Alma Livre", "Destino", "geral", ""],
    ["Golpe Pessoal", "Guerreiro", "classe", "5º nível de guerreiro"],
    ["Valentão", "Guerreiro", "classe", ""],
    ["Planejamento Marcial", "Guerreiro", "classe", "treinado em Guerra, 10º nível de guerreiro"],
    ["Ataque Especial", "Guerreiro", "ability", ""],
    ["Paladino do Reino", "Paladino", "classe", "treinado em Nobreza"],
    ["Armas da Cavalaria", "Cavaleiro", "classe", "5º nível de cavaleiro"],
    ["Autoridade Feudal (Cavaleiro)", "Cavaleiro", "classe", "6º nível de cavaleiro"],
    ["Cavaleiro Sagrado", "Cavaleiro", "classe", "treinado em Religião, devoto de uma divindade que aceite paladinos"],
    ["Aura Poderosa", "Paladino", "classe", "6º nível de paladino"],
    ["Armadilha: Laço", "Caçador", "classe", ""],
    ["Armadilha: Rede", "Caçador", "classe", ""],
    ["Armadilha Alquímica", "Caçador", "classe", ""],
    ["Emboscar", "Caçador", "classe", ""],
    ["Ataque Furtivo", "Ladino", "ability", ""],
    ["Duelo", "Cavaleiro", "ability", ""],
    ["Código de Honra", "Cavaleiro", "ability", ""],
    ["Cavaleiro Bandido", "Cavaleiro", "classe", "Código de Honra, Duelo"],
    ["Diferentão", "Kobolds", "racial", ""],
    ["Pestes Oportunistas", "Kobolds", "racial", ""],
] as const) {
    const item: CatalogEntry = { uuid: name, name, category, subtype: donor, type: "poder", source: "Teste",
        system: { description: { value: requirements ? `<p>Pré-requisitos: ${requirements}.</p>` : "" } } };
    catalog.entries.set(item.uuid, item);
}

describe("Alma Livre nas escolhas do nível", () => {
    function available(level: number, used?: string, known = new Set(["alma livre"])) {
        return powerChoices(catalog, "Bucaneiro", level, level, known, {}, new Set(), () => true,
            { almaLivre: { donor: "guerreiro", ...(used ? { used } : {}) } }).map(item => item.name);
    }

    it("usa pelo menos o 1º nível de classe depois de subtrair quatro", () => {
        expect([1, 2, 3, 4, 5, 6, 9].map(almaLivreLevel)).toEqual([1, 1, 1, 1, 1, 2, 5]);
        const fixture = new CharacterCatalog();
        fixture.entries.set("teste", {
            uuid: "teste", name: "Poder de exemplo", category: "classe", subtype: "Guerreiro", type: "poder", source: "Teste",
            system: { description: { value: "<p>Pré-requisito: 1º nível de Guerreiro.</p>" } },
        });
        expect(powerChoices(fixture, "Bucaneiro", 3, 3, new Set(["alma livre"]), {}, new Set(), () => true,
            { almaLivre: { donor: "guerreiro" } }).map(power => power.uuid)).toEqual(["teste"]);
    });

    it("mantém os poderes normais e libera apenas os da classe escolhida, usando nível de personagem menos quatro", () => {
        expect(available(8)).toEqual(["Acuidade com Arma", "Valentão", "Vitalidade"]);
        expect(available(9)).toEqual(["Acuidade com Arma", "Golpe Pessoal", "Valentão", "Vitalidade"]);
        expect(available(14)).not.toContain("Planejamento Marcial");
    });

    it("expõe pré-requisitos pendentes sem liberar a escolha nem incluir poderes de classes sem acesso", () => {
        const options = powerOptions(catalog, "Bucaneiro", 2, 8, new Set(["alma livre"]), {}, new Set(), () => true, { almaLivre: { donor: "guerreiro" } });
        expect(options.find(({ entry }) => entry.name === "Golpe Pessoal")?.restriction).toMatch(/5º nível de guerreiro/);
        expect(options.find(({ entry }) => entry.name === "Acuidade com Arma")).toMatchObject({ restriction: undefined });
        expect(options.some(({ entry }) => entry.name === "Armas da Cavalaria" || entry.name === "Alma Livre")).toBe(false);
        expect(available(8)).not.toContain("Golpe Pessoal");
    });

    it("fecha o acesso após o uso e exige que Alma Livre ainda esteja na ficha", () => {
        expect(available(10, "Golpe Pessoal")).toEqual(["Acuidade com Arma", "Vitalidade"]);
        expect(available(10, undefined, new Set())).not.toContain("Golpe Pessoal");
    });

    it("pode usar o nível efetivo de Alma Livre quando a classe do avanço ainda não cumpre o requisito", () => {
        const learned = new Set(["alma livre"]);
        const without = powerChoices(catalog, "Guerreiro", 2, 9, learned, {}, new Set());
        const withAlmaLivre = powerChoices(catalog, "Guerreiro", 2, 9, learned, {}, new Set(), () => true, { almaLivre: { donor: "guerreiro" } });
        expect(without.some(power => power.name === "Golpe Pessoal")).toBe(false);
        expect(withAlmaLivre.some(power => power.name === "Golpe Pessoal")).toBe(true);
    });
});

describe("Mestre em Escola nas escolhas do nível", () => {
    it("exige o 8º nível de Arcanista e uma escola já configurada", () => {
        const known = new Set(["especialista em escola"]);
        const mastery = (level: number, specialistSchools: ("enc" | "evo")[]) => powerOptions(
            catalog, "Arcanista", level, 12, known, {}, new Set(), () => true, { specialistSchools },
        ).find(({ entry }) => entry.name === "Mestre em Escola");
        expect(mastery(7, ["enc"])?.restriction).toMatch(/8º nível de Arcanista/);
        expect(mastery(8, [])?.restriction).toMatch(/uma escola escolhida em Especialista em Escola/);
        expect(mastery(8, ["enc", "evo"])).toMatchObject({ restriction: undefined });
    });
});

describe("Aumento de Atributo comum às classes", () => {
    it("oferece uma única escolha no lugar das seis variantes do compêndio", () => {
        const fixture = new CharacterCatalog();
        const generic: CatalogEntry = { uuid: "base", name: "Aumento de Atributo", type: "poder", category: "classe", subtype: "Geral",
            source: "Jogo do Ano", system: {} };
        fixture.entries.set(generic.uuid, generic);
        fixture.entries.set("for", { ...generic, uuid: "for", name: "Aumento de Atributo (Força)" });

        expect(powerChoices(fixture, "Bucaneiro", 2, 2, new Set(), {}, new Set()).map(power => power.uuid)).toEqual(["base"]);
        expect(powerChoices(fixture, "Cavaleiro", 2, 2, new Set(), {}, new Set(), power => power.category === "geral")).toEqual([]);
    });

    it("limita cada atributo por patamar e aplica a restrição de idade", () => {
        const fixture = new CharacterCatalog();
        for (const label of ["Força", "Destreza", "Constituição", "Inteligência", "Sabedoria", "Carisma"]) {
            fixture.entries.set(label, { uuid: label, name: `Aumento de Atributo (${label})`, type: "poder",
                category: "classe", subtype: "Geral", source: "Jogo do Ano", system: {} });
        }
        const spent = [{ attribute: "for" as const, level: 3 }];
        expect(availableAttributeIncreases(fixture, spent, 4)).toEqual(["des", "con", "int", "sab", "car"]);
        expect(availableAttributeIncreases(fixture, spent, 5)).toContain("for");
        expect(availableAttributeIncreases(fixture, spent, 5, true)).toEqual(["int", "sab", "car"]);
    });

    it("preserva o patamar registrado de um poder nativo antigo", () => {
        const actor = {
            id: "actor", uuid: "Actor.actor", name: "Ficha", ownership: {},
            items: { contents: [{ id: "antigo", name: "Aumento de Atributo (Destreza)", type: "poder", system: {} }], get: () => null },
        } as unknown as FoundryActor;
        expect(actorAttributeIncreases(actor, 4)).toEqual({ history: [{ attribute: "des", level: 4 }], legacyLevels: { antigo: 4 } });
        actor.flags = { [MODULE_ID]: { [LEGACY_INCREASE_LEVELS_FLAG]: { antigo: 4 } } };
        expect(actorAttributeIncreases(actor, 6).history).toEqual([{ attribute: "des", level: 4 }]);
    });
});

describe("poderes de classe concedidos no ato", () => {
    it("usa o nível de Paladino para os requisitos do poder de Cavaleiro", () => {
        const grant = classPowerGrant("Paladino do Reino", "Paladino", 5, 12)!;
        const available = grantedClassPowerChoices(catalog, grant, 12, new Set(["paladino do reino"]), {}, new Set(["nobr"]));
        expect(available.map(power => power.name)).toEqual(["Armas da Cavalaria"]);
        const options = grantedClassPowerOptions(catalog, grant, 12, new Set(["paladino do reino"]), {}, new Set(["nobr"]));
        expect(options.find(({ entry }) => entry.name === "Autoridade Feudal (Cavaleiro)")?.restriction).toMatch(/6º nível de cavaleiro/);
        expect(levelGrantedItems(catalog, "Paladino", 5, { classId: "paladino", path: "", attribute: "", spells: [],
            power: "Paladino do Reino", grantedClassPowers: ["Armas da Cavalaria"] })).toEqual(["Paladino do Reino", "Armas da Cavalaria"]);
    });

    it("verifica devoção e o nível equivalente de Cavaleiro Sagrado", () => {
        const args = [catalog, "Cavaleiro", 6, 10, new Set<string>(), {}, new Set(["reli"])] as const;
        expect(powerChoices(...args).some(power => power.name === "Cavaleiro Sagrado")).toBe(false);
        expect(powerChoices(...args, () => true, { paladinDevotion: true }).some(power => power.name === "Cavaleiro Sagrado")).toBe(true);
        const grant = classPowerGrant("Cavaleiro Sagrado", "Cavaleiro", 6, 10)!;
        const available = grantedClassPowerChoices(catalog, grant, 10, new Set(["cavaleiro sagrado"]), {}, new Set(["reli"]));
        expect(available.map(power => power.name)).toEqual(["Aura Poderosa"]);
    });

    it("encontra Diferentão entre os talentos e usa os níveis de personagem para a escolha dele", () => {
        expect(koboldTalents(catalog, new Set(["pestes oportunistas"])).map(power => power.name)).toEqual(["Diferentão"]);
        expect(classPowerGrant("Diferentão", "Cavaleiro", 4, 9)).toEqual({ otherThan: "cavaleiro", level: 5 });
        expect(classPowerGrant("Futura Lenda", "Duelista", 1, 1)).toEqual({ donor: "bucaneiro", level: 1 });
    });

    it("restringe as concessões divinas às armadilhas de Caçador que a ficha ainda pode aprender", () => {
        for (const name of ["Armadilha Divina", "Dom de Armadilheiro"]) {
            const grant = classPowerGrant(name, "Bardo", 1, 1)!;
            const powers = grantedClassPowerChoices(catalog, grant, 1, new Set(["armadilha: rede"]), {}, new Set());
            expect(powers.map(power => power.name)).toEqual(["Armadilha: Laço"]);
        }
    });

    it("troca a concessão de Duelo por Ataque Furtivo quando Cavaleiro Bandido é escolhido no 2º nível", () => {
        const level = { classId: "cavaleiro", path: "", spells: [], attribute: "", power: "Cavaleiro Bandido" };
        expect(levelGrantedItems(catalog, "Cavaleiro", 2, level, new Set(["codigo de honra"]))).toEqual(["Ataque Furtivo", "Cavaleiro Bandido"]);
        expect(levelGrantedItems(catalog, "Cavaleiro", 2, level, new Set(["codigo de honra", "ataque furtivo"]))).toEqual(["Cavaleiro Bandido"]);
    });
});
