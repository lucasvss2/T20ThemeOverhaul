import type { CatalogEntry } from "./catalog";

type BookPrice = readonly [compendium: number, published: number];

// Tibares de prata. As chaves identificam os documentos, inclusive versões de mesmo nome.
const corrections: Record<string, Record<string, BookPrice>> = {
    "tormenta20.equipamentos": {
        // Jogo do Ano, tabela 3-6.
        JgHtHH40AcZqCRg1: [30, 45], // Dente-de-Dragão
        LhaPpB6EoYJAoor7: [200, 500], // Carruagem
        MT4QgnaAwWgr4pet: [15, 30], // Baga-de-Fogo
        ZTL25EsE31e1WcTG: [15, 30], // Terra de Cemitério
        h01YOTRjSBEUROhl: [15, 45], // Ossos de Monstro
        j250fWNvySzrUnsg: [15, 45], // Saco de Sal
        ucdl25Utxqgj0F7y: [15, 45], // Musgo Púrpura
        w79bnyKbahOGaY1h: [0, 45], // Ramo Verdejante
        xBDLAT1D6cJp3Xgv: [50, 70], // Canoa
        y9YQu2wxYDpMEDtU: [15, 30], // Líquen Lilás
    },
    "tormenta20.equipamentos-magicos": {
        // Jogo do Ano, tabela 8-9.
        "02lvsZmWSfVanJi0": [0, 60_000], // Cajado da Destruição
        "0gjHApA2kZhUpeBc": [0, 30_000], // Azagaia dos Relâmpagos
        "1ZXiPXFQmdWUr51u": [0, 100_000], // Punhal Traiçoeiro (Punhal Sszzaazita)
        "7ZSpOEZBMbT3aVsO": [0, 45_000], // Lâmina da Luz
        "8BBFvJdLe3sCiX8f": [0, 200_000], // Vingadora Sagrada
        "8tAO6PDX7s5DJOiN": [0, 70_000], // Machado Silvestre
        LtG3azBFsLf4OkV1: [0, 180_000], // Cajado do Poder
        NGJkBqxukaxF9jza: [0, 50_000], // Florete Fugaz
        TlNcV8TJ62EXQMm8: [0, 60_000], // Cajado da Vida
        iFaZtyir56zrjir9: [0, 100_000], // Besta Explosiva
        jhdwYNYHEozyC6wy: [0, 45_000], // Maça do Terror
        nqrXpjRujHTalKhC: [0, 70_000], // Martelo dos Anões (Martelo de Doherimm)
        tZZb0i0i1eg3E6BJ: [0, 90_000], // Língua do Deserto
        uUp6qw8AnoR6igO1: [0, 45_000], // Lança Animalesca
        ykRLVOsNEnypuNUA: [0, 110_000], // Espada Sortuda
        zKL5mWuHBsXAm4Fy: [0, 30_000], // Espada Baronial
    },
    "tormenta20.pocoes": {
        // Jogo do Ano, tabela 8-12.
        cLTZXcoMq9C8oNpB: [30, 120], // Poção de Escudo da Fé (cena)
    },
    "suplementos-de-arton.ameacas-de-arton": {
        // Ameaças de Arton, tabela 3-3.
        K7IDmZypV0rJlN2Z: [0, 60], // Isca Putrefata
        W3H9u3b5VDfHOKpZ: [150, 30], // Veneno Batráquio
    },
    "suplementos-de-arton.deuses-de-arton": {
        // Deuses de Arton, tabela 1-3.
        JrpXntzLmJPOLVzb: [0, 3], // Tonsura
        wgPlSeKkAVvCeEpy: [0, 100], // Trombeta do Cruzado
        zsZXFZ8VG59A3csO: [3, 4], // Bolinho de Jade
    },
    "suplementos-de-arton.herois-de-arton": {
        // Heróis de Arton, tabelas 3-4, 3-10 e 3-12.
        "8ytZzUIZJc9YSG5O": [72, 12], // Camisolão
        AllOgocz27a2BfCQ: [20, 50], // Armação para Mochila
        MYCP5L97ecBAXXYv: [0, 300], // Violino Soprano
        Nm3VWCXj3K1wkHVp: [0, 600], // Varinha Armamentista
        SFxeeShNQSl7I10S: [0, 20], // Manjar de Sombras
        SXx2EMU0hWVGTfhg: [10_000, 100_000], // Armadura do Dragão Ancião
        bNrpWh8lxzxp6aae: [15_500, 15_000], // Cálice das Marés
    },
};

const checkedPacks = new Set([...Object.keys(corrections), "suplementos-de-arton.atlas-de-arton"]);
// Jogo do Ano, tabela 3-3. Estas quatro armas comuns têm preço indicado com um travessão.
const freeWeapons = new Set(["Bordão", "Clava", "Funda", "Tacape"]);

export function bookPrice(entry: CatalogEntry): number | null | undefined {
    const asCompendium = /^Compendium\.([^.]+\.[^.]+)\.(?:Item\.)?(\w+)$/;
    const official = asCompendium.exec(entry.uuid);
    const imported = official ? null : asCompendium.exec(entry.compendiumSource ?? "");
    const source = official ?? imported;
    if (!source) return;
    const [, pack, id] = source;
    const correction = corrections[pack]?.[id];
    const raw = entry.system.preco;
    if (correction && (official || Number(raw) === correction[0])) return correction[1];
    // Os compêndios também usam zero para artefatos, itens de origem e ataques auxiliares.
    if (official && raw === 0 && checkedPacks.has(pack)
        && !(pack === "tormenta20.equipamentos" && entry.type === "arma" && freeWeapons.has(entry.name))) return null;
}
