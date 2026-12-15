export const MAGIMARCIAL_SCHOOLS_FLAG = "magimarcialistaEscolas";
export const CHARACTER_SCHOOLS_FLAG = "characterSpellSchools";

export const SCHOOLS = {
    abj: "Abjuração", adv: "Adivinhação", con: "Convocação", enc: "Encantamento",
    evo: "Evocação", ilu: "Ilusão", nec: "Necromancia", tra: "Transmutação",
};

export function validSchools(schools: unknown): string[] {
    return Array.isArray(schools) ? [...new Set(schools.filter(school => typeof school === "string" && Object.hasOwn(SCHOOLS, school)))] : [];
}
