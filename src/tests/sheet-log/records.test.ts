import { describe, expect, it } from "vitest";
import { identifyRecords, indexLog, removeRecordIds, searchLog, type LogRecord } from "@/sheet-log/records";

const fixture: LogRecord = { ts: new Date(2026, 11, 12, 12).getTime(), label: "Perícia", detail: "Cura → 7", user: "Lucas", origin: "alteração manual", delta: 2 };

describe("pesquisa do log de fichas", () => {
    it("consulta o histórico completo e cruza campos sem depender de acentos ou maiúsculas", () => {
        const old = { ...fixture, id: "old", ts: fixture.ts - 60_000 };
        const recent = Array.from({ length: 340 }, (_, i) => ({ ...fixture, id: `new-${i}`, label: "PV", detail: "30 → 20", ts: fixture.ts + i }));
        const index = indexLog([{ id: "one", name: "Veldrik Sanner", records: [...recent, old] },
            { id: "two", name: "Aller", records: [{ ...fixture, id: "aller" }] }]);
        expect(searchLog(index, "  VELDRIK pericia  Lucas 12/12/2026 ").map(entry => entry.record.id)).toEqual(["old"]);
        expect(searchLog(index, "alteracao cura", "two").map(entry => entry.record.id)).toEqual(["aller"]);
        expect(searchLog(index, "")).toHaveLength(342);
    });

    it("mantém a identidade de linhas legadas idênticas após novas gravações e lotes sobrepostos", () => {
        const legacy = [fixture, { ...fixture }, { ...fixture }];
        const [first, second, third] = identifyRecords(legacy);
        const added = { ...fixture, id: "new" };
        const firstBatch = removeRecordIds([added, ...legacy], new Set([second!.id]));
        expect(firstBatch.map(row => row.id)).toEqual(["new", first!.id, third!.id]);
        expect(removeRecordIds(firstBatch, new Set([second!.id, third!.id])).map(row => row.id)).toEqual(["new", first!.id]);
    });
});
