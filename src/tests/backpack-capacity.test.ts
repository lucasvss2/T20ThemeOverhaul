import { afterEach, describe, expect, it, vi } from "vitest";
import { setupBackpackCapacityRule } from "@/t20-fixes/backpack-capacity";

const capacity = { key: "system.attributes.carga.bonus", mode: 2, value: "2" };

class TransferredEffect {
    transfer = false;
    changes = [capacity];
    item = {
        uuid: "Actor.character.Item.backpack", name: "Mochila de Aventureiro", type: "equipamento",
        system: { carregado: true, qtd: 1 },
        effects: [{ transfer: true, changes: [capacity] }],
    };
    parent = {
        documentName: "Actor",
        items: new Map([["backpack", this.item]]),
    };
    origin = "Actor.character.Item.backpack";
    equipped = false;
    disabled = false;

    get isSuppressedUnnequipped() { return !this.equipped; }
    get appliedCapacity() {
        return this.disabled || this.isSuppressedUnnequipped ? 0 : Number(this.changes[0].value);
    }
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
