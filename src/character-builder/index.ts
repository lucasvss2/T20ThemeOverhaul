import { MODULE_ID } from "@/constants";
import { registerSkillAction } from "@/ui/skills-menu";
import { warn } from "@/utils/logging";
import { CREATION_DEFAULTS, CREATION_SETTING, creationSettings, openCharacterCreator } from "./create";
import { escapeHtml, numberField, select, step } from "./dialog";
import { registerCreationAttributeRolls } from "./attribute-rolls";
import { value } from "./choices";
import { DEFAULT_LEVEL_UP_SOUND, LEVEL_UP_SOUND, notifyLevelUp, setupProgression } from "./progression";
import { MAX_LEVEL } from "./rules";
import { startingFunds } from "./equipment-market";
import { registerStartingMoneyRoll, resetPlayerStartingMoney } from "./equipment-roll";
import { setupMinorDevotion } from "@/divindades/minor-runtime";
import { setupMinorActions } from "@/divindades/minor-actions";
import { DEFAULT_DRUMAK_CLASSES, DRUMAK_CLASSES } from "@/divindades/minor-catalog";
import { setupClassComplicationPowers } from "./complications";
import { setupAlmaLivreSelection } from "./alma-livre";
import { setupGolemRuntime } from "./golem-runtime";
import { resetDuendeRoll } from "./race-steps";
import { registerAmnesiacAssignment } from "./amnesiac";

function report(error: unknown): void {
    warn("Criador de personagens", error);
    ui.notifications.error(error instanceof Error ? error.message : "Não foi possível concluir a operação.");
}

class CreationSettingsMenu extends foundry.applications.api.ApplicationV2 {
    override async render(_options?: boolean | { force?: boolean }): Promise<this> {
        await this.configure().catch(report);
        return this;
    }

    private async configure(): Promise<void> {
        if (!game.user?.isGM) return;
        const next = creationSettings();
        let epic = Boolean(game.settings.get("tormenta20", "progressiveDefense"));
        let sound = String(game.settings.get(MODULE_ID, LEVEL_UP_SOUND) ?? "");
        const action = await step({ title: "Configurações do criador de personagens", confirm: "Salvar configurações",
            content: `${numberField("maxBase", "Nível máximo de criação", next.maxBase, 1, MAX_LEVEL)}
                <label>Multiplicador do dinheiro inicial<input name="startingMoneyMultiplier" type="number" min="0" step="any" required value="${next.startingMoneyMultiplier}"></label>
                ${select("attributeMethod", "Método de atributos", [{ value: "points", label: "Pontos" }, { value: "rolls", label: "Dados" }], next.attributeMethod, { required: true })}
                <div class="builder-options builder-world-rules"><label><input name="variedAges" type="checkbox"${next.variedAges ? " checked" : ""}> Idades Variadas</label>
                <label><input name="epic" type="checkbox"${epic ? " checked" : ""}> Defesa Épica</label>
                <label><input name="complications" type="checkbox"${next.complications ? " checked" : ""}> Complicações</label>
                <label><input name="freeDevotion" type="checkbox"${next.freeDevotion ? " checked" : ""}> Divindade livre</label></div>
                <label>Som de Level UP!!!<input name="sound" type="text" value="${escapeHtml(sound)}" placeholder="Caminho de áudio nos dados do Foundry"></label>`,
            save(data) {
                next.maxBase = Number(value(data, "maxBase")); next.variedAges = data.has("variedAges"); next.complications = data.has("complications");
                next.freeDevotion = data.has("freeDevotion");
                next.attributeMethod = value(data, "attributeMethod") === "rolls" ? "rolls" : "points";
                next.startingMoneyMultiplier = Number(value(data, "startingMoneyMultiplier"));
                epic = data.has("epic"); sound = value(data, "sound").trim();
            },
            validate(data) {
                const method = value(data, "attributeMethod");
                if (method !== "points" && method !== "rolls") return "Escolha o método de atributos.";
                if (!Number.isInteger(next.maxBase) || next.maxBase < 1 || next.maxBase > MAX_LEVEL) return "Informe um nível máximo entre 1 e 20.";
                if (!value(data, "startingMoneyMultiplier") || next.startingMoneyMultiplier < 0 || !Number.isSafeInteger(startingFunds(MAX_LEVEL, 0, next.startingMoneyMultiplier))) return "Informe um multiplicador válido, a partir de zero.";
                if (/^[\w+.-]+:/.test(sound) && !/^https?:\/\//i.test(sound)) return "Use um caminho do Foundry ou uma URL HTTP(S) para o áudio.";
            },
        });
        if (action !== "next" || !game.user?.isGM) return;
        await game.settings.set(MODULE_ID, CREATION_SETTING, next);
        if (game.settings.get(MODULE_ID, LEVEL_UP_SOUND) !== sound) await game.settings.set(MODULE_ID, LEVEL_UP_SOUND, sound);
        if (game.settings.get("tormenta20", "progressiveDefense") !== epic) await game.settings.set("tormenta20", "progressiveDefense", epic);
    }
}

export function setupCharacterBuilder(): void {
    game.settings.register(MODULE_ID, CREATION_SETTING, { scope: "world", type: Object, default: CREATION_DEFAULTS, config: false });
    game.settings.register(MODULE_ID, DRUMAK_CLASSES, { scope: "world", type: String, default: DEFAULT_DRUMAK_CLASSES, config: true,
        name: "Classes combatentes aceitas por Drumak", hint: "Informe as classes reconhecidas pelo mestre como combatentes físicos, separadas por vírgulas." });
    registerCreationAttributeRolls();
    registerStartingMoneyRoll();
    registerAmnesiacAssignment();
    game.settings.register(MODULE_ID, LEVEL_UP_SOUND, { scope: "world", type: String, default: DEFAULT_LEVEL_UP_SOUND, config: false });
    game.settings.registerMenu?.(MODULE_ID, "characterCreationMenu", { name: "Criador e Level UP!!! (beta)", label: "Configurar criador", icon: "fa-solid fa-sliders", restricted: true, type: CreationSettingsMenu });
    registerSkillAction({ id: "t20-character-create", label: "Criar personagem (beta)", icon: "fa-solid fa-user-plus", isVisible: () => Boolean(game.user),
        onClick: () => openCharacterCreator().catch(report),
    });
    registerSkillAction({ id: "t20-character-reset-money-roll", label: "Resetar rolagem de dinheiro", icon: "fa-solid fa-rotate-left", isVisible: () => Boolean(game.user?.isGM),
        onClick: () => resetPlayerStartingMoney().catch(report),
    });
    registerSkillAction({ id: "t20-character-reset-duende-roll", label: "Resetar Sonhos Malucos", icon: "fa-solid fa-dice", isVisible: () => Boolean(game.user?.isGM),
        onClick: () => resetDuendeRoll().catch(report),
    });
    registerSkillAction({ id: "t20-character-level-up", label: "Level UP!!!", icon: "fa-solid fa-circle-up", isVisible: () => Boolean(game.user?.isGM),
        onClick: () => notifyLevelUp().catch(report),
    });
    setupProgression();
    setupAlmaLivreSelection();
    setupMinorDevotion();
    setupMinorActions();
    setupClassComplicationPowers();
    setupGolemRuntime();
}
