import type { CatalogEntry } from "./catalog";
import { cardPicker, entryCard, wireCardPickers } from "./cards";
import { entryOptions, value, values } from "./choices";
import { checkboxes, escapeHtml, select, step } from "./dialog";
import { equipmentAccount, equipmentCategory, equipmentLineUpgradeCost, equipmentLineUpgrades, equipmentSummary, itemPrice, kitResale, selectedKit, sourceBook, startingFunds, tibar, type EquipmentDraft, type EquipmentLine, type StartingSlot } from "./equipment-market";
import { upgradeConflict, upgradeCost, upgradeOptions, type EquipmentUpgrades } from "./equipment-upgrades";
import { onStartingMoneyReset, pendingStartingMoneyRoll, rollStartingMoney } from "./equipment-roll";
import { normalize } from "./rules";

export function startingEquipmentStep(slots: StartingSlot[], defaults: EquipmentLine[], draft: EquipmentDraft, back: boolean) {
    return step({ title: "Criar personagem · Equipamento inicial", back,
        content: `<p class="builder-muted">Equipamento inicial do Jogo do Ano. No Mercado, você pode manter ou vender os itens do kit pela metade do preço.</p>
            ${defaults.length ? `<p><strong>Incluído no kit</strong> · ${defaults.map(line => escapeHtml(line.label ?? line.entry.name)).join(" · ")}</p>` : ""}
            ${slots.map((slot, index) => {
                const options = entryOptions(slot.entries).map((option, i) => {
                    const entry = slot.entries[i];
                    const card = entryCard(option, entry);
                    return { ...card, description: [equipmentSummary(entry), card.description].filter(Boolean).join("\n\n") };
                });
                const selected = slot.entries.find(entry => entry.uuid === draft.picks[slot.key]) ?? slot.entries[0];
                return `<details class="builder-gear-slot"${index === 0 ? " open" : ""}><summary>${slot.label}<span data-gear-name>${escapeHtml(selected.name)}</span></summary>
                    ${cardPicker(slot.key, slot.label, options, selected.uuid)}</details>`;
            }).join("")}`,
        setup(root) {
            const clean = wireCardPickers(root);
            root.addEventListener("change", event => {
                const input = event.target as HTMLInputElement;
                const title = input.closest(".builder-gear-slot")?.querySelector("[data-gear-name]");
                if (title && input.type === "radio") title.textContent = input.getAttribute("aria-label");
            });
            return clean;
        },
        save(data) { draft.picks = Object.fromEntries(slots.map(slot => [slot.key, value(data, slot.key)])); },
    });
}

async function editUpgrades(line: EquipmentLine, current: EquipmentUpgrades, budget: number): Promise<EquipmentUpgrades | undefined> {
    const { entry, quantity } = line;
    const options = upgradeOptions(entry);
    const included = line.includedUpgrades?.modifiers ?? [];
    const optional = options.modifiers.filter(option => !included.includes(option.value));
    const read = (data: FormData) => ({ modifiers: [...included, ...values(data, "modifiers")], material: value(data, "material") });
    const cost = (upgrades: EquipmentUpgrades) => equipmentLineUpgradeCost(line, upgrades) * quantity;
    let next = current;
    const result = await step({ title: `Melhorias · ${line.label ?? entry.name}`, confirm: "Aplicar melhorias",
        content: `${options.materials.length ? select("material", "Material especial", options.materials.map(option => ({
            ...option, label: `${option.label} · ${tibar(upgradeCost(entry, { material: option.value, modifiers: [] }) - 30000)}`,
        })), current.material, { placeholder: "Material comum" }) : ""}
            ${included.length ? `<p>Melhoria do kit · ${escapeHtml(options.modifiers.filter(option => included.includes(option.value)).map(option => option.label).join(", "))}</p>` : ""}
            ${checkboxes("modifiers", included.length ? "Melhorias adicionais" : "Melhorias", optional, current.modifiers, 4 - included.length)}
            <output data-upgrade-cost></output>`,
        setup(root) {
            const output = root.querySelector<HTMLOutputElement>("[data-upgrade-cost]")!;
            const form = root.querySelector("form")!;
            const render = () => {
                const upgrades = read(new FormData(form));
                output.value = upgradeConflict(upgrades) ?? `Melhorias ${tibar(cost(upgrades))} · Disponível ${tibar(budget)}`;
            };
            root.addEventListener("change", render);
            render();
        },
        save(data) { next = read(data); },
        validate() { return upgradeConflict(next) ?? (cost(next) > budget ? "Saldo insuficiente para essas melhorias." : undefined); },
    });
    if (result === "next") return next;
}

const PAGE_SIZE = 20;

export function marketStep(stock: CatalogEntry[], slots: StartingSlot[], defaults: EquipmentLine[], draft: EquipmentDraft, level: number, multiplier: number, back: boolean) {
    if (level === 1) draft.startingRoll = pendingStartingMoneyRoll();
    const awaitingRoll = () => level === 1 && !draft.startingRoll;
    const funds = () => startingFunds(level, draft.startingRoll?.total ?? 0, multiplier);
    const kit = selectedKit(slots, defaults, draft);
    const cost = (line: EquipmentLine) => equipmentLineUpgradeCost(line, equipmentLineUpgrades(line, draft));
    const account = () => equipmentAccount(funds(), kit, draft);
    const saleStock = stock.filter(entry => entry.category !== "material");
    const categories = [...new Set(saleStock.map(equipmentCategory))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const sources = [...new Set(saleStock.map(sourceBook))].filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const indexed = saleStock.map(entry => ({ entry, search: normalize(`${entry.name} ${entry.source}`), category: equipmentCategory(entry), source: sourceBook(entry), price: itemPrice(entry) }));
    return step({ title: "Criar personagem · Mercado", back, width: 880,
        content: `<section class="builder-market" aria-label="Mercado">
            <div class="builder-market-wallet">
                <div><small>Dinheiro inicial</small><output data-market-funds></output><small data-market-roll-detail hidden></small><button type="button" data-market-roll>Rolar 4d6</button></div>
                <div><small>Vendas do kit</small><strong data-market-refund></strong></div>
                <div><small>Compras e melhorias</small><strong data-market-spent></strong></div>
                <div><small>Saldo</small><output data-market-balance></output></div>
            </div>
            <details class="builder-market-bag"><summary data-market-bag>Mochila</summary><ul data-market-inventory></ul></details>
            <label class="builder-search">Buscar no mercado<span><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input data-market-search type="search" autocomplete="off" placeholder="Nome ou livro"></span></label>
            <div class="builder-market-categories" role="group" aria-label="Categoria">${["Todos", ...categories].map(category => `<button type="button" data-market-category="${escapeHtml(category)}" aria-pressed="${category === "Todos"}">${escapeHtml(category)}</button>`).join("")}</div>
            <div class="builder-market-filters">${select("marketBook", "Livro", sources.map(source => ({ value: source, label: source })), "", { placeholder: "Todos os livros" })}
                <label>Ordenar<select data-market-sort><option value="name">Nome</option><option value="low">Menor preço</option><option value="high">Maior preço</option></select></label></div>
            <div class="builder-market-catalog" tabindex="0" aria-label="Lista de itens"><table><thead><tr><th scope="col">Item</th><th scope="col">Preço</th><th scope="col">Comprar</th></tr></thead><tbody data-market-items></tbody></table></div>
            <nav class="builder-market-pages" aria-label="Páginas do catálogo"><button type="button" data-market-page="-1">Anterior</button><output data-market-results></output><button type="button" data-market-page="1">Seguinte</button></nav>
        </section>`,
        setup(root) {
            const market = root.querySelector<HTMLElement>(".builder-market")!;
            const search = market.querySelector<HTMLInputElement>("[data-market-search]")!;
            const book = market.querySelector<HTMLSelectElement>("[name=marketBook]")!;
            const order = market.querySelector<HTMLSelectElement>("[data-market-sort]")!;
            const rows = market.querySelector<HTMLTableSectionElement>("[data-market-items]")!;
            const inventory = market.querySelector<HTMLUListElement>("[data-market-inventory]")!;
            const catalog = market.querySelector<HTMLElement>(".builder-market-catalog")!;
            const buttons = Array.from(market.querySelectorAll<HTMLButtonElement>("[data-market-page]"));
            let category = "Todos";
            let page = 0;
            let displayed: typeof indexed = [];
            let editing = false;

            const field = (name: string) => market.querySelector<HTMLElement>(`[data-market-${name}]`)!;
            function updateWallet(): void {
                const { kept, sold, purchases, refund, costs, balance } = account();
                field("funds").textContent = awaitingRoll() ? "4d6 pendentes" : tibar(funds());
                field("roll").hidden = !awaitingRoll();
                const roll = level === 1 ? draft.startingRoll : undefined;
                const rollDetail = field("roll-detail");
                rollDetail.hidden = !roll;
                if (roll) rollDetail.textContent = `4d6 = ${roll.total}${multiplier !== 1 ? ` · ×${multiplier.toLocaleString("pt-BR")}` : ""}`;
                field("refund").textContent = tibar(refund);
                field("spent").textContent = tibar(costs);
                field("balance").textContent = awaitingRoll() ? "—" : tibar(balance);
                field("balance").classList.toggle("builder-points-over-budget", balance < 0);
                field("bag").textContent = `Mochila · ${[...kept, ...purchases].reduce((total, item) => total + item.quantity, 0)} itens`;
                inventory.innerHTML = [...kept, ...purchases, ...sold].map(line => {
                    const { key, entry, initial, quantity } = line;
                    const name = line.label ?? entry.name;
                    const removed = draft.excluded.has(key);
                    const price = (itemPrice(entry) ?? 0) * quantity;
                    const refund = kitResale(line);
                    const button = removed ? `Repor · ${tibar(refund)}` : initial ? `Vender · ${tibar(refund)}` : "Remover";
                    const available = upgradeOptions(entry);
                    const canUpgrade = !removed && (available.modifiers.length || available.materials.length);
                    const kind = removed ? "Vendido" : initial ? "Kit inicial" : tibar(price);
                    return `<li><div><strong>${quantity > 1 ? `${quantity} × ` : ""}${escapeHtml(name)}</strong><small>${kind}${cost(line) && !removed ? ` · Melhorias ${tibar(cost(line) * quantity)}` : ""}</small></div><div class="builder-market-line-actions">
                        ${canUpgrade ? `<button type="button" data-market-upgrade="${escapeHtml(key)}" aria-label="Melhorias de ${escapeHtml(name)}">Melhorias</button>` : ""}
                        <button type="button" data-market-remove="${escapeHtml(key)}" aria-label="${removed ? "Repor" : initial ? "Vender" : "Remover"} ${escapeHtml(name)}">${button}</button></div></li>`;
                }).join("") || "<li>Sua mochila está vazia.</li>";
                for (const button of rows.querySelectorAll<HTMLButtonElement>("[data-market-buy]")) {
                    const price = displayed[Number(button.dataset.marketBuy)].price;
                    button.disabled = awaitingRoll() || price == null || price > balance;
                }
            }

            function renderCatalog(): void {
                const term = normalize(search.value.trim());
                const matches = indexed.filter(row => row.search.includes(term) && (category === "Todos" || row.category === category) && (!book.value || row.source === book.value));
                if (order.value !== "name") {
                    const direction = order.value === "low" ? 1 : -1;
                    matches.sort((a, b) => Number(a.price == null) - Number(b.price == null) + (a.price != null && b.price != null ? direction * (a.price - b.price) : 0));
                }
                const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
                page = Math.min(Math.max(0, page), pages - 1);
                displayed = matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
                rows.innerHTML = displayed.map(({ entry, category, source, price }, i) => `<tr><td><strong>${escapeHtml(entry.name)}</strong><small>${escapeHtml([category, source, equipmentSummary(entry)].filter(Boolean).join(" · "))}</small></td>
                    <td>${price == null ? "—" : tibar(price)}</td><td><button type="button" data-market-buy="${i}" aria-label="Comprar ${escapeHtml(entry.name)}">Adicionar</button></td></tr>`).join("") || '<tr><td colspan="3">Nenhum item encontrado.</td></tr>';
                field("results").textContent = `${matches.length} itens · ${page + 1} de ${pages}`;
                buttons[0].disabled = page === 0;
                buttons[1].disabled = page + 1 === pages;
                catalog.scrollTop = 0;
                updateWallet();
            }

            const filter = () => { page = 0; renderCatalog(); };
            search.addEventListener("input", filter);
            search.addEventListener("keydown", event => { if (event.key === "Enter") event.preventDefault(); });
            book.addEventListener("change", filter);
            order.addEventListener("change", filter);
            market.addEventListener("click", async event => {
                const button = (event.target as HTMLElement).closest("button");
                if (!button || editing) return;
                const { marketCategory, marketPage, marketBuy, marketRemove, marketUpgrade, marketRoll } = button.dataset;
                if (marketRoll != null && awaitingRoll()) {
                    editing = true;
                    button.disabled = true;
                    try {
                        await rollStartingMoney();
                        draft.startingRoll = pendingStartingMoneyRoll();
                        updateWallet();
                        search.focus({ preventScroll: true });
                    } catch (error) {
                        ui.notifications.error(error instanceof Error ? error.message : "Não foi possível rolar o dinheiro inicial.");
                    } finally {
                        editing = false;
                        button.disabled = false;
                    }
                } else if (marketCategory) {
                    category = marketCategory;
                    for (const choice of market.querySelectorAll<HTMLButtonElement>("[data-market-category]")) choice.setAttribute("aria-pressed", String(choice === button));
                    filter();
                } else if (marketPage) {
                    page += Number(marketPage);
                    renderCatalog();
                } else if (marketBuy != null) {
                    const { entry, price } = displayed[Number(marketBuy)];
                    if (awaitingRoll() || price == null || price > account().balance) return;
                    const key = entry.type === "arma" || entry.type === "equipamento" ? `buy:${randomID()}` : `buy:${entry.uuid}`;
                    const line = draft.purchases.get(key);
                    draft.purchases.set(key, { key, entry, initial: false, quantity: (line?.quantity ?? 0) + 1 });
                    updateWallet();
                } else if (marketRemove) {
                    const line = draft.purchases.get(marketRemove);
                    if (line) {
                        if (line.quantity > 1) line.quantity--;
                        else { draft.purchases.delete(marketRemove); draft.upgrades.delete(marketRemove); }
                    } else if (draft.excluded.delete(marketRemove)) {
                        if (account().balance < 0) {
                            draft.excluded.add(marketRemove);
                            ui.notifications.warn("Saldo insuficiente para repor esse item do kit.");
                        }
                    } else draft.excluded.add(marketRemove);
                    updateWallet();
                    field("bag").focus();
                } else if (marketUpgrade) {
                    const line = draft.purchases.get(marketUpgrade) ?? kit.find(line => line.key === marketUpgrade);
                    if (!line) return;
                    editing = true;
                    try {
                        const next = await editUpgrades(line, equipmentLineUpgrades(line, draft), account().balance + cost(line) * line.quantity);
                        if (next) { draft.upgrades.set(line.key, next); updateWallet(); }
                    } finally {
                        editing = false;
                        field("bag").focus();
                    }
                }
            });
            renderCatalog();
            if (level === 1) return onStartingMoneyReset(() => {
                draft.startingRoll = pendingStartingMoneyRoll();
                updateWallet();
            });
        },
        validate() {
            if (level === 1) draft.startingRoll = pendingStartingMoneyRoll();
            if (awaitingRoll()) return "Role 4d6 para definir o dinheiro inicial.";
            if (account().balance < 0) return "Ajuste a mochila até que o saldo volte a zero ou mais.";
        },
    });
}
