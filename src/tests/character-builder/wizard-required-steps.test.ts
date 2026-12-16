import { describe, expect, it } from "vitest";
import { walk } from "@/character-builder/dialog";
import { allowedGolemEnergy, golemAttribute, golemMovement, golemSize } from "@/character-builder/golem-rules";
import { minorDeities } from "@/divindades/minor-catalog";
import { CharacterCatalog } from "@/character-builder/catalog";
import { powerCandidates, powerOptions } from "@/character-builder/choices";
import { WYNLLA_ORIGINS } from "@/atlas/wynlla-rules";

describe("etapas obrigatórias do criador", () => {
    it("não conclui quando o jogador volta do primeiro painel aplicável", async () => {
        expect(await walk([{ show: async () => "skip" }, { show: async () => "back" }])).toBe(false);
    });

    it("mantém as etapas opcionais fora do caminho ao voltar e avançar", async () => {
        let revisited = false;
        const completed = await walk([
            { show: async () => "next" },
            { show: async () => "skip" },
            { show: async () => { if (revisited) return "next"; revisited = true; return "back"; } },
        ]);
        expect(completed).toBe(true);
    });
});

describe("chassis de golem", () => {
    it("combina atributos do golem, do chassi e do tamanho sem duplicar o bônus", () => {
        const choice = { chassis: "dourado", size: "gra" } as const;
        expect((["for", "car", "des"] as const).map(key => golemAttribute(choice, key))).toEqual([2, 1, -1]);
        expect(golemSize({ chassis: "mashin", size: "gra" })).toBe("med");
        expect(golemMovement("ferro")).toEqual({ base: 6, ignoreEquipment: true });
    });

    it("bloqueia fontes proibidas para Carne e Gelo Eterno", () => {
        expect((["frio", "fogo", "vapor"] as const).every(energy => !allowedGolemEnergy("carne", energy))).toBe(true);
        expect(allowedGolemEnergy("gelo", "frio")).toBe(true);
        expect(allowedGolemEnergy("gelo", "fogo")).toBe(false);
        expect(allowedGolemEnergy("gelo", "vapor")).toBe(false);
    });
});

it("expõe as obrigações e restrições de todas as divindades menores do catálogo", () => {
    for (const deity of minorDeities) expect(deity.obligations, deity.name).toBeTruthy();
});

it("mostra poderes de magia sem requisitos impressos como indisponíveis para não conjuradores", () => {
    const catalog = new CharacterCatalog();
    catalog.entries.set("magia", { uuid: "magia", name: "Magia Ilimitada", category: "geral", subtype: "Magia", type: "poder", source: "Jogo do Ano", system: {} });
    const choices = (name: string) => powerOptions(catalog, name, 2, 2, new Set(), {}, new Set());
    expect(choices("Guerreiro")[0].restriction).toBe("Requer uma classe que permita lançar magias.");
    expect(choices("Bardo")[0].restriction).toBeUndefined();
});

it("reserva Presente de Wynlla às origens do Atlas, mesmo para um conjurador arcano", () => {
    const catalog = new CharacterCatalog();
    catalog.entries.set("wynlla", { uuid: "wynlla", name: "Presente de Wynlla", category: "geral", subtype: "Magia", type: "poder", source: "Atlas de Arton", system: {} });
    expect(powerCandidates(catalog, "Arcanista", () => true)).toEqual([]);
    expect(WYNLLA_ORIGINS.has("soldado")).toBe(true);
    expect(WYNLLA_ORIGINS.has("charlatao")).toBe(false);
    expect(WYNLLA_ORIGINS.has("personalizada")).toBe(false);
});
