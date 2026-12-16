import type { CatalogEntry, CharacterCatalog } from "./catalog";
import { cardPicker, entryCard, wireCardPickers } from "./cards";
import { benefitRestriction, type BenefitContext } from "./benefit-restrictions";
import { entryOptions, grantedClassPowerChoices, powerCandidates, spellCards, value, values } from "./choices";
import { classPowerGrant, type PowerAccess } from "./class-power-access";
import { select, step } from "./dialog";
import { ATTRIBUTE_KEYS, ATTRIBUTES, normalize, type Attribute } from "./rules";
import { originTrades } from "./origin-rules";

export interface SpecialOriginChoice {
    origin: string;
    picks: string[];
    attribute?: Attribute;
    form?: "habilidade" | "tecnologia";
    mundane?: boolean;
}

const songs = ["balada fascinante", "cancao assustadora", "melodia curativa"];
const musicName = (name: string) => name.replace(/^m[uú]sica:\s*/i, "");
const tattoos = [
    { value: "builder:tamalu:defesa", label: "Defesa +1" },
    { value: "builder:tamalu:resistencia", label: "Resistência a magia +2" },
];

export function fixedOriginGrants(catalog: CharacterCatalog, origin: string): string[] {
    const key = normalize(origin);
    const named: Record<string, Array<[string, string]>> = {
        "competidor do circuito": [["Torcida", "poder"]],
        escriba: [["Lendas e Histórias", "poder"]],
        "descendente colleniano": [["Visão Mística", "magia"]],
        "sabio matematico": [["Concentração de Combate", "magia"], ["Orientação", "magia"]],
        tamalu: [["Tatuagem Mística", "tesouro"]],
    };
    return (named[key] ?? []).flatMap(([name, type]) => {
        const entries = catalog.list(entry => normalize(entry.name) === normalize(name) && entry.type === type
            && (type !== "poder" || ["geral", "classe"].includes(entry.category)));
        return entries.length ? [entries[0].uuid] : [];
    });
}

export async function specialOriginStep(catalog: CharacterCatalog, origin: string, context: BenefitContext, previous: SpecialOriginChoice | undefined,
    back: boolean, save: (choice: SpecialOriginChoice | undefined) => void, powerAccess: PowerAccess = {}) {
    const key = normalize(origin);
    const contextPower = (filter: (entry: CatalogEntry) => boolean) => powerCandidates(catalog, context.className, filter);
    const otherWorld = key === "de outro mundo";
    const formulas = key === "boticario";
    const tattoo = key === "tamalu";
    const initialSpell = key === "estudante da academia" || otherWorld || formulas || tattoo;
    const powerOptions = key === "futura lenda" ? contextPower(entry => entry.category === "classe")
        : key === "estandarte vivo" ? contextPower(entry => entry.category === "geral" && ["combate", "tormenta"].includes(normalize(entry.subtype)))
            : key === "menestrel" ? catalog.list(entry => entry.type === "poder" && normalize(entry.subtype) === "bardo"
                && songs.includes(normalize(musicName(entry.name)))) : [];
    const spellOptions = initialSpell ? catalog.list(entry => entry.type === "magia" && Number(entry.system.circulo) === 1
        && (otherWorld || tattoo || formulas || ["uni", "arc"].includes(entry.category))
        && (!formulas || !/especial|spec/i.test(String(entry.system.alcance ?? ""))
            && (entry.system.alcance !== "none" || Boolean(entry.system.area)))) : [];
    const spy = key === "espiao";
    if (!spy && !tattoo && !powerOptions.length && !spellOptions.length) { save(undefined); return "skip"; }
    const retained = previous?.origin === key ? previous : undefined;
    const spellByName = [...new Map(spellOptions.map(entry => [normalize(entry.name), entry])).values()];
    const powersByName = [...new Map(powerOptions.map(entry => [normalize(entry.name), entry])).values()];
    const options = spy ? [...context.skills.filter(skill => !["luta", "pont", "ofic"].includes(skill.value)), ...originTrades]
        : tattoo ? [...tattoos, ...spellCards(spellByName)]
            : initialSpell ? spellCards(spellByName)
                : entryOptions(powersByName).map((option, index) => {
                    const label = key === "menestrel" ? musicName(option.label) : option.label;
                    return { ...entryCard({ ...option, label }, powersByName[index]), name: label };
                });
    const limit = formulas ? 2 : 1;
    const label = spy ? "Perícia que pode usar Carisma" : tattoo ? "Benefício da tatuagem"
        : formulas ? "Fórmulas de poção" : initialSpell ? "Magia de 1º círculo" : "Poder da origem";
    const ordinaryRestrictions = benefitRestriction(powersByName, context);
    const classGrant = key === "futura lenda" ? classPowerGrant(key, context.className, context.classLevel ?? 1, context.level ?? 1) : undefined;
    const eligible = classGrant ? new Set(grantedClassPowerChoices(catalog, classGrant, context.level ?? 1,
        new Set(context.known), context.attrs, new Set(context.trained), { ...powerAccess, canCast: context.canCast }).map(entry => entry.uuid)) : undefined;
    const restrict = (id: string, selected: ReadonlySet<string>) => eligible
        ? eligible.has(id) ? undefined : "Os pré-requisitos deste poder ainda não foram cumpridos."
        : ordinaryRestrictions(id, selected);
    const attributes = ATTRIBUTE_KEYS.map(key => ({ value: key, label: ATTRIBUTES[key] }));
    return step({
        title: `Criar personagem · ${origin}`, back,
        content: `${otherWorld ? `${select("originForm", "Forma do efeito", [{ value: "habilidade", label: "Habilidade" }, { value: "tecnologia", label: "Tecnologia" }], retained?.form ?? "habilidade")}
            ${select("originAttribute", "Atributo-chave", attributes, retained?.attribute ?? "", { required: true })}
            <label><input type="checkbox" name="originMundane"${retained?.mundane ? " checked" : ""}> Efeito mundano</label>` : ""}
            ${cardPicker("specialOrigin", label, options, { selected: retained?.picks ?? [], limit }, powersByName.length > 0)}`,
        setup: root => wireCardPickers(root, { specialOrigin: restrict }),
        save(data) {
            save({ origin: key, picks: values(data, "specialOrigin"),
                ...(otherWorld ? { attribute: value(data, "originAttribute") as Attribute,
                    form: value(data, "originForm") === "tecnologia" ? "tecnologia" : "habilidade", mundane: data.has("originMundane") } : {}) });
        },
        validate(data) {
            const selected = new Set(values(data, "specialOrigin"));
            if (selected.size !== limit || [...selected].some(id => !options.some(option => option.value === id) || restrict(id, selected))) {
                return limit === 1 ? "Escolha um benefício disponível." : "Escolha duas fórmulas disponíveis.";
            }
            if (otherWorld && !ATTRIBUTE_KEYS.includes(value(data, "originAttribute") as Attribute)) return "Escolha o atributo-chave do efeito.";
        },
    });
}

export function specialOriginSummary(catalog: CharacterCatalog, choice: SpecialOriginChoice): string {
    const labels = choice.picks.map(id => catalog.entries.get(id)?.name ?? tattoos.find(option => option.value === id)?.label ?? "").filter(Boolean);
    if (choice.origin === "boticario") return `Fórmulas selecionadas: ${labels.join(", ")}.`;
    if (choice.origin === "de outro mundo") return `Efeito selecionado: ${labels.join(", ")} · ${choice.form} · ${choice.mundane ? "mundano" : "mágico"} · ${choice.attribute ? ATTRIBUTES[choice.attribute] : ""}.`;
    return labels.length ? `Benefício escolhido: ${labels.join(", ")}.` : "";
}
