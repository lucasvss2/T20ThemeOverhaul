import { defineConfig } from "vite";
import { resolve } from "path";

// Local dev: override via env var to deploy directly to Foundry's module folder.
// CI/release: leave unset so the build goes to dist/ and the release workflow can zip it.
const FOUNDRY_OUT = process.env["FOUNDRY_OUT"] ?? "dist";

const unifiedId = "t20-unified-pilot";
const unifiedHost = "t20-character-builder-host";
const nativePack = /(["'])tormenta20\.(basico|racas|classes|poderes|magias|equipamentos(?:-magicos)?|pocoes|parceiros)\1/g;

export default defineConfig(({ mode }) => {
    const unified = mode === "foundry14";
    return {
    // publicDir: tudo dentro de `public/` é copiado AS-IS pra outDir/.
    // Usamos pra distribuir assets do módulo (PNGs de textura, ícones).
    publicDir: unified ? false : resolve(__dirname, "public"),
    plugins: unified ? [{
        name: "character-builder-foundry14",
        enforce: "pre",
        transform(source, filename) {
            if (!/[\\/]src[\\/].+\.ts$/.test(filename)) return;
            return {
                code: source
                    .replace('export const SYSTEM_ID = "tormenta20"', `export const SYSTEM_ID = "${unifiedId}"`)
                    .replace(/(?<![\w$.])randomID\b/g, "foundry.utils.randomID")
                    .replace(/(game\.settings\.(?:get|set|register)\(\s*)["']tormenta20["']/g, `$1"${unifiedId}"`)
                    .replaceAll("systems/tormenta20/", `systems/${unifiedId}/`)
                    .replaceAll("Compendium.tormenta20.", `Compendium.${unifiedId}.`)
                    .replaceAll("Compendium.\${MODULE_ID}.", `Compendium.${unifiedId}.builder-`)
                    .replace(/Compendium\.t20-theme-overhaul\.([\w-]+)\./g, `Compendium.${unifiedId}.builder-$1.`)
                    .replace(nativePack, `"${unifiedId}.$2"`),
                map: null,
            };
        },
    }] : [],
    build: {
        lib: {
            entry: resolve(__dirname, unified ? "src/character-builder/portable.ts" : "src/main.ts"),
            fileName: unified ? "character-builder.bundle" : "main.bundle",
            formats: ["es"],
        },
        outDir: FOUNDRY_OUT,
        minify: false,
        sourcemap: true,
        // Não esvazia outDir antes do build — protege main.bundle.js e assets
        // contra deleção parcial em modo watch / dev.
        emptyOutDir: false,
        rollupOptions: {
            // All Foundry VTT globals are provided by the host environment
            external: unified ? [unifiedHost] : [],
            output: {
                globals: {},
                paths: unified ? { [unifiedHost]: "./character-builder-host.mjs" } : {},
            },
        },
        target: "es2022",
    },
    resolve: {
        alias: [
            ...(unified ? [{ find: /^@\/socket(?:\/index)?$/, replacement: unifiedHost }] : []),
            { find: "@", replacement: resolve(__dirname, "src") },
        ],
    },
    };
});
