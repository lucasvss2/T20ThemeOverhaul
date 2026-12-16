import { MODULE_ID } from "@/constants";
import { warn } from "@/utils/logging";
import { ALMA_LIVRE, ALMA_LIVRE_FLAG, readAlmaLivre } from "./class-power-access";
import { CharacterCatalog } from "./catalog";
import { chooseAlmaLivreClass } from "./choices";
import type { CharacterActor } from "./create";
import { normalize } from "./rules";

const selecting = new Set<string>();

export function setupAlmaLivreSelection(): void {
    Hooks.on("createItem", (...args: unknown[]) => {
        const [item, options, userId] = args as [FoundryItem, { t20CharacterBuilder?: boolean } | undefined, string];
        if (!userId || userId !== game.user?.id || options?.t20CharacterBuilder || item.type !== "poder" || normalize(item.name) !== ALMA_LIVRE) return;
        const actor = (item.parent ?? item.actor) as CharacterActor | undefined;
        if (actor?.type !== "character" || !actor.testUserPermission(game.user, "OWNER")) return;
        void chooseForNewItem(actor, item.id).catch(error => {
            warn("Alma Livre: não foi possível guardar a classe escolhida.", error);
            ui.notifications.error("Não foi possível concluir a escolha de classe de Alma Livre.");
        });
    });
}

async function chooseForNewItem(actor: CharacterActor, itemId: string): Promise<void> {
    const configured = () => readAlmaLivre(actor.flags?.[MODULE_ID]?.[ALMA_LIVRE_FLAG]);
    const pending = () => actor.items?.get(itemId) && !configured();
    if (!pending() || selecting.has(actor.uuid)) return;
    selecting.add(actor.uuid);
    try {
        const choose = async () => {
            if (!pending()) return;
            const catalog = new CharacterCatalog();
            await catalog.load();
            if (!pending()) return;
            let donor = "";
            const result = await chooseAlmaLivreClass(catalog, actor.name, value => { donor = value; });
            if (result === "next" && donor && pending()) {
                await actor.update({ [`flags.${MODULE_ID}.${ALMA_LIVRE_FLAG}`]: { donor } });
            }
        };
        if (navigator.locks) {
            await navigator.locks.request(`${MODULE_ID}:alma-livre:${actor.uuid}`, { ifAvailable: true }, async lock => { if (lock) await choose(); });
        } else await choose();
    } finally {
        selecting.delete(actor.uuid);
    }
}
