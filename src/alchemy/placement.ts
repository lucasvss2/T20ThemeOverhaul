import { getTokenCenterPx, tokensInAreaTemplate } from "@/_shared";
import type { AreaTemplateGeom } from "@/_shared/canvas-geometry";
import type { SlipperyBounds } from "./slippery-area";

type Point = { x: number; y: number };
type Pointer = { button?: number; stopPropagation(): void; getLocalPosition?(stage: Stage): Point; data?: { getLocalPosition(stage: Stage): Point } };
type Stage = {
    on(key: string, listener: (event: Pointer) => void): void;
    off(key: string, listener: (event: Pointer) => void): void;
};
type Preview = {
    document: AreaTemplateGeom & { updateSource(data: Point): void; toObject(): Record<string, unknown> };
    draw(): unknown;
    refresh(): unknown;
    destroy(): void;
    shape?: Partial<SlipperyBounds> & { contains?(x: number, y: number): boolean };
    layer: { preview: { addChild(child: Preview): void; removeChild(child: Preview): void } };
    actorSheet?: { minimize(): void; maximize(): void };
};
type SceneCanvas = {
    stage?: Stage;
    grid?: {
        getSnappedPosition?(x: number, y: number, interval: number): Point;
        measurePath?(points: Point[]): { distance: number };
    };
};

interface PlacedArea {
    scene: FoundryScene;
    data: Record<string, unknown>;
    inside: FoundryToken[];
    bounds?: SlipperyBounds;
    elevation?: number;
}

let placing = false;

export function distanceTo(token: FoundryToken, point: Point): number {
    const origin = getTokenCenterPx(token);
    const cv = canvas as SceneCanvas | undefined;
    const grid = canvas?.scene?.grid;
    return cv?.grid?.measurePath?.([origin, point]).distance
        ?? (Math.hypot(point.x - origin.x, point.y - origin.y) * (grid?.distance ?? 1.5) / (grid?.size ?? 100));
}

export async function chooseThrowArea(actor: FoundryActor, name: string, area: string, origin: FoundryToken, range: number): Promise<PlacedArea | null> {
    const scene = canvas?.scene;
    const cv = canvas as SceneCanvas | undefined;
    const stage = cv?.stage;
    const templateClass = (game as unknown as { tormenta20?: { canvas?: { AbilityTemplate?: { fromItem(item: object): Preview | null } } } }).tormenta20?.canvas?.AbilityTemplate;
    if (!stage || !scene || !templateClass || placing) {
        ui.notifications.warn(`${name}: conclua o posicionamento atual ou abra uma cena com o token do usuário.`);
        return null;
    }
    const preview = templateClass.fromItem({ actor, system: { area, alcance: range > 9 ? "medium" : "short" } });
    if (!preview) return null;
    placing = true;
    try {
        await preview.draw();
        preview.layer.preview.addChild(preview);
        preview.actorSheet?.minimize();
        ui.notifications.info(`${name}: posicione o molde a até ${range} m. Esc cancela.`);
        return await new Promise<PlacedArea | null>(resolve => {
            let finished = false;
            function finish(result: PlacedArea | null) {
                if (finished) return;
                finished = true;
                stage!.off("pointermovecapture", move);
                stage!.off("pointerdowncapture", click);
                document.removeEventListener("keydown", key, true);
                Hooks.off("canvasTearDown", tearDown);
                resolve(result);
            }
            function position(event: Pointer) {
                const point = event.getLocalPosition?.(stage!) ?? event.data?.getLocalPosition(stage!);
                return point && (cv?.grid?.getSnappedPosition?.(point.x, point.y, 2) ?? point);
            }
            function move(event: Pointer) {
                const point = position(event);
                if (!point) return;
                preview!.document.updateSource(point);
                preview!.refresh();
            }
            function click(event: Pointer) {
                event.stopPropagation();
                if ((event.button ?? 0) !== 0) { finish(null); return; }
                const point = position(event);
                if (!point || distanceTo(origin, point) > range + 1e-6) {
                    ui.notifications.warn(`${name}: escolha um ponto a até ${range} m.`);
                    return;
                }
                preview!.document.updateSource(point);
                preview!.refresh();
                const shape = preview!.shape;
                const geometry = preview!.document;
                const inside = typeof shape?.contains === "function"
                    ? (canvas?.tokens?.placeables ?? []).filter(token => {
                        const center = getTokenCenterPx(token);
                        return shape.contains!(center.x - point.x, center.y - point.y);
                    })
                    : tokensInAreaTemplate(geometry);
                const bounds = geometry.t === "rect" && shape?.width && shape.height
                    ? { x: shape.x ?? 0, y: shape.y ?? 0, width: shape.width, height: shape.height }
                    : undefined;
                finish({ scene: scene!, data: geometry.toObject(), inside, bounds, elevation: (origin.document as { elevation?: number } | undefined)?.elevation });
            }
            function key(event: KeyboardEvent) {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                finish(null);
            }
            const tearDown = Hooks.on("canvasTearDown", () => finish(null));
            document.addEventListener("keydown", key, true);
            stage.on("pointermovecapture", move);
            stage.on("pointerdowncapture", click);
        });
    } finally {
        placing = false;
        preview.layer.preview.removeChild(preview);
        preview.destroy();
        preview.actorSheet?.maximize();
    }
}
