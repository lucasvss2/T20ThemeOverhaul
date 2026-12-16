import { getSocket, onSocketReady } from "@/socket";
import { warn } from "@/utils/logging";
import { cardPicker, wireCardPickers, type CardOption } from "./cards";
import { escapeHtml, step } from "./dialog";

const REQUEST = "chooseAmnesiacBenefits";
const CANCEL = "cancelAmnesiacBenefits";
const GROUP_LIMITS = { skill: 1, power: 1 };

type Restriction = (id: string, selected: ReadonlySet<string>) => string | undefined;
type Assignment = { mode: "assigned"; picks: string[] } | { mode: "player" };
interface Request {
    id: string;
    character: string;
    limit: number;
    options: CardOption[];
    reasons: Record<string, string>;
    allowedWith: Record<string, string[]>;
}

const pending = new Map<string, AbortController>();

export function validAmnesiacSelection(picks: string[], options: CardOption[], limit: number, restriction: Restriction): boolean {
    const selected = new Set(picks);
    const choices = options.filter(option => selected.has(option.value));
    return picks.length === limit && selected.size === limit && choices.length === limit
        && choices.every(option => !option.unavailable && !restriction(option.value, selected))
        && Object.entries(GROUP_LIMITS).every(([group, max]) => choices.filter(option => option.group === group).length <= max);
}

async function promptGM(request: Request, playerId: string, signal?: AbortSignal): Promise<Assignment | undefined> {
    const player = game.users?.get(playerId);
    if (!game.user?.isGM || !player?.active || ![1, 2].includes(request.limit)) return;
    const restriction: Restriction = (id, selected) => {
        const unlocked = request.allowedWith[id];
        return unlocked?.some(skill => selected.has(skill)) ? undefined : request.reasons[id];
    };
    ui.notifications.info(`Amnésico · ${player.name} aguarda os benefícios de ${request.character}.`);
    let picks: string[] = [];
    const result = await step({
        title: "Amnésico · Benefícios da origem", back: true, backLabel: "Deixar o jogador escolher",
        confirm: "Confirmar benefícios", signal,
        content: `<p><strong>${escapeHtml(request.character)}</strong> · ${escapeHtml(player.name)}</p>
            <p>Lembranças Graduais é concedido automaticamente.</p>
            ${cardPicker("amnesiacBenefit", "Benefícios de Amnésico", request.options,
                { selected: [], limit: request.limit, groupLimits: GROUP_LIMITS, splitBenefits: true }, true)}`,
        setup: root => wireCardPickers(root, { amnesiacBenefit: restriction }),
        save(data) { picks = data.getAll("amnesiacBenefit").map(String); },
        validate: () => validAmnesiacSelection(picks, request.options, request.limit, restriction)
            ? undefined : (request.limit === 2 ? "Escolha uma perícia e um poder disponíveis." : "Escolha um benefício disponível."),
    });
    if (result === "next") return { mode: "assigned", picks };
    if (result === "back") return { mode: "player" };
}

export function registerAmnesiacAssignment(): void {
    onSocketReady(socket => {
        socket.register(REQUEST, async function (this: { socketdata: { userId: string } }, payload) {
            const request = payload as Request;
            const playerId = this.socketdata.userId;
            const key = `${playerId}:${request.id}`;
            if (!game.user?.isGM || pending.has(key)) return;
            const controller = new AbortController();
            pending.set(key, controller);
            try { return await promptGM(request, playerId, controller.signal); }
            finally { pending.delete(key); }
        });
        socket.register(CANCEL, function (this: { socketdata: { userId: string } }, id) {
            if (game.user?.isGM && typeof id === "string") pending.get(`${this.socketdata.userId}:${id}`)?.abort();
        });
    });
}

export async function requestAmnesiacAssignment(character: string, options: CardOption[], limit: number, restriction: Restriction, back: boolean):
    Promise<Assignment | "back" | "closed"> {
    const user = game.user!;
    const reasons: Request["reasons"] = {};
    const allowedWith: Request["allowedWith"] = {};
    const none = new Set<string>();
    const skills = options.filter(option => option.group === "skill" && !restriction(option.value, none));
    for (const option of options) {
        const reason = restriction(option.value, none);
        if (!reason) continue;
        reasons[option.value] = reason;
        if (limit > 1 && option.group === "power") {
            const matching = skills.filter(skill => !restriction(option.value, new Set([skill.value])));
            if (matching.length) allowedWith[option.value] = matching.map(skill => skill.value);
        }
    }
    const request = { id: randomID(), character, options, limit, reasons, allowedWith };
    if (user.isGM) return await promptGM(request, user.id) ?? (back ? "back" : "closed");

    let assignment: Assignment | undefined;
    const result = await step({
        title: "Criar personagem · Benefícios de Amnésico", back,
        content: `<p data-amnesiac-status role="status"></p><button type="button" data-amnesiac-retry hidden>Solicitar novamente</button>`,
        setup(root) {
            const status = root.querySelector<HTMLElement>("[data-amnesiac-status]")!;
            const retry = root.querySelector<HTMLButtonElement>("[data-amnesiac-retry]")!;
            const next = root.querySelector<HTMLButtonElement>("[data-builder-action=next]")!;
            let active = true;
            let cancel: (() => void) | undefined;
            async function send() {
                const gm = (game.users?.contents ?? []).filter(candidate => candidate.active && candidate.isGM)
                    .sort((a, b) => a.id.localeCompare(b.id))[0];
                const socket = getSocket();
                if (!gm || !socket) {
                    status.textContent = "A escolha aguarda um mestre conectado.";
                    retry.hidden = false;
                    return;
                }
                retry.hidden = true;
                status.textContent = "Aguardando o mestre escolher os benefícios ou passar a escolha para você.";
                cancel = () => { void socket.executeAsUser(CANCEL, gm.id, request.id).catch(() => undefined); };
                try {
                    const response = await socket.executeAsUser<Assignment | undefined>(REQUEST, gm.id, request);
                    if (!active) return;
                    cancel = undefined;
                    if (response?.mode === "player" || response?.mode === "assigned"
                        && validAmnesiacSelection(response.picks, options, limit, restriction)) {
                        assignment = response;
                        next.click();
                        return;
                    }
                    status.textContent = "A escolha do mestre ficou pendente. Você pode solicitar novamente.";
                } catch (error) {
                    if (!active) return;
                    cancel = undefined;
                    warn("Amnésico: falha ao solicitar benefícios", error);
                    status.textContent = "A solicitação falhou. Você pode tentar novamente.";
                }
                retry.hidden = false;
            }
            next.hidden = true;
            retry.addEventListener("click", () => void send());
            void send();
            return () => { active = false; cancel?.(); };
        },
        validate: () => assignment ? undefined : "A escolha do mestre está pendente.",
    });
    return result === "next" && assignment ? assignment : result === "back" ? "back" : "closed";
}
