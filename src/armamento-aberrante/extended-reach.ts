import { SYSTEM_ID } from "@/constants";
import { normalize } from "@/character-builder/rules";
import { COLORS } from "@/theme/tokens";
import { countOtherTormentaPowers } from "./tormenta-count";

const POWER = "membros estendidos";
// Tormenta20 — Jogo do Ano, tabela 1-21 (p. 107).
const naturalReach: Record<string, number> = { min: 1.5, peq: 1.5, med: 1.5, gra: 3, eno: 4.5, col: 9 };
const number = new Intl.NumberFormat("pt-BR");

type ReachActor = Pick<FoundryActor, "type" | "items" | "effects" | "system">;

export function extendedMeleeReach(actor: ReachActor | null | undefined) {
    if (actor?.type !== "character") return;
    const items = actor.items?.contents ?? [];
    if (!items.some(item => item.type === "poder" && normalize(item.name) === POWER)) return;
    const size = (actor.system?.tracos as { tamanho?: string } | undefined)?.tamanho || "med";
    const base = naturalReach[size] ?? 1.5;
    const otherPowers = countOtherTormentaPowers(items, POWER, actor.effects?.contents);
    const bonus = 1.5 * (1 + Math.floor(otherPowers / 4));
    return { base, bonus, total: base + bonus };
}

export function displayExtendedMeleeReach(root: HTMLElement, actor?: ReachActor): void {
    root.querySelector("[data-t20-extended-reach]")?.remove();
    const reach = extendedMeleeReach(actor);
    const movement = root.querySelector('[data-action="movement"][data-target="system.attributes.movement"]')?.parentElement;
    if (!reach || !movement) return;
    const row = root.ownerDocument.createElement("div");
    row.dataset.t20ExtendedReach = "";
    const label = root.ownerDocument.createElement("label");
    label.textContent = "Alcance corpo a corpo";
    const list = root.ownerDocument.createElement("ul");
    list.className = "trait-list";
    const value = root.ownerDocument.createElement("li");
    value.className = "tag";
    value.textContent = `${number.format(reach.total)} m (+${number.format(reach.bonus)} m de Membros Estendidos)`;
    list.append(value);
    row.append(label, list);
    movement.after(row);
}

interface RangeShape {
    text?: string;
    y?: number;
    height?: number;
    geometry?: { graphicsData?: readonly { shape?: { x: number; y: number; radius: number } }[] };
    clear?(): void;
    lineStyle?(width: number, color: number, alpha: number): void;
    drawCircle?(x: number, y: number, radius: number): void;
}

function outlineMeleeRing(circle: RangeShape): void {
    const shape = circle.geometry?.graphicsData?.[0]?.shape;
    if (!shape || !Number.isFinite(shape.radius) || !circle.clear || !circle.lineStyle || !circle.drawCircle) return;
    const { x, y, radius } = shape;
    circle.clear();
    circle.lineStyle(5, Number.parseInt(COLORS.bgDeepest.slice(1), 16), 1);
    circle.drawCircle(x, y, radius);
    circle.lineStyle(2.5, Number.parseInt(COLORS.accentBright.slice(1), 16), 1);
    circle.drawCircle(x, y, radius);
}
interface RangeToken {
    actor?: ReachActor | null;
    controlled?: boolean;
    T20Ranges: RangeShape[];
    drawRanges(force?: boolean): void;
    _drawRange(distance: number): void;
    removeChild(shape: RangeShape): void;
}

/** Add the melee ring using the same renderer and cleanup as the system's distance rings. */
export function patchExtendedRange(
    proto: Pick<RangeToken, "drawRanges">,
    gridUnits: () => string | undefined,
    rangesEnabled: () => boolean,
): void {
    const drawNative = proto.drawRanges;
    const rendered = new WeakMap<RangeToken, { distance: number; shapes: RangeShape[] }>();
    proto.drawRanges = function (this: RangeToken, force) {
        const reach = extendedMeleeReach(this.actor);
        const unit = gridUnits()?.trim().toLowerCase();
        const distance = reach && this.controlled && rangesEnabled()
            ? unit === "ft" ? reach.total / 1.5 * 5 : unit === "m" ? reach.total : 0
            : 0;
        const previous = rendered.get(this);
        if (previous && previous.distance !== distance) {
            for (const shape of previous.shapes) {
                const index = this.T20Ranges.indexOf(shape);
                if (index < 0) continue;
                this.T20Ranges.splice(index, 1);
                this.removeChild(shape);
            }
            rendered.delete(this);
        }
        drawNative.call(this, force);
        if (!distance || previous?.distance === distance && previous.shapes.every(shape => this.T20Ranges.includes(shape))) return;
        const start = this.T20Ranges.length;
        this._drawRange(distance);
        const shapes = this.T20Ranges.slice(start);
        if (!shapes.length) return;
        outlineMeleeRing(shapes[0]!);
        const text = shapes.find(shape => typeof shape.text === "string");
        if (text) {
            text.text = `${number.format(distance)} ${unit}\nCorpo a corpo`;
            if (unit === "m" && [9, 30, 90].includes(distance) && text.y !== undefined && text.height !== undefined) {
                text.y += text.height;
            }
        }
        rendered.set(this, { distance, shapes });
    };
}

export function setupExtendedMeleeReach(): void {
    Hooks.once("init", () => {
        if (game.system.id !== SYSTEM_ID) return;
        const proto = (CONFIG as unknown as { Token?: { objectClass?: { prototype?: RangeToken } } }).Token?.objectClass?.prototype;
        if (!proto?.drawRanges || !proto._drawRange) return;
        patchExtendedRange(proto, () => canvas?.scene?.grid?.units, () => Boolean(
            (ui as unknown as { controls?: { controls?: { tokens?: { tools?: { range?: { active?: boolean } } } } } })
                .controls?.controls?.tokens?.tools?.range?.active,
        ));
        const refresh = (doc: unknown): void => {
            const source = doc as { uuid?: string; actor?: FoundryActor; parent?: FoundryActor | FoundryItem };
            const parent = source.parent;
            const actor = source.actor ?? (parent && "actor" in parent ? parent.actor : parent) ?? source;
            for (const token of canvas?.tokens?.controlled ?? []) {
                if (token.actor?.uuid === actor.uuid) (token as unknown as RangeToken).drawRanges();
            }
        };
        for (const hook of ["updateActor", "createItem", "updateItem", "deleteItem",
            "createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(hook, refresh);
    });
}
