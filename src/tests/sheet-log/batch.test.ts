import { afterEach, expect, it, vi } from "vitest";
import { MODULE_ID } from "@/constants";
import { setupSheetLog } from "@/sheet-log";
import { openLogBrowser } from "@/sheet-log/browser";
import { indexLog, type LogRecord } from "@/sheet-log/records";

vi.mock("@/sheet-log/browser", () => ({ openLogBrowser: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

it("serializa a exclusão solicitada por outro GM com novos registros e preserva as demais páginas", async () => {
    const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
    const on = (event: string, callback: (...args: unknown[]) => void) => {
        handlers.set(event, [...(handlers.get(event) ?? []), callback]);
    };
    const fire = (event: string, ...args: unknown[]) => handlers.get(event)?.forEach(handler => handler(...args));
    const primary = { id: "gm1", name: "GM1", isGM: true, active: true };
    const secondary = { id: "gm2", name: "GM2", isGM: true, active: true };
    const pages: JournalEntryPage[] = [];
    const journal = { id: "journal", pages: { contents: pages, get: (id: string) => pages.find(page => page.id === id) } };
    let maintenance: { render: () => void } | undefined;
    const world = { user: secondary, users: { contents: [primary, secondary], get: (id: string) => world.users.contents.find(user => user.id === id) },
        journal: { get: () => journal, getName: () => journal },
        settings: { register: vi.fn(), get: vi.fn(), registerMenu: (_scope: string, _key: string, data: { type: new () => { render: () => void } }) => { maintenance = new data.type(); } },
    };
    const entriesPath = `flags.${MODULE_ID}.entries`;
    const requestsPath = `flags.${MODULE_ID}.sheetLogDeleteRequests.`;

    function makePage(id: string, name: string, initial: LogRecord[]) {
        const flags = { actorId: id, entries: initial, sheetLogDeleteRequests: {} as Record<string, string[]> };
        const page = { parent: journal, id, name, type: "text", flags: { [MODULE_ID]: flags }, text: { content: "" },
            update: async (changes: Record<string, unknown>) => {
                for (const [key, value] of Object.entries(changes)) {
                    if (key === entriesPath) flags.entries = value as LogRecord[];
                    if (key === "text.content") page.text.content = String(value);
                    if (key.startsWith(requestsPath)) {
                        const part = key.slice(requestsPath.length);
                        if (part.startsWith("-=")) delete flags.sheetLogDeleteRequests[part.slice(2)];
                        else flags.sheetLogDeleteRequests[part] = value as string[];
                    }
                }
                fire("updateJournalEntryPage", page, changes, {}, world.user.id);
            },
        };
        return page;
    }

    const legacy = { ts: 1_800_000_000_000, user: "GM2", origin: "alteração manual", label: "PV", detail: "Excluir 20 → 16", delta: -4 };
    const chosen = makePage("veldrik", "Veldrik", [legacy, { ...legacy, detail: "Preservar 16 → 15" }]);
    const other = makePage("aller", "Aller", [{ ...legacy }]);
    journal.pages.contents.push(chosen, other);
    vi.stubGlobal("Hooks", { on, once: on });
    vi.stubGlobal("FormApplication", class { render() {} });
    vi.stubGlobal("game", world);
    let nextId = 0;
    vi.stubGlobal("randomID", () => `mock-${nextId++}`);
    setupSheetLog();
    maintenance!.render();
    const browser = vi.mocked(openLogBrowser).mock.lastCall![0];
    const selected = indexLog(browser.pages()).filter(entry => entry.pageId === "veldrik" && entry.record.detail.startsWith("Excluir"));

    expect(await browser.erase(selected)).toEqual({ accepted: [selected[0]!.key], failed: 0 });
    expect(chosen.flags[MODULE_ID].entries).toHaveLength(2);
    world.user = primary;
    fire("updateActor", { id: "veldrik", name: "Veldrik", type: "character" }, { system: { attributes: { pv: { value: 2 } } } },
        { [`${MODULE_ID}.sheetLogSnapshot`]: { "system.attributes.pv.value": 3 } }, primary.id);
    fire("userConnected", primary, true);

    await vi.waitFor(() => expect(chosen.flags[MODULE_ID].sheetLogDeleteRequests).toEqual({}));
    expect(chosen.flags[MODULE_ID].entries.map(record => record.detail)).toEqual(["3 → 2 (-1)", "Preservar 16 → 15"]);
    expect(chosen.text.content).toContain("3 → 2 (-1)");
    expect(chosen.text.content).not.toContain("Excluir");
    expect(other.flags[MODULE_ID].entries).toEqual([legacy]);
});
