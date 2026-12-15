import { MODULE_ID } from "@/constants";
import { warn } from "@/utils/logging";
import { select, step } from "./dialog";

const SETTING = "pendingCharacterMoneyRoll";
const RESET_SETTING = "characterMoneyRollResets";
const FLAG = "moneyRollId";
const resetListeners = new Set<() => void>();
export interface StartingMoneyRoll { id: string; total: number; reset?: string }

export function registerStartingMoneyRoll(): void {
    game.settings.register(MODULE_ID, SETTING, { scope: "user", type: Object, config: false, default: null });
    game.settings.register(MODULE_ID, RESET_SETTING, { scope: "world", type: Object, config: false, default: {},
        onChange: () => resetListeners.forEach(listener => listener()) });
}

const resets = () => game.settings.get(MODULE_ID, RESET_SETTING) as Record<string, string>;
const currentReset = () => resets()[game.user?.id ?? ""];

export function onStartingMoneyReset(listener: () => void): () => void {
    resetListeners.add(listener);
    return () => { resetListeners.delete(listener); };
}

export async function resetPlayerStartingMoney(): Promise<void> {
    if (!game.user?.isGM) return;
    const players = (game.users?.contents ?? []).filter(user => !user.isGM).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    if (!players.length) { ui.notifications.warn("Não há jogadores cadastrados neste mundo."); return; }
    let id = "";
    const result = await step({ title: "Resetar rolagem de dinheiro", confirm: "Liberar nova rolagem",
        content: `${select("player", "Jogador", players.map(player => ({ value: player.id, label: player.name })), "", { required: true })}
            <p>O jogador poderá rolar novamente os 4d6 do dinheiro inicial da criação pendente.</p>`,
        save(data) { id = String(data.get("player") ?? ""); },
        validate() { if (!players.some(player => player.id === id)) return "Selecione um jogador."; },
    });
    if (result !== "next" || !game.user?.isGM) return;
    const player = game.users?.get(id);
    if (!player || player.isGM) return;
    await game.settings.set(MODULE_ID, RESET_SETTING, { ...resets(), [id]: randomID() });
    ui.notifications.info(`Nova rolagem de dinheiro liberada para ${player.name}.`);
}

function storedRoll(): StartingMoneyRoll | null {
    return game.settings.get(MODULE_ID, SETTING) as StartingMoneyRoll | null;
}

export function pendingStartingMoneyRoll(): StartingMoneyRoll | undefined {
    const roll = storedRoll();
    if (roll && roll.reset === currentReset() && !game.actors?.contents?.some(actor => {
        const creation = actor.flags?.[MODULE_ID]?.characterCreation as { [FLAG]?: string; ready?: boolean } | undefined;
        return creation?.ready && creation[FLAG] === roll.id;
    })) return roll;
}

function withRollLock<T>(action: () => Promise<T>): Promise<T> {
    return Promise.resolve(navigator.locks ? navigator.locks.request(`${MODULE_ID}:character-money:${game.user?.id}`, action) : action());
}

let rolling: Promise<StartingMoneyRoll> | undefined;
export function rollStartingMoney(): Promise<StartingMoneyRoll> {
    rolling ??= withRollLock(async () => {
        const pending = pendingStartingMoneyRoll();
        if (pending) return pending;
        const reset = currentReset();
        const roll = await new Roll("4d6").evaluate();
        if (roll.total == null) throw new Error("O Foundry não retornou um valor para 4d6.");
        const existing = pendingStartingMoneyRoll();
        if (existing) return existing;
        if (reset !== currentReset()) throw new Error("O mestre liberou uma nova rolagem. Role 4d6 novamente.");
        const saved = { id: randomID(), total: roll.total, ...(reset ? { reset } : {}) };
        await game.settings.set(MODULE_ID, SETTING, saved);
        try {
            await ChatMessage.create({
                speaker: { alias: game.user?.name ?? "Criação de personagem" },
                flavor: "Criação de personagem · Dinheiro inicial",
                rolls: [roll.toJSON()],
            }, { rollMode: String(game.settings.get("core", "rollMode") ?? "roll") });
        } catch (error) {
            warn("Criador: falha ao publicar a rolagem de dinheiro inicial", error);
        }
        return saved;
    }).finally(() => { rolling = undefined; });
    return rolling;
}

let finishing = false;
export function finishStartingMoneyRoll(id: string, create: () => Promise<void>): Promise<void> {
    return withRollLock(async () => {
        if (finishing || pendingStartingMoneyRoll()?.id !== id) throw new Error("Esta rolagem de dinheiro já foi usada. Abra o criador novamente.");
        finishing = true;
        try {
            await create();
            if (storedRoll()?.id === id) await game.settings.set(MODULE_ID, SETTING, null)
                .catch(error => warn("Criador: falha ao limpar a rolagem de dinheiro usada", error));
        } finally {
            finishing = false;
        }
    });
}
