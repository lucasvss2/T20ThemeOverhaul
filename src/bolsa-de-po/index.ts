import { registerUpgradeMana, upgradeDiscount } from "@/_shared/spell-upgrade-discounts";
import { norm } from "@/inspiracao/format";

const SCHOOLS = ["enc", "ilu"];

export function computeBolsaDiscount(aprimoramentoCost: number): number {
    return upgradeDiscount(Math.floor(aprimoramentoCost), [2]);
}

export function isEncIluSpell(item: { type?: string; system?: { escola?: string } } | null | undefined): boolean {
    return !!item && item.type === "magia" && SCHOOLS.includes(item.system?.escola ?? "");
}

interface ItemLike {
    type?: string;
    name?: string;
    areEffectsSuppressed?: boolean;
    system?: { equipado?: unknown; equipped?: unknown; equipado2?: { slot?: number } };
}

interface BolsaActor { items?: { contents: ItemLike[] } }

export function hasBolsaDePo(actor: BolsaActor | null | undefined): boolean {
    return (actor?.items?.contents ?? []).some(item => {
        if (item.type !== "equipamento" || !norm(item.name).includes("bolsa de po")) return false;
        if (typeof item.areEffectsSuppressed === "boolean") return !item.areEffectsSuppressed;
        const sys = item.system;
        return !!(sys?.equipado || sys?.equipped || (sys?.equipado2?.slot ?? 0) > 0);
    });
}

export function setupBolsaDePo(): void {
    registerUpgradeMana("Bolsa de Pó", item => isEncIluSpell(item) && hasBolsaDePo(item.actor as BolsaActor | undefined) ? 2 : 0);
}
