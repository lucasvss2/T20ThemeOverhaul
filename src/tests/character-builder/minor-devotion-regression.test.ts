import { describe, expect, it, vi } from "vitest";
import { MODULE_ID } from "@/constants";
import { CharacterCatalog } from "@/character-builder/catalog";
import { availableDevotions, devotionEnergies, devotionKey } from "@/character-builder/devotion";
import { stoneWeaponBonus } from "@/character-builder/class-proficiencies";
import { allowsMinorDevotee, minorDeities, minorDeity } from "@/divindades/minor-catalog";
import { isFearEffect, normalizeMinorPower } from "@/divindades/minor-grants";

describe("regressão de devoção e escolhas de classe", () => {
    it("mantém a Espada-Deus selecionável para devotos elegíveis sem acesso ao compêndio", async () => {
        vi.stubGlobal("game", { packs: { contents: [] } });
        try {
            const catalog = new CharacterCatalog();
            await catalog.load();
            expect(catalog.deities.size).toBe(minorDeities.length);
            const key = devotionKey("Espada Deus");
            expect(key).toBe("a espada-deus");
            const context = { race: "Humano", key: "", granted: [], classes: ["Guerreiro"] };
            expect(availableDevotions(catalog, context)).toContain(key);
            expect(availableDevotions(catalog, { ...context, classes: ["Arcanista"] })).not.toContain(key);
            expect(availableDevotions(catalog, { ...context, classes: ["Clérigo"] })).not.toContain("akok");
            const power = await catalog.item(catalog.deities.get(key)!.powers[0]);
            expect(power.name).toBe("Espadachim Divino");
            expect(power.flags?.[MODULE_ID].characterSource).toBe(minorDeity("A Espada-Deus")?.powerUuid);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("consulta a lista de Irione e entende a grafia de Kobolds na ficha", () => {
        const irione = minorDeity("Irione")!;
        expect(allowsMinorDevotee(irione, "Dahllan", "Guerreiro")).toBe(false);
        expect(allowsMinorDevotee(irione, "Elfo", "Guerreiro")).toBe(true);
        expect(allowsMinorDevotee(irione, "Dahllan", "Bardo")).toBe(true);
        for (const name of ["Akok", "Apis", "Canastra", "Dunsark", "Luvithy", "Tukala"]) {
            expect(allowsMinorDevotee(minorDeity(name)!, "Kobolds", "Guerreiro")).toBe(true);
        }
        expect(allowsMinorDevotee(minorDeity("Sartan")!, "Humano", "Clérigo")).toBe(false);
    });

    it("oferece a energia do patrono somente para Canalizar Energia", () => {
        const catalog = new CharacterCatalog();
        for (const name of ["Akok", "Garth", "Cette"]) {
            catalog.deities.set(name.toLowerCase(), { name, source: "Guia", powers: [], minor: minorDeity(name) });
        }
        expect(devotionEnergies(catalog, "akok", ["Clérigo"])).toEqual(["positiva"]);
        expect(devotionEnergies(catalog, "garth", ["Frade"])).toEqual(["negativa"]);
        expect(devotionEnergies(catalog, "cette", ["Guerreiro", "Clérigo"])).toEqual(["positiva", "negativa"]);
        expect(devotionEnergies(catalog, "cette", ["Guerreiro"])).toEqual([]);
    });

    it("corrige os poderes do Guia sem alterar outros itens de mesmo nome", () => {
        const system = { tipo: "concedido", ativacao: { execucao: "padrao", custo: 0 } };
        const item = { name: "Despertar do Gigante", type: "poder", system, _stats: { compendiumSource: "Compendium.mod.guia-de-deuses-menores.Item.teste" } };
        const custom = { ...item, system: { ...system }, _stats: { compendiumSource: "Item.teste" } };
        normalizeMinorPower(item);
        normalizeMinorPower(custom);
        expect(item.system.ativacao).toEqual({ execucao: "move", custo: 3 });
        expect(custom.system.ativacao).toEqual({ execucao: "padrao", custo: 0 });
        expect(isFearEffect("<p>O alvo fica apavorado.</p>")).toBe(true);
        expect(isFearEffect("<p>O alvo fica caído.</p>")).toBe(false);
    });

    it("aplica Machado de Pedra à arma escolhida e às armas naturais", () => {
        const actor = { items: { contents: [{ type: "poder", name: "Machado de Pedra" }] },
            flags: { [MODULE_ID]: { characterClassDecisions: { "machado de pedra": { stoneWeaponName: "Montante" } } } } };
        expect(stoneWeaponBonus(actor, { type: "arma", name: "Montante" })).toBe(1);
        expect(stoneWeaponBonus(actor, { type: "arma", name: "Garras", system: { proficiencia: "natural" } })).toBe(1);
        expect(stoneWeaponBonus(actor, { type: "arma", name: "Espada curta" })).toBe(0);
    });
});
