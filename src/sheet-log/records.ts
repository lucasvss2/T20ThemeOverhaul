import { dayKey } from "./format";

export interface LogRecord {
    id?: string;
    ts: number;
    user: string;
    origin: string;
    label: string;
    detail: string;
    delta: number | null;
}

export type IdentifiedRecord = LogRecord & { id: string };
export interface LogPageRecords { id: string; name: string; records: readonly LogRecord[] }
export interface LogResult { key: string; pageId: string; character: string; record: IdentifiedRecord }
interface IndexedLogResult extends LogResult { searchText: string }

/** Legacy entries are oldest-indexed so that a prepend cannot change their identity. */
export function identifyRecords(records: readonly LogRecord[]): IdentifiedRecord[] {
    return records.map((record, index) => record.id
        ? record as IdentifiedRecord
        : { ...record, id: `legacy:${records.length - index - 1}:${record.ts}` });
}

export function removeRecordIds(records: readonly LogRecord[], ids: ReadonlySet<string>): IdentifiedRecord[] {
    return identifyRecords(records).filter(record => !ids.has(record.id));
}

function normalize(text: string): string {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function indexLog(pages: readonly LogPageRecords[]): IndexedLogResult[] {
    return pages.flatMap(page =>
        identifyRecords(page.records).map(record => ({
            key: `${page.id}/${record.id}`, pageId: page.id, character: page.name, record,
            searchText: normalize([page.name, record.user, record.label, record.detail, record.origin, dayKey(record.ts)].join(" ")),
        })),
    ).sort((a, b) => b.record.ts - a.record.ts);
}

export function searchLog(index: readonly IndexedLogResult[], query: string, pageId = ""): LogResult[] {
    const words = normalize(query).trim().split(/\s+/).filter(Boolean);
    return index.filter(entry => (!pageId || entry.pageId === pageId) && words.every(word => entry.searchText.includes(word)));
}
