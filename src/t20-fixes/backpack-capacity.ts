import { MODULE_ID, SYSTEM_ID } from "@/constants";
import { warn } from "@/utils/logging";

const setting = "backpackCapacityWithoutEquipping";
const capacityKey = "system.attributes.carga.bonus";
const addMode = 2;
const overrideMode = 5;
const framedCapacity = 6;
const adventurerPackId = "pteAAJNAkuo7C2Uv";
const framePackId = "AllOgocz27a2BfCQ";

type EffectChange = { key: string; mode: number; value: string };

interface BackpackItem {
    uuid: string;
    name: string;
    type: string;
    system: { carregado?: boolean; qtd?: number };
    _stats?: { compendiumSource?: string | null };
    flags?: { core?: { sourceId?: string } };
    effects?: { some(test: (effect: { transfer: boolean; changes: readonly EffectChange[] }) => boolean): boolean };
}

interface CapacityActor {
    documentName: string;
    items?: ReadonlyMap<string, BackpackItem>;
    effects: { find(test: (effect: CapacityEffect) => boolean): CapacityEffect | undefined };
}

interface CapacityEffect {
    name: string;
    active: boolean;
    changes: readonly EffectChange[];
    origin: string | null;
    parent: CapacityActor;
}

type ApplyEffect = (this: CapacityEffect, actor: CapacityActor, change: EffectChange) => object | null;

function getOriginItem(effect: CapacityEffect): BackpackItem | undefined {
    if (effect.parent?.documentName !== "Actor") return undefined;
    // O Foundry 13 grava transfer=false na cópia do ator. O origin aponta para o item transferível.
    const itemId = effect.origin?.split(".").at(-1);
    const item = itemId ? effect.parent.items?.get(itemId) : undefined;
    return item?.uuid === effect.origin ? item : undefined;
}

function isCarried(item: BackpackItem): boolean {
    return item.system.carregado === true && (item.system.qtd ?? 0) > 0;
}

function isFromCompendium(item: BackpackItem, id: string): boolean {
    return [item._stats?.compendiumSource, item.flags?.core?.sourceId]
        .some(source => source?.startsWith("Compendium.") && source.endsWith(`.${id}`));
}

function isAdventurerBackpack(item: BackpackItem): boolean {
    return isFromCompendium(item, adventurerPackId) || /^mochila de aventureiro$/i.test(item.name.trim());
}

function isFrameName(name: string): boolean {
    return /^arma[cç][aã]o para mochila$/i.test(name.normalize("NFC").trim());
}

function isCapacityBonus(changes: readonly EffectChange[]): boolean {
    const [change] = changes;
    if (changes.length !== 1 || change.key !== capacityKey || change.mode !== addMode) return false;
    const bonus = Number(change.value);
    return Number.isFinite(bonus) && bonus > 0;
}

function isCarriedBackpackCapacity(effect: CapacityEffect, item = getOriginItem(effect)): boolean {
    return item?.type === "equipamento" && isCarried(item) && isCapacityBonus(effect.changes) &&
        (/^mochila(?:$|[\s-])/i.test(item.name.trim()) || isAdventurerBackpack(item)) &&
        item.effects?.some(source => source.transfer && isCapacityBonus(source.changes)) === true;
}

function isFrameOverride(change: EffectChange): boolean {
    return change.key === capacityKey && change.mode === overrideMode;
}

function getFrameItem(effect: CapacityEffect): BackpackItem | undefined {
    const item = getOriginItem(effect);
    return item && (isFrameName(item.name) || isFromCompendium(item, framePackId) || isFrameName(effect.name)) ? item : undefined;
}

function applyBackpackFrame(nativeApply: ApplyEffect): ApplyEffect {
    return function (actor, change) {
        if (!isFrameOverride(change) || !(isFrameName(this.name) || getFrameItem(this))) {
            return nativeApply.call(this, actor, change);
        }

        // Escolha uma armação em uso e substitua o override antigo pela diferença aditiva.
        const frame = actor.effects.find(effect => {
            if (!effect.changes.some(isFrameOverride)) return false;
            const item = getFrameItem(effect);
            return !!item && isCarried(item) && effect.active;
        });
        if (frame !== this) return {};

        const backpack = actor.effects.find(effect => {
            const source = getOriginItem(effect);
            return !!source && isAdventurerBackpack(source) && isCarriedBackpackCapacity(effect, source) && effect.active;
        });
        if (!backpack) return {};

        const improvement = framedCapacity - Number(backpack.changes[0].value);
        return improvement > 0 ? nativeApply.call(this, actor, { ...change, mode: addMode, value: String(improvement) }) : {};
    };
}

export function setupBackpackCapacityRule(): void {
    Hooks.once("init", () => {
        if (game.system.id !== SYSTEM_ID) return;

        const prototype = (CONFIG.ActiveEffect as { documentClass?: { prototype: { apply?: ApplyEffect } } } | undefined)
            ?.documentClass?.prototype;
        const native = prototype && Object.getOwnPropertyDescriptor(prototype, "isSuppressedUnnequipped");
        if (!prototype || !native?.get || !native.configurable) {
            warn("Mochilas sem equipar: supressão de efeitos por equipamento indisponível.");
            return;
        }

        game.settings.register(MODULE_ID, setting, {
            name: "Mochilas sem equipar",
            hint: "Mochilas carregadas no inventário concedem seu bônus de espaços mesmo quando desequipadas.",
            scope: "world",
            config: true,
            type: Boolean,
            default: false,
            requiresReload: true,
        });

        const isSuppressed = native.get;
        Object.defineProperty(prototype, "isSuppressedUnnequipped", {
            ...native,
            get(this: CapacityEffect): boolean {
                return isSuppressed.call(this) &&
                    !(game.settings.get(MODULE_ID, setting) === true && isCarriedBackpackCapacity(this));
            },
        });
        if (typeof prototype.apply === "function") prototype.apply = applyBackpackFrame(prototype.apply);
    });
}
