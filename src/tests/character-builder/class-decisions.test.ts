import { describe, expect, it } from "vitest";
import { CharacterCatalog, type CatalogEntry } from "@/character-builder/catalog";
import { classDecisionItems, classDecisionTraining, classPath, lineageOptions, lineageUpgrade, recordedClassDecisions } from "@/character-builder/class-decisions";
import { learnedSpells, levelGrantedItems, spellFitsClass } from "@/character-builder/choices";

function power(name: string, subtype: string, category = "ability"): CatalogEntry {
    return { uuid: name, name, subtype, category, type: "poder", source: "Jogo do Ano", system: {} };
}

function catalogWith(...entries: CatalogEntry[]): CharacterCatalog {
    const catalog = new CharacterCatalog();
    for (const entry of entries) catalog.entries.set(entry.uuid, entry);
    return catalog;
}

describe("decisões de habilidades de classe", () => {
    it.each([
        ["Arcanista", 1, "Caminho do Arcanista: Bruxo", "Caminho do Arcanista"],
        ["Cavaleiro", 5, "Caminho do Cavaleiro: Montaria", "Caminho do Cavaleiro"],
        ["Duelista", 2, "Escola de Duelo: Tiro", "Escola de Duelo"],
        ["Frade", 5, "Dádiva da Fé: Cura", "Dádiva da Fé"],
        ["Místico", 6, "Afinidade Expandida", "Afinidade Evoluída"],
        ["Paladino", 5, "Bênção da Justiça: Montaria Sagrada", "Bênção da Justiça"],
        ["Treinador", 1, "Tipo: Animal", "Tipo do melhor amigo"],
        ["Treinador", 5, "Treino Intensivo (Treinador)", "Treino Especializado"],
        ["Vassalo", 9, "Lorde: Caminho do Governante", "Caminho de Lorde"],
    ] as const)("oferece a decisão própria de %s no nível de classe %i", (klass, level, name, label) => {
        const branch = power(name, klass);
        const catalog = catalogWith(branch, { ...power(name, "Outra Classe"), uuid: "other" });
        expect(classPath(catalog, klass, level)).toEqual({ label, entries: [branch] });
        expect(classPath(catalog, klass, level + 1)).toBeUndefined();
    });

    it("oferece apenas as escolhas da classe no nível dela em que são adquiridas", () => {
        const catalog = catalogWith(power("Caminho do Arcanista: Feiticeiro", "Arcanista"), power("Caminho do Cavaleiro: Bastião", "Cavaleiro"),
            power("Caminho do Cavaleiro: Montaria", "Cavaleiro"), power("Bênção da Justiça: Égide Sagrada", "Paladino"),
            power("Bênção da Justiça: Montaria Sagrada", "Paladino"), power("Lorde: Caminho do Governante", "Vassalo"));
        expect(classPath(catalog, "Arcanista", 1)?.entries).toHaveLength(1);
        expect(classPath(catalog, "Arcanista", 2)).toBeUndefined();
        expect(classPath(catalog, "Cavaleiro", 4)).toBeUndefined();
        expect(classPath(catalog, "Cavaleiro", 5)?.entries).toHaveLength(2);
        expect(classPath(catalog, "Paladino", 5)?.entries).toHaveLength(2);
        expect(classPath(catalog, "Vassalo", 9)?.entries).toHaveLength(1);
    });

    it("usa as heranças básicas e inclui o treino concedido pela escolha", () => {
        const catalog = catalogWith(power("Linhagem Feérica Básica", "Arcanista"), power("Linhagem Feérica Aprimorada", "Arcanista"),
            power("Linhagem Abençoada Básica", "Arcanista", "classe"), power("Linhagem Rubra", "Arcanista"));
        const choice = { path: "Caminho do Arcanista: Feiticeiro", lineage: "Linhagem Feérica Básica" };
        expect(lineageOptions(catalog).map(entry => entry.name)).toEqual(["Linhagem Abençoada Básica", "Linhagem Feérica Básica"]);
        expect(classDecisionItems(choice)).toEqual([choice.path, choice.lineage]);
        expect(classDecisionTraining(catalog, choice)).toEqual(["enga"]);
        expect(classDecisionTraining(catalog, { path: "", affinity: "terra" })).toEqual(["inve"]);
    });

    it("recupera o caminho e a linhagem de uma ficha anterior ao criador", () => {
        const path = power("Caminho do Arcanista: Feiticeiro", "Arcanista");
        const base = power("Linhagem Dracônica Básica", "Arcanista");
        const advanced = power("Linhagem Dracônica Aprimorada", "Arcanista");
        const other = power("Linhagem Feérica Aprimorada", "Arcanista");
        const catalog = catalogWith(path, base, advanced, other);
        const restored = recordedClassDecisions(catalog, "Arcanista", undefined, new Set(["caminho do arcanista: feiticeiro", "linhagem draconica"]));
        expect(restored).toMatchObject({ path: path.uuid, lineage: base.uuid });
        expect(lineageUpgrade(catalog, "linhagem draconica basica", "Herança Aprimorada")).toBe(advanced);
        expect(levelGrantedItems(catalog, "Arcanista", 6, { classId: "class", attribute: "", path: "", power: "power", spells: [], additionalAbilities: [advanced.uuid] }))
            .toEqual([advanced.uuid, "power"]);
    });
});

describe("magias das escolhas de classe", () => {
    const spell = (school: string, category: string, circle = 1): CatalogEntry => ({
        ...power("Magia", "", category), type: "magia", system: { escola: school, circulo: circle },
    });

    it("aplica círculo, escolas, Necromante e Linhagem Abençoada ao catálogo de magias", () => {
        expect(spellFitsClass(spell("enc", "arc"), "arc", 1, "necromante", "")).toBe(false);
        expect(spellFitsClass(spell("evo", "arc"), "arc", 1, "necromante", "")).toBe(true);
        expect(spellFitsClass(spell("nec", "div"), "arc", 1, "necromante", "")).toBe(true);
        expect(spellFitsClass(spell("nec", "div"), "arc", 1, "feiticeiro", "")).toBe(false);
        expect(spellFitsClass(spell("abj", "div"), "arc", 2, "feiticeiro", "linhagem abencoada basica")).toBe(true);
        expect(spellFitsClass(spell("abj", "div", 2), "arc", 2, "feiticeiro", "linhagem abencoada basica")).toBe(false);
        expect(spellFitsClass(spell("abj", "div", 2), "arc", 2, "feiticeiro", "linhagem abencoada basica", undefined, 3)).toBe(true);
        expect(spellFitsClass(spell("abj", "uni"), "arc", 1, "", "", ["enc", "tra", "ilu"])).toBe(false);
        expect(spellFitsClass(spell("abj", "arc", 2), "arc", 1, "mago", "")).toBe(false);
    });

    it("inclui magia automática e magia adicional sem duplicar o item na ficha", () => {
        expect(learnedSpells({ classId: "1", attribute: "", power: "", path: "", spells: ["magia1", "magia2"],
            automaticSpells: ["automatica", "magia2"], bonusSpell: "bonus" })).toEqual(["magia1", "magia2", "automatica", "bonus"]);
    });
});
