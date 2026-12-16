import { MODULE_ID } from "@/constants";
import { chooseActionActor } from "@/_shared/actor-choice";
import { registerUpgradeDiscount } from "@/_shared/spell-upgrade-discounts";
import { escapeHtml, select, step, type Option } from "@/character-builder/dialog";
import { registerSkillAction } from "@/ui/skills-menu";
import { warn } from "@/utils/logging";
import { isWynllaPower, isWynllaSpellChoice, WYNLLA_SCENE_FLAG, WYNLLA_SPELL_FLAG, wynllaAllowance, type WynllaActor } from "./wynlla-rules";
import CSS from "./wynlla.css?inline";

interface OwnedPower extends FoundryItem {
    actor: FoundryActor & WynllaActor & { isOwner?: boolean };
    update(changes: Record<string, unknown>): Promise<unknown>;
}

export async function chooseWynllaSpell(options: Option[], initial = "", title = "Presente de Wynlla"): Promise<string | null> {
    let selection = initial;
    const next = await step({
        title, confirm: "Vincular magia", close: "Cancelar",
        content: `<p>Escolha uma magia arcana de 1º círculo que o personagem conheça. Fora de Wynlla, ela recebe o desconto de 1 PM nos aprimoramentos.</p>${select("spell", "Magia", options, selection, { required: true, search: true })}`,
        save(data) { selection = String(data.get("spell") ?? ""); },
        validate() { if (!options.some(option => option.value === selection)) return "Escolha uma magia válida."; },
    });
    return next === "next" ? selection : null;
}

async function configurePower(power: OwnedPower): Promise<void> {
    const owner = power.actor;
    if (!owner?.isOwner) return;
    const items = owner.items?.contents ?? [];
    const classes = items.filter(item => item.type === "classe").map(item => item.name);
    const spells = items.filter(item => isWynllaSpellChoice(item, classes));
    if (!spells.length) { ui.notifications?.warn("Presente de Wynlla: adicione uma magia arcana de 1º círculo à ficha para vincular o poder."); return; }
    const chosen = await chooseWynllaSpell(spells.map(item => ({ value: item.id, label: item.name })), String(power.flags?.[MODULE_ID]?.[WYNLLA_SPELL_FLAG] ?? ""));
    const item = chosen && owner.items?.get(chosen);
    if (item && isWynllaSpellChoice(item, classes) && owner.items?.get(power.id)) await power.update({ [`flags.${MODULE_ID}.${WYNLLA_SPELL_FLAG}`]: chosen });
}

interface SceneFlag { getFlag(scope: string, key: string): unknown }

function inWynlla(actor: WynllaActor | undefined): boolean {
    const scene = actor?.token?.parent ?? (typeof canvas === "undefined" ? undefined : canvas?.scene as SceneFlag | undefined);
    return scene?.getFlag?.(MODULE_ID, WYNLLA_SCENE_FLAG) === true;
}

function addSceneSetting(app: unknown, html: unknown): void {
    if (!game.user?.isGM) return;
    const sheet = app as { document?: SceneFlag; object?: SceneFlag; element?: HTMLElement };
    const scene = sheet.document ?? sheet.object;
    const root = html instanceof HTMLElement ? html : (html as JQuery | undefined)?.[0] ?? sheet.element;
    const tab = root?.matches('[data-tab="basics"]') ? root : root?.querySelector('[data-tab="basics"].tab');
    if (!scene || !tab || tab.querySelector("[data-t20-wynlla]")) return;
    const field = document.createElement("div");
    field.className = "form-group";
    field.dataset.t20Wynlla = "";
    const name = `flags.${MODULE_ID}.${WYNLLA_SCENE_FLAG}`;
    const id = `${root?.id || "scene"}-t20-wynlla`;
    field.innerHTML = `<label for="${escapeHtml(id)}">Cena em Wynlla</label><div class="form-fields"><input id="${escapeHtml(id)}" type="checkbox" name="${name}"${scene.getFlag(MODULE_ID, WYNLLA_SCENE_FLAG) === true ? " checked" : ""}></div><p class="hint">Aplica a regra regional do Presente de Wynlla às magias arcanas lançadas nesta cena.</p>`;
    tab.append(field);
}

export function setupPresenteDeWynlla(): void {
    registerUpgradeDiscount("Presente de Wynlla", item => {
        const actor = item.actor as WynllaActor | undefined;
        return wynllaAllowance(actor, item, inWynlla(actor));
    }, { withBase: true });
    const styles = document.createElement("style");
    styles.textContent = CSS;
    document.head.append(styles);
    Hooks.on("renderSceneConfig", addSceneSetting);
    Hooks.on("createItem", (doc, _options, userId) => {
        const item = doc as OwnedPower;
        if (userId !== game.user?.id || !isWynllaPower(item) || !item.actor?.isOwner || item.flags?.[MODULE_ID]?.[WYNLLA_SPELL_FLAG]) return;
        void configurePower(item).catch(error => warn("Presente de Wynlla: escolha da magia", error));
    });
    const candidates = () => ((game.actors?.contents ?? []) as Array<FoundryActor & { isOwner?: boolean }>)
        .filter(actor => actor.type === "character" && actor.isOwner && actor.items?.contents.some(isWynllaPower));
    registerSkillAction({
        id: "t20-configurar-wynlla", label: "Configurar Presente de Wynlla", icon: "fa-solid fa-book-sparkles",
        isVisible: () => candidates().length > 0,
        onClick: async () => {
            const actor = await chooseActionActor(candidates(), "Configurar Presente de Wynlla");
            const power = actor?.items?.contents.find(isWynllaPower);
            if (power) await configurePower(power as OwnedPower);
        },
    });
}
