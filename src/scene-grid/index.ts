import { MODULE_ID } from "@/constants";

const NEW_SCENE_GRID = "newSceneGridScale";
const scales = {
    metric: { distance: 1.5, units: "m" },
    imperial: { distance: 5, units: "ft" },
} as const;

interface CreatingScene {
    pack?: string | null;
    updateSource(changes: Record<string, unknown>): unknown;
}

export function setupNewSceneGrid(): void {
    game.settings.register(MODULE_ID, NEW_SCENE_GRID, {
        name: "Distância da grade das novas cenas",
        hint: "Define a distância por quadrado ao criar, duplicar ou importar uma cena para o mundo.",
        scope: "world",
        config: true,
        type: String,
        choices: { metric: "1,5 m por quadrado", imperial: "5 ft por quadrado", original: "Medida da própria cena" },
        default: "metric",
    });

    Hooks.on("preCreateScene", document => {
        const scene = document as CreatingScene;
        if (scene.pack) return;
        const mode = game.settings.get(MODULE_ID, NEW_SCENE_GRID);
        if (mode !== "metric" && mode !== "imperial") return;
        const { distance, units } = scales[mode];
        scene.updateSource({ "grid.distance": distance, "grid.units": units });
    });
}
