import { afterEach, describe, expect, it, vi } from "vitest";
import { setupBackpackCapacityRule } from "@/t20-fixes/backpack-capacity";

const capacity = { key: "system.attributes.carga.bonus", mode: 2, value: "2" };
const frameOverride = { ...capacity, mode: 5, value: "6" };

class TransferredEffect {
    transfer = false;
    name = "Mochila de Aventureiro";
    changes = [capacity];
    item = {
        uuid: "Actor.character.Item.backpack", name: "Mochila de Aventureiro", type: "equipamento",
        system: { carregado: true, qtd: 1 },
        effects: [{ transfer: true, changes: [capacity] }],
    };
    parent = {
        documentName: "Actor",
        items: new Map([["backpack", this.item]]),
        effects: [this as TransferredEffect],
    };
    origin = "Actor.character.Item.backpack";
    equipped = false;
    disabled = false;

    get isSuppressedUnnequipped() { return !this.equipped; }
    get active() { return !this.disabled && !this.isSuppressedUnnequipped; }
    get appliedCapacity() {
        return this.active ? Number(this.changes[0].value) : 0;
    }

    apply(_actor: TransferredEffect["parent"], change: typeof capacity) { return { [change.key]: change }; }
}

function start(enabled: boolean) {
    // Cada teste instala a regra em uma classe nova para isolar o getter nativo.
    class Effect extends TransferredEffect {
        override get isSuppressedUnnequipped() { return super.isSuppressedUnnequipped; }
    }
    const register = vi.fn();
    vi.stubGlobal("Hooks", { once: (_event: string, callback: () => void) => callback() });
    vi.stubGlobal("CONFIG", { ActiveEffect: { documentClass: Effect } });
    vi.stubGlobal("game", { system: { id: "tormenta20" }, settings: { register, get: () => enabled } });
    setupBackpackCapacityRule();
    expect(register).toHaveBeenCalledWith("t20-theme-overhaul", "backpackCapacityWithoutEquipping",
        expect.objectContaining({ scope: "world", default: false, requiresReload: true }));
    return new Effect();
}

function addFrame(backpack: TransferredEffect, id = "frame"): TransferredEffect {
    const Effect = backpack.constructor as new () => TransferredEffect;
    const frame = new Effect();
    frame.name = frame.item.name = "Armação para Mochila";
    frame.item.type = "tesouro";
    frame.origin = frame.item.uuid = `Actor.character.Item.${id}`;
    frame.equipped = true; // Tesouros não são suprimidos por equipamento no sistema.
    frame.changes = [frameOverride];
    frame.parent = backpack.parent;
    frame.parent.items.set(id, frame.item);
    frame.parent.effects.push(frame);
    return frame;
}

function applyFrame(frame: TransferredEffect) {
    return frame.apply(frame.parent, frameOverride);
}

afterEach(() => vi.unstubAllGlobals());

describe("Mochilas sem equipar no Foundry 13", () => {
    it("mantém a exigência nativa de equipar quando a opção está desligada", () => {
        const effect = start(false);
        expect(effect.appliedCapacity).toBe(0);
        effect.equipped = true;
        expect(effect.appliedCapacity).toBe(2);
    });

    it.each([["Mochila de Aventureiro", 2], ["Mochila de Carga", 10]])(
        "%s preserva o bônus ao equipar e deixa de concedê-lo ao retirar o item", (name, spaces) => {
            const effect = start(true);
            effect.item.name = name;
            effect.changes = [{ ...capacity, value: String(spaces) }];
            effect.item.effects[0].changes = effect.changes;
            expect(effect.appliedCapacity).toBe(spaces);
            effect.equipped = true;
            expect(effect.appliedCapacity).toBe(spaces);
            effect.equipped = false;
            effect.parent.items.delete("backpack");
            expect(effect.appliedCapacity).toBe(0);
        },
    );

    it("localiza o item num token sintético pelo origin do efeito", () => {
        const effect = start(true);
        effect.item.uuid = effect.origin = "Scene.scene.Token.token.Item.backpack";
        expect(effect.appliedCapacity).toBe(2);
        effect.origin = "Scene.scene.Token.other.Item.backpack";
        expect(effect.appliedCapacity).toBe(0);
    });

    it("preserva a supressão de outros equipamentos e de efeitos mistos", () => {
        const effect = start(true);
        effect.item.name = "Armação para Mochila";
        expect(effect.appliedCapacity).toBe(0);
        effect.item.name = "Mochila de Carga";
        effect.changes = [capacity, { ...capacity, key: "system.pericias.furt.bonus" }];
        expect(effect.appliedCapacity).toBe(0);
    });

    it("respeita efeitos desativados e mochilas marcadas como não carregadas", () => {
        const effect = start(true);
        effect.disabled = true;
        expect(effect.appliedCapacity).toBe(0);
        effect.disabled = false;
        effect.item.system.carregado = false;
        expect(effect.appliedCapacity).toBe(0);
        effect.item.system.carregado = true;
        effect.item.system.qtd = 0;
        expect(effect.appliedCapacity).toBe(0);
    });

    it("usa a transferência no item original mesmo com transfer false na cópia no ator", () => {
        const effect = start(true);
        expect(effect.transfer).toBe(false);
        expect(effect.appliedCapacity).toBe(2);
        effect.item.effects[0].transfer = false;
        expect(effect.appliedCapacity).toBe(0);
    });
});

describe("Armação para Mochila no Foundry 13", () => {
    it("exige a Mochila de Aventureiro ativa e preserva o original para outros efeitos", () => {
        const backpack = start(false);
        const frame = addFrame(backpack);
        expect(applyFrame(frame)).toEqual({});
        backpack.equipped = true;
        expect(applyFrame(frame)).toEqual({ [capacity.key]: { ...capacity, value: "4" } });
        expect(frameOverride).toEqual({ ...capacity, mode: 5, value: "6" });
        expect(backpack.apply(backpack.parent, frameOverride)).toEqual({ [capacity.key]: frameOverride });
        backpack.item.name = "Mochila de Carga";
        expect(applyFrame(frame)).toEqual({});
    });

    it("aceita a mochila carregada pela regra opcional e desliga ao perder o efeito ou a origem", () => {
        const backpack = start(true);
        const frame = addFrame(backpack);
        expect(applyFrame(frame)).toEqual({ [capacity.key]: { ...capacity, value: "4" } });
        backpack.disabled = true;
        expect(applyFrame(frame)).toEqual({});
        backpack.disabled = false;
        backpack.item.system.carregado = false;
        expect(applyFrame(frame)).toEqual({});
        backpack.item.system.carregado = true;
        frame.parent.items.delete("frame");
        expect(applyFrame(frame)).toEqual({});
    });

    it("aplica uma única armação carregada e ignora a repetição ou a armação guardada", () => {
        const backpack = start(true);
        const first = addFrame(backpack);
        const second = addFrame(backpack, "another-frame");
        expect(applyFrame(first)).toEqual({ [capacity.key]: { ...capacity, value: "4" } });
        expect(applyFrame(second)).toEqual({});
        first.item.system.carregado = false;
        expect(applyFrame(first)).toEqual({});
        expect(applyFrame(second)).toEqual({ [capacity.key]: { ...capacity, value: "4" } });
    });
});
