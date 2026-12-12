import { dayKey } from "./format";
import { indexLog, searchLog, type LogPageRecords, type LogResult } from "./records";
import CSS from "./browser.css?inline";

const PAGE_SIZE = 50;
let currentDialog: Dialog | undefined;

interface LogBrowserSource {
    pages(): LogPageRecords[];
    isLogDocument(document: unknown): boolean;
    erase(entries: readonly LogResult[]): Promise<{ accepted: string[]; failed: number }>;
    wipe(): void;
    renderRecord(result: LogResult): string;
}

function confirmBatch(results: readonly LogResult[]): Promise<boolean> {
    const count = results.length;
    const characters = new Set(results.map(entry => entry.pageId)).size;
    return new Promise(resolve => {
        new Dialog({
            title: "Apagar registros selecionados?",
            content: `<p><strong>${count} registro(s)</strong> de ${characters} personagem(ns) serão apagados permanentemente.</p>`,
            buttons: {
                cancel: { label: "Cancelar", callback: () => resolve(false) },
                erase: { label: `Apagar ${count} registro(s)`, callback: () => resolve(true) },
            },
            default: "cancel",
            close: () => resolve(false),
        }, { classes: ["t20-dialog"], width: 420 }).render(true);
    });
}

export function openLogBrowser(source: LogBrowserSource): void {
    if (currentDialog) { currentDialog.render(true); return; }
    if (!document.getElementById("t20-sheet-log-browser-css")) {
        const style = document.createElement("style");
        style.id = "t20-sheet-log-browser-css";
        style.textContent = CSS;
        document.head.append(style);
    }

    let refresh = () => {};
    const hooks = ["createJournalEntryPage", "updateJournalEntryPage", "deleteJournalEntryPage", "deleteJournalEntry"].map(event =>
        [event, Hooks.on(event, document => { if (source.isLogDocument(document)) refresh(); })] as const,
    );
    // Kept outside render so raising the same Dialog preserves the query and selection.
    let query = "";
    let pageId = "";
    let page = 0;
    let batchResult: { accepted: Set<string>; failed: number } | undefined;
    let deleting = false;
    const selected = new Set<string>();

    currentDialog = new Dialog({
        title: "Log de alterações — fichas",
        content: `<section class="t20-log-browser">
            <div class="t20-log-filters">
                <label>Buscar registros<input type="search" name="query" placeholder="Personagem, alteração, usuário ou data"></label>
                <label>Personagem<select name="character"></select></label>
            </div>
            <div class="t20-log-selection">
                <label><input type="checkbox" data-mark-page>Marcar nesta página</label>
                <button type="button" data-mark-all>Marcar todos os resultados</button>
                <button type="button" data-clear>Desmarcar todos</button>
            </div>
            <div class="t20-log-results" aria-label="Registros encontrados"></div>
            <div class="t20-log-nav">
                <button type="button" data-previous aria-label="Página anterior"><i class="fas fa-chevron-left"></i></button>
                <span data-count></span>
                <button type="button" data-next aria-label="Próxima página"><i class="fas fa-chevron-right"></i></button>
            </div>
            <div class="t20-log-footer">
                <button type="button" data-erase><i class="fas fa-trash"></i> Apagar selecionados</button>
                <button type="button" data-wipe>Apagar todo o log…</button>
            </div>
            <p data-status role="status"></p>
        </section>`,
        buttons: { close: { label: "Fechar" } },
        render: $html => {
            const root = ($html[0] as HTMLElement).querySelector<HTMLElement>(".t20-log-browser")!;
            const input = root.querySelector<HTMLInputElement>("[name=query]")!;
            const actor = root.querySelector<HTMLSelectElement>("[name=character]")!;
            const results = root.querySelector<HTMLElement>(".t20-log-results")!;
            const markPage = root.querySelector<HTMLInputElement>("[data-mark-page]")!;
            const markAll = root.querySelector<HTMLButtonElement>("[data-mark-all]")!;
            const clear = root.querySelector<HTMLButtonElement>("[data-clear]")!;
            const previous = root.querySelector<HTMLButtonElement>("[data-previous]")!;
            const next = root.querySelector<HTMLButtonElement>("[data-next]")!;
            const count = root.querySelector<HTMLElement>("[data-count]")!;
            const erase = root.querySelector<HTMLButtonElement>("[data-erase]")!;
            const wipe = root.querySelector<HTMLButtonElement>("[data-wipe]")!;
            const feedback = root.querySelector<HTMLElement>("[data-status]")!;
            let index = indexLog([]);
            let matches: LogResult[] = [];
            let visible: LogResult[] = [];

            const updateControls = () => {
                const markedHere = visible.filter(entry => selected.has(entry.key)).length;
                markPage.checked = Boolean(visible.length && markedHere === visible.length);
                markPage.indeterminate = markedHere > 0 && markedHere < visible.length;
                markPage.disabled = deleting || visible.length === 0;
                markAll.disabled = deleting || matches.length === 0 || selected.size === matches.length;
                clear.disabled = deleting || selected.size === 0;
                erase.disabled = deleting || selected.size === 0;
                erase.lastChild!.textContent = ` Apagar selecionados (${selected.size})`;
                const working = batchResult?.accepted.size && index.some(entry => batchResult?.accepted.has(entry.key));
                const accepted = batchResult?.accepted.size ?? 0;
                const failed = batchResult?.failed ?? 0;
                feedback.textContent = deleting ? "Processando seleção…" : batchResult
                    ? [accepted ? `${accepted} registro(s) ${working ? "com exclusão em processamento" : "apagado(s)"}.` : "",
                        failed ? `${failed} registro(s) não puderam ser encaminhados.` : ""].filter(Boolean).join(" ")
                    : "";
            };

            const display = () => {
                const lastPage = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
                page = Math.min(page, lastPage);
                const offset = page * PAGE_SIZE;
                visible = matches.slice(offset, offset + PAGE_SIZE);
                previous.disabled = page === 0;
                next.disabled = page >= lastPage;
                count.textContent = matches.length ? `${offset + 1}–${offset + visible.length} de ${matches.length}` : "0 registros";
                results.replaceChildren();
                if (!visible.length) {
                    const message = document.createElement("p");
                    message.textContent = query || pageId ? "Nenhum registro corresponde à busca." : "Ainda não há registros no log.";
                    results.append(message);
                }
                for (const entry of visible) {
                    const row = document.createElement("div");
                    row.className = "t20-log-result";
                    const checkbox = document.createElement("input");
                    checkbox.type = "checkbox";
                    checkbox.checked = selected.has(entry.key);
                    checkbox.disabled = deleting;
                    checkbox.setAttribute("aria-label", `Selecionar ${entry.record.label}, ${entry.character}, ${dayKey(entry.record.ts)}`);
                    checkbox.addEventListener("change", () => {
                        if (checkbox.checked) selected.add(entry.key);
                        else selected.delete(entry.key);
                        updateControls();
                    });
                    const record = document.createElement("div");
                    record.className = "t20-log-record";
                    const meta = document.createElement("small");
                    meta.textContent = `${entry.character} · ${dayKey(entry.record.ts)}`;
                    const detail = document.createElement("div");
                    detail.innerHTML = source.renderRecord(entry);
                    record.append(meta, detail);
                    row.append(checkbox, record);
                    results.append(row);
                }
                results.scrollTop = 0;
                updateControls();
            };

            const filter = () => {
                matches = searchLog(index, query, pageId);
                const available = new Set(matches.map(entry => entry.key));
                for (const key of selected) if (!available.has(key)) selected.delete(key);
                display();
            };

            refresh = () => {
                const pages = source.pages();
                index = indexLog(pages);
                actor.replaceChildren(new Option("Todos os personagens", ""), ...pages.map(item => new Option(item.name, item.id)));
                if (pageId && !pages.some(item => item.id === pageId)) pageId = "";
                actor.value = pageId;
                wipe.disabled = !pages.length;
                filter();
            };
            input.value = query;
            input.addEventListener("input", () => { query = input.value; page = 0; selected.clear(); filter(); });
            input.addEventListener("keydown", event => { if (event.key === "Enter") event.preventDefault(); });
            actor.addEventListener("change", () => { pageId = actor.value; page = 0; selected.clear(); filter(); });
            previous.addEventListener("click", () => { page--; display(); });
            next.addEventListener("click", () => { page++; display(); });
            markPage.addEventListener("change", () => {
                for (const entry of visible) {
                    if (markPage.checked) selected.add(entry.key);
                    else selected.delete(entry.key);
                }
                display();
            });
            markAll.addEventListener("click", () => { matches.forEach(entry => selected.add(entry.key)); display(); });
            clear.addEventListener("click", () => { selected.clear(); display(); });
            erase.addEventListener("click", async () => {
                const requested = matches.filter(entry => selected.has(entry.key));
                if (!requested.length || deleting) return;
                deleting = true;
                display();
                try {
                    if (!await confirmBatch(requested)) return;
                    const { accepted, failed } = await source.erase(requested);
                    batchResult = { accepted: new Set(accepted), failed };
                    batchResult.accepted.forEach(key => selected.delete(key));
                } catch {
                    batchResult = { accepted: new Set(), failed: requested.length };
                } finally {
                    deleting = false;
                    refresh();
                }
            });
            wipe.addEventListener("click", () => source.wipe());
            refresh();
        },
        close: () => { hooks.forEach(([event, id]) => Hooks.off(event, id)); currentDialog = undefined; },
    }, { classes: ["t20-dialog"], width: 790, resizable: true }).render(true);
}
