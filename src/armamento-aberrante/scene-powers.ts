import { MODULE_ID } from "@/constants";
import { countOtherTormentaPowers } from "./tormenta-count";
import { normalize } from "@/character-builder/rules";
import { DUR_FLAG, type DurData } from "@/duration-manager/types";
import { warn } from "@/utils/logging";

const buffs = new Map([
    ["visco rubro", "system.modificadores.dano.cac"],
    ["empunhadura rubra", "system.pericias.luta.bonus"],
]);
const BUFF_FLAG = "tormentaScenePower";

interface Activation { createMessage?: boolean }
interface Power extends FoundryItem {
    roll(options?: Activation): Promise<unknown>;
}

function scenePower(item: FoundryItem): string | undefined {
    const key = normalize(item.name ?? "");
    return item.type === "poder" && buffs.has(key) ? key : undefined;
}

export function tormentaSceneBonus(actor: Pick<FoundryActor, "items" | "effects">, power: string): number {
    return 1 + Math.floor(countOtherTormentaPowers(actor.items?.contents ?? [], power, actor.effects?.contents) / 2);
}

function nativeBuffCopies(actor: FoundryActor, item: FoundryItem, key: string) {
    return (actor.effects?.contents ?? []).filter(effect => effect.origin === item.uuid
        && normalize(effect.name) === key && !effect.flags?.[MODULE_ID]?.[BUFF_FLAG]);
}

async function disableOldTransfer(actor: FoundryActor, item: FoundryItem, key: string): Promise<void> {
    for (const effect of item.effects?.contents ?? []) {
        if (normalize(effect.name) === key && (effect.transfer || !effect.disabled)) {
            await effect.update({ transfer: false, disabled: true }, { render: false });
        }
    }
    for (const effect of nativeBuffCopies(actor, item, key)) {
        if (effect.transfer && !effect.disabled) await effect.update({ disabled: true }, { render: false });
    }
}

async function activateSceneBuff(actor: FoundryActor, item: Power, key: string): Promise<void> {
    const duration: DurData = { managed: true, kind: "scene", source: "power", label: item.name };
    const data = {
        name: item.name,
        origin: item.uuid,
        transfer: false,
        disabled: false,
        changes: [{ key: buffs.get(key), mode: 2, value: String(tormentaSceneBonus(actor, key)), priority: 20 }],
        flags: { [MODULE_ID]: { [BUFF_FLAG]: key, [DUR_FLAG]: duration } },
    };
    const old = (actor.effects?.contents ?? []).find(effect => effect.flags?.[MODULE_ID]?.[BUFF_FLAG] === key)
        ?? nativeBuffCopies(actor, item, key).find(effect => !effect.transfer && !effect.disabled);
    if (old) await old.update(data);
    else await actor.createEmbeddedDocuments("ActiveEffect", [data]);
}

const using = new WeakSet<Power>();

export function setupTormentaScenePowers(): void {
    Hooks.once("ready", () => {
        const proto = (CONFIG as unknown as { Item?: { documentClass?: { prototype: Power } } }).Item?.documentClass?.prototype;
        if (!proto?.roll) return;
        const native = proto.roll;
        proto.roll = async function (options) {
            const key = scenePower(this);
            const actor = this.actor;
            if (!key || !actor || options?.createMessage === false) return native.call(this, options);
            if (using.has(this)) return;
            using.add(this);
            try {
                await disableOldTransfer(actor, this, key);
                const result = await native.call(this, options);
                if (result) await activateSceneBuff(actor, this, key);
                return result;
            } finally {
                using.delete(this);
            }
        };
        const firstGM = game.users?.contents?.filter(user => user.isGM && user.active).map(user => user.id).sort()[0];
        if (!game.user?.isGM || firstGM !== game.user.id) return;
        for (const actor of game.actors?.contents ?? []) {
            if (actor.type !== "character") continue;
            for (const item of actor.items?.contents ?? []) {
                const key = scenePower(item);
                if (key) void disableOldTransfer(actor, item, key).catch(error => warn(item.name, error));
            }
        }
    });
    Hooks.on("createItem", (doc, _options, userId) => {
        const item = doc as FoundryItem;
        const key = scenePower(item);
        if (userId === game.user?.id && item.actor && key) {
            void disableOldTransfer(item.actor, item, key).catch(error => warn(item.name, error));
        }
    });
}
