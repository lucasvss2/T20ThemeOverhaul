import { describe, expect, it } from "vitest";
import { MODULE_ID } from "@/constants";
import { acquisitionOptions, configureAcquisition, type AcquisitionContext } from "@/character-builder/acquisition-choices";
import { ACQUIRED_SKILL_EFFECT, BEAR_TOTEM, MASTERY_EFFECT, WEAPON_FOCUS, applySkillMastery, bearTotemCircle, bearTotemEffectAllowed,
    matchesWeaponFocus, skillEffectApplies } from "@/character-builder/acquisition-effects";
import { CharacterCatalog, type CatalogEntry, type ItemSource } from "@/character-builder/catalog";

function setup() {
    const catalog = new CharacterCatalog();
    function entry(uuid: string, name: string, type: string, system: Record<string, unknown>, category = "") {
        const data = { name, type, system };
        const item: CatalogEntry = { ...data, uuid, category, subtype: "", source: "Jogo do Ano", data };
        catalog.entries.set(uuid, item);
        return data;
    }
    entry("ward", "Armadura Arcana", "magia", { tipo: "arc", circulo: 1, escola: "abj" }, "arc");
    entry("vitality", "Vitalidade Fantasma", "magia", { tipo: "arc", circulo: 1, escola: "nec" }, "arc");
    entry("monster", "Cospe-Chamas", "magia", { tipo: "arc", circulo: 1 }, "arc");
    entry("lightning", "Relâmpago", "magia", { tipo: "arc", circulo: 2 }, "arc");
    entry("blade", "Espada longa", "arma", { proficiencia: "marcial", upgrades: { melhoria1: "" } });
    entry("pistol", "Pistola", "arma", { proficiencia: "fogo" });
    entry("magic", "Espada flamejante", "arma", { proficiencia: "marcial", upgrades: { encanto1: "flamejante" } });
    const context: AcquisitionContext = { intelligence: 2, proficiencies: ["simples", "marcial"],
        trained: new Set(["fort", "perc", "luta", "pont"]), spells: [
            { id: "known", name: "Armadura Arcana", circle: 1, school: "abj" },
            { id: "nec", name: "Vitalidade Fantasma", circle: 1, school: "nec" },
            { id: "tier2", name: "Relâmpago", circle: 2, school: "evo" },
        ] };
    const grants: ItemSource[] = [];
    const ward = { _id: "old", name: "Armadura Arcana", type: "magia", system: { escola: "abj", tipo: "arc", circulo: 1 } };
    const configure = (power: ItemSource, selections: string[]) => configureAcquisition({
        catalog, power, selections, context, grants, nextId: () => "newSpell",
        findSpell: id => id === "known" ? { id: "old", school: "abj", pending: ward } : undefined,
    });
    return { catalog, context, configure, grants, ward };
}

describe("escolhas adicionais de aquisição", () => {
    it("Especialista e Maestria filtram por treino e respeitam a Inteligência", async () => {
        const { catalog, context, configure } = setup();
        expect(acquisitionOptions("expert", catalog, { ...context, intelligence: -1 }).count).toBe(1);
        expect(acquisitionOptions("mastery", catalog, { ...context, intelligence: 0 }).count).toBe(0);
        expect(acquisitionOptions("expert", catalog, context).options.map(option => option.value)).toEqual(["fort", "perc"]);
        const specialist: ItemSource = { type: "poder", name: "Especialista", system: {} };
        await expect(configure(specialist, ["luta", "perc"])).rejects.toThrow("Revise a escolha");
        await configure(specialist, ["fort", "perc"]);
        expect(specialist.effects?.[0]).toMatchObject({ disabled: true, transfer: true, flags: {
            tormenta20: { custo: "1" }, [MODULE_ID]: { [ACQUIRED_SKILL_EFFECT]: ["fort", "perc"] },
        }, changes: [{ value: "@treino" }] });
        expect(skillEffectApplies(["fort"], "fort", true)).toBe(true);
        expect(skillEffectApplies(["fort"], "fort", false)).toBe(false);
        expect(skillEffectApplies(["luta"], "luta", true)).toBe(false);
        const item = { parts: ["2d20kh", "5"] };
        const result = { onUseEffects: [{ description: MASTERY_EFFECT }], rollKeep: "khd20" };
        applySkillMastery(item, result);
        expect(item.parts).toEqual(["10", "5"]);
        expect(result.rollKeep).toBeUndefined();
    });

    it("Distorção Necrótica edita a escola da magia elegível, mantendo tipo e círculo", async () => {
        const { catalog, context, configure, ward } = setup();
        expect(acquisitionOptions("distortion", catalog, context).options.map(option => option.value)).toEqual(["known"]);
        const power: ItemSource = { type: "poder", name: "Distorção Necrótica", system: {} };
        await configure(power, ["known"]);
        expect(ward.system).toEqual({ escola: "nec", tipo: "arc", circulo: 1 });
        expect(power.flags?.[MODULE_ID].distortedSpell).toBe("old");
    });

    it("Foco em Arma restringe a lista por proficiência, usa a origem da arma e exclui o foco já escolhido", async () => {
        const { catalog, context, configure } = setup();
        expect(acquisitionOptions("weapon", catalog, context).options.map(option => option.value)).toEqual(["blade"]);
        const power: ItemSource = { type: "poder", name: "Foco em Arma", system: {}, effects: [{ name: "Bônus global" }] };
        await configure(power, ["blade"]);
        const focus = power.flags?.[MODULE_ID][WEAPON_FOCUS];
        expect(power.effects).toEqual([]);
        expect(matchesWeaponFocus(focus, { name: "Outra espada", _stats: { compendiumSource: "blade" } })).toBe(true);
        expect(matchesWeaponFocus(focus, { name: "Adaga" })).toBe(false);
        expect(acquisitionOptions("weapon", catalog, { ...context, focusedWeapons: [focus] }).options).toEqual([]);
    });

    it("Centelha usa Sabedoria sem desconto e o Urso usa o círculo de druida do nível da classe", async () => {
        const { catalog, context, configure, grants } = setup();
        expect(acquisitionOptions("spark", catalog, context).options.map(option => option.value)).toEqual(["ward", "vitality"]);
        const spark: ItemSource = { _id: "spark", type: "poder", name: "Centelha Mágica", system: {}, effects: [{ name: "Desconto" }] };
        await configure(spark, ["ward"]);
        expect(spark.effects).toEqual([]);
        expect(grants[0]).toMatchObject({ name: "Armadura Arcana", system: { resistencia: { atributo: "sab" } } });
        const totem: ItemSource = { _id: "bear", type: "poder", name: "Totem Espiritual", system: {}, effects: [{ name: "PM" }] };
        await configure(totem, ["vitality"]);
        expect(totem.effects).toEqual([{ name: "PM" }]);
        expect(grants[1]).toMatchObject({ name: "Vitalidade Fantasma", flags: { [MODULE_ID]: { [BEAR_TOTEM]: true } } });
        const warrior = { type: "classe", name: "Guerreiro", system: { niveis: 10 } };
        const circle = (level: number) => bearTotemCircle([warrior, { type: "classe", name: "Bárbaro", system: { niveis: level } }]);
        const effect = { description: "Requer 2º círculo." };
        expect(bearTotemEffectAllowed(effect, circle(5))).toBe(false);
        expect(bearTotemEffectAllowed(effect, circle(6))).toBe(true);
    });
});
