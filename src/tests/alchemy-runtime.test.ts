import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyPowderVisibility, setupAlchemy } from "@/alchemy";
import { chooseThrowArea } from "@/alchemy/placement";
import { dispatchSpellResistanceToTarget } from "@/spell-resistance";

vi.mock("@/alchemy/placement", () => ({ chooseThrowArea: vi.fn(), distanceTo: () => 4.5 }));
vi.mock("@/spell-resistance", () => ({ autoApplyBuffEffects: vi.fn(), dispatchSpellResistanceToTarget: vi.fn(), getTargetUserId: () => "GM" }));

function testActor(id: string) {
    return {
        id, uuid: `Actor.${id}`, name: id,
        items: { contents: [{ type: "poder", name: "Granadeiro" }, { type: "poder", name: "Alquimista Exímio" }, { type: "poder", name: "Alquimista de Batalha" }] },
        system: { attributes: { nivel: { value: 6 } }, atributos: { int: { value: 7 }, des: { value: 2 } } },
    };
}

function testToken(id: string) {
    return { id, name: id, actor: testActor(id), document: { x: 0, y: 0, width: 1, height: 1 } };
}

function testWorld() {
    const caster = testToken("Veldrik");
    const inside = testToken("dentro");
    const alsoInside = testToken("também dentro");
    const outside = testToken("fora");
    const scene = { id: "scene", createEmbeddedDocuments: vi.fn(async () => []) };
    const targets = new Set([outside]);
    const native = vi.fn();
    class FakeItem {
        id = "real-item";
        type = "consumivel";
        actor = caster.actor;
        system: Record<string, unknown> = { tipo: "alchemy", qtd: 2 };
        hasAreaTarget = true;
        constructor(readonly name: string, readonly damage: number = 18) {}
        clone() { return new FakeItem(this.name, this.damage); }
        updateSource = vi.fn();
        prepareFinalAttributes() {}
        getAttackToHit() { return { parts: [] }; }
        async rollDamage() {}
        async roll() {
            const clone = this.clone();
            native(clone.hasAreaTarget, clone.updateSource.mock.calls);
            this.system["qtd"] = Number(this.system["qtd"]) - 1;
            return { id: "chat", rolls: this.damage > 0 ? [{ total: this.damage, options: { type: "damage" }, formula: "2d12 + 9" }] : [], getFlag: () => undefined };
        }
    }
    vi.stubGlobal("CONFIG", { Item: { documentClass: FakeItem } });
    vi.stubGlobal("Hooks", { once: (_event: string, callback: () => void) => callback() });
    vi.stubGlobal("canvas", { scene, tokens: { placeables: [caster, inside, alsoInside, outside] } });
    vi.stubGlobal("game", { user: { id: "GM", targets } });
    vi.stubGlobal("ui", { notifications: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } });
    vi.stubGlobal("randomID", () => "request");
    setupAlchemy();
    return { FakeItem, inside, alsoInside, outside, scene, targets, native };
}

describe("uso de um preparado pela ficha", () => {
    beforeEach(() => vi.clearAllMocks());
    afterEach(() => vi.unstubAllGlobals());

    it("suprime a invisibilidade derivada enquanto o pó está presente", () => {
        expect(applyAndRead(["invisivel", "t20-po-do-aparecimento", "abalado"])).toEqual(["t20-po-do-aparecimento", "abalado"]);
        expect(applyAndRead(["invisivel", "abalado"])).toEqual(["invisivel", "abalado"]);
        function applyAndRead(source: string[]) {
            const statuses = new Set(source);
            applyPowderVisibility(statuses);
            return [...statuses];
        }
    });

    it("envia uma resistência por criatura dentro do molde e ignora o alvo T de fora", async () => {
        const { FakeItem, inside, alsoInside, scene, native } = testWorld();
        const geometry = { x: 100, y: 100, t: "circle", distance: 3 };
        vi.mocked(chooseThrowArea).mockResolvedValue({ scene, data: geometry, inside: [inside, alsoInside, alsoInside] } as never);
        const item = new FakeItem("Bomba");
        await item.roll();
        expect(native).toHaveBeenCalledWith(false, [[expect.objectContaining({ "system.resistencia.atributo": "int", "system.resistencia.bonus": 2 })]]);
        expect(scene.createEmbeddedDocuments).toHaveBeenCalledWith("MeasuredTemplate", [geometry]);
        expect(dispatchSpellResistanceToTarget).toHaveBeenCalledTimes(2);
        expect(dispatchSpellResistanceToTarget).toHaveBeenCalledWith(expect.objectContaining({ targetActorId: inside.id, resistSkill: "refl", cd: 22, autoRoll: true }));
        expect(item.system["qtd"]).toBe(1);
    });

    it("usa apenas o alvo T no Visco e leva a condição e o teste de Fortitude", async () => {
        const { FakeItem, outside, scene } = testWorld();
        const item = new FakeItem("Visco Persistente");
        await item.roll();
        expect(scene.createEmbeddedDocuments).not.toHaveBeenCalled();
        expect(dispatchSpellResistanceToTarget).toHaveBeenCalledOnce();
        expect(dispatchSpellResistanceToTarget).toHaveBeenCalledWith(expect.objectContaining({
            targetActorId: outside.id, resistSkill: "fort", cd: 22, resistOutcome: "parcial", damageTotal: 18,
            itemConditions: [expect.objectContaining({ statusId: "enredado", applyOn: "fail" })],
        }));
    });

    it("não gasta dose ao cancelar o molde ou usar um frasco sem alvo", async () => {
        const { FakeItem, targets, native } = testWorld();
        vi.mocked(chooseThrowArea).mockResolvedValue(null);
        const bomb = new FakeItem("Bomba");
        const frost = new FakeItem("Extrato de Gelo Eterno");
        targets.clear();
        await bomb.roll();
        await frost.roll();
        expect([bomb.system["qtd"], frost.system["qtd"]]).toEqual([2, 2]);
        expect(native).not.toHaveBeenCalled();
        expect(dispatchSpellResistanceToTarget).not.toHaveBeenCalled();
    });

    it("testa Reflexos para evitar cair mesmo quando a granada não tem rolagem de dano", async () => {
        const { FakeItem, inside, scene } = testWorld();
        vi.mocked(chooseThrowArea).mockResolvedValue({ scene, data: {}, inside: [inside] } as never);
        const grenade = new FakeItem("Granada de Área Escorregadia", 0);
        grenade.system["tipo"] = "potion";
        await grenade.roll();
        expect(dispatchSpellResistanceToTarget).toHaveBeenCalledWith(expect.objectContaining({
            targetActorId: inside.id, resistSkill: "refl", resistOutcome: "anula", damageTotal: 0,
            itemConditions: [expect.objectContaining({ statusId: "caido" })],
        }));
    });
});
