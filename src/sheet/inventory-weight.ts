type InventoryActor = FoundryActor & { getFlag?(scope: string, key: string): unknown };

export function organizedStackWeight(system: Record<string, unknown>): number | null {
    if (system["espacos"] !== 0.5 || !system["carregado"] || system["container"]) return null;
    return (Number(system["qtd"]) || 0) * 0.25;
}

export function displayOrganizedInventoryWeight(root: HTMLElement, actor?: InventoryActor): void {
    if (!actor?.getFlag?.("tormenta20", "inventarioOrganizado")) return;
    for (const row of root.querySelectorAll<HTMLElement>(".item[data-item-id]")) {
        const item = actor.items?.get(row.dataset["itemId"] ?? "");
        const cell = row.querySelector<HTMLElement>(".item-weight");
        if (!item || !cell) continue;
        const weight = organizedStackWeight(item.system);
        if (weight === null) continue;
        cell.textContent = String(weight);
        cell.title = "Inventário Organizado — 0,25 espaço por unidade";
    }
}
