import { MODULE_ID } from "@/constants";
import { castingSpellId, registerSpellDiscount, type UpgradeSpell } from "@/_shared/spell-upgrade-discounts";
import { countOtherTormentaPowers } from "@/armamento-aberrante/tormenta-count";
import { cardPicker, wireCardPickers } from "@/character-builder/cards";
import { step } from "@/character-builder/dialog";
import { normalize } from "@/character-builder/rules";
import { isComplicationPowerSuspended } from "@/character-builder/complications";
import { warn } from "@/utils/logging";
import { isKnownSpell, ownedSpellOptions } from "./index";
import { BLESSED_LINEAGE, FEY_LINEAGE, MYSTIC_TATTOO, RUBY_LINEAGE, blessedLineageSpell, feyLineageSchool, spellIdentity } from "./lineage-rules";

const RUBY_FLAG = "rubyLineageSpellIds";
const TATTOO_FLAG = "mysticTattoo";
type Choices = typeof RUBY_LINEAGE | typeof MYSTIC_TATTOO;
interface Tattoo { spellId: string; relearned: boolean }

interface ConfigurablePower extends FoundryItem {
    actor?: (FoundryActor & { isOwner?: boolean }) | null;
    update(data: Record<string, unknown>): Promise<unknown>;
}

function powers(actor: Pick<FoundryActor, "items">, name: string): FoundryItem[] {
    return (actor.items?.contents ?? []).filter(item => item.type === "poder" && normalize(item.name) === name
        && !isComplicationPowerSuspended(item));
}

function permanentSpells(actor: Pick<FoundryActor, "items">): FoundryItem[] {
    return (actor.items?.contents ?? []).filter(isKnownSpell);
}

function rubyLimit(actor: Pick<FoundryActor, "items" | "effects">): number {
    return countOtherTormentaPowers(actor.items?.contents ?? [], null, actor.effects?.contents);
}

function rubyChoices(actor: Pick<FoundryActor, "items" | "effects">, power: FoundryItem): string[] {
    const known = permanentSpells(actor);
    const saved = power.flags?.[MODULE_ID]?.[RUBY_FLAG];
    const legacyNames = (power.effects?.contents ?? []).flatMap(effect => {
        const list = effect.flags?.tormenta20?.items;
        return typeof list === "string" ? list.split(";").map(normalize) : [];
    });
    const ids = Array.isArray(saved) ? saved : known.filter(spell => legacyNames.includes(normalize(spell.name))).map(spell => spell.id);
    return [...new Set(ids)].filter(id => known.some(spell => spell.id === id)).slice(0, rubyLimit(actor));
}

function tattooChoice(actor: Pick<FoundryActor, "items">, power: FoundryItem): Tattoo | undefined {
    const bound = power.flags?.[MODULE_ID]?.[TATTOO_FLAG] as Partial<Tattoo> | undefined;
    const known = permanentSpells(actor).filter(spell => Number(spell.system.circulo) === 1);
    if (bound?.spellId && known.some(spell => spell.id === bound.spellId)) {
        return { spellId: bound.spellId, relearned: bound.relearned === true };
    }
    // Uma lista explícita no efeito antigo já representava a magia reaprendida.
    const names = (power.effects?.contents ?? []).flatMap(effect => {
        const list = effect.flags?.tormenta20?.items;
        return typeof list === "string" ? list.split(";").map(normalize).filter(Boolean) : [];
    });
    const legacy = names.length === 1 ? known.find(spell => normalize(spell.name) === names[0]) : undefined;
    return legacy ? { spellId: legacy.id, relearned: true } : undefined;
}

function tattooDiscount(actor: Pick<FoundryActor, "items">, spell: UpgradeSpell): number {
    const known = permanentSpells(actor);
    const actual = known.find(item => item.id === castingSpellId(spell));
    if (!actual || Number(actual.system.circulo) !== 1) return 0;
    return powers(actor, MYSTIC_TATTOO).some(power => {
        const choice = tattooChoice(actor, power);
        const origin = known.find(item => item.id === choice?.spellId);
        if (!choice || !origin || spellIdentity(actual) !== spellIdentity(origin)) return false;
        return choice.relearned || known.some(item => item.id !== origin.id && spellIdentity(item) === spellIdentity(origin));
    }) ? 1 : 0;
}

export function feyLineageBonus(actor: Pick<FoundryActor, "items" | "type">, spell: Pick<FoundryItem, "type" | "flags">, school: string | undefined): number {
    return actor.type === "character" && isKnownSpell(spell) && feyLineageSchool(school) && powers(actor, FEY_LINEAGE).length ? 2 : 0;
}

function caster(spell: UpgradeSpell): FoundryActor | undefined {
    const actor = spell.actor as FoundryActor | undefined;
    return actor?.type === "character" && isKnownSpell(spell) ? actor : undefined;
}

const configuring = new WeakSet<ConfigurablePower>();

async function configure(power: ConfigurablePower, kind: Choices): Promise<void> {
    const actor = power.actor;
    if (!actor?.isOwner || configuring.has(power)) return;
    configuring.add(power);
    try {
        const all = ownedSpellOptions(actor);
        const ruby = kind === RUBY_LINEAGE;
        const limit = rubyLimit(actor);
        const tattoo = ruby ? undefined : tattooChoice(actor, power);
        const options = ruby ? all : all.filter(option => Number(actor.items?.get(option.value)?.system.circulo) === 1);
        if (!options.length) {
            ui.notifications.warn("Adicione uma magia elegível à ficha antes de vinculá-la.");
            return;
        }
        const selected = ruby ? { selected: rubyChoices(actor, power), limit } : tattoo?.spellId ?? "";
        const checkbox = ruby ? "" : '<label class="builder-card-filter"><input type="checkbox" name="relearned"'
            + (tattoo?.relearned ? " checked" : "") + "> Aprendi esta magia também por outra fonte</label>";
        let chosen: string[] = [];
        let relearned = false;
        const action = await step({
            title: `${actor.name} · ${power.name}`,
            confirm: "Salvar vínculos",
            content: cardPicker("lineageSpell", "Magias", options, selected) + checkbox,
            setup: wireCardPickers,
            validate(data) {
                const chosen = data.getAll("lineageSpell").map(String);
                if (ruby ? chosen.length > limit : chosen.length !== 1) return "Confira a quantidade de magias escolhidas.";
                if (chosen.some(id => !options.some(option => option.value === id) || !actor.items?.get(id))) return "Uma magia escolhida saiu da ficha.";
            },
            save(data) {
                chosen = data.getAll("lineageSpell").map(String);
                relearned = data.has("relearned");
            },
        });
        if (action !== "next" || !actor.items?.get(power.id)) return;
        if (chosen.some(id => !actor.items?.get(id))) return;
        await power.update(ruby
            ? { [`flags.${MODULE_ID}.${RUBY_FLAG}`]: chosen }
            : { [`flags.${MODULE_ID}.${TATTOO_FLAG}`]: { spellId: chosen[0], relearned } });
        (power as ConfigurablePower & { sheet?: { render(force: boolean): void } }).sheet?.render(false);
    } catch (error) {
        warn(power.name, error);
        ui.notifications.warn("Não foi possível salvar as magias vinculadas.");
    } finally {
        configuring.delete(power);
    }
}

function choiceKind(item: FoundryItem): Choices | undefined {
    if (item.type !== "poder") return;
    const key = normalize(item.name);
    if (key === RUBY_LINEAGE || key === MYSTIC_TATTOO) return key;
}

export function setupLineageSpellPowers(): void {
    registerSpellDiscount("Linhagem Feérica Aprimorada", spell => {
        const actor = caster(spell);
        return actor && feyLineageSchool(spell.system?.escola) && powers(actor, FEY_LINEAGE).length ? 1 : 0;
    });
    registerSpellDiscount("Linhagem Abençoada Aprimorada", spell => {
        const actor = caster(spell);
        const wisdom = Number((actor?.system?.["atributos"] as { sab?: { value?: number } } | undefined)?.sab?.value ?? 0);
        return actor && powers(actor, BLESSED_LINEAGE).length
            && blessedLineageSpell(spell.system?.tipo, spell.flags?.[MODULE_ID]?.spellTradition, spell.system?.circulo, wisdom) ? 1 : 0;
    });
    registerSpellDiscount("Linhagem Rubra Aprimorada", spell => {
        const actor = caster(spell);
        const id = castingSpellId(spell);
        return actor && id && powers(actor, RUBY_LINEAGE).some(power => rubyChoices(actor, power).includes(id)) ? 1 : 0;
    });
    registerSpellDiscount("Tatuagem Mística", spell => {
        const actor = caster(spell);
        return actor ? tattooDiscount(actor, spell) : 0;
    });
    Hooks.on("renderItemSheet", (sheet, html) => {
        const item = (sheet as { item?: ConfigurablePower }).item;
        if (!item?.actor) return;
        const kind = choiceKind(item);
        if (!kind) return;
        const root = html instanceof HTMLElement ? html : (html as { 0?: HTMLElement })?.[0];
        const description = root?.querySelector('.tab[data-tab="description"] > .item-description');
        if (!description || description.querySelector("[data-t20-lineage-spells]")) return;
        const linked = kind === RUBY_LINEAGE ? rubyChoices(item.actor, item) : [tattooChoice(item.actor, item)?.spellId];
        const names = linked.flatMap(id => id ? [item.actor!.items?.get(id)?.name] : []).filter(Boolean);
        const section = document.createElement("div");
        section.dataset.t20LineageSpells = "";
        if (names.length) {
            const summary = document.createElement("p");
            summary.textContent = names.join(", ");
            section.append(summary);
        }
        if (item.actor.isOwner) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = names.length ? "Editar magias vinculadas" : "Vincular magia";
            button.addEventListener("click", () => void configure(item, kind));
            section.append(button);
        }
        if (section.childElementCount) description.prepend(section);
    });
}
