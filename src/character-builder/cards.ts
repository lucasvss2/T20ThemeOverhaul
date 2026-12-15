import { type CatalogEntry } from "./catalog";
import { escapeHtml, type Option } from "./dialog";
import { normalize } from "./rules";

export interface CardOption extends Option {
    name?: string;
    description?: string;
}

export function descriptionText(html: string | undefined): string {
    if (!html) return "";
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const element of template.content.querySelectorAll("script, style")) element.remove();
    for (const element of template.content.querySelectorAll("br, p, div, li, h1, h2, h3, h4, tr")) element.after("\n");
    return template.content.textContent?.split(/\n+/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n\n") ?? "";
}

export function entryCard(option: Option, entry: CatalogEntry | undefined): CardOption {
    const description = descriptionText(entry?.system.description?.value);
    const stats = entry?.type === "classe" ? `${Number(entry.system.pvPorNivel ?? 0)} PV · ${Number(entry.system.pmPorNivel ?? 0)} PM por nível` : "";
    return { ...option, name: entry?.name, description: [stats, description].filter(Boolean).join("\n\n") };
}

export function cardPicker(name: string, label: string, options: CardOption[], selected: string): string {
    const id = `t20-build-${name}-preview`;
    const cards = options.map((option, index) => `<article class="builder-card" data-card-name="${escapeHtml(normalize(option.name ?? option.label))}">
        <label class="builder-card-choice">
            <input type="radio" name="${escapeHtml(name)}" value="${escapeHtml(option.value)}" aria-label="${escapeHtml(option.label)}" aria-describedby="${id}-source-${index} ${id}-description-${index}"${selected === option.value ? " checked" : ""}>
            <span class="builder-card-title" data-card-text>${escapeHtml(option.label)}</span>
            <span class="builder-card-source" id="${id}-source-${index}" data-card-text>${escapeHtml(option.source)}</span>
            <span class="builder-card-description" id="${id}-description-${index}" data-card-text>${escapeHtml(option.description)}</span>
        </label>
        <button type="button" class="builder-card-more" aria-label="Ler mais sobre ${escapeHtml(option.label)}" aria-controls="${id}" aria-expanded="false" hidden>Ler mais</button>
    </article>`).join("");
    return `<section class="builder-card-picker" aria-label="${escapeHtml(label)}">
        <label class="builder-search">Buscar ${escapeHtml(label.toLowerCase())}<span><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-card-search autocomplete="off" placeholder="Nome"></span></label>
        <div class="builder-card-grid" role="radiogroup" aria-label="${escapeHtml(label)}">${cards}</div>
        <p class="builder-muted" role="status" data-card-empty${options.length ? " hidden" : ""}>Nenhuma opção encontrada.</p>
        <div class="builder-card-preview" id="${id}" popover="manual" role="region" aria-labelledby="${id}-title">
            <header><strong class="builder-card-title" id="${id}-title"></strong><button type="button" data-card-close aria-label="Fechar descrição"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></header>
            <p class="builder-card-source"></p><p class="builder-card-description"></p>
            <button type="button" data-card-select>Selecionar</button>
        </div>
    </section>`;
}

export function wireCardPickers(root: HTMLElement): () => void {
    const cleanups = Array.from(root.querySelectorAll<HTMLElement>(".builder-card-picker"), wirePicker);
    return () => cleanups.forEach(cleanup => cleanup());
}

function wirePicker(picker: HTMLElement): () => void {
    const search = picker.querySelector<HTMLInputElement>("[data-card-search]")!;
    const grid = picker.querySelector<HTMLElement>(".builder-card-grid")!;
    const empty = picker.querySelector<HTMLElement>("[data-card-empty]")!;
    const preview = picker.querySelector<HTMLElement>(".builder-card-preview")!;
    const closeButton = preview.querySelector<HTMLButtonElement>("[data-card-close]")!;
    const fullText = Array.from(preview.querySelectorAll<HTMLElement>(".builder-card-title, .builder-card-source, .builder-card-description"));
    const cards = Array.from(grid.querySelectorAll<HTMLElement>(".builder-card"), element => ({
        element,
        fields: Array.from(element.querySelectorAll<HTMLElement>("[data-card-text]")),
        more: element.querySelector<HTMLButtonElement>(".builder-card-more")!,
        radio: element.querySelector<HTMLInputElement>("input")!,
    }));
    type Card = typeof cards[number];
    let active: Card | undefined;
    let explicit = false;
    let timer = 0;
    const listener = new AbortController();
    const options = { signal: listener.signal };

    function dismiss(restoreFocus = false): void {
        window.clearTimeout(timer);
        if (!active) return;
        const card = active;
        active = undefined;
        explicit = false;
        if (preview.matches(":popover-open")) preview.hidePopover();
        card.more.setAttribute("aria-expanded", "false");
        if (restoreFocus) card.more.focus({ preventScroll: true });
    }

    function reveal(card: Card, requested: boolean): void {
        if (card.element.hidden || card.more.hidden || (!requested && !card.element.matches(":hover"))) return;
        if (active === card && requested) {
            explicit = true;
            closeButton.focus({ preventScroll: true });
            return;
        }
        dismiss();
        active = card;
        explicit = requested;
        fullText.forEach((field, index) => { field.textContent = card.fields[index].textContent; });
        const { left, top, width } = card.element.getBoundingClientRect();
        const viewport = document.documentElement;
        const size = Math.min(viewport.clientWidth - 16, 448, Math.max(width + 32, 288));
        preview.style.width = `${size}px`;
        preview.style.left = `${Math.max(8, Math.min(left, viewport.clientWidth - size - 8))}px`;
        preview.style.top = "8px";
        preview.showPopover();
        preview.style.top = `${Math.max(8, Math.min(top, viewport.clientHeight - preview.offsetHeight - 8))}px`;
        preview.scrollTop = 0;
        card.more.setAttribute("aria-expanded", "true");
        if (requested) closeButton.focus({ preventScroll: true });
    }

    function measure(): void {
        for (const { element, fields, more } of cards) {
            if (!element.hidden) more.hidden = !fields.some(field => field.scrollHeight > field.clientHeight || field.scrollWidth > field.clientWidth);
        }
    }

    search.addEventListener("input", () => {
        dismiss();
        const term = normalize(search.value);
        let found = false;
        for (const { element } of cards) {
            element.hidden = !element.dataset.cardName!.includes(term);
            if (!element.hidden) found = true;
        }
        empty.hidden = found;
        grid.scrollTop = 0;
        measure();
    }, options);

    for (const card of cards) {
        card.element.addEventListener("pointerenter", event => {
            if (event.pointerType === "mouse" && !active && !card.more.hidden) timer = window.setTimeout(() => reveal(card, false), 2000);
        });
        card.element.addEventListener("pointerleave", event => {
            if (event.relatedTarget instanceof Node && preview.contains(event.relatedTarget)) return;
            if (!explicit) dismiss();
        });
        card.more.addEventListener("click", () => reveal(card, true));
    }
    preview.addEventListener("pointerleave", event => {
        if (!explicit && !(event.relatedTarget instanceof Node && active?.element.contains(event.relatedTarget))) dismiss();
    });
    preview.addEventListener("focusout", event => {
        if (explicit && event.relatedTarget instanceof Node && !preview.contains(event.relatedTarget)) dismiss();
    });
    closeButton.addEventListener("click", () => dismiss(explicit));
    preview.querySelector("[data-card-select]")!.addEventListener("click", () => {
        if (!active) return;
        const { radio } = active;
        dismiss();
        radio.click();
        radio.focus({ preventScroll: true });
    });
    window.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !active) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        dismiss(explicit);
    }, { ...options, capture: true });
    window.addEventListener("pointerdown", event => {
        if (active && event.target instanceof Node && !preview.contains(event.target) && !active.more.contains(event.target)) dismiss();
    }, options);
    window.addEventListener("scroll", event => {
        if (!explicit && event.target !== preview) dismiss();
    }, { ...options, capture: true });
    window.addEventListener("resize", () => dismiss(), options);
    const resize = new ResizeObserver(measure);
    resize.observe(grid);
    measure();
    return () => {
        dismiss();
        listener.abort();
        resize.disconnect();
    };
}
