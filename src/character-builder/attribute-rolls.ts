import { MODULE_ID } from "@/constants";
import { warn } from "@/utils/logging";
import { generateAttributeRolls, type AttributeRoll, type AttributeRollSet } from "./rules";

const PENDING_ROLL = "pendingCharacterAttributeRoll";

export interface CreationAttributeRoll extends AttributeRollSet { id: string }

export function registerCreationAttributeRolls(): void {
    game.settings.register(MODULE_ID, PENDING_ROLL, { scope: "user", type: Object, config: false, default: null });
}

function storedRoll(): CreationAttributeRoll | null {
    return game.settings.get(MODULE_ID, PENDING_ROLL) as CreationAttributeRoll | null;
}

export function pendingCreationAttributeRoll(): CreationAttributeRoll | undefined {
    const roll = storedRoll();
    if (!roll) return;
    const used = game.actors?.contents?.some(actor => {
        const creation = actor.flags?.[MODULE_ID]?.characterCreation as { attributeRollId?: string; ready?: boolean } | undefined;
        return creation?.ready && creation.attributeRollId === roll.id;
    });
    if (!used) return roll;
}

async function rollAttribute(record: Roll[]): Promise<AttributeRoll> {
    const roll = await new Roll("4d6kh3").evaluate();
    const dice = roll.dice[0]?.results;
    if (roll.total === null || !Number.isInteger(roll.total) || dice?.length !== 4) throw new Error("Resultado de rolagem inválido.");
    record.push(roll);
    return { total: roll.total, dice: dice.map(({ result, active }) => ({ result, active })) };
}

async function postAttributeRolls(record: Roll[], rollMode: string): Promise<void> {
    // Three sets of 4d6 fit within the default Dice So Nice limit per animation.
    const rollsPerMessage = 3;
    for (let index = 0; index < record.length; index += rollsPerMessage) {
        const message = await ChatMessage.create({
            speaker: { alias: game.user?.name ?? "Criação de personagem" },
            flavor: "Criação de personagem · Atributos",
            rolls: record.slice(index, index + rollsPerMessage).map(roll => roll.toJSON()),
        }, { rollMode });
        if (!message) throw new Error("O Foundry não criou a mensagem da rolagem.");
    }
}

const creationRollLock = () => `${MODULE_ID}:character-attributes:${game.user?.id}`;
let rollInProgress: Promise<CreationAttributeRoll> | undefined;

export function requestCreationAttributeRoll(): Promise<CreationAttributeRoll> {
    if (rollInProgress) return rollInProgress;
    const prepare = async () => {
        const pending = pendingCreationAttributeRoll();
        if (pending) return pending;
        const rollMode = String(game.settings.get("core", "rollMode") ?? "roll");
        const record: Roll[] = [];
        const generated = await generateAttributeRolls(() => rollAttribute(record));
        const existing = pendingCreationAttributeRoll();
        if (existing) return existing;
        const saved = { ...generated, id: randomID() };
        await game.settings.set(MODULE_ID, PENDING_ROLL, saved);
        await postAttributeRolls(record, rollMode).catch(error => {
            warn("Criador: falha ao publicar as rolagens dos atributos", error);
            ui.notifications.warn("O Foundry não conseguiu publicar todas as rolagens de atributos no chat.");
        });
        return saved;
    };
    const request = Promise.resolve(navigator.locks ? navigator.locks.request(creationRollLock(), prepare) : prepare())
        .finally(() => { rollInProgress = undefined; });
    rollInProgress = request;
    return request;
}

let finishing = false;

export async function finishCreationWithRoll(id: string, create: () => Promise<void>): Promise<void> {
    const finish = async () => {
        if (finishing || pendingCreationAttributeRoll()?.id !== id) throw new Error("A rolagem desta criação já foi usada. Abra o criador novamente.");
        finishing = true;
        try {
            await create();
            if (storedRoll()?.id === id) await game.settings.set(MODULE_ID, PENDING_ROLL, null)
                .catch(error => warn("Criador: falha ao limpar a rolagem usada", error));
        } finally {
            finishing = false;
        }
    };
    await (navigator.locks ? navigator.locks.request(creationRollLock(), finish) : finish());
}
