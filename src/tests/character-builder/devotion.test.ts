import { afterEach, describe, expect, it, vi } from "vitest";
import { CharacterCatalog, type CatalogEntry } from "@/character-builder/catalog";
import { actorDevotionGrants, availableDevotions, chooseDevotion, DEVOTION_GRANT, devotionKey, PANTHEON, SERVE_GOOD, validateDevotion, type DevotionContext } from "@/character-builder/devotion";
import { step } from "@/character-builder/dialog";
import { MODULE_ID } from "@/constants";
import { minorDeity } from "@/divindades/minor-catalog";

vi.mock(import("@/character-builder/dialog"), async original => ({
    ...await original(),
    step: vi.fn(async () => "closed" as const),
}));

function catalog() {
    const catalog = new CharacterCatalog();
    for (const name of ["Allihanna", "Arsenal", "Khalmyr", "Valkaria", "Cette", "Beluhga"]) {
        const id = devotionKey(name);
        const minor = minorDeity(name);
        const powers = [1, ...(minor ? [] : [2, 3])].map(n => `${id}:${n}`);
        catalog.deities.set(id, { name, source: "Teste", powers, minor });
        for (const uuid of powers) catalog.entries.set(uuid, { uuid, name: uuid, subtype: name } as CatalogEntry);
    }
    return catalog;
}

const context = (classes: string[], key = "", granted: string[] = []): DevotionContext => ({ race: "Humano", classes, key, granted });

afterEach(() => vi.unstubAllGlobals());

describe("Devoção na criação e no Level UP", () => {
    it("mostra Arsenal em ambos os casos e só permite escolhê-lo quando a classe é elegível", async () => {
        vi.stubGlobal("game", { actors: { contents: [] } });
        const book = catalog();
        const mockedStep = vi.mocked(step);
        const save = vi.fn();
        const attempt = new FormData();
        attempt.set("deity", "arsenal");

        for (const [className, eligible] of [["Paladino", false], ["Guerreiro", true]] as const) {
            save.mockClear();
            await chooseDevotion(book, availableDevotions(book, context([className])), "Criar personagem", "", save);
            const options = mockedStep.mock.lastCall![0];
            const arsenal = options.content.match(/<input[^>]*value="arsenal"[^>]*>/)?.[0];
            expect(arsenal).toBeDefined();
            expect(arsenal!.includes(" disabled")).toBe(!eligible);
            options.save!(attempt);
            expect(options.validate!(attempt) === undefined).toBe(eligible);
            expect(save).toHaveBeenCalledTimes(eligible ? 1 : 0);
        }
    });

    it("restringe Druida e Ermitão independentemente da raça", () => {
        vi.stubGlobal("game", { actors: { contents: [] } });
        for (const name of ["Druida", "Ermitão"]) {
            expect(availableDevotions(catalog(), context([name]))).toEqual(["allihanna", "beluhga"]);
        }
    });

    it("com Divindade livre, oferece qualquer divindade do catálogo a todas as raças e classes", () => {
        const otherPaladin = { id: "other", type: "character", system: { detalhes: { divindade: "Beluhga" } },
            items: { contents: [{ name: "Paladino", type: "classe" }] } };
        vi.stubGlobal("game", { actors: { contents: [otherPaladin] } });
        const book = catalog();
        const unlisted = minorDeity("Escamandra")!;
        const key = devotionKey(unlisted.name);
        book.deities.set(key, { name: unlisted.name, source: "Teste", minor: unlisted, powers: [] });
        const free = (names: string[]) => ({ ...context(names), race: "Osteon", freeDevotion: true });

        for (const name of ["Paladino", "Druida", "Clérigo", "Usurpador", "Ladino"]) {
            expect(availableDevotions(book, free([name]))).toEqual(expect.arrayContaining([...book.deities.keys()]));
        }
        expect(availableDevotions(book, { ...free(["Paladino"]), freeDevotion: false })).not.toContain(key);
        expect(validateDevotion(book, free(["Paladino"]), { key, granted: [] })).toBe(true);
        expect(validateDevotion(book, free(["Paladino"]), { key: "arsenal", granted: ["arsenal:1"] })).toBe(false);
        expect(validateDevotion(book, free(["Paladino"]), { key: "arsenal", granted: ["arsenal:1", "arsenal:2"] })).toBe(true);
        expect(validateDevotion(book, free(["Paladino"]), { key: "", granted: [] })).toBe(false);
    });

    it("com Divindade livre, mantém o patrono ao fazer multiclasse e valida o novo poder concedido", () => {
        const book = catalog();
        const prior = { ...context(["Guerreiro"], "arsenal", ["arsenal:1"]), freeDevotion: true };
        const choice = { key: "arsenal", granted: ["arsenal:1", "arsenal:2"] };

        expect(availableDevotions(book, prior, "Paladino")).toEqual(["arsenal"]);
        expect(validateDevotion(book, prior, choice, "Paladino")).toBe(true);
        expect(validateDevotion(book, { ...prior, freeDevotion: false }, choice, "Paladino")).toBe(false);
    });

    it("oferece opções próprias para Paladino, Santo, Clérigo e Usurpador", () => {
        vi.stubGlobal("game", { actors: { contents: [] } });
        expect(availableDevotions(catalog(), context(["Paladino"]))).toEqual([SERVE_GOOD, "khalmyr", "valkaria", "cette", "beluhga"]);
        expect(availableDevotions(catalog(), context(["Santo"]))).not.toContain(SERVE_GOOD);
        expect(availableDevotions(catalog(), context(["Clérigo"]))).toEqual([PANTHEON, "allihanna", "arsenal", "khalmyr", "valkaria", "cette", "beluhga"]);
        expect(availableDevotions(catalog(), context(["Usurpador"]))).toEqual([""]);
        expect(availableDevotions(catalog(), context(["Usurpador"]), "Paladino")).toEqual([]);
        expect(availableDevotions(catalog(), context(["Guerreiro"], "arsenal"), "Usurpador")).toEqual([]);
    });

    it("adota a interseção na multiclasse e mantém a devoção compatível", () => {
        vi.stubGlobal("game", { actors: { contents: [] } });
        expect(availableDevotions(catalog(), context(["Guerreiro"], "khalmyr"), "Paladino")).toEqual(["khalmyr"]);
        expect(availableDevotions(catalog(), context(["Clérigo"], "arsenal"), "Paladino")).toEqual(["khalmyr", "valkaria", "cette", "beluhga"]);
        expect(availableDevotions(catalog(), context(["Druida"], "allihanna"), "Paladino")).toEqual(["beluhga"]);
    });

    it("bloqueia a multiclasse quando o único patrono compartilhado já tem paladino", () => {
        vi.stubGlobal("game", { actors: { contents: [{ id: "other", type: "character", system: { detalhes: { divindade: "Beluhga" } },
            items: { contents: [{ name: "Paladino", type: "classe" }] } }] } });
        expect(availableDevotions(catalog(), context(["Druida"], "allihanna"), "Paladino")).toEqual([]);
        expect(availableDevotions(catalog(), { ...context(["Paladino"], "beluhga"), actorId: "other" })).toEqual(["beluhga"]);
    });

    it("mantém o primeiro poder, exige o segundo para Devoto Fiel e respeita o único do deus menor", () => {
        vi.stubGlobal("game", { actors: { contents: [] } });
        const book = catalog();
        const existing = context(["Guerreiro"], "khalmyr", ["khalmyr:1"]);
        expect(validateDevotion(book, existing, { key: "khalmyr", granted: ["khalmyr:1"] }, "Paladino")).toBe(false);
        expect(validateDevotion(book, existing, { key: "khalmyr", granted: ["khalmyr:1", "khalmyr:2"] }, "Paladino")).toBe(true);
        expect(validateDevotion(book, existing, { key: "khalmyr", granted: ["khalmyr:2", "khalmyr:3"] }, "Paladino")).toBe(false);
        expect(validateDevotion(book, context(["Guerreiro"]), { key: "cette", granted: ["cette:1"] }, "Paladino")).toBe(true);
        expect(validateDevotion(book, context(["Guerreiro"]), { key: PANTHEON, granted: [], energy: "negativa" }, "Clérigo")).toBe(true);
        expect(validateDevotion(book, context(["Clérigo"], PANTHEON), { key: PANTHEON, granted: [] })).toBe(false);
        expect(validateDevotion(book, { ...context(["Clérigo"], PANTHEON), energy: "positiva" }, { key: PANTHEON, granted: [], energy: "negativa" })).toBe(false);
    });

    it("reconhece poderes da devoção gravados e objetos legados pelo patrono", () => {
        const marked = { id: "1", type: "poder", name: "khalmyr:1", system: { tipo: "concedido", subtipo: "Arsenal" }, flags: { [MODULE_ID]: { [DEVOTION_GRANT]: "khalmyr" } } };
        const legacy = { id: "2", type: "poder", name: "khalmyr:2", system: { tipo: "concedido", subtipo: "Khalmyr" } };
        const foreign = { id: "3", type: "poder", name: "khalmyr:3", system: { tipo: "concedido", subtipo: "Arsenal" } };
        expect([...actorDevotionGrants(catalog(), "khalmyr", [marked, legacy, foreign]).values()]).toEqual([marked, legacy]);
    });
});
