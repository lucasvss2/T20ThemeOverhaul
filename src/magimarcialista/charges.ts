export type Charge = "martial" | "arcane";
export type Charges = Record<Charge, number>;

function bounded(value: unknown, max: number): number {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.max(0, Math.min(max, Math.floor(value))) : 0;
}

export function normalizeCharges(saved: Partial<Charges> | undefined, charisma: number): Charges {
    const max = bounded(charisma, Number.MAX_SAFE_INTEGER);
    return { martial: bounded(saved?.martial, max), arcane: bounded(saved?.arcane, max) };
}

export function chargeUse(saved: Charges, charisma: number, { gain, spend }: { gain?: Charge; spend?: Charge }) {
    const remaining = normalizeCharges(saved, charisma);
    if (gain) remaining[gain] = bounded(remaining[gain] + 1, bounded(charisma, Number.MAX_SAFE_INTEGER));
    const empowered = remaining.martial > 0 && remaining.arcane > 0;
    const spent = !!spend && remaining[spend] > 0;
    if (spend && spent) remaining[spend]--;
    return { empowered, spent, remaining };
}
