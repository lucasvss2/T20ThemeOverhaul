import { expect, it, vi } from "vitest";
import { CharacterCatalog, type CatalogEntry } from "@/character-builder/catalog";
import { chooseLevel } from "@/character-builder/choices";
import type { StepOptions } from "@/character-builder/dialog";

const show = vi.hoisted(() => vi.fn<(step: StepOptions) => Promise<"next">>());
vi.mock("@/character-builder/dialog", async importOriginal => ({
    ...await importOriginal<typeof import("@/character-builder/dialog")>(), step: show,
}));

it.each([
    ["Foco em Perícia", "fort", "luta"],
    ["Treinamento em Perícia", "perc", "fort"],
    ["Proficiência", "fogo", "exotica"],
])("obriga uma escolha elegível ao adquirir %s no Level UP", async (name, allowed, blocked) => {
    const klass: CatalogEntry = { uuid: "warrior", name: "Guerreiro", type: "classe", category: "", subtype: "", source: "", system: {} };
    const power: CatalogEntry = { uuid: "power", name, type: "poder", category: "geral", subtype: "Destino", source: "", system: {} };
    const catalog = new CharacterCatalog();
    catalog.entries.set(klass.uuid, klass);
    catalog.entries.set(power.uuid, power);
    const titles: string[] = [];
    show.mockImplementation(async step => {
        titles.push(step.title);
        const data = new FormData();
        if (step.title.endsWith("Escolha de classe")) data.set("class", klass.uuid);
        if (step.title.endsWith("Escolhas do nível")) data.set("power", power.uuid);
        if (step.title.endsWith(name)) {
            expect(step.content).toContain(`value="${allowed}"`);
            expect(step.content).not.toContain(`value="${blocked}"`);
            expect(step.validate?.(data)).toBeTruthy();
            data.set("powerOption", allowed);
        }
        step.save?.(data);
        expect(step.validate?.(data)).toBeUndefined();
        return "next";
    });
    const choice = await chooseLevel({ catalog, title: "Nível 2", classes: [{ value: klass.uuid, label: klass.name }],
        classCounts: new Map([[klass.uuid, 1]]), level: 2, known: new Set(), trained: new Set(["fort", "luta"]), attrs: {} });
    expect(titles).toContain(`Nível 2 · ${name}`);
    expect(choice).toMatchObject({ power: power.uuid, powerOption: allowed });
});
