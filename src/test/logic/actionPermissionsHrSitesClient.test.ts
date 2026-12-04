import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assignHrSitePeople,
  executeHrSiteCommand,
  fetchHrSitePeople,
  type HrSitePerson,
} from "@/lib/authorization/api";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mocks }));
const person = (i: number): HrSitePerson => ({
  id: `30000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  nome: "Nome",
  cognome: "Cognome",
  mansione: null,
  sede_id: null,
  attivo: true,
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockImplementation(() => {
    throw Error("Unexpected broad read/write fallback");
  });
});
describe("bounded HR site client", () => {
  it("sends only the command and fixed company, returning a minimal confirmation", async () => {
    mocks.rpc.mockResolvedValue({
      data: { ok: true, id: "site" },
      error: null,
    });
    expect(
      await executeHrSiteCommand("company", "aggiorna", "site", {
        nome: "Nuovo nome",
      }),
    ).toEqual({ id: "site" });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      "authorization_hr_site_command",
      {
        _company: "company",
        _command: "aggiorna",
        _id: "site",
        _payload: { nome: "Nuovo nome" },
      },
    );
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each([
    null,
    [],
    {},
    { ok: false, id: "site" },
    { ok: true, id: "other" },
    { ok: true, id: "site", private_notes: "secret" },
  ])("rejects an unconfirmed or broader command response %j", async (data) => {
    mocks.rpc.mockResolvedValue({ data, error: null });
    await expect(
      executeHrSiteCommand("company", "aggiorna", "site", { nome: "X" }),
    ).rejects.toThrow(/confermato/);
  });
  it("accepts a zero import count and rejects a fractional count", async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: { ok: true, imported: 0 }, error: null })
      .mockResolvedValueOnce({
        data: { ok: true, imported: 0.5 },
        error: null,
      });
    expect(await executeHrSiteCommand("company", "importa", null)).toEqual({
      imported: 0,
    });
    await expect(
      executeHrSiteCommand("company", "importa", null),
    ).rejects.toThrow(/confermato/);
  });
  it.each(["42501", "PT409", "PGRST202", "57014"])(
    "does not retry or fall back on %s",
    async (code) => {
      const error = { code, message: "Denied or unavailable" };
      mocks.rpc.mockResolvedValue({ data: null, error });
      await expect(
        executeHrSiteCommand("company", "crea", null, { nome: "Sede" }),
      ).rejects.toBe(error);
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(mocks.from).not.toHaveBeenCalled();
    },
  );
  it("sends the previous site for each selected person and accepts a no-op result", async () => {
    mocks.rpc.mockResolvedValue({
      data: { ok: true, changed: 0 },
      error: null,
    });
    expect(
      await assignHrSitePeople("company", "site", [
        { id: person(1).id, previous_sede_id: null },
      ]),
    ).toBe(0);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(
      "authorization_hr_site_assign",
      {
        _company: "company",
        _site: "site",
        _people: [{ id: person(1).id, previous_sede_id: null }],
      },
    );
  });
  it("bounds and deduplicates an assignment before the request", async () => {
    await expect(assignHrSitePeople("company", "site", [])).rejects.toThrow(
      /1000/,
    );
    await expect(
      assignHrSitePeople("company", "site", [
        { id: "same", previous_sede_id: null },
        { id: "same", previous_sede_id: null },
      ]),
    ).rejects.toThrow(/differenti/);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("rejects a response claiming to modify unselected people", async () => {
    mocks.rpc.mockResolvedValue({
      data: { ok: true, changed: 2 },
      error: null,
    });
    await expect(
      assignHrSitePeople("company", "site", [
        { id: person(1).id, previous_sede_id: null },
      ]),
    ).rejects.toThrow(/confermato/);
  });
  it("reads every bounded page with a strictly advancing cursor", async () => {
    mocks.rpc
      .mockResolvedValueOnce({
        data: {
          company_id: "company",
          people: Array.from({ length: 500 }, (_, i) => person(i + 1)),
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { company_id: "company", people: [person(501)] },
        error: null,
      });
    expect(await fetchHrSitePeople("company")).toHaveLength(501);
    expect(mocks.rpc.mock.calls[1]).toEqual([
      "authorization_hr_site_people",
      { _company: "company", _after: person(500).id, _limit: 500 },
    ]);
  });
  it.each([
    { company_id: "other", people: [person(1)] },
    { company_id: "company", people: [person(1), person(1)] },
    { company_id: "company", people: [{ ...person(1), salary: 1000 }] },
    { company_id: "company", people: [{ ...person(1), attivo: "yes" }] },
    {
      company_id: "company",
      people: Array.from({ length: 501 }, (_, i) => person(i + 1)),
    },
  ])(
    "rejects crossed, unbounded or confidential personnel payloads",
    async (data) => {
      mocks.rpc.mockResolvedValue({ data, error: null });
      await expect(fetchHrSitePeople("company")).rejects.toThrow(/non valido/);
      expect(mocks.from).not.toHaveBeenCalled();
    },
  );
  it("does not return partial personnel data after a later page fails", async () => {
    const error = { code: "57014" };
    mocks.rpc
      .mockResolvedValueOnce({
        data: {
          company_id: "company",
          people: Array.from({ length: 500 }, (_, i) => person(i + 1)),
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error });
    await expect(fetchHrSitePeople("company")).rejects.toBe(error);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
