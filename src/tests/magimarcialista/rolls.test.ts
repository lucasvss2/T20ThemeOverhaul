import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID } from "@/constants";
import { TEMP_SPELL_FLAG } from "@/pocoes-pergaminhos";
import { classSpell, currentCharges, patchRolls, type Actor, type Configuration, type Item, type ItemUse } from "@/magimarcialista";
import { attackModifiers, castingPatch, didFailTest, esgrimaAvailable, faroDefenseBonus, insolenceActive, styleWeapon } from "@/magimarcialista/powers";

function power(name: string): Item {
    return { name, type: "poder", system: {} } as Item;
}

function fixture() {
    vi.stubGlobal("game", { settings: { get: () => true } });
    const flags: Record<string, unknown> = { magimarcialistaCargas: { martial: 0, arcane: 1 }, magimarcialistaEscolas: ["abj", "evo", "tra"] };
    const actor = {
        id: "pc", uuid: "Actor.pc", isOwner: true, name: "Florian",
        system: { atributos: { car: { value: 4 } }, attributes: { conjuracao: "int", pm: { atributos: { car: false } } } },
        items: { contents: [power("Magias (Magimarcialista)"), power("Táticas de Matilha"), power("Estilo de Uma Arma"), power("Esgrima Mágica"),
            { type: "classe", name: "Magimarcialista", system: { niveis: 2 } } as Item] },
        getFlag: (_scope: string, key: string) => flags[key],
        update: vi.fn(async (changes: Record<string, unknown>) => {
            for (const [path, value] of Object.entries(changes)) flags[path.split(".").at(-1)!] = value;
        }),
    } as unknown as Actor;
    const weapon = {
        id: "rapier", actor, name: "Rapieira", type: "arma",
        system: { criticoM: 18, empunhadura: "uma", proposito: "corpo-a-corpo", equipado: 1, equipado2: { type: "hand", slot: 1.1 },
            rolls: [{ name: "Ataque", type: "ataque", parts: [["1d20"], ["luta"]] }, { name: "Dano", type: "dano", parts: [["1d8", "perfuracao"]] }] },
    } as Item;
    const spell = { actor, id: "spell", type: "magia", system: { tipo: "arc", escola: "evo", circulo: 1, ativacao: { custo: 3 } } } as Item;
    actor.items.contents.push(weapon, spell);
    return { actor, weapon, spell, flags };
}

afterEach(() => vi.unstubAllGlobals());

describe("Poderes na ficha e no uso nativo", () => {
    it("exige uma CD e reconhece sucesso quando o total a iguala", () => {
        expect(didFailTest({ total: 14, terms: [{ total: 8 }] }, 15)).toBe(true);
        expect(didFailTest({ total: 15, terms: [{ total: 9 }] }, 15)).toBe(false);
        expect(didFailTest({ total: 14, terms: [{ total: 8 }] }, NaN)).toBe(false);
        expect(didFailTest({ total: 21, terms: [{ total: 1 }] }, 15)).toBe(true);
        expect(didFailTest({ total: 25, terms: [{ total: 20 }] }, 30)).toBe(false);
    });
    it("aplica Táticas de Matilha ao dano e à margem, com Estilo e Esgrima respeitando a mão livre", () => {
        const { actor, weapon } = fixture();
        const config: Configuration = { t20Flanking: true, t20Esgrima: true };
        const restoreAttack = attackModifiers(weapon, config, { empowered: true });
        expect(weapon.system.criticoM).toBe(16);
        expect(weapon.system.rolls?.[0].parts).toEqual([["1d20"], ["atua", "car", ""], ["4", ""]]);
        restoreAttack();
        expect(weapon.system.criticoM).toBe(18);
        const restoreDamage = attackModifiers(weapon, config, { empowered: true, spendArcane: true, damage: true });
        expect(weapon.system.rolls?.[1].parts).toEqual([["1d8", "perfuracao"], ["4", "perfuracao"], ["1d6", "perfuracao"]]);
        restoreDamage();
        expect(weapon.system.rolls?.[1].parts).toEqual([["1d8", "perfuracao"]]);
        actor.items.contents.push({ type: "equipamento", system: { tipo: "escudo", equipado2: { type: "hand", slot: 2.1 } } } as Item);
        expect(styleWeapon(actor, true)).toBeUndefined();
    });

    it("suspende Insolência com armadura pesada ou Imóvel", () => {
        const { actor } = fixture();
        expect(insolenceActive(actor, true)).toBe(true);
        actor.effects = { contents: [{ statuses: new Set(["imovel"]), active: true }] };
        expect(insolenceActive(actor, true)).toBe(false);
        actor.effects.contents[0].disabled = true;
        expect(insolenceActive(actor, true)).toBe(true);
        actor.items.contents.push({ type: "equipamento", system: { tipo: "pesada", equipado2: { type: "body", slot: 1.2 } } } as Item);
        expect(insolenceActive(actor, true)).toBe(false);
    });

    it("usa Atuação da arma original equipada, com os modificadores de um teste de ataque", () => {
        const { actor, weapon } = fixture();
        actor.getRollData = () => ({ ataque: "3", semataque: "5" });
        const cloned = { ...weapon, id: undefined, system: { ...weapon.system, equipado2: { type: "hand", slot: 0 } } };
        const config: Configuration = {};
        const restore = attackModifiers(cloned, config, { empowered: true, source: weapon });
        expect(cloned.system.rolls?.[0].parts).toEqual([["1d20"], ["atua", "car", ""], ["4", ""], ["-2", ""]]);
        expect(config.onUseEffects?.map(effect => effect.description)).toEqual(["Magificação", "Estilo de Uma Arma", "Esgrima Mágica"]);
        restore();
        const keepLuta = attackModifiers(cloned, { t20Esgrima: false }, { empowered: true, source: weapon });
        expect(cloned.system.rolls?.[0].parts[1][0]).toBe("luta");
        keepLuta();
    });

    it("distingue Inspiração ativa do efeito legado e restringe Esgrima a ataques corpo a corpo", () => {
        const { actor, weapon } = fixture();
        actor.effects = { contents: [{ name: "Inspiração (Esgrima Mágica)" }, { name: "Inspiração (+2)", active: false }] };
        expect(esgrimaAvailable(weapon)).toBe(false);
        actor.effects.contents[1].active = true;
        expect(esgrimaAvailable(weapon)).toBe(true);
        weapon.system.proposito = "arremesso";
        expect(esgrimaAvailable(weapon, true)).toBe(false);
        weapon.system.proposito = "corpo-a-corpo-arremesso";
        expect(esgrimaAvailable(weapon, true)).toBe(true);
        weapon.system.equipado2!.slot = 12;
        expect(esgrimaAvailable(weapon, true)).toBe(false);
    });

    it.each([[5, 2], [6, 3], [10, 3], [11, 4], [16, 5], [20, 5]])("aplica Magificação no nível %i com bônus de +%i", (level, bonus) => {
        const { actor, weapon } = fixture();
        actor.items.contents.find(item => item.type === "classe")!.system.niveis = level;
        const restore = attackModifiers(weapon, {}, { empowered: true, damage: true });
        expect(weapon.system.rolls?.[1].parts.at(-1)).toEqual([String(bonus), "perfuracao"]);
        restore();
    });

    it("dispensa a Defesa de Desprevenido de Cego pelo Faro só em alcance curto", () => {
        const { actor } = fixture();
        actor.items.contents.push(power("Faro"));
        const change = { key: "system.attributes.defesa.condi", mode: 3, value: -5 };
        actor.effects = { contents: [
            { uuid: "Actor.pc.ActiveEffect.blind", statuses: new Set(["cego"]) },
            { origin: "Actor.pc.ActiveEffect.blind", statuses: new Set(["desprevenido"]), changes: [change] },
        ] };
        expect(faroDefenseBonus(actor, 9)).toBe(5);
        expect(faroDefenseBonus(actor, 10.5)).toBe(0);
        actor.effects.contents.push({ statuses: new Set(["desprevenido"]), changes: [change] });
        expect(faroDefenseBonus(actor, 9)).toBe(0);
    });

    it("atribui Carisma e restringe Cadência às escolas e círculos da classe", () => {
        const { actor, spell } = fixture();
        expect(castingPatch(actor)).toEqual({ "system.attributes.conjuracao": "car", "system.attributes.pm.atributos.car": true });
        expect(classSpell(spell)).toBe(true);
        spell.flags = { [MODULE_ID]: { [TEMP_SPELL_FLAG]: true } };
        expect(classSpell(spell)).toBe(false);
        delete spell.flags;
        spell.system.circulo = 2;
        expect(classSpell(spell)).toBe(false);
        spell.system.circulo = 1;
        spell.system.escola = "nec";
        expect(classSpell(spell)).toBe(false);
        spell.system.escola = "evo";
        spell.system.tipo = "div";
        expect(classSpell(spell)).toBe(false);
    });

    it("ganha e gasta cargas só em usos concluídos e exclui a Mordida extra de Agredir", async () => {
        const { actor, weapon, spell } = fixture();
        const create = vi.fn(async (_item: Item): Promise<Configuration | null> => null);
        const dialog = { create: (item: Item) => create(item) };
        const native = {
            // ItemT20 passa keepId no argumento de dados, e Foundry só o lê no contexto.
            clone(this: Item, _data?: object, context?: { keepId?: boolean }) {
                return { ...this, id: context?.keepId ? this.id : undefined, system: structuredClone(this.system) };
            },
            async roll(this: Item, action: ItemUse = {}) {
                const cloned = native.clone.call(this, { keepId: true });
                const config = action.configureDialog === false ? {} : await dialog.create(cloned);
                if (!config) return undefined;
                if (cloned.type === "arma") {
                    await native.rollAttack.call(cloned, { options: config });
                    await native.rollDamage.call(cloned, { options: config });
                }
                return { activation: cloned.system.ativacao?.custo };
            },
            async rollAttack(this: Item, _data: { options?: Configuration }) {
                this.system.rolled = { Ataque: { total: 20 } as NonNullable<Item["system"]["rolled"]>[string] };
            },
            async rollDamage(this: Item, _data?: { options?: Configuration }) {},
        };
        patchRolls(native, dialog);
        await native.roll.call(weapon, {});
        expect(currentCharges(actor)).toEqual({ martial: 0, arcane: 1 });
        await native.roll.call(weapon, { configureDialog: false, t20ExtraAttack: true });
        expect(currentCharges(actor)).toEqual({ martial: 0, arcane: 1 });
        create.mockResolvedValueOnce({ t20SpendCharge: true });
        await native.roll.call(weapon, {});
        expect(currentCharges(actor)).toEqual({ martial: 1, arcane: 0 });
        create.mockResolvedValueOnce({ t20SpendCharge: true });
        expect(await native.roll.call(spell, {})).toEqual({ activation: 2 });
        expect(currentCharges(actor)).toEqual({ martial: 0, arcane: 1 });
        expect(spell.system.ativacao?.custo).toBe(3);

        create.mockResolvedValueOnce({ brew: true });
        await native.roll.call(spell, {});
        expect(currentCharges(actor)).toEqual({ martial: 0, arcane: 1 });

        await native.roll.call(spell, { configureDialog: false });
        await native.roll.call(weapon, { configureDialog: false });
        expect(currentCharges(actor)).toEqual({ martial: 1, arcane: 2 });

        create.mockResolvedValueOnce({ t20OtherSpellSource: true });
        await native.roll.call(spell, {});
        create.mockResolvedValueOnce({ t20NotAggress: true });
        await native.roll.call(weapon, {});
        expect(currentCharges(actor)).toEqual({ martial: 1, arcane: 2 });

        spell.system.ativacao!.custo = 1;
        create.mockResolvedValueOnce({ t20SpendCharge: true });
        expect(await native.roll.call(spell, {})).toEqual({ activation: 1 });
        expect(currentCharges(actor).martial).toBe(1);

        Object.assign(actor.system, { modificadores: { custoPM: 1 } });
        create.mockResolvedValueOnce({ t20SpendCharge: true, truque: true });
        expect(await native.roll.call(spell, {})).toEqual({ activation: 1 });
        expect(currentCharges(actor).martial).toBe(1);

        create.mockResolvedValueOnce({ t20SpendCharge: true });
        expect(await native.roll.call(spell, {})).toEqual({ activation: 0 });
        expect(currentCharges(actor).martial).toBe(0);
        expect(spell.system.ativacao?.custo).toBe(1);
    });
});
