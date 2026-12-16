import { MODULE_ID } from "@/constants";
import { GIFT_CONFIG, type GiftPlan } from "@/cruzado/gift-format";
import { GUARD_KEY, isMeleeGuardWeapon } from "@/guarda/format";
import type { CatalogEntry, CharacterCatalog, ItemSource } from "./catalog";
import { cardPicker, entryCard, wireCardPickers } from "./cards";
import { entryOptions, value } from "./choices";
import { escapeHtml, select, step } from "./dialog";
import { isStartingEquipment, itemPrice, tibar, type EquipmentDraft, type EquipmentLine } from "./equipment-market";
import { upgradeConflict, upgradeCost, upgradeOptions } from "./equipment-upgrades";
import { normalize } from "./rules";

const classKits: Record<string, { title: string; limit: number }> = {
    alquimista: { title: "Laboratório Pessoal", limit: 30_000 },
    inventor: { title: "Protótipo", limit: 50_000 },
    inovador: { title: "Do Bom e do Melhor", limit: 50_000 },
    nobre: { title: "Espólio", limit: 200_000 },
    samurai: { title: "Arma Ancestral", limit: 50_000 },
    cruzado: { title: "Presente dos Deuses", limit: 50_000 },
};

const singleUpgrade = (modifier: string) => ({ modifiers: [modifier], material: "" });

function upgradeChoices(entry: CatalogEntry, owner: string) {
    const { limit } = classKits[owner];
    return upgradeOptions(entry).modifiers.filter(option => !upgradeConflict(singleUpgrade(option.value))
        && (option.value !== GUARD_KEY || isMeleeGuardWeapon(entry))
        && (itemPrice(entry) ?? Infinity) + upgradeCost(entry, singleUpgrade(option.value)) <= limit);
}

function gearCandidates(stock: CatalogEntry[], owner: string) {
    return stock.filter(entry => isStartingEquipment(entry)
        && (owner !== "samurai" || normalize(entry.name) === "katana")
        && (owner !== "cruzado" || entry.type === "arma")
        && (owner !== "inovador" || entry.type === "arma" || ["leve", "pesada", "escudo"].includes(entry.category))
        && (owner === "nobre" ? (itemPrice(entry) ?? Infinity) <= classKits.nobre.limit : upgradeChoices(entry, owner).length > 0));
}

const alchemyCandidates = (stock: CatalogEntry[], limit: number) => stock.filter(entry => isStartingEquipment(entry)
    && entry.type === "consumivel" && entry.category === "alchemy" && (itemPrice(entry) ?? Infinity) <= limit);

export function alchemySelection(entries: CatalogEntry[], quantities: Record<string, number>) {
    return entries.reduce(({ total, count }, entry) => {
        const quantity = quantities[entry.uuid] ?? 0;
        return { total: total + (itemPrice(entry) ?? 0) * quantity, count: count + (Number(entry.system.qtd) || 1) * quantity };
    }, { total: 0, count: 0 });
}

export function classEquipmentStep(stock: CatalogEntry[], className: string, draft: EquipmentDraft, back: boolean) {
    const owner = normalize(className);
    const rule = classKits[owner];
    if (!rule) return Promise.resolve("skip" as const);
    const state = draft.classKit?.owner === owner ? draft.classKit : { owner };
    const allowAlchemy = owner === "alquimista" || owner === "inventor";
    const gear = owner === "alquimista" ? [] : gearCandidates(stock, owner);
    const alchemy = allowAlchemy ? alchemyCandidates(stock, rule.limit) : [];
    const gearById = new Map(gear.map(entry => [entry.uuid, entry]));
    const requiresUpgrade = owner !== "nobre";
    const options = entryOptions(gear).map((option, index) => {
        const entry = gear[index];
        const card = entryCard(option, entry);
        return { ...card, description: [tibar((itemPrice(entry) ?? 0) + (requiresUpgrade ? 30_000 : 0)), card.description].filter(Boolean).join("\n\n") };
    });
    const alchemyMode = owner === "alquimista" || state.alchemy != null;
    const read = (data: FormData): NonNullable<EquipmentDraft["classKit"]> => ({
        owner,
        ...(owner === "alquimista" || value(data, "classKitType") === "alquimia" ? {
            alchemy: Object.fromEntries(alchemy.map(entry => [entry.uuid, Number(value(data, `kit:${entry.uuid}`))])),
        } : { item: value(data, "classKitItem"), modifier: value(data, "classKitModifier") }),
    });
    return step({
        title: `Criar personagem · ${rule.title}`, back,
        content: `<p>Equipamento da classe · até ${tibar(rule.limit)}</p>
            ${owner === "inventor" ? select("classKitType", "Tipo de protótipo", [
                { value: "superior", label: "Item superior" }, { value: "alquimia", label: "10 itens alquímicos" },
            ], alchemyMode ? "alquimia" : "superior", { required: true }) : ""}
            ${owner === "cruzado" ? '<p class="builder-muted">Dê preferência à arma da sua divindade.</p>' : ""}
            ${owner === "alquimista" ? '<p>Inclui instrumentos de alquimista aprimorados.</p>' : ""}
            ${owner !== "alquimista" ? `<div data-class-kit-gear${alchemyMode ? " hidden" : ""}>
                ${cardPicker("classKitItem", requiresUpgrade ? "Item superior" : "Item do Espólio", options, state.item ?? (gear.length === 1 ? gear[0].uuid : ""))}
                <label>Melhoria incluída<select name="classKitModifier" disabled><option value="">Selecione</option></select></label>
            </div>` : ""}
            ${allowAlchemy ? `<div data-class-kit-alchemy${alchemyMode ? "" : " hidden"}>
                <output data-class-kit-total aria-live="polite"></output>
                <div class="builder-market-catalog" tabindex="0" aria-label="Itens alquímicos">
                    <table><thead><tr><th scope="col">Item</th><th scope="col">Preço</th><th scope="col">Quantidade</th></tr></thead><tbody>
                    ${alchemy.map(entry => `<tr><th scope="row">${escapeHtml(entry.name)}</th><td>${tibar(itemPrice(entry) ?? 0)}</td>
                        <td><input type="number" name="kit:${escapeHtml(entry.uuid)}" aria-label="Quantidade de ${escapeHtml(entry.name)}"
                            min="0" max="10" step="1" value="${state.alchemy?.[entry.uuid] ?? 0}"></td></tr>`).join("")}
                    </tbody></table>
                </div>
            </div>` : ""}`,
        setup(root) {
            const clean = wireCardPickers(root);
            const form = root.querySelector("form")!;
            const type = form.querySelector<HTMLSelectElement>("[name=classKitType]");
            const upgrade = form.querySelector<HTMLSelectElement>("[name=classKitModifier]");
            const gearPanel = form.querySelector<HTMLElement>("[data-class-kit-gear]");
            const alchemyPanel = form.querySelector<HTMLElement>("[data-class-kit-alchemy]");
            const totalLabel = form.querySelector<HTMLOutputElement>("[data-class-kit-total]");
            function updateUpgrade(selected: string) {
                if (!upgrade) return;
                const entry = gearById.get(value(new FormData(form), "classKitItem"));
                const choices = entry ? upgradeChoices(entry, owner) : [];
                upgrade.replaceChildren(new Option(requiresUpgrade ? "Selecione" : "Sem melhoria", ""),
                    ...choices.map(option => new Option(requiresUpgrade ? option.label : `${option.label} · +${tibar(30_000)}`, option.value)));
                upgrade.disabled = !choices.length;
                upgrade.value = choices.some(option => option.value === selected) ? selected : "";
            }
            function updateAlchemy() {
                if (!totalLabel) return;
                const { count, total } = alchemySelection(alchemy, read(new FormData(form)).alchemy ?? {});
                totalLabel.value = `${count} de 10 · ${tibar(total)} / ${tibar(rule.limit)}`;
            }
            form.addEventListener("change", event => {
                const input = event.target as HTMLInputElement | HTMLSelectElement;
                if (input.name === "classKitItem") updateUpgrade("");
                if (type && input === type) {
                    const inAlchemy = type.value === "alquimia";
                    if (gearPanel) gearPanel.hidden = inAlchemy;
                    if (alchemyPanel) alchemyPanel.hidden = !inAlchemy;
                    updateAlchemy();
                }
            });
            alchemyPanel?.addEventListener("input", updateAlchemy);
            updateUpgrade(state.modifier ?? "");
            updateAlchemy();
            return clean;
        },
        save(data) { draft.classKit = read(data); },
        validate(data) {
            const selection = read(data);
            if (selection.alchemy) {
                if (Object.values(selection.alchemy).some(quantity => !Number.isInteger(quantity) || quantity < 0)) return "Use quantidades inteiras e positivas.";
                const { count, total } = alchemySelection(alchemy, selection.alchemy);
                if (count !== 10 || total > rule.limit) return `Escolha 10 itens alquímicos com preço total de até ${tibar(rule.limit)}.`;
            } else {
                const entry = gearById.get(selection.item ?? "");
                if (!entry) return "Escolha um item.";
                if ((requiresUpgrade || selection.modifier) && !upgradeChoices(entry, owner).some(option => option.value === selection.modifier)) {
                    return "Escolha uma melhoria válida dentro do limite.";
                }
            }
        },
    });
}

export function classEquipmentLines(stock: CatalogEntry[], className: string, draft: EquipmentDraft): EquipmentLine[] {
    const selection = draft.classKit;
    if (!selection || selection.owner !== normalize(className)) return [];
    const { owner, alchemy, item, modifier } = selection;
    const lines: EquipmentLine[] = alchemy ? alchemyCandidates(stock, classKits[owner].limit).flatMap(entry => {
        const quantity = alchemy[entry.uuid];
        return quantity > 0 ? [{ key: `class-kit:${owner}:${entry.uuid}`, entry, quantity, initial: true }] : [];
    }) : [];
    const upgraded = owner === "alquimista"
        ? stock.find(entry => isStartingEquipment(entry) && normalize(entry.name) === "instrumentos de oficio")
        : owner !== "cruzado" ? stock.find(entry => entry.uuid === item) : undefined;
    const improvement = owner === "alquimista" ? "enhanced" : modifier;
    if (upgraded && (improvement || owner === "nobre")) {
        const label = owner === "alquimista" ? "Instrumentos de alquimista" : undefined;
        lines.push({ key: `class-kit:${owner}:${upgraded.uuid}:${improvement}`, entry: upgraded,
            quantity: 1, initial: true, includedUpgrades: improvement ? singleUpgrade(improvement) : undefined, label });
    }
    return lines;
}

export async function configureStartingGift(catalog: CharacterCatalog, className: string, draft: EquipmentDraft, grants: ItemSource[]) {
    if (normalize(className) !== "cruzado") return;
    const selection = draft.classKit;
    const power = grants.find(item => item.type === "poder" && normalize(item.name) === "presente dos deuses");
    if (selection?.owner !== "cruzado" || !selection.item || !selection.modifier || !power) return;
    const weapon = await catalog.item(selection.item);
    const entry = catalog.entries.get(selection.item);
    if (entry) weapon.system.preco = (itemPrice(entry) ?? 0) / 100;
    const plan: GiftPlan = { weapon: { ...weapon }, improvements: [selection.modifier], enchantments: [], milestone: 1 };
    (power.flags ??= {})[MODULE_ID] = { ...power.flags[MODULE_ID], [GIFT_CONFIG]: plan };
}
