import { MODULE_ID } from "@/constants";
import { isActiveGM } from "@/_shared/gm";
import { normalize } from "@/character-builder/rules";
import { select, step } from "@/character-builder/dialog";
import { warn } from "@/utils/logging";
import { ELEMENT_KEYS, isElementKey, type ElementKey } from "./format";

const ELEMENT_FLAG = "qareenResistanceElement";
const NAME = "resistencia elemental";
const RD_PATTERN = /^system\.tracos\.resistencias\.([^.]+)\.(?:value|bonus)$/;

interface Power extends FoundryItem {
    actor?: (FoundryActor & { isOwner?: boolean }) | null;
    update(changes: Record<string, unknown>): Promise<unknown>;
}

function qareenPower(item: FoundryItem): boolean {
    return item.type === "poder" && normalize(item.name) === NAME && normalize(String(item.system.subtipo ?? "")) === "qareen";
}

function resistanceCopies(item: Power): FoundryItemEffect[] {
    return (item.actor?.effects?.contents ?? []).filter(effect => effect.origin === item.uuid && normalize(effect.name) === NAME);
}

function selectedElement(item: Power): ElementKey | undefined {
    const flag = item.flags?.[MODULE_ID]?.[ELEMENT_FLAG];
    if (typeof flag === "string" && isElementKey(flag)) return flag;
    const matched = resistanceCopies(item).concat(item.effects?.contents ?? [])
        .flatMap(effect => effect.changes.map(change => change.key.match(RD_PATTERN)?.[1]));
    const choices = [...new Set(matched.filter(isElementKey))];
    if (choices.length === 1) return choices[0];
}

async function storeResistance(item: Power, element: ElementKey): Promise<void> {
    const actor = item.actor;
    if (!actor) return;
    const changes = [{ key: `system.tracos.resistencias.${element}.bonus`, mode: 2, value: "10", priority: 20 }];
    for (const template of item.effects?.contents ?? []) {
        if (normalize(template.name) === NAME && (template.transfer || !template.disabled || template.changes.some(change => change.key.includes("???")))) {
            await template.update({ transfer: false, disabled: true, changes });
        }
    }
    const copies = resistanceCopies(item);
    const existing = copies.find(effect => !effect.disabled) ?? copies[0];
    if (existing) {
        if (existing.disabled || existing.transfer || existing.changes.length !== 1 || existing.changes[0]?.key !== changes[0].key
            || Number(existing.changes[0]?.value) !== 10 || existing.changes[0]?.mode !== 2) {
            await existing.update({ transfer: false, disabled: false, changes });
        }
        const duplicates = copies.filter(effect => effect.id !== existing.id);
        if (duplicates.length) await actor.deleteEmbeddedDocuments("ActiveEffect", duplicates.map(effect => effect.id));
    } else {
        await actor.createEmbeddedDocuments("ActiveEffect", [{ name: item.name, origin: item.uuid, transfer: false, changes }]);
    }
    if (item.flags?.[MODULE_ID]?.[ELEMENT_FLAG] !== element) await item.update({ [`flags.${MODULE_ID}.${ELEMENT_FLAG}`]: element });
}

function label(key: ElementKey): string {
    const types = (CONFIG as unknown as { T20?: { damageTypes?: Record<string, string> } }).T20?.damageTypes;
    return types?.[key] ?? key;
}

const editing = new WeakSet<Power>();

async function chooseResistance(item: Power): Promise<void> {
    const actor = item.actor;
    if (!actor?.isOwner || editing.has(item)) return;
    editing.add(item);
    try {
        let choice = "";
        const result = await step({
            title: `${actor.name} · Resistência Elemental`,
            confirm: "Salvar elemento",
            content: select("elemento", "Tipo de dano", ELEMENT_KEYS.map(value => ({ value, label: label(value) })), selectedElement(item) ?? "", { required: true }),
            validate(data) { if (!isElementKey(String(data.get("elemento") ?? ""))) return "Escolha um tipo de dano."; },
            save(data) { choice = String(data.get("elemento") ?? ""); },
        });
        if (result === "next" && isElementKey(choice) && actor.items?.get(item.id)) {
            await storeResistance(item, choice);
            (item as Power & { sheet?: { render(force: boolean): void } }).sheet?.render(false);
        }
    } finally {
        editing.delete(item);
    }
}

export function setupQareenResistance(): void {
    Hooks.once("ready", () => {
        if (!isActiveGM()) return;
        for (const actor of game.actors?.contents ?? []) {
            for (const item of (actor.items?.contents ?? []).filter(qareenPower) as Power[]) {
                const element = selectedElement(item);
                if (element) void storeResistance(item, element).catch(error => warn(item.name, error));
            }
        }
    });
    Hooks.on("createItem", (doc, options, userId) => {
        const item = doc as Power;
        if (userId !== game.user?.id || !item.actor || !qareenPower(item)) return;
        const element = selectedElement(item);
        if (element) void storeResistance(item, element).catch(error => warn(item.name, error));
        else if (!(options as { t20CharacterBuilder?: boolean } | undefined)?.t20CharacterBuilder) {
            void chooseResistance(item).catch(error => warn(item.name, error));
        }
    });
    Hooks.on("deleteItem", (doc, _options, userId) => {
        const item = doc as Power;
        if (userId !== game.user?.id || !item.actor || !qareenPower(item)) return;
        const copies = resistanceCopies(item);
        if (copies.length) void item.actor.deleteEmbeddedDocuments("ActiveEffect", copies.map(effect => effect.id))
            .catch(error => warn(item.name, error));
    });
    Hooks.on("renderItemSheet", (sheet, html) => {
        const item = (sheet as { item?: Power }).item;
        if (!item?.actor?.isOwner || !qareenPower(item)) return;
        const root = html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
        const description = root?.querySelector('.tab[data-tab="description"] > .item-description');
        if (!description || description.querySelector("[data-t20-qareen-element]")) return;
        const button = document.createElement("button");
        const element = selectedElement(item);
        button.type = "button";
        button.dataset.t20QareenElement = "";
        button.textContent = element ? `Elemento · ${label(element)}` : "Escolher elemento";
        button.addEventListener("click", () => void chooseResistance(item).catch(error => warn(item.name, error)));
        description.prepend(button);
    });
}
