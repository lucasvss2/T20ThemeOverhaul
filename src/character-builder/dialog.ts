import CSS from "./dialog.css?inline";

export interface Option { value: string; label: string; source?: string; fullLabel?: string; group?: string }

export function escapeHtml(value: unknown): string {
    const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return String(value ?? "").replace(/[&<>"']/g, character => entities[character]);
}

export function select(name: string, label: string, options: Option[], selected: string, opts: { required?: boolean; search?: boolean; placeholder?: string } = {}): string {
    const id = `t20-build-${name}`;
    const search = opts.search ? `<label class="builder-search">Buscar ${escapeHtml(label.toLowerCase())}<span><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-search="${id}" autocomplete="off" placeholder="Nome ou fonte"></span></label>` : "";
    const groups = new Map<string, string[]>();
    for (const option of options) {
        const group = option.group ?? "";
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group)!.push(`<option value="${escapeHtml(option.value)}"${selected === option.value ? " selected" : ""}>${escapeHtml(option.label + (option.source ? ` · ${option.source}` : ""))}</option>`);
    }
    const choices = [...groups].map(([group, rows]) => group ? `<optgroup label="${escapeHtml(group)}">${rows.join("")}</optgroup>` : rows.join("")).join("");
    const placeholder = escapeHtml(opts.placeholder ?? (opts.required ? "Selecione" : "Nenhum"));
    return `${search}<label>${escapeHtml(label)}<select id="${id}" name="${escapeHtml(name)}"${opts.required ? " required" : ""}><option value="">${placeholder}</option>${choices}</select></label>`;
}

export function numberField(name: string, label: string, value: number | string, min: number, max?: number): string {
    return `<label>${escapeHtml(label)}<input type="number" name="${escapeHtml(name)}" min="${min}" ${max == null ? "" : `max="${max}"`} step="1" value="${escapeHtml(value)}"></label>`;
}

export function checkboxes(name: string, label: string, options: Option[], checked: string[], max: number): string {
    const available = new Set(options.map(option => option.value));
    const selected = new Set([...new Set(checked)].filter(value => available.has(value)).slice(0, max));
    const boxes = options.map(option => {
        const fullLabel = escapeHtml(option.fullLabel);
        return `<label${fullLabel ? ` title="${fullLabel}"` : ""}><input type="checkbox" name="${escapeHtml(name)}" value="${escapeHtml(option.value)}"${fullLabel ? ` aria-label="${fullLabel}"` : ""}${selected.has(option.value) ? " checked" : ""}>${escapeHtml(option.label)}</label>`;
    });
    return `<fieldset class="builder-choice-limit" data-check-limit="${max}">
        <legend>${escapeHtml(label)} <output class="builder-selection-count" aria-label="Opções selecionadas">${selected.size}/${max}</output></legend>
        <div class="builder-options">${boxes.join("")}</div>
    </fieldset>`;
}

function wireControls(root: HTMLElement): void {
    for (const search of root.querySelectorAll<HTMLInputElement>("[data-search]")) {
        const result = root.querySelector<HTMLSelectElement>(`#${search.dataset.search}`);
        search.addEventListener("input", () => {
            if (!result) return;
            const normalize = (str: string) => str.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
            const term = normalize(search.value.trim());
            for (const option of result.options) option.hidden = !!option.value && (option.disabled || !option.selected && !normalize(option.text).includes(term));
        });
    }
    for (const group of root.querySelectorAll<HTMLFieldSetElement>("[data-check-limit]")) {
        const boxes = [...group.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
        const counter = group.querySelector<HTMLOutputElement>("output")!;
        const limit = Number(group.dataset.checkLimit);
        const update = () => {
            const count = boxes.filter(box => box.checked).length;
            counter.value = `${count}/${limit}`;
            for (const box of boxes) box.disabled = count >= limit && !box.checked;
        };
        group.addEventListener("change", update);
        update();
    }
    for (const group of root.querySelectorAll<HTMLFieldSetElement>("[data-allocation-limit]")) {
        const fields = [...group.querySelectorAll<HTMLSelectElement>("select")];
        const counter = group.querySelector<HTMLOutputElement>("output")!;
        const limit = Number(group.dataset.allocationLimit);
        const update = () => {
            const total = fields.reduce((sum, field) => sum + Number(field.value), 0);
            counter.value = `${total}/${limit}`;
            for (const field of fields) {
                const current = Number(field.value);
                for (const option of field.options) option.disabled = Number(option.value) > Math.max(current, current + limit - total);
            }
        };
        group.addEventListener("change", update);
        update();
    }
}

export function ensureBuilderStyles(): void {
    if (document.getElementById("t20-character-builder-styles")) return;
    const css = document.createElement("style");
    css.id = "t20-character-builder-styles";
    css.textContent = CSS;
    document.head.append(css);
}

export interface StepOptions {
    title: string;
    content: string;
    confirm?: string;
    width?: number;
    back?: boolean;
    backLabel?: string;
    close?: string;
    signal?: AbortSignal;
    setup?: (root: HTMLElement) => void | (() => void);
    save?: (data: FormData) => void;
    validate?: (data: FormData) => string | undefined;
}

export async function step(options: StepOptions): Promise<"next" | "back" | "closed"> {
    if (options.signal?.aborted) return "closed";
    ensureBuilderStyles();
    return new Promise((resolve, reject) => {
        let action: "next" | "back" | "closed" = "closed";
        let cleanup: void | (() => void);
        // One form is owned by the Foundry dialog. Inline buttons let validation
        // keep the window and all inputs open until the step is complete.
        const { DialogV2, ApplicationV2 } = foundry.applications.api;
        void DialogV2.wait({
            classes: ["t20-character-builder"],
            window: { title: options.title, resizable: true },
            position: { width: Math.min(window.innerWidth - 20, options.width ?? 660) },
            content: `<section class="builder-body">${options.content}<p class="builder-error" role="alert" hidden></p>
                <nav class="builder-actions" aria-label="Ações da etapa">
                    ${options.back ? `<button type="button" data-builder-action="back">${escapeHtml(options.backLabel ?? "Voltar")}</button>` : ""}
                    <button type="button" data-builder-action="closed">${escapeHtml(options.close ?? "Cancelar")}</button>
                    <button type="button" class="builder-primary" data-builder-action="next">${escapeHtml(options.confirm ?? "Próximo")}</button>
                </nav></section>`,
            buttons: [{ action: "close", label: "Fechar", type: "button" }],
            rejectClose: false,
            close: () => { cleanup?.(); resolve(action); },
            render: (_event, app) => {
                const root = app.element;
                const windowApp = app as typeof app & { bringToFront?(): void; setPosition?(position: { zIndex: number }): void };
                windowApp.bringToFront?.();
                const form = root.querySelector("form");
                if (!form) {
                    reject(new Error("A janela do Foundry não disponibilizou um formulário."));
                    void app.close();
                    return;
                }
                const picker = root.querySelector(".builder-body")?.querySelectorAll(":scope > .builder-card-picker");
                let frame = 0;
                const restoreLayer = () => {
                    if (frame) return;
                    frame = requestAnimationFrame(() => {
                        frame = 0;
                        if (!root.isConnected) return;
                        const layer = (element: Element) => Number(getComputedStyle(element).zIndex) || 0;
                        const current = layer(root);
                        const windows = [...document.querySelectorAll(".application, .window-app")].filter(element => element !== root);
                        if (windows.some(element => !element.matches(".sheet.actor") && layer(element) > current)) return;
                        const highestSheet = Math.max(0, ...windows.filter(element => element.matches(".sheet.actor")).map(layer));
                        if (highestSheet < current) return;
                        const stack = ApplicationV2 as typeof ApplicationV2 & { _maxZ: number };
                        const zIndex = Math.max(stack._maxZ, highestSheet) + 1;
                        stack._maxZ = zIndex;
                        windowApp.bringToFront?.();
                        if (layer(root) <= highestSheet) windowApp.setPosition?.({ zIndex });
                    });
                };
                const resize = new ResizeObserver(() => {
                    root.toggleAttribute("data-builder-tall", picker?.length === 1 && root.style.height !== "" && root.style.height !== "auto");
                    restoreLayer();
                });
                resize.observe(root);
                const sheetHook = Hooks.on("renderActorSheet", restoreLayer);
                wireControls(root);
                const teardown = options.setup?.(root);
                const abort = () => { void app.close(); };
                options.signal?.addEventListener("abort", abort, { once: true });
                cleanup = () => {
                    options.signal?.removeEventListener("abort", abort);
                    resize.disconnect(); Hooks.off("renderActorSheet", sheetHook); cancelAnimationFrame(frame); teardown?.();
                };
                if (options.signal?.aborted) abort();
                const error = root.querySelector<HTMLElement>(".builder-error")!;
                form.addEventListener("input", () => { error.hidden = true; });
                let closing = false;
                function advance(target: "next" | "back" | "closed"): void {
                    if (closing) return;
                    error.hidden = true;
                    const data = new FormData(form!);
                    options.save?.(data);
                    const message = target === "next" ? options.validate?.(data) : undefined;
                    if (message) {
                        error.textContent = message;
                        error.hidden = false;
                        return;
                    }
                    action = target;
                    closing = true;
                    void app.close();
                }
                root.querySelector(".builder-actions")?.addEventListener("click", event => {
                    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-builder-action]");
                    if (button) advance(button.dataset.builderAction as typeof action);
                });
                form.addEventListener("submit", event => { event.preventDefault(); event.stopImmediatePropagation(); advance("next"); }, { capture: true });
            },
        }).then(() => resolve(action), reject);
    });
}

export interface Step { show(back: boolean): Promise<"next" | "back" | "closed" | "skip"> }

export async function walk(steps: Step[]): Promise<boolean> {
    let direction = 1;
    let index = 0;
    while (index >= 0 && index < steps.length) {
        const action = await steps[index].show(index > 0);
        if (action === "closed") return false;
        if (action !== "skip") direction = action === "back" ? -1 : 1;
        index += direction;
    }
    return index === steps.length;
}
