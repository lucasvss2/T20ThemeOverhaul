import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID } from "@/constants";
import { adjacentEnemy, setupTemeroso } from "@/alchemy/temeroso";
import { SLIPPERY_AREA_FLAG, setupSlipperyArea } from "@/alchemy/slippery-area";

vi.mock("@/grito-kiai", () => ({ getKeptD20Natural: () => 8 }));
vi.mock("@/duration-manager/index", () => ({ registerExpectedCondition: vi.fn() }));

const point = (x: number, y: number, action?: string) => ({ x, y, action });

function foundryMovement(total: number, round = 3) {
    const scene = { id: "scene", grid: { size: 100, distance: 1.5 }, templates: { contents: [{ id: "grease", x: 200, y: 100,
        flags: { [MODULE_ID]: { [SLIPPERY_AREA_FLAG]: { combatId: "combat", firstRound: 2, bounds: { x: 0, y: 0, width: 200, height: 200 } } } },
    }] } };
    const actor = { id: "actor", name: "Alvo", system: { pericias: { acro: {} }, attributes: { movement: { walk: { value: 9 } } } },
        rollPericia: vi.fn(async () => ({ rolls: [{ total }] })), toggleStatusEffect: vi.fn(async () => undefined) };
    type Movement = { origin: ReturnType<typeof point>; destination: ReturnType<typeof point>; passed?: { distance?: number; waypoints?: ReturnType<typeof point>[] } };
    class Token {
        parent = scene;
        actor = actor;
        async _preUpdateMovement(_move: Movement, _operation: object): Promise<boolean> { return true; }
    }
    vi.stubGlobal("CONFIG", { Token: { documentClass: Token } });
    vi.stubGlobal("Hooks", { on: vi.fn() });
    vi.stubGlobal("canvas", { scene });
    vi.stubGlobal("game", { combat: { id: "combat", round } });
    vi.stubGlobal("ui", { notifications: { info: vi.fn(), warn: vi.fn() } });
    setupSlipperyArea();
    return new Token();
}

describe("Acrobacia na área criada pela granada", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("testa um trajeto que cruza o molde com início e fim fora", async () => {
        const token = foundryMovement(12);
        expect(await token._preUpdateMovement({ origin: point(0, 100), destination: point(500, 100) }, {})).toBe(true);
        expect(token.actor.rollPericia).toHaveBeenCalledOnce();
        expect(token.actor.rollPericia).toHaveBeenCalledWith("acro", { message: true });
    });

    it("impede o deslocamento na falha, e derruba quando o resultado fica 5 abaixo da CD", async () => {
        const token = foundryMovement(4);
        expect(await token._preUpdateMovement({ origin: point(0, 100), destination: point(220, 100) }, {})).toBe(false);
        expect(token.actor.toggleStatusEffect).toHaveBeenCalledWith("caido", { active: true });
    });

    it("usa a CD efetiva 15 quando tenta andar mais de metade do deslocamento", async () => {
        const token = foundryMovement(12);
        const next = point(500, 100);
        expect(await token._preUpdateMovement({ origin: point(0, 100), destination: next, passed: { waypoints: [next], distance: 7.5 } }, {})).toBe(false);
        expect(token.actor.toggleStatusEffect).not.toHaveBeenCalled();
    });

    it("ignora a rodada do arremesso e um trajeto que contorna a área", async () => {
        const sameRound = foundryMovement(4, 2);
        const later = foundryMovement(4, 3);
        expect(await sameRound._preUpdateMovement({ origin: point(0, 100), destination: point(500, 100) }, {})).toBe(true);
        expect(await later._preUpdateMovement({ origin: point(0, 0), destination: point(500, 0) }, {})).toBe(true);
        expect(sameRound.actor.rollPericia).not.toHaveBeenCalled();
        expect(later.actor.rollPericia).not.toHaveBeenCalled();
    });
});

describe("Temeroso por adjacência", () => {
    const source = { x: 0, y: 0, widthSq: 2, heightSq: 2, elevation: 0, disposition: 1, actorUuid: "Actor.1" };
    const enemy = { ...source, x: 200, y: 200, widthSq: 1, heightSq: 1, disposition: -1, actorUuid: "Actor.2" };
    beforeEach(() => vi.clearAllMocks());
    afterEach(() => vi.unstubAllGlobals());

    it("reconhece o contato diagonal junto à borda de criaturas grandes", () => {
        expect(adjacentEnemy(source, enemy, 100)).toBe(true);
        expect(adjacentEnemy(source, { ...enemy, x: 300 }, 100)).toBe(false);
        expect(adjacentEnemy(source, { ...enemy, disposition: 1 }, 100)).toBe(false);
        expect(adjacentEnemy(source, { ...enemy, elevation: 3 }, 100)).toBe(false);
    });

    it("aplica Abalado ao aproximar e remove apenas seu próprio efeito quando o inimigo se afasta", async () => {
        const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
        const scene = { grid: { size: 100 } };
        const item = { type: "poder", name: "Temeroso" };
        const actor = { uuid: "Actor.1", items: { contents: [item] }, effects: { contents: [] as Array<Record<string, unknown>> }, statuses: new Set(),
            createEmbeddedDocuments: vi.fn(async (_type: string, data: Record<string, unknown>[]) => actor.effects.contents.push({ ...data[0], id: "fear" })),
            deleteEmbeddedDocuments: vi.fn(async () => { actor.effects.contents = []; }) };
        const threat = { uuid: "Actor.2" };
        const document = { id: "foe", x: 100, y: 100, disposition: -1, parent: scene, actor: threat };
        vi.stubGlobal("Hooks", { on: (key: string, callback: (...args: unknown[]) => void) => handlers.set(key, [...(handlers.get(key) ?? []), callback]) });
        vi.stubGlobal("game", { user: { id: "gm", isGM: true }, users: { contents: [{ id: "gm", isGM: true, active: true }] } });
        vi.stubGlobal("canvas", { scene, tokens: { placeables: [{ id: "self", actor, document: { x: 0, y: 0, disposition: 1 } }, { id: "foe", actor: threat, document }] } });
        vi.stubGlobal("CONFIG", { ActiveEffect: { documentClass: { fromStatusEffect: async () => ({ toObject: () => ({ name: "Abalado", statuses: ["abalado"] }) }) } } });
        setupTemeroso();
        handlers.get("canvasReady")?.forEach(handler => handler());
        await vi.waitFor(() => expect(actor.createEmbeddedDocuments).toHaveBeenCalledOnce());
        handlers.get("updateToken")?.forEach(handler => handler(document, { x: 300 }));
        await vi.waitFor(() => expect(actor.deleteEmbeddedDocuments).toHaveBeenCalledWith("ActiveEffect", ["fear"]));
    });
});
