import { describe, expect, it } from "vitest";
import { MODULE_ID } from "@/constants";
import { bindSchoolSpecialist, schoolSpecialistBonus, schoolSpecialistPrerequisite } from "@/especialista-em-escola";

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
