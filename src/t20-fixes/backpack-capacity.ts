import { MODULE_ID, SYSTEM_ID } from "@/constants";
import { warn } from "@/utils/logging";

const setting = "backpackCapacityWithoutEquipping";
const capacityKey = "system.attributes.carga.bonus";
const addMode = 2;

type EffectChange = { key: string; mode: number; value: string };

interface BackpackItem {
    uuid: string;
    name: string;
    type: string;
    system: { carregado?: boolean; qtd?: number };
    effects?: { some(test: (effect: { transfer: boolean; changes: readonly EffectChange[] }) => boolean): boolean };
}

interface CapacityEffect {
    changes: readonly EffectChange[];
    origin: string | null;
    parent: {
        documentName: string;
        items?: ReadonlyMap<string, BackpackItem>;
    };
}

function isCapacityBonus(changes: readonly EffectChange[]): boolean {
    const [change] = changes;
    if (changes.length !== 1 || change.key !== capacityKey || change.mode !== addMode) return false;
    const bonus = Number(change.value);
    return Number.isFinite(bonus) && bonus > 0;
}

function isCarriedBackpackCapacity(effect: CapacityEffect): boolean {
    if (effect.parent.documentName !== "Actor" || !isCapacityBonus(effect.changes)) return false;

    // O Foundry 13 grava transfer=false na cópia do ator. O origin aponta para o item que possui o efeito transferível.
    const itemId = effect.origin?.split(".").at(-1);
    const item = itemId ? effect.parent.items?.get(itemId) : undefined;
    return item?.type === "equipamento" && item.uuid === effect.origin && /^mochila(?:$|[\s-])/i.test(item.name.trim()) &&
        item.system.carregado === true && (item.system.qtd ?? 0) > 0 &&
        item.effects?.some(source => source.transfer && isCapacityBonus(source.changes)) === true;
}

export function setupBackpackCapacityRule(): void {
    Hooks.once("init", () => {
        if (game.system.id !== SYSTEM_ID) return;

        const prototype = (CONFIG.ActiveEffect as { documentClass?: { prototype: object } } | undefined)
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
    });
}
