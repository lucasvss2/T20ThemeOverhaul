import { describe, expect, it } from "vitest";
import { MODULE_ID } from "@/constants";
import { desertorAttackBonus } from "@/atlas/desertor";
import { isWynllaSpellChoice, WYNLLA_SPELL_FLAG, wynllaAllowance } from "@/atlas/wynlla-rules";
import { upgradeDiscount } from "@/_shared/spell-upgrade-discounts";
import { getActorArmorProfs, isWeaponProficient } from "@/t20-fixes/proficiencia";

const origin = { name: "Desertor da Supremacia", type: "poder", system: { tipo: "origem" } };
const sword = { name: "Espada bastarda superior", type: "arma", system: { proficiencia: "exotica", equipado: 1, equipado2: { slot: 1.1 } } };
const shield = { name: "Escudo pesado", type: "equipamento", system: { tipo: "escudo", equipado: true, equipado2: { slot: 2.1 } } };

describe("Desertor da Supremacia", () => {
    it("requires the origin and opposite hands in the slot system", () => {
        expect(desertorAttackBonus([origin, sword, shield], true)).toBe(2);
        expect(desertorAttackBonus([sword, shield], true)).toBe(0);
        expect(desertorAttackBonus([origin, sword, { ...shield, system: { ...shield.system, equipado2: { slot: 1.1 } } }], true)).toBe(0);
        expect(desertorAttackBonus([origin, sword, { ...shield, system: { ...shield.system, equipado2: { slot: 0 } } }], true)).toBe(0);
    });

    it("requires one-handed use and a heavy shield in the legacy equipment system", () => {
        expect(desertorAttackBonus([origin, sword, shield], false)).toBe(2);
        expect(desertorAttackBonus([origin, { ...sword, system: { ...sword.system, equipado: 2 } }, shield], false)).toBe(0);
        expect(desertorAttackBonus([origin, sword, { ...shield, name: "Escudo leve" }], false)).toBe(0);
    });

    it("grants proficiencies without making every exotic weapon proficient", () => {
        const actor = { type: "character", items: { contents: [origin] } };
        expect(isWeaponProficient(actor, sword)).toBe(true);
        expect(isWeaponProficient(actor, { ...sword, name: "Katana" })).toBe(false);
        expect(getActorArmorProfs(actor)).toEqual(new Set(["esc"]));
    });
});

describe("Presente de Wynlla", () => {
    const first = { name: "Adaga Mental", id: "actual-spell", type: "magia", system: { tipo: "arc", circulo: 1 } };
    const other = { ...first, id: "another-spell", name: "Seta Infalível" };
    const divine = { ...first, system: { tipo: "div", circulo: 1 } };
    const actor = {
        type: "character",
        items: { contents: [
            { type: "poder", name: "Presente de Wynlla", flags: { [MODULE_ID]: { [WYNLLA_SPELL_FLAG]: first.id } } },
            { type: "classe", name: "Arcanista" },
        ] },
        system: { attributes: { conjuracao: "int" }, atributos: { int: { value: 3 } } },
    };

    it("discounts only the exact bound first-circle item outside Wynlla", () => {
        expect(wynllaAllowance(actor, first, false)).toBe(1);
        expect(wynllaAllowance(actor, other, false)).toBe(0);
        expect(wynllaAllowance(actor, { ...first, id: "copied-spell" }, false)).toBe(0);
        expect(wynllaAllowance(actor, divine, false)).toBe(0);
        expect(isWynllaSpellChoice({ ...other, system: { tipo: "arc", circulo: 2 } })).toBe(false);
    });

    it("uses the arcane casting modifier instead of the outside discount in Wynlla", () => {
        expect(wynllaAllowance(actor, first, true)).toBe(3);
        expect(wynllaAllowance(actor, { ...other, system: { tipo: "arc", circulo: 3 } }, true)).toBe(3);
        expect(wynllaAllowance(actor, divine, true)).toBe(0);
    });

    it("uses only the strongest ordinary upgrade discount without reducing the base cost", () => {
        expect(upgradeDiscount(0, [1, 2])).toBe(0);
        expect(upgradeDiscount(2, [1, 2])).toBe(2);
        expect(upgradeDiscount(6, [3, 2])).toBe(3);
    });
});
