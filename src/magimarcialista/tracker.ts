import { MODULE_ID } from "@/constants";
import { escHtml } from "@/_shared/html";
import { normalizeCondName as norm } from "@/spell-resistance/index";
import { warn } from "@/utils/logging";
import { changeCharge, classLevel, classSpell, currentCharges, hasPower, isAttack, maxCharges, runForActor, type Actor, type Item } from "./index";
import { esgrimaAvailable, legacyEffect } from "./powers";
import TRACKER_STYLES from "./tracker.css?inline";

export const SCHOOLS_FLAG = "magimarcialistaEscolas";
const SCHOOLS = { abj: "Abjuração", adv: "Adivinhação", con: "Convocação", enc: "Encantamento", evo: "Evocação", ilu: "Ilusão", nec: "Necromancia", tra: "Transmutação" };
const schoolDialogs = new WeakSet<Actor>();

export function injectTrackerStyles(): void {
    const id = "t20-magimarcialista-styles";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = TRACKER_STYLES;
    document.head.append(style);
}

export function selectedSchools(actor: Actor): string[] {
    const value = actor.getFlag(MODULE_ID, SCHOOLS_FLAG);
    return Array.isArray(value) ? [...new Set(value.filter(school => Object.hasOwn(SCHOOLS, school)))] : [];
}

export function isMagicPower(item: Item): boolean {
    return item.type === "poder" && (norm(item.name ?? "") === "magias (magimarcialista)"
        || (norm(item.name ?? "") === "magias" && norm(item.system.subtipo ?? "") === "magimarcialista"));
}

export function configureSchools(actor: Actor): void {
    if (!actor.isOwner || selectedSchools(actor).length === 3 || schoolDialogs.has(actor)) return;
    schoolDialogs.add(actor);
    const schools = Object.entries(SCHOOLS).map(([key, label]) => `<label><input type="checkbox" name="school" value="${key}"> ${label}</label>`);
    new Dialog({
        title: "Escolas do Magimarcialista",
        content: `<p>Escolha três escolas. A escolha é permanente.</p><form class="t20-magimarcial-schools">${schools.join("")}</form>`,
        buttons: { save: { label: "Salvar escolas", callback: (html: unknown) => {
            const root = html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
            const choices = Array.from(root?.querySelectorAll<HTMLInputElement>('[name="school"]:checked') ?? [], input => input.value);
            if (choices.length !== 3) {
                ui.notifications.warn("Escolha exatamente três escolas de magia.");
                schoolDialogs.delete(actor);
                queueMicrotask(() => configureSchools(actor));
                return;
            }
            void runForActor(actor, async () => {
                if (selectedSchools(actor).length === 3 || !actor.items.contents.some(isMagicPower)) return;
                await actor.update({ [`flags.${MODULE_ID}.${SCHOOLS_FLAG}`]: choices });
            }).catch(error => warn("Magimarcialista: escolha de escolas", error));
        } } },
        close: () => { schoolDialogs.delete(actor); },
    }, { classes: ["t20-dialog", "t20-magimarcial-choice-dialog"], width: 470 }).render(true);
}

export function renderChargeTracker(actor: Actor, root: HTMLElement): void {
    if (!classLevel(actor) || root.querySelector(".t20-magimarcial-tracker")) return;
    const header = root.querySelector(".sheet-header, header.actor-header");
    if (!header) return;
    const section = document.createElement("section");
    section.className = "t20-magimarcial-tracker";
    section.setAttribute("aria-label", "Cargas do Magimarcialista");
    const charges = currentCharges(actor);
    const max = maxCharges(actor);
    const row = (kind: "martial" | "arcane", label: string) => `<div class="t20-magimarcial-charge">
        <span>Carga ${label} <output>${charges[kind]} / ${max}</output></span>
        ${actor.isOwner ? `<button type="button" data-charge="${kind}" data-delta="-1" aria-label="Remover carga ${label}" ${charges[kind] === 0 ? "disabled" : ""}>−</button>
        <button type="button" data-charge="${kind}" data-delta="1" aria-label="Adicionar carga ${label}" ${charges[kind] === max ? "disabled" : ""}>+</button>` : ""}
    </div>`;
    const schools = selectedSchools(actor).map(value => SCHOOLS[value as keyof typeof SCHOOLS]).filter(Boolean);
    const schoolDisplay = schools.length ? `<span>Escolas: ${escHtml(schools.join(", "))}</span>`
        : actor.isOwner && actor.items.contents.some(isMagicPower) ? '<button type="button" data-schools>Escolher escolas</button>' : "";
    section.innerHTML = `<div class="t20-magimarcial-balances">${row("martial", "marcial")}${row("arcane", "arcana")}
        ${actor.isOwner ? '<button type="button" data-scene-reset>Encerrar cena</button>' : ""}${schoolDisplay}</div>`;
    section.querySelectorAll<HTMLButtonElement>("[data-charge]").forEach(button => button.addEventListener("click", () => {
        void changeCharge(actor, button.dataset.charge as "martial" | "arcane", Number(button.dataset.delta))
            .catch(error => warn("Magimarcialista: ajustar carga", error));
    }));
    section.querySelector("[data-scene-reset]")?.addEventListener("click", () => {
        void changeCharge(actor).catch(error => warn("Magimarcialista: encerrar cena", error));
    });
    section.querySelector("[data-schools]")?.addEventListener("click", () => configureSchools(actor));
    header.after(section);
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

export function addChargeControls(item: Item, root: HTMLElement, extraAttack?: boolean): void {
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
    if (isAttack(item) && esgrimaAvailable(item, Boolean(level && charges.arcane && (charges.martial || item.type === "arma" && !extraAttack)))) {
        checkbox(form, "t20Esgrima", "Esgrima Mágica: usar Atuação no lugar de Luta");
    }
    if (!level || !actor.isOwner) return;
    const spell = classSpell(item);
    if (spell) {
        const active = checkbox(form, "t20ClassSpell", "Conjurar como Magimarcialista", true);
        if (level >= 2 && charges.martial && Number(item.system.ativacao?.custo) > 0) {
            const spend = checkbox(form, "t20SpendCharge", `Bravado: gastar 1 carga marcial para reduzir o custo em 1 PM (${charges.martial} disponíveis)`);
            active.addEventListener("change", () => { spend.disabled = !active.checked; if (spend.disabled) spend.checked = false; });
        }
    }
    if (isAttack(item) && !spell) {
        if (!extraAttack) checkbox(form, "t20Aggress", "Ação Agredir (Cadência Magimarcial)", item.type === "arma");
        if (level >= 2 && charges.arcane) checkbox(form, "t20SpendCharge", `Bravado: gastar 1 carga arcana para causar +1d6 de dano (${charges.arcane} disponíveis)`);
    }
}
