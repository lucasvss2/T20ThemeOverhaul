import { MODULE_ID } from "@/constants";
import { updateSpellCostPreview } from "@/_shared/spell-upgrade-discounts";
import { normalizeCondName as norm } from "@/spell-resistance/index";
import { warn } from "@/utils/logging";
import { MAGIMARCIAL_SCHOOLS_FLAG, SCHOOLS, validSchools } from "@/character-builder/spell-schools";
import { changeCharge, classLevel, classSpell, currentCharges, hasPower, isAttack, maxCharges, runForActor, type Actor, type Item } from "./index";
import { esgrimaAvailable, legacyEffect } from "./powers";
import TRACKER_STYLES from "./tracker.css?inline";

export const SCHOOLS_FLAG = MAGIMARCIAL_SCHOOLS_FLAG;
const boundRows = new WeakSet<HTMLElement>();
const sheetRows = new WeakMap<object, HTMLElement[]>();
const panelActors = new WeakMap<HTMLElement, Actor>();

export function injectTrackerStyles(): void {
    const id = "t20-magimarcialista-styles";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = TRACKER_STYLES;
    document.head.append(style);
}

export function selectedSchools(actor: Actor): string[] {
    return validSchools(actor.getFlag(MODULE_ID, SCHOOLS_FLAG));
}

export function isMagicPower(item: Item): boolean {
    return item.type === "poder" && (norm(item.name ?? "") === "magias (magimarcialista)"
        || (norm(item.name ?? "") === "magias" && norm(item.system.subtipo ?? "") === "magimarcialista"));
}

type PowerPanel = "schools" | "charges";

function powerPanel(item: Item): PowerPanel | undefined {
    if (isMagicPower(item)) return "schools";
    if (item.type === "poder" && norm(item.name ?? "") === "cadencia magimarcial") return "charges";
    return undefined;
}

function updatePowerPanel(actor: Actor, section: HTMLElement): void {
    const schoolList = section.querySelector<HTMLElement>("[data-school-list]");
    if (schoolList) {
        const schools = selectedSchools(actor).map(value => SCHOOLS[value as keyof typeof SCHOOLS]);
        const chosen = schools.length === 3;
        schoolList.textContent = chosen ? `Escolas: ${schools.join(", ")}` : "Escolha três escolas de magia.";
        section.querySelector<HTMLElement>("[data-school-picker]")?.toggleAttribute("hidden", chosen);
        return;
    }
    const charges = currentCharges(actor);
    const max = maxCharges(actor);
    for (const kind of ["martial", "arcane"] as const) {
        const balance = section.querySelector(`[data-balance="${kind}"]`);
        if (balance) balance.textContent = `${charges[kind]} / ${max}`;
        for (const button of section.querySelectorAll<HTMLButtonElement>(`[data-charge="${kind}"]`)) {
            button.disabled = button.dataset.delta === "-1" ? charges[kind] === 0 : charges[kind] === max;
        }
    }
}

function chargeControls(actor: Actor): string {
    const row = (kind: "martial" | "arcane", label: string) => `<div class="t20-magimarcial-charge">
        <span>Carga ${label} <output data-balance="${kind}"></output></span>
        ${actor.isOwner ? `<button type="button" data-charge="${kind}" data-delta="-1" aria-label="Remover carga ${label}">−</button>
        <button type="button" data-charge="${kind}" data-delta="1" aria-label="Adicionar carga ${label}">+</button>` : ""}
    </div>`;
    return `${row("martial", "marcial")}${row("arcane", "arcana")}
        ${actor.isOwner ? '<button type="button" data-scene-reset>Encerrar cena</button>' : ""}`;
}

function schoolControls(actor: Actor): string {
    const options = Object.entries(SCHOOLS).map(([key, label]) => `<label><input type="checkbox" value="${key}"> ${label}</label>`);
    return `<span data-school-list aria-live="polite"></span>${actor.isOwner ? `
        <fieldset data-school-picker>
            <legend>Escolher escolas</legend>
            <div class="t20-magimarcial-schools">${options.join("")}</div>
            <div class="t20-magimarcial-school-actions">
                <span>A escolha é permanente.</span>
                <button type="button" data-save-schools disabled>Salvar escolas</button>
            </div>
        </fieldset>` : ""}`;
}

function bindSchoolPicker(actor: Actor, panel: HTMLElement): void {
    const button = panel.querySelector<HTMLButtonElement>("[data-save-schools]");
    if (!button) return;
    const inputs = [...panel.querySelectorAll<HTMLInputElement>("[data-school-picker] input")];
    const choices = () => inputs.filter(input => input.checked).map(input => input.value);
    const syncSelection = () => {
        const complete = choices().length === 3;
        for (const input of inputs) input.disabled = complete && !input.checked;
        button.disabled = !complete;
    };
    panel.addEventListener("change", event => {
        event.stopPropagation();
        syncSelection();
    });
    button.addEventListener("click", event => {
        event.stopPropagation();
        const selected = choices();
        if (selected.length !== 3) return;
        button.disabled = true;
        void runForActor(actor, async () => {
            if (!actor.isOwner || selectedSchools(actor).length === 3 || !actor.items.contents.some(isMagicPower)) return;
            await actor.update({ [`flags.${MODULE_ID}.${SCHOOLS_FLAG}`]: selected });
        }).catch(error => warn("Magimarcialista: escolha de escolas", error)).finally(syncSelection);
    });
}

function mountPowerPanel(actor: Actor, host: HTMLElement, panel: PowerPanel): void {
    if (host.querySelector(":scope > .t20-magimarcial-tracker")) return;
    const section = document.createElement("section");
    section.className = "t20-magimarcial-tracker";
    if (panel === "charges") section.classList.add("t20-magimarcial-balances");
    section.setAttribute("aria-label", panel === "schools" ? "Escolas do Magimarcialista" : "Cargas do Magimarcialista");
    section.innerHTML = panel === "schools" ? schoolControls(actor) : chargeControls(actor);
    panelActors.set(section, actor);
    updatePowerPanel(actor, section);
    if (panel === "schools") bindSchoolPicker(actor, section);
    else section.addEventListener("click", event => {
        const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-charge], button[data-scene-reset]");
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        const kind = button.dataset.charge as "martial" | "arcane" | undefined;
        void changeCharge(actor, kind, Number(button.dataset.delta ?? 0))
            .catch(error => warn("Magimarcialista: atualizar cargas", error));
    });
    host.prepend(section);
}

export function renderPowerSummaries(sheet: object, actor: Actor, root: HTMLElement): void {
    if (!classLevel(actor)) return;
    const previous = sheetRows.get(sheet) ?? [];
    const expanded = new Set(previous.filter(row => row.classList.contains("expanded")).map(row => row.dataset.itemId));
    const panels = new Map(actor.items.contents.flatMap(item => {
        const panel = powerPanel(item);
        return item.id && panel ? [[item.id, panel] as const] : [];
    }));
    const rows = [...root.querySelectorAll<HTMLElement>(".item[data-item-id]")].filter(row => panels.has(row.dataset.itemId ?? ""));
    sheetRows.set(sheet, rows);
    for (const row of rows) {
        if (boundRows.has(row)) continue;
        boundRows.add(row);
        const panel = panels.get(row.dataset.itemId!)!;
        const mount = () => {
            const summary = row.querySelector<HTMLElement>(":scope > .item-summary");
            if (summary) mountPowerPanel(actor, summary, panel);
        };
        // Tormenta20 insere e remove a descrição só quando o jogador a expande ou recolhe.
        new MutationObserver(mount).observe(row, { childList: true });
        mount();
        if (expanded.has(row.dataset.itemId) && !row.classList.contains("expanded")) {
            row.querySelector<HTMLElement>(".item-name > label")?.click();
        }
    }
}

export function renderPowerItemSheet(item: Item, root: HTMLElement): void {
    const actor = item.actor;
    const panel = powerPanel(item);
    const description = panel && root.querySelector<HTMLElement>('.tab[data-tab="description"] > .item-description');
    if (actor && classLevel(actor) && panel && description) mountPowerPanel(actor, description, panel);
}

export function refreshPowerPanels(actor: Actor): void {
    for (const section of document.querySelectorAll<HTMLElement>(".t20-magimarcial-tracker")) {
        if (panelActors.get(section)?.uuid === actor.uuid) updatePowerPanel(actor, section);
    }
}

function checkbox(form: HTMLElement, key: string, label: string, checked = false): HTMLInputElement {
    const row = document.createElement("label");
    row.className = "t20-magimarcial-use";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = key;
    input.checked = checked;
    row.append(input, document.createTextNode(label));
    form.append(row);
    return input;
}

export function addChargeControls(item: Item, root: HTMLElement, extraAttack?: boolean, source = item): void {
    const actor = item.actor!;
    const form = root.querySelector("form");
    if (!form || form.dataset.magimarcialista) return;
    form.dataset.magimarcialista = "true";
    form.querySelectorAll(".aprimoramentos-list li").forEach(row => {
        if (legacyEffect(actor, row.querySelector("h4.item-name")?.textContent ?? "")) row.remove();
    });
    const skill = item.type === "pericia" || item.type === "atributo";
    const estrelismo = item.type === "pericia" && item.id === "atua" && hasPower(actor, "estrelismo");
    const teimoso = skill && hasPower(actor, "teimoso");
    if (estrelismo || teimoso) {
        const row = document.createElement("label");
        row.className = "t20-magimarcial-use";
        row.innerHTML = '<span>CD do teste (opcional)</span><input type="number" name="t20PerformDC" min="1" step="1">';
        form.append(row);
        if (teimoso) checkbox(form, "t20Retryable", "Teimoso: este teste pode ser tentado novamente");
    }
    if (isAttack(item) && hasPower(actor, "faro")) checkbox(form, "t20Faro", "Faro: alvo com camuflagem total em alcance curto");
    const level = classLevel(actor);
    const charges = currentCharges(actor);
    const attack = isAttack(item);
    const outsideAggress = attack && level && actor.isOwner && !extraAttack && source.type === "arma"
        ? checkbox(form, "t20NotAggress", "Ataque fora da ação Agredir")
        : undefined;
    const empowered = Boolean(level && charges.arcane && (charges.martial || outsideAggress));
    if (attack && esgrimaAvailable(item, empowered, source)) {
        const esgrima = checkbox(form, "t20Esgrima", "Esgrima Mágica: usar Atuação no lugar de Luta", level > 0);
        outsideAggress?.addEventListener("change", () => {
            esgrima.disabled = !esgrimaAvailable(item, empowered && (!!charges.martial || !outsideAggress.checked), source);
        });
    }
    if (!level || !actor.isOwner) return;
    const spell = classSpell(source);
    if (spell) {
        const otherSource = checkbox(form, "t20OtherSpellSource", "Conjurar por outra fonte");
        if (level >= 2 && charges.martial && Number(item.system.ativacao?.custo) > 0) {
            const spend = checkbox(form, "t20SpendCharge", `Bravado: gastar 1 carga marcial para reduzir o custo em 1 PM (${charges.martial} disponíveis)`);
            spend.dataset.bravadoMarcial = "";
            const refresh = () => updateSpellCostPreview(item, form);
            otherSource.addEventListener("change", refresh);
            spend.addEventListener("change", refresh);
            refresh();
        }
    }
    if (attack && !spell) {
        if (!extraAttack && item.type !== "arma") checkbox(form, "t20Aggress", "Ação Agredir (Cadência Magimarcial)");
        if (level >= 2 && charges.arcane) checkbox(form, "t20SpendCharge", `Bravado: gastar 1 carga arcana para causar +1d6 de dano (${charges.arcane} disponíveis)`);
    }
}
