import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assignHrSitePeople,
  executeHrSiteCommand,
  fetchHrSitePeople,
  fetchHrSiteReferences,
  fetchHrSitePosition,
  fetchHrSiteEditContext,
  type HrSitePerson,
  type HrSiteEditRecord,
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
  it("accepts only the independently editable group and rejects hidden GPS fields", async () => {
    const site: HrSiteEditRecord = {
      id: "site",
      nome: "Sede",
      indirizzo: null,
      citta: null,
      provincia: null,
      cap: null,
      attiva: true,
    };
    const abortSignal = vi.fn().mockResolvedValue({
      data: { company_id: "company", details: true, gps: false, site },
      error: null,
    });
    mocks.rpc.mockReturnValue({ abortSignal });
    expect(await fetchHrSiteEditContext("company", "site")).toEqual(site);
    abortSignal.mockResolvedValue({
      data: {
        company_id: "company",
        details: true,
        gps: false,
        site: { ...site, lat: 12 },
      },
      error: null,
    });
    await expect(fetchHrSiteEditContext("company", "site")).rejects.toThrow(
      /non validi/,
    );
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("keeps operational labels separate from configuration and paginates without partial results", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({
      id: person(i + 1).id,
      nome: `Sede ${i}`,
      attiva: true,
    }));
    mocks.rpc
      .mockResolvedValueOnce({
        data: { company_id: "company", purpose: "clock", rows },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { company_id: "company", purpose: "clock", rows: [] },
        error: null,
      });
    expect(await fetchHrSiteReferences("company", "clock")).toHaveLength(500);
    expect(mocks.rpc.mock.calls[1]).toEqual([
      "authorization_hr_site_references",
      {
        _company: "company",
        _purpose: "clock",
        _after: person(500).id,
        _limit: 500,
      },
    ]);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each([
    { company_id: "other", purpose: "clock", rows: [] },
    { company_id: "company", purpose: "hr", rows: [] },
    {
      company_id: "company",
      purpose: "clock",
      rows: [{ id: "s", nome: "Site", attiva: false }],
    },
    {
      company_id: "company",
      purpose: "clock",
      rows: [{ id: "s", nome: "Site", attiva: true, lat: 45 }],
    },
    {
      company_id: "company",
      purpose: "clock",
      rows: [
        { id: "s", nome: "Site", attiva: true },
        { id: "s", nome: "Site", attiva: true },
      ],
    },
  ])(
    "rejects reference data outside its requested context or public shape",
    async (data) => {
      mocks.rpc.mockResolvedValue({ data, error: null });
      await expect(fetchHrSiteReferences("company", "clock")).rejects.toThrow(
        /non validi/,
      );
    },
  );
  it("propagates reference denial without re-reading the protected table", async () => {
    const error = { code: "42501" };
    mocks.rpc.mockResolvedValue({ data: null, error });
    await expect(fetchHrSiteReferences("company", "hr")).rejects.toBe(error);
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("accepts zero coordinates and a minimal hint, rejecting coordinates in the response", async () => {
    const abortSignal = vi.fn().mockResolvedValue({
      data: {
        company_id: "company",
        in_sede: true,
        sede: { id: "site", nome: "Site" },
      },
      error: null,
    });
    mocks.rpc.mockReturnValue({ abortSignal });
    expect(await fetchHrSitePosition("company", 0, 0)).toEqual({
      in_sede: true,
      sede: { id: "site", nome: "Site" },
    });
    expect(mocks.rpc).toHaveBeenCalledWith("authorization_hr_site_position", {
      _company: "company",
      _lat: 0,
      _lng: 0,
    });
    abortSignal.mockResolvedValue({
      data: {
        company_id: "company",
        in_sede: true,
        sede: { id: "site", nome: "Site", lat: 0 },
      },
      error: null,
    });
    await expect(fetchHrSitePosition("company", 0, 0)).rejects.toThrow(
      /non valida/,
    );
  });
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
