import { type CatalogEntry } from "./catalog";
import { escapeHtml, type Option } from "./dialog";
import { normalize } from "./rules";

export interface CardOption extends Option {
    name?: string;
    description?: string;
    unavailable?: boolean;
    group?: string;
    restriction?: string;
    powerType?: string;
    stats?: { pv: number; pm: number; skills: number };
}

const powerTypes: Record<string, string> = {
    racial: "Raciais", combate: "Combate", magia: "Magia", destino: "Destino", tormenta: "Tormenta",
    classe: "Classe", concedido: "Concedidos", outros: "Outros",
};

const searchKey = (value: string) => normalize(value).replace(/\p{Pd}+/gu, " ").replace(/\s+/g, " ").trim();

function powerType(entry: CatalogEntry | undefined): string | undefined {
    if (entry?.type !== "poder" || entry.category === "complicacao" || normalize(entry.subtype) === "divindade") return;
    if (entry.category === "geral") {
        const subtype = normalize(entry.subtype);
        return ["combate", "magia", "destino", "tormenta"].includes(subtype) ? subtype : "outros";
    }
    return entry.category === "ability" ? "classe" : (powerTypes[entry.category] ? entry.category : "outros");
}

export function descriptionText(html: string | undefined): string {
    if (!html) return "";
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const element of template.content.querySelectorAll("script, style")) element.remove();
    for (const cell of template.content.querySelectorAll("tr > :is(th, td) + :is(th, td)")) cell.before(" · ");
    for (const element of template.content.querySelectorAll("br, p, div, li, h1, h2, h3, h4, tr")) element.after("\n");
    return template.content.textContent?.replace(/@(?:UUID|Compendium|Item|JournalEntry)\[[^\]]+\](?:\{([^}]+)\})?/g, (_link, label) => label ?? "")
        .split(/\n+/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n\n") ?? "";
}

export function entryCard(option: Option, entry: CatalogEntry | undefined): CardOption {
    const description = descriptionText(entry?.system.description?.value);
    const stats = entry?.type === "classe" ? `${Number(entry.system.pvPorNivel ?? 0)} PV · ${Number(entry.system.pmPorNivel ?? 0)} PM por nível` : "";
    return { ...option, name: entry?.name, description: [stats, description].filter(Boolean).join("\n\n"), powerType: powerType(entry) };
}

export function cardPicker(name: string, label: string, options: CardOption[], selection: string | {
    selected: readonly string[]; limit: number; groupLimits?: Record<string, number>; splitBenefits?: boolean;
}, filterRestricted: boolean | string = false, locked = false): string {
    const id = `t20-build-${name}-preview`;
    const multiple = typeof selection !== "string";
    const groupLimits = multiple ? selection.groupLimits ?? {} : {};
    const selected = new Set<string>();
    if (multiple) {
        const counts = new Map<string, number>();
        for (const value of selection.selected) {
            if (selected.size >= selection.limit) break;
            const option = options.find(option => option.value === value && !option.unavailable && !option.restriction);
            if (!option || selected.has(value)) continue;
            const group = option.group ?? "";
            const count = counts.get(group) ?? 0;
            if (count >= (groupLimits[group] ?? Infinity)) continue;
            counts.set(group, count + 1);
            selected.add(value);
        }
    } else if (options.some(option => option.value === selection && !option.unavailable && !option.restriction)) selected.add(selection);
    const renderCard = (option: CardOption, index: number) => `<article class="builder-card" data-card-name="${escapeHtml(normalize(option.name ?? option.label))}"${option.powerType ? ` data-power-type="${escapeHtml(option.powerType)}"` : ""}${option.stats ? ` data-pv="${Number(option.stats.pv)}" data-pm="${Number(option.stats.pm)}" data-skills="${Number(option.stats.skills)}"` : ""}${option.group ? ` data-card-group="${escapeHtml(option.group)}" data-card-group-limit="${escapeHtml(groupLimits[option.group] ?? "")}"` : ""}${option.unavailable ? " data-card-unavailable hidden" : ""}${option.restriction ? " data-card-restricted" : ""}>
        <label class="builder-card-choice">
            <input type="${multiple ? "checkbox" : "radio"}" name="${escapeHtml(name)}" value="${escapeHtml(option.value)}" aria-label="${escapeHtml(option.label)}" aria-describedby="${id}-source-${index} ${id}-description-${index}"${selected.has(option.value) ? " checked" : ""}${locked || option.unavailable || option.restriction ? " disabled" : ""}>
            <span class="builder-card-title" data-card-text>${escapeHtml(option.label)}</span>
            <span class="builder-card-source" id="${id}-source-${index}" data-card-text>${escapeHtml(option.source)}</span>
            <span class="builder-card-description" id="${id}-description-${index}" data-card-text>${escapeHtml([option.restriction, option.description].filter(Boolean).join("\n\n"))}</span>
        </label>
        <button type="button" class="builder-card-more" aria-label="Ler mais sobre ${escapeHtml(option.label)}" aria-controls="${id}" aria-expanded="false" hidden>Ler mais</button>
    </article>`;
    const split = multiple && selection.splitBenefits;
    const grid = (title: string, choices: string) => `<div class="builder-card-grid" role="${multiple ? "group" : "radiogroup"}" aria-label="${escapeHtml(title)}"${multiple ? ` aria-describedby="${id}-count"` : ""}>${choices}</div>`;
    const cards = options.map((option, index) => ({ skill: option.group === "skill", html: renderCard(option, index) }));
    const lists = split ? [true, false].map(skill => {
        const choices = cards.filter(card => card.skill === skill);
        if (!choices.length) return "";
        const title = skill ? "Perícias" : "Poderes";
        return `<details class="builder-gear-slot builder-benefit-section" data-benefit-section${selected.size < selection.limit ? " open" : ""}>
            <summary>${title}<span data-benefit-names></span></summary>${grid(title, choices.map(card => card.html).join(""))}</details>`;
    }).join("") : grid(label, cards.map(card => card.html).join(""));
    const count = multiple ? `<output class="builder-selection-count" id="${id}-count" data-card-limit="${selection.limit}" aria-label="Opções selecionadas">${selected.size}/${selection.limit}</output>` : "";
    const search = `<label class="builder-search">Buscar ${escapeHtml(label.toLowerCase())}<span><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-card-search autocomplete="off" placeholder="Nome"></span></label>`;
    const types = new Set(options.map(option => option.powerType));
    const typeFilter = types.size > Number(types.has(undefined)) ? `<label>Tipo de poder<select data-card-power-type><option value="">Todos</option>
        ${Object.entries(powerTypes).filter(([type]) => types.has(type)).map(([type, title]) => `<option value="${type}">${title}</option>`).join("")}</select></label>` : "";
    const order = options.some(option => option.stats) ? `<label>Ordenar por<select data-card-sort><option value="name">Nome</option><option value="pv">Mais PV por nível</option>
        <option value="pm">Mais PM por nível</option><option value="skills">Mais perícias iniciais</option></select></label>` : "";
    return `<section class="builder-card-picker" aria-label="${escapeHtml(label)}"${locked ? " data-card-locked" : ""}>
        ${locked ? count : `<div class="builder-card-toolbar">${search}${typeFilter}${order}${count}</div>`}
        ${filterRestricted ? `<label class="builder-card-filter"><input type="checkbox" data-card-hide-restricted> ${escapeHtml(typeof filterRestricted === "string" ? filterRestricted : "Ocultar poderes indisponíveis")}</label>` : ""}
        ${split ? `<div class="builder-benefit-lists">${lists}</div>` : lists}
        <p class="builder-muted" role="status" data-card-empty${options.length ? " hidden" : ""}>Nenhuma opção encontrada.</p>
        <div class="builder-card-preview" id="${id}" popover="manual" role="region" aria-labelledby="${id}-title">
            <header><strong class="builder-card-title" id="${id}-title"></strong><button type="button" data-card-close aria-label="Fechar descrição"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></header>
            <p class="builder-card-source"></p><p class="builder-card-description"></p>
            <button type="button" data-card-select>Selecionar</button>
        </div>
    </section>`;
}

type CardRestriction = (value: string, selected: ReadonlySet<string>) => string | undefined;

export function wireCardPickers(root: HTMLElement, restrictions: Record<string, CardRestriction> = {}): () => void {
    const cleanups = Array.from(root.querySelectorAll<HTMLElement>(".builder-card-picker"),
        picker => wirePicker(picker, restrictions[picker.querySelector<HTMLInputElement>(".builder-card-choice input")?.name ?? ""]));
    return () => cleanups.forEach(cleanup => cleanup());
}

function wirePicker(picker: HTMLElement, restriction?: CardRestriction): () => void {
    const search = picker.querySelector<HTMLInputElement>("[data-card-search]");
    const hideRestricted = picker.querySelector<HTMLInputElement>("[data-card-hide-restricted]");
    const order = picker.querySelector<HTMLSelectElement>("[data-card-sort]");
    const type = picker.querySelector<HTMLSelectElement>("[data-card-power-type]");
    const grids = [...picker.querySelectorAll<HTMLElement>(".builder-card-grid")];
    const list = picker.querySelector<HTMLElement>(".builder-benefit-lists") ?? grids[0];
    const dialogContent = picker.closest(".window-content");
    const sections = [...picker.querySelectorAll<HTMLDetailsElement>("[data-benefit-section]")];
    const locked = picker.hasAttribute("data-card-locked");
    const empty = picker.querySelector<HTMLElement>("[data-card-empty]")!;
    const counter = picker.querySelector<HTMLOutputElement>("[data-card-limit]");
    const limit = Number(counter?.dataset.cardLimit);
    const preview = picker.querySelector<HTMLElement>(".builder-card-preview")!;
    const closeButton = preview.querySelector<HTMLButtonElement>("[data-card-close]")!;
    const selectButton = preview.querySelector<HTMLButtonElement>("[data-card-select]")!;
    const fullText = Array.from(preview.querySelectorAll<HTMLElement>(".builder-card-title, .builder-card-source, .builder-card-description"));
    const cards = Array.from(list.querySelectorAll<HTMLElement>(".builder-card"), element => ({
        element,
        searchName: searchKey(element.dataset.cardName ?? ""),
        fields: Array.from(element.querySelectorAll<HTMLElement>("[data-card-text]")),
        more: element.querySelector<HTMLButtonElement>(".builder-card-more")!,
        input: element.querySelector<HTMLInputElement>("input")!,
        description: element.querySelector(".builder-card-description")?.textContent ?? "",
    }));
    type Card = typeof cards[number];
    let displayOrder = cards;
    let active: Card | undefined;
    let hoverBounds: DOMRect | undefined;
    let timer = 0;
    let complete = false;
    const listener = new AbortController();
    const options = { signal: listener.signal };

    function syncSelection(): void {
        if (!counter) return;
        if (restriction) {
            const checked = cards.filter(card => card.input.checked);
            const selected = new Set(checked.map(card => card.input.value));
            let previousCount: number;
            do {
                previousCount = selected.size;
                for (const { input } of checked) {
                    if (selected.has(input.value) && restriction(input.value, selected)) selected.delete(input.value);
                }
            } while (selected.size < previousCount);
            for (const card of cards) {
                const reason = restriction(card.input.value, selected);
                card.input.checked = selected.has(card.input.value);
                card.element.toggleAttribute("data-card-restricted", Boolean(reason));
                const detail = [reason, card.description].filter(Boolean).join("\n\n");
                if (card.fields[2].textContent !== detail) card.fields[2].textContent = detail;
            }
        }
        const checked = cards.filter(card => card.input.checked);
        const count = checked.length;
        const message = `${count}/${limit}`;
        if (counter.value !== message) counter.value = message;
        for (const section of sections) {
            const picked = checked.filter(card => section.contains(card.element)).map(card => card.fields[0].textContent?.replace(/^Treino em /, ""));
            section.querySelector("[data-benefit-names]")!.textContent = picked.join(", ");
            if (count === limit && !complete && section.open) {
                if (section.contains(document.activeElement)) section.querySelector("summary")?.focus({ preventScroll: true });
                dismiss();
                section.open = false;
            }
        }
        complete = count === limit;
        for (const { input, element } of cards) {
            const group = element.dataset.cardGroup;
            const groupLimit = element.dataset.cardGroupLimit;
            const groupFull = groupLimit && checked.filter(card => card.element.dataset.cardGroup === group).length >= Number(groupLimit);
            input.disabled = locked || element.hasAttribute("data-card-unavailable") || element.hasAttribute("data-card-restricted")
                || (!input.checked && (count >= limit || Boolean(groupFull)));
        }
    }

    function dismiss(restoreFocus = false): void {
        window.clearTimeout(timer);
        timer = 0;
        if (!active) return;
        const card = active;
        active = undefined;
        hoverBounds = undefined;
        if (preview.matches(":popover-open")) preview.hidePopover();
        card.more.setAttribute("aria-expanded", "false");
        if (restoreFocus) card.more.focus({ preventScroll: true });
    }

    function overPreview(event: MouseEvent): boolean {
        return Boolean(hoverBounds && event.clientX >= hoverBounds.left && event.clientX < hoverBounds.right
            && event.clientY >= hoverBounds.top && event.clientY < hoverBounds.bottom);
    }

    function reveal(card: Card, requested: boolean): void {
        if (card.element.hidden || card.more.hidden || (!requested && !card.element.matches(":hover"))) return;
        const viewport = document.documentElement;
        const grid = card.element.parentElement!;
        const gridBounds = grid.getBoundingClientRect();
        const dialogBounds = dialogContent?.getBoundingClientRect() ?? gridBounds;
        const leftLimit = Math.max(8, dialogBounds.left, gridBounds.left + grid.clientLeft);
        const rightLimit = Math.min(viewport.clientWidth - 8, dialogBounds.right, gridBounds.left + grid.clientLeft + grid.clientWidth);
        const topLimit = Math.max(8, dialogBounds.top, gridBounds.top);
        const bottomLimit = Math.min(viewport.clientHeight - 8, dialogBounds.bottom, gridBounds.bottom);
        if (rightLimit <= leftLimit || bottomLimit <= topLimit) return;
        dismiss();
        active = card;
        preview.toggleAttribute("data-card-hover", !requested);
        if (requested) preview.removeAttribute("aria-hidden");
        else preview.setAttribute("aria-hidden", "true");
        closeButton.hidden = selectButton.hidden = !requested;
        fullText.forEach((field, index) => { field.textContent = card.fields[index].textContent; });
        selectButton.disabled = card.input.disabled;
        selectButton.textContent = counter && card.input.checked ? "Desmarcar" : "Selecionar";
        const { left, top, width } = card.element.getBoundingClientRect();
        const size = Math.min(rightLimit - leftLimit, 448, Math.max(width + 32, 288));
        preview.style.width = `${size}px`;
        preview.style.left = `${Math.max(leftLimit, Math.min(left, rightLimit - size))}px`;
        preview.style.top = `${topLimit}px`;
        preview.style.maxHeight = `${bottomLimit - topLimit}px`;
        preview.showPopover();
        preview.style.top = `${Math.max(topLimit, Math.min(top, bottomLimit - preview.getBoundingClientRect().height))}px`;
        preview.scrollTop = 0;
        if (requested) {
            card.more.setAttribute("aria-expanded", "true");
            closeButton.focus({ preventScroll: true });
        } else hoverBounds = preview.getBoundingClientRect();
    }

    function measure(): void {
        for (const { element, fields, more } of cards) {
            if (!element.hidden) more.hidden = !fields.some(field => field.scrollHeight > field.clientHeight || field.scrollWidth > field.clientWidth);
        }
    }

    function rankCards(): void {
        const pinned = (card: Card) => Boolean(card.element.dataset.powerType && card.input.checked);
        const sorted = [...displayOrder.filter(pinned), ...displayOrder.filter(card => !pinned(card))];
        const focused = document.activeElement;
        for (const grid of grids) {
            let next = grid.firstElementChild;
            for (const { element } of sorted) {
                if (element.parentElement !== grid) continue;
                if (element === next) next = next.nextElementSibling;
                else {
                    const move = (grid as HTMLElement & { moveBefore?(node: Element, before: Element | null): void }).moveBefore;
                    if (move) move.call(grid, element, next);
                    else grid.insertBefore(element, next);
                }
            }
        }
        if (focused instanceof HTMLElement && focused !== document.activeElement && list.contains(focused)) focused.focus({ preventScroll: true });
    }

    function filter(): void {
        dismiss();
        syncSelection();
        rankCards();
        const term = searchKey(search?.value ?? "");
        let found = false;
        for (const { element, searchName } of cards) {
            element.hidden = element.hasAttribute("data-card-unavailable") || !searchName.includes(term)
                || Boolean(type?.value && (!sections.length || element.dataset.cardGroup !== "skill") && element.dataset.powerType !== type.value)
                || Boolean(hideRestricted?.checked && element.dataset.cardGroup !== "skill" && element.hasAttribute("data-card-restricted"));
            if (!element.hidden) found = true;
        }
        empty.hidden = found;
        for (const grid of grids) grid.scrollTop = 0;
        measure();
    }

    search?.addEventListener("input", filter, options);
    type?.addEventListener("change", filter, options);
    order?.addEventListener("change", () => {
        const key = order.value;
        displayOrder = key === "name" ? cards : [...cards].sort((a, b) => Number(b.element.dataset[key]) - Number(a.element.dataset[key])
            || a.element.dataset.cardName!.localeCompare(b.element.dataset.cardName!, "pt-BR"));
        filter();
    }, options);
    hideRestricted?.addEventListener("change", filter, options);
    list.addEventListener("change", event => {
        if (hideRestricted?.checked && restriction) filter();
        else { syncSelection(); rankCards(); measure(); }
        if (event.target instanceof HTMLInputElement && event.target.checked && event.target.closest("[data-power-type]")) {
            const grid = event.target.closest(".builder-card-grid");
            if (grid) grid.scrollTop = 0;
        }
    }, options);
    list.addEventListener("keydown", event => {
        const input = event.target;
        const direction = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
        if (!direction || !(input instanceof HTMLInputElement) || input.type !== "radio" || !type) return;
        const visible = displayOrder.filter(card => !card.element.hidden && !card.input.disabled);
        const index = visible.findIndex(card => card.input === input);
        if (index < 0) return;
        event.preventDefault();
        const next = visible[(index + direction + visible.length) % visible.length].input;
        next.click();
        next.focus({ preventScroll: true });
    }, options);

    for (const card of cards) {
        const queuePreview = (event: PointerEvent) => {
            if (event.pointerType !== "mouse" || timer || active || card.more.hidden) return;
            timer = window.setTimeout(() => {
                timer = 0;
                reveal(card, false);
            }, 2000);
        };
        card.element.addEventListener("pointerenter", queuePreview, options);
        card.element.addEventListener("pointermove", queuePreview, options);
        card.element.addEventListener("pointerleave", () => {
            if (!active) dismiss();
        }, options);
        card.more.addEventListener("click", () => reveal(card, true), options);
    }
    window.addEventListener("pointermove", event => {
        if (hoverBounds && event.target instanceof Node && !active?.element.contains(event.target) && !overPreview(event)) dismiss();
    }, options);
    picker.addEventListener("pointerleave", () => { if (hoverBounds) dismiss(); }, options);
    picker.addEventListener("wheel", event => {
        if (!overPreview(event) || event.ctrlKey || !event.deltaY) return;
        const previous = preview.scrollTop;
        const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
            : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? preview.clientHeight : 1;
        preview.scrollTop += event.deltaY * scale;
        if (preview.scrollTop !== previous) event.preventDefault();
    }, { ...options, passive: false });
    preview.addEventListener("focusout", event => {
        if (!hoverBounds && event.relatedTarget instanceof Node && !preview.contains(event.relatedTarget)) dismiss();
    }, options);
    closeButton.addEventListener("click", () => dismiss(true), options);
    selectButton.addEventListener("click", () => {
        if (!active) return;
        const { input } = active;
        dismiss();
        input.click();
        input.focus({ preventScroll: true });
    }, options);
    window.addEventListener("keydown", event => {
        if (event.key !== "Escape" || !active) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        dismiss(!hoverBounds);
    }, { ...options, capture: true });
    window.addEventListener("pointerdown", event => {
        if (active && event.target instanceof Node && !preview.contains(event.target) && !active.more.contains(event.target)) dismiss();
    }, options);
    window.addEventListener("scroll", event => {
        if (event.target !== preview) dismiss();
    }, { ...options, capture: true });
    dialogContent?.addEventListener("toggle", event => {
        if (event.target instanceof HTMLDetailsElement) dismiss();
    }, { ...options, capture: true });
    window.addEventListener("resize", () => dismiss(), options);
    const resize = new ResizeObserver(measure);
    for (const grid of grids) resize.observe(grid);
    filter();
    return () => {
        dismiss();
        listener.abort();
        resize.disconnect();
    };
}
