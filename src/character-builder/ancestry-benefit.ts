import type { BenefitContext } from "./benefit-restrictions";
import { benefitRestriction } from "./benefit-restrictions";
import type { CatalogEntry, CharacterCatalog, ItemSource } from "./catalog";
import { cardPicker, descriptionText, entryCard, wireCardPickers, type CardOption } from "./cards";
import { escapeHtml, step } from "./dialog";
import { raceGrants } from "./race-options";
import { normalize } from "./rules";
import { canCastArcaneClass, isWynllaPower } from "@/atlas/wynlla-rules";

export interface AncestryBenefit {
    choice?: string;
    donor?: string;
    power?: string;
}

const DONOR = "builder:ancestry-donor";
const names: Record<string, string> = { osteon: "Memória Póstuma", yidishan: "Natureza Orgânica" };
const nonHumanoids = new Set(["aggelus", "duende", "eiradaan", "finntroll", "golem", "golem desperto", "glop", "kaijin", "kallyanach", "kappa", "kobold", "kobolds",
    "lamia", "lefou", "mashin", "medusa", "osteon", "salamandra", "satiro", "silfide", "soterrado", "sulfure", "suraggel", "trog", "trog anao", "vampiro", "ydishan", "yidishan"]);
const sizes: Record<string, string> = { goblin: "peq", hynne: "peq", nezumi: "peq", centauro: "gra", ceratops: "gra", galokk: "gra", manotauro: "gra", ogro: "gra" };

export const ancestryBenefitName = (race: CatalogEntry) => names[normalize(race.name).replace(/^ydishan$/, "yidishan")];
export const ancestryBenefitPower = (selection: AncestryBenefit): string | undefined => selection.choice === DONOR ? selection.power
    : selection.choice && !selection.choice.startsWith("skill:") ? selection.choice : undefined;
export const ancestryBenefitSkill = (selection: AncestryBenefit): string[] => selection.choice?.startsWith("skill:") ? [selection.choice.slice(6)] : [];

function donorPowers(catalog: CharacterCatalog, donor: CatalogEntry): CatalogEntry[] {
    return raceGrants(donor).flatMap(id => {
        const power = catalog.entries.get(id);
        return power?.category === "racial" ? [power] : [];
    });
}

function donorSize(catalog: CharacterCatalog, donor: CatalogEntry): string {
    const name = normalize(donor.name);
    const text = normalize([donor, ...donorPowers(catalog, donor)].map(entry => descriptionText(entry.system.description?.value)).join(" "));
    const size = text.match(/(?:seu tamanho e|possui tamanho) (minusculo|pequeno|medio|grande|enorme|colossal)\b/)?.[1];
    return (size && { minusculo: "min", pequeno: "peq", medio: "med", grande: "gra", enorme: "eno", colossal: "col" }[size])
        || sizes[name] || "med";
}

export function inheritedSize(catalog: CharacterCatalog, selection: AncestryBenefit): string | undefined {
    const donor = selection.choice === DONOR && selection.donor ? catalog.entries.get(selection.donor) : undefined;
    return donor ? donorSize(catalog, donor) : undefined;
}

function pick(title: string, field: string, label: string, options: CardOption[], selected: string | undefined,
    save: (id: string) => void, back: boolean) {
    return step({ title: `Criar personagem · ${title}`, back, setup: wireCardPickers,
        content: cardPicker(field, label, options, selected ?? "", options.some(option => Boolean(option.restriction))),
        save(data) { const id = data.get(field); if (typeof id === "string" && options.some(option => option.value === id && !option.restriction)) save(id); },
        validate(data) { if (!options.some(option => option.value === data.get(field) && !option.restriction)) return "Escolha uma opção disponível."; },
    });
}

export async function ancestryBenefitStep(race: CatalogEntry, selection: AncestryBenefit, powers: CatalogEntry[], context: BenefitContext, back: boolean) {
    const title = ancestryBenefitName(race);
    if (!title) return "skip" as const;
    const check = benefitRestriction(powers, context);
    const options: CardOption[] = [{ value: DONOR, label: "Habilidade de outra raça humanoide", description: "Herde uma habilidade racial e o tamanho da raça escolhida." },
        ...context.skills.map(skill => ({ value: `skill:${skill.value}`, label: `Treino em ${skill.label}`, source: "Perícia",
            group: "skill", restriction: check(`skill:${skill.value}`, new Set()) })),
        ...powers.map(entry => ({ ...entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry),
            restriction: check(entry.uuid, new Set()) ?? (isWynllaPower(entry) && (!context.canCast || !canCastArcaneClass(context.className))
                ? "Requer uma magia arcana de 1º círculo." : undefined) }))];
    return pick(title, "ancestryBenefit", "Benefício racial", options, selection.choice, id => {
        selection.choice = id;
        if (id !== DONOR) { delete selection.donor; delete selection.power; }
    }, back);
}

export async function ancestryDonorStep(catalog: CharacterCatalog, selection: AncestryBenefit, back: boolean) {
    if (selection.choice !== DONOR) return "skip" as const;
    const candidates = (await catalog.races()).filter(entry => {
        const name = normalize(entry.name);
        if (name === "humano" || nonHumanoids.has(name)) return false;
        const powers = donorPowers(catalog, entry);
        return powers.length && !powers.some(power => /(?:voce (?:e|se torna)|voces sao) (?:uma |criaturas? )*(?:do tipo )?(?:monstro|espirito|construto|morto-vivo)\b/.test(normalize(descriptionText(power.system.description?.value))));
    });
    const labels: Record<string, string> = { min: "Minúsculo", peq: "Pequeno", med: "Médio", gra: "Grande", eno: "Enorme", col: "Colossal" };
    return pick("Raça da herança", "ancestryDonor", "Raça humanoide", candidates.map(entry => ({
        value: entry.uuid, label: entry.name, source: entry.source, description: `Tamanho ${labels[donorSize(catalog, entry)]}. Você escolhe uma das habilidades raciais a seguir.`,
    })), selection.donor, id => {
        if (selection.donor !== id) delete selection.power;
        selection.donor = id;
    }, back);
}

export async function ancestryDonorPowerStep(catalog: CharacterCatalog, selection: AncestryBenefit, back: boolean) {
    if (selection.choice !== DONOR || !selection.donor) return "skip" as const;
    const donor = catalog.entries.get(selection.donor)!;
    return pick("Habilidade da herança", "ancestryPower", "Habilidade racial", donorPowers(catalog, donor).map(entry =>
        entryCard({ value: entry.uuid, label: entry.name, source: entry.source }, entry)), selection.power, id => { selection.power = id; }, back);
}

export function describeAncestryBenefit(item: ItemSource, race: CatalogEntry, selection: AncestryBenefit, catalog: CharacterCatalog, skillLabel: (key: string) => string) {
    const benefit = ancestryBenefitName(race);
    if (!benefit || normalize(item.name) !== normalize(benefit)) return;
    const [skill] = ancestryBenefitSkill(selection);
    const donor = selection.donor && catalog.entries.get(selection.donor)?.name;
    const power = catalog.entries.get(ancestryBenefitPower(selection) ?? "")?.name;
    const choice = skill ? `Treino em ${skillLabel(skill)}` : [power, donor].filter(Boolean).join(" · ");
    if (choice) item.system.description = { ...item.system.description, value: `<p><strong>Escolha da criação</strong> · ${escapeHtml(choice)}</p>${item.system.description?.value ?? ""}` };
}
