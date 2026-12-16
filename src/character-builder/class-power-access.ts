import { classPowerGroup, normalize } from "./rules";
import type { School } from "@/especialista-em-escola";

export const ALMA_LIVRE = "alma livre";
export const ALMA_LIVRE_FLAG = "characterAlmaLivre";
export const CAVALEIRO_BANDIDO = "cavaleiro bandido";
export const ABANDONED_KNIGHT_ABILITIES = ["codigo de honra", "duelo"];
export const KOBOLD_TALENTS_FLAG = "characterKoboldTalentTiers";
export const KOBOLD_TALENTS = new Set(["amontoados", "armadilha terrivel", "diferentao", "ex-familiar", "o ousado", "os do fundo",
    "organizadinhos", "pestes oportunistas", "somos explosivos", "tatica de enxame"]);

export interface AlmaLivre {
    donor: string;
    used?: string;
}

export interface PowerAccess {
    almaLivre?: AlmaLivre;
    paladinDevotion?: boolean;
    canCast?: boolean;
    deity?: string;
    shieldProficiency?: boolean;
    specialistSchools?: readonly School[];
}

export function readAlmaLivre(value: unknown): AlmaLivre | undefined {
    if (!value || typeof value !== "object") return;
    const { donor, used } = value as Partial<AlmaLivre>;
    if (typeof donor === "string" && donor.trim()) return {
        donor: normalize(donor.trim()), ...(typeof used === "string" && used ? { used } : {}),
    };
}

export function almaLivreLevel(level: number): number {
    return Math.max(1, level - 4);
}

export interface ClassPowerGrant {
    donor?: string;
    level: number;
    otherThan?: string;
    powerPrefix?: string;
}

export function classPowerGrant(power: string, sourceClass: string, classLevel: number, level: number): ClassPowerGrant | undefined {
    switch (normalize(power)) {
        case "paladino do reino": return { donor: "cavaleiro", level: classLevel };
        case "cavaleiro sagrado": return { donor: "paladino", level: classLevel };
        case "diferentao": return { otherThan: classPowerGroup(sourceClass), level: Math.max(0, level - 4) };
        case "futura lenda": return { donor: classPowerGroup(sourceClass), level: classLevel };
        case "armadilha divina":
        case "dom de armadilheiro": return { donor: "cacador", level: classLevel, powerPrefix: "armadilha:" };
    }
}

// Devotos do Panteão não têm uma divindade específica para Cavaleiro Sagrado.
const paladinDeities = new Set(["azgher", "khalmyr", "lena", "lin-wu", "marah", "tanna-toh", "thyatis", "valkaria"]);

export function acceptsPaladins(name: string, minor?: { devotees: readonly string[] }): boolean {
    return minor ? minor.devotees.includes("paladino") : paladinDeities.has(normalize(name).replace(/\s+/g, "-"));
}
