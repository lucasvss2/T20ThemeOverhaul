import { describe, expect, it } from "vitest";
import { MODULE_ID } from "@/constants";
import { bindSchoolMaster, bindSchoolSpecialist, ownedSpecialistSchools, schoolMasterDiscount, schoolSpecialistBonus, schoolSpecialistPrerequisite } from "@/especialista-em-escola";

describe("Especialista em Escola", () => {
    it("exige o caminho de Bruxo ou Mago", () => {
        expect(schoolSpecialistPrerequisite(new Set(["Caminho do Arcanista: Mago"]))).toBe(true);
        expect(schoolSpecialistPrerequisite(new Set(["bruxo"]))).toBe(true);
        expect(schoolSpecialistPrerequisite(new Set(["Caminho do Arcanista: Feiticeiro"]))).toBe(false);
    });

    it("remove apenas o aprimoramento de CD genérico e exige uma escola válida ao embutir o poder", () => {
        const legacy = { name: "Especialista em Escola", flags: { tormenta20: { onuse: true } }, changes: [{ key: "cd", value: "2" }] };
        const other = { ...legacy, name: "Outro aprimoramento" };
        const item = { type: "poder", name: "Especialista em Escola", effects: [legacy, other], flags: { test: { preserve: true } } };
        expect(() => bindSchoolSpecialist(item, "inexistente")).toThrow("Escolha a escola");
        bindSchoolSpecialist(item, "enc");
        expect(item.flags?.test.preserve).toBe(true);
        expect(item.effects).toEqual([other]);
    });

    it("soma apenas +2 à escola vinculada e não concede o bônus a poções ou outros itens", () => {
        const power = { type: "poder", name: "Especialista em Escola", flags: {} };
        const unused = { ...power, flags: {} };
        const spell = { type: "magia" };
        const actor = { items: { contents: [unused, power, power], get: () => null } } as unknown as FoundryActor;
        expect(schoolSpecialistBonus(actor, spell, "enc")).toBe(0);
        bindSchoolSpecialist(power, "enc");
        expect(schoolSpecialistBonus(actor, spell, "enc")).toBe(2);
        expect(schoolSpecialistBonus(actor, spell, "nec")).toBe(0);
        expect(schoolSpecialistBonus(actor, { type: "consumivel" }, "enc")).toBe(0);
        expect(schoolSpecialistBonus(actor, { ...spell, flags: { [MODULE_ID]: { alchemicalPotion: true } } }, "enc")).toBe(0);
    });
});

describe("Mestre em Escola", () => {
    it("recupera a escola exata de efeitos vinculados e exige Especialista na mesma escola", () => {
        const master = { name: "Mestre em Escola", type: "poder", uuid: "Actor.a.Item.master" };
        const specialist = { name: "Especialista em Escola — Evocação", type: "poder" };
        const legacy = { name: "Mestre em Escola: a escola escolhida recebe o desconto", origin: master.uuid,
            flags: { tormenta20: { onuse: true, custo: "-1", escola: "Evocação" } }, changes: [] };
        const orphan = { ...legacy, name: "Mestre em Escola (Encantamento)", origin: "Actor.a.Item.other" };
        const actor = { items: { contents: [master, specialist] }, effects: { contents: [legacy, orphan] } } as unknown as FoundryActor;
        const spell = { type: "magia" };

        expect(schoolMasterDiscount(actor, spell, "evo")).toBe(1);
        expect(schoolMasterDiscount(actor, spell, "enc")).toBe(0);
        actor.effects!.contents.push({ ...orphan, origin: master.uuid } as unknown as FoundryItemEffect);
        expect(schoolMasterDiscount(actor, spell, "evo")).toBe(0);
        bindSchoolMaster(master, "evo", ["evo"]);
        expect(schoolMasterDiscount(actor, spell, "evo")).toBe(1);
        actor.items!.contents.pop();
        expect(schoolMasterDiscount(actor, spell, "evo")).toBe(0);
    });

    it("reconhece apenas escolas configuradas em Especialista em Escola e remove o desconto genérico do compêndio", () => {
        const specialist = { name: "Especialista em Escola", type: "poder", flags: {} };
        const unconfigured = { ...specialist, flags: {} };
        bindSchoolSpecialist(specialist, "enc");
        const actor = { items: { contents: [specialist, unconfigured, specialist], get: () => null } } as unknown as FoundryActor;
        const schoolEffect = {
            name: "Mestre em Escola: Reduz o custo para lançar magias da escola escolhida em -1 PM.",
            flags: { tormenta20: { onuse: true, custo: "-1" } }, changes: [],
        };
        const other = { ...schoolEffect, name: "Outro aprimoramento" };
        const master = { name: "Mestre em Escola", type: "poder", effects: [schoolEffect, other] };
        const available = ownedSpecialistSchools(actor);

        expect(available).toEqual(["enc"]);
        expect(() => bindSchoolMaster(master, "evo", available)).toThrow("exige Especialista em Escola");
        bindSchoolMaster(master, "enc", available);
        expect(master.effects).toEqual([other]);
    });

    it("desconta um PM apenas da escola escolhida enquanto a especialização correspondente estiver presente", () => {
        const specialist = { name: "Especialista em Escola", type: "poder" };
        const evocation = { ...specialist };
        const master = { name: "Mestre em Escola", type: "poder" };
        bindSchoolSpecialist(specialist, "enc");
        bindSchoolSpecialist(evocation, "evo");
        bindSchoolMaster(master, "enc", ["enc", "evo"]);
        const actor = { items: { contents: [specialist, evocation, master, master], get: () => null } } as unknown as FoundryActor;
        const spell = { type: "magia" };

        expect(schoolMasterDiscount(actor, spell, "enc")).toBe(1);
        expect(schoolMasterDiscount(actor, spell, "evo")).toBe(0);
        expect(schoolMasterDiscount(actor, { type: "consumivel" }, "enc")).toBe(0);
        expect(schoolMasterDiscount(actor, { ...spell, flags: { [MODULE_ID]: { alchemicalPotion: true } } }, "enc")).toBe(0);
        actor.items!.contents.shift();
        expect(schoolMasterDiscount(actor, spell, "enc")).toBe(0);
    });
});
