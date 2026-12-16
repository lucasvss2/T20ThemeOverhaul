import type { CatalogEntry } from "./catalog";
import { normalize } from "./rules";
import { BOOK_SPELLS } from "./spells-in-books";

type Book = keyof typeof BOOK_SPELLS;

const books: Record<Book, { pack: RegExp; source: RegExp }> = {
    jogoDoAno: { pack: /^Compendium\.tormenta20\.magias\.Item\./i, source: /\bjogo do ano\b/ },
    herois: { pack: /^Compendium\.[^.]+\.herois-de-arton\.Item\./i, source: /\bherois de arton\b/ },
    deuses: { pack: /^Compendium\.[^.]+\.deuses-de-arton\.Item\./i, source: /\bdeuses de arton\b/ },
    ameacas: { pack: /^Compendium\.[^.]+\.ameacas-de-arton\.Item\./i, source: /\bameacas de arton\b/ },
};

const bookNames = new Map(Object.entries(BOOK_SPELLS).flatMap(([book, names]) =>
    names.map(name => [normalize(name), { name, book: book as Book }] as const)));

// O compêndio nativo abrevia ou muda alguns nomes que o criador exibe como no livro.
const aliases: Readonly<Record<string, string>> = {
    "barragem elemental": "barragem elemental de vectorius",
    "colera do deus-sol": "colera de azgher",
    "cranio voador": "cranio voador de vladislav",
    "enxame rubro": "enxame rubro de ichabod",
    "globo da verdade": "globo da verdade de gwen",
    "lagrimas da deusa da magia": "lagrimas de wynna",
    "lanca ignea": "lanca ignea de aleph",
    "mao poderosa": "mao poderosa de talude",
    "relampago flamejante": "relampago flamejante de reynard",
    "seta infalivel": "seta infalivel de talude",
    "soco do mestre": "soco de arsenal",
    "talho invisivel": "talho invisivel de edauros",
};

const classifications: Readonly<Record<string, { tipo?: "arc" | "div" | "uni"; escola?: string }>> = {
    "alterar destino": { escola: "adv" },
    "buraco negro": { escola: "con" },
    "distracao fugaz": { tipo: "arc" },
    "engenho de mana": { tipo: "arc" },
    "projetar consciencia": { tipo: "uni" },
    "roubar a alma": { tipo: "uni" },
};

const creaturePacks = /\.(?:habilidades-ameacas|habilidades-de-criaturas|ameacas-livro-basico|bestiario-de-arton|chefes-finais-bestiario|parceiros(?:-bestiario)?)\.Item\./i;
const bookKey = (name: string) => {
    const key = normalize(name);
    return aliases[key] ?? key;
};

export function spellDisplayName(name: string): string {
    return bookNames.get(bookKey(name))?.name ?? name;
}

export function playerSpells(entries: Iterable<CatalogEntry>): CatalogEntry[] {
    const selected = new Map<string, { entry: CatalogEntry; priority: number }>();
    for (const entry of entries) {
        if (entry.type !== "magia" || creaturePacks.test(entry.uuid) || creaturePacks.test(entry.compendiumSource ?? "")) continue;
        const key = bookKey(entry.name);
        const rule = bookNames.get(key);
        if (!rule) continue;
        const book = books[rule.book];
        const priority = book.pack.test(entry.uuid) ? 3
            : book.pack.test(entry.compendiumSource ?? "") ? 2
                : book.source.test(normalize(entry.source)) ? 1 : 0;
        if (priority > (selected.get(key)?.priority ?? 0)) selected.set(key, { entry, priority });
    }
    return [...selected].map(([key, { entry }]) => {
        const classification = classifications[key];
        return classification ? { ...entry, category: classification.tipo ?? entry.category, system: { ...entry.system, ...classification } } : entry;
    });
}
