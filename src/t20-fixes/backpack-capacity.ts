import { MODULE_ID, SYSTEM_ID } from "@/constants";
import { warn } from "@/utils/logging";

const setting = "backpackCapacityWithoutEquipping";
const capacityKey = "system.attributes.carga.bonus";
const addMode = 2;

interface BackpackItem {
    uuid: string;
    name: string;
    type: string;
    system: { carregado?: boolean; qtd?: number };
}

interface CapacityEffect {
    transfer: boolean;
    changes: readonly { key: string; mode: number; value: string }[];
    origin: string | null;
    parent: {
        documentName: string;
        items?: ReadonlyMap<string, BackpackItem>;
    };
}

function isCarriedBackpackCapacity(effect: CapacityEffect): boolean {
    if (effect.parent.documentName !== "Actor" || !effect.transfer || effect.changes.length !== 1) return false;

    const [change] = effect.changes;
    if (change.key !== capacityKey || change.mode !== addMode) return false;
    const bonus = Number(change.value);
    if (!Number.isFinite(bonus) || bonus <= 0) return false;

    // No v13, o efeito transferido fica no ator e aponta para o item pelo origin.
    const itemId = effect.origin?.split(".").at(-1);
    const item = itemId ? effect.parent.items?.get(itemId) : undefined;
    return item?.type === "equipamento" && item.uuid === effect.origin && /^mochila(?:$|[\s-])/i.test(item.name.trim()) &&
        item.system.carregado === true && (item.system.qtd ?? 0) > 0;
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
