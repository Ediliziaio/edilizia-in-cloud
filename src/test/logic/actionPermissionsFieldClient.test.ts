import { beforeEach, expect, it, vi } from "vitest";
import {
  leggiFasiCommessa,
  chiaveFasiCommessa,
} from "@/lib/campo/fasiCommessa";
const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from } }));
beforeEach(() => {
  vi.clearAllMocks();
});
it("keeps the shared report/detail cache shape through the canonical operational read", async () => {
  rpc.mockResolvedValue({
    data: [
      {
        id: "p",
        name: "Posa",
        status: "in_corso",
        percentuale: 42,
        end_date: "2026-12-10",
      },
    ],
    error: null,
  });
  expect(await leggiFasiCommessa("order")).toEqual([
    {
      id: "p",
      name: "Posa",
      status: "in_corso",
      percentuale: 42,
      end_date: "2026-12-10",
    },
  ]);
  expect(rpc).toHaveBeenCalledWith("authorization_field_phases", {
    _order: "order",
  });
  expect(from).not.toHaveBeenCalled();
  expect(chiaveFasiCommessa("order")).toEqual(["campo-fasi-commessa", "order"]);
});
it("preserves empty phase lists and the old nullable-value normalization", async () => {
  rpc.mockResolvedValueOnce({ data: [], error: null });
  expect(await leggiFasiCommessa("order")).toEqual([]);
  rpc.mockResolvedValueOnce({
    data: [
      { id: "p", name: null, status: null, percentuale: null, end_date: null },
    ],
    error: null,
  });
  expect(await leggiFasiCommessa("order")).toEqual([
    {
      id: "p",
      name: "",
      status: "da_iniziare",
      percentuale: 0,
      end_date: null,
    },
  ]);
});
it("does not fall back to a broader raw read after an authorization error", async () => {
  const denied = {
    code: "42501",
    message: "Non puoi consultare queste fasi operative.",
  };
  rpc.mockResolvedValue({ data: null, error: denied });
  await expect(leggiFasiCommessa("order")).rejects.toEqual(denied);
  expect(from).not.toHaveBeenCalled();
});
it("does not hide network failures as a successful empty list", async () => {
  const failed = new Error("Connessione interrotta");
  rpc.mockRejectedValue(failed);
  await expect(leggiFasiCommessa("order")).rejects.toBe(failed);
});
it.each(
  [null, {}, [{ id: "p" }, { id: "p" }], [null]].map((data) => ({ data })),
)("rejects a malformed or duplicate projection %j", async ({ data }) => {
  rpc.mockResolvedValue({ data, error: null });
  await expect(leggiFasiCommessa("order")).rejects.toThrow(
    /Risposta delle fasi/,
  );
});

import {
  chiaveSottofasiCommessa,
  leggiSottofasiCommessa,
  leggiQuantitaSottofasi,
} from "@/lib/campo/sottofasiCommessa";

it("normalizes the shared subphase DTO without widening to a raw table", async () => {
  rpc.mockResolvedValue({
    data: [
      {
        id: "s",
        phase_id: "p",
        name: "Posa",
        position: 2,
        peso: 0,
        fatta: false,
        percentuale: 35,
      },
    ],
    error: null,
  });
  const rows = await leggiSottofasiCommessa("order");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    id: "s",
    phase_id: "p",
    name: "Posa",
    position: 2,
    peso: 1,
    percentuale: 35,
    quantita_fatta: null,
  });
  expect(rpc).toHaveBeenCalledWith("authorization_field_subphases", {
    _order: "order",
  });
  expect(chiaveSottofasiCommessa("order")).toEqual([
    "campo-sottofasi",
    "commessa",
    "order",
  ]);
  expect(from).not.toHaveBeenCalled();
});
it("preserves quantities and units in the report map without financial fields", async () => {
  rpc.mockResolvedValue({
    data: [{ subphase_id: "s", quantita: 2.5, unita: "m²" }],
    error: null,
  });
  expect(await leggiQuantitaSottofasi("order")).toEqual(
    new Map([["s", { quantita: 2.5, unita: "m²" }]]),
  );
  expect(rpc).toHaveBeenCalledWith("authorization_field_quantities", {
    _order: "order",
  });
  expect(from).not.toHaveBeenCalled();
});
it.each([
  { name: "subphases", read: leggiSottofasiCommessa },
  { name: "quantities", read: leggiQuantitaSottofasi },
])(
  "propagates $name denials and transport errors instead of showing an empty success",
  async ({ read }) => {
    const denied = { code: "42501", message: "Assegnazione revocata" };
    rpc.mockResolvedValueOnce({ data: null, error: denied });
    await expect(read("order")).rejects.toBe(denied);
    const disconnected = new Error("Connessione interrotta");
    rpc.mockRejectedValueOnce(disconnected);
    await expect(read("order")).rejects.toBe(disconnected);
    expect(from).not.toHaveBeenCalled();
  },
);
it.each(
  [
    null,
    {},
    [{}],
    [{ id: "s", phase_id: null }],
    [
      { id: "s", phase_id: "p" },
      { id: "s", phase_id: "q" },
    ],
  ].map((data) => ({ data })),
)("rejects malformed or duplicate subphase responses %j", async ({ data }) => {
  rpc.mockResolvedValue({ data, error: null });
  await expect(leggiSottofasiCommessa("order")).rejects.toThrow(
    /Risposta delle sottofasi/,
  );
});
it.each(
  [
    null,
    {},
    [{ subphase_id: "s", quantita: "5", unita: "m" }],
    [{ subphase_id: "s", quantita: -1, unita: "m" }],
    [{ subphase_id: "s", quantita: 1, unita: 4 }],
    [
      { subphase_id: "s", quantita: 1, unita: null },
      { subphase_id: "s", quantita: 2, unita: null },
    ],
  ].map((data) => ({ data })),
)("rejects malformed quantity responses %j", async ({ data }) => {
  rpc.mockResolvedValue({ data, error: null });
  await expect(leggiQuantitaSottofasi("order")).rejects.toThrow(
    /Risposta delle quantità/,
  );
});

import {
  fetchAuthorizationFieldProgress,
  fetchAuthorizationFieldProgressSubphases,
  fetchAuthorizationPipelines,
  updateAuthorizationFieldState,
} from "@/lib/authorization/api";
it("sends only the bounded field state intent and preserves the server confirmation", async () => {
  rpc.mockResolvedValue({
    data: { kind: "phase", id: "p", complete: true },
    error: null,
  });
  expect(await updateAuthorizationFieldState("phase", "p", true)).toBe(true);
  expect(rpc).toHaveBeenCalledWith("authorization_field_state_command", {
    _kind: "phase",
    _id: "p",
    _complete: true,
  });
  expect(from).not.toHaveBeenCalled();
});
it("propagates state denials and transport errors without a raw write fallback", async () => {
  const denied = { code: "42501", message: "Riapertura non consentita" };
  rpc.mockResolvedValueOnce({ data: null, error: denied });
  await expect(
    updateAuthorizationFieldState("subphase", "s", false),
  ).rejects.toBe(denied);
  const offline = new Error("offline");
  rpc.mockRejectedValueOnce(offline);
  await expect(
    updateAuthorizationFieldState("subphase", "s", false),
  ).rejects.toBe(offline);
  expect(from).not.toHaveBeenCalled();
});
it.each([
  null,
  [],
  {},
  { id: "other", kind: "phase", complete: true },
  { id: "p", kind: "subphase", complete: true },
  { id: "p", kind: "phase", complete: "true" },
])("rejects an invalid field state confirmation %j", async (data) => {
  rpc.mockResolvedValue({ data, error: null });
  await expect(
    updateAuthorizationFieldState("phase", "p", true),
  ).rejects.toThrow(/Conferma dello stato/);
});
it("preserves the progress DTO and sends only bounded company/order/cursor parameters", async () => {
  rpc.mockResolvedValue({
    data: {
      rows: [
        {
          id: "p",
          order_id: "o",
          position: 0,
          name: "Posa",
          status: "in_corso",
          percentuale: 42,
        },
      ],
      next: { id: "p", position: 0 },
    },
    error: null,
  });
  const page = await fetchAuthorizationFieldProgress("company", "o");
  expect(page.rows[0]).toMatchObject({
    id: "p",
    order_id: "o",
    name: "Posa",
    status: "in_corso",
    percentuale: 42,
    notes: null,
  });
  expect(page.next).toEqual({ id: "p", position: 0 });
  expect(rpc).toHaveBeenCalledWith("authorization_field_progress", {
    _company: "company",
    _order: "o",
    _after_position: null,
    _after_id: null,
    _limit: 1000,
  });
  expect(from).not.toHaveBeenCalled();
});
it("propagates progress read denials without querying raw phases", async () => {
  const denied = { code: "42501", message: "Assegnazione revocata" };
  rpc.mockResolvedValue({ data: null, error: denied });
  await expect(fetchAuthorizationFieldProgress("company")).rejects.toBe(denied);
  expect(from).not.toHaveBeenCalled();
});
it.each([
  { rows: [{ id: "p", order_id: "foreign", position: 1 }], next: null },
  { rows: [{ id: "p", order_id: "o", position: 0 }], next: null },
  { rows: [], next: null },
  {
    rows: [
      { id: "r", order_id: "o", position: 2 },
      { id: "q", order_id: "o", position: 1 },
    ],
    next: null,
  },
])(
  "rejects stale, foreign or non-advancing continuation pages %j",
  async (data) => {
    rpc.mockResolvedValue({ data, error: null });
    await expect(
      fetchAuthorizationFieldProgress("company", "o", { id: "p", position: 0 }),
    ).rejects.toThrow(/Risposta dell’avanzamento/);
    expect(from).not.toHaveBeenCalled();
  },
);
it("keeps abort and the bounded cursor on a valid phase continuation", async () => {
  const signal = new AbortController().signal;
  const abortSignal = vi.fn().mockResolvedValue({
    data: { rows: [{ id: "q", order_id: "o", position: 0 }], next: null },
    error: null,
  });
  rpc.mockReturnValue({ abortSignal });
  const page = await fetchAuthorizationFieldProgress(
    "company",
    "o",
    { id: "p", position: 0 },
    signal,
  );
  expect(page.rows.map((row) => row.id)).toEqual(["q"]);
  expect(abortSignal).toHaveBeenCalledWith(signal);
  expect(rpc).toHaveBeenCalledWith("authorization_field_progress", {
    _company: "company",
    _order: "o",
    _after_id: "p",
    _after_position: 0,
    _limit: 1000,
  });
});
it.each(
  [
    null,
    { rows: [], next: { id: "p", position: 0 } },
    {
      rows: [{ id: "p", order_id: "o", position: 0 }],
      next: { id: "other", position: 0 },
    },
    {
      rows: [
        { id: "p", order_id: "o", position: 0 },
        { id: "p", order_id: "o", position: 0 },
      ],
      next: null,
    },
    { rows: [{ id: "p", order_id: "o", position: "0" }], next: null },
  ].map((data) => ({ data })),
)("rejects malformed or inconsistent progress pages %j", async ({ data }) => {
  rpc.mockResolvedValue({ data, error: null });
  await expect(fetchAuthorizationFieldProgress("company")).rejects.toThrow(
    /Risposta dell’avanzamento/,
  );
});
it("loads only pipeline selector metadata for the chosen company and preserves cancellation", async () => {
  const signal = new AbortController().signal;
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    abortSignal: vi.fn(),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockReturnValue(query);
  query.abortSignal.mockResolvedValue({
    data: [{ id: "pipeline", name: "Vendite", secret: "not projected" }],
    error: null,
  });
  from.mockReturnValue(query);
  expect(await fetchAuthorizationPipelines("company", signal)).toEqual([
    { id: "pipeline", name: "Vendite" },
  ]);
  expect(from).toHaveBeenCalledWith("marketing_pipelines");
  expect(query.select).toHaveBeenCalledWith("id,name");
  expect(query.eq).toHaveBeenCalledWith("company_id", "company");
  expect(query.abortSignal).toHaveBeenCalledWith(signal);
  expect(rpc).not.toHaveBeenCalled();
});
it("does not replace a failed pipeline selector with an unrestricted empty list", async () => {
  const denied = { code: "42501", message: "denied" };
  const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn() };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockResolvedValue({ data: null, error: denied });
  from.mockReturnValue(query);
  await expect(fetchAuthorizationPipelines("company")).rejects.toBe(denied);
});

import { leggiSottofasiAvanzamento } from "@/lib/campo/sottofasiCommessa";
it("reads more than a thousand shown parents in sequential bounded batches", async () => {
  const phaseIds = Array.from({ length: 1001 }, (_, i) => "p" + i);
  rpc
    .mockResolvedValueOnce({
      data: {
        rows: [{ id: "s-first", phase_id: "p0", position: 0 }],
        next: null,
      },
      error: null,
    })
    .mockResolvedValueOnce({
      data: {
        rows: [{ id: "s-last", phase_id: "p1000", position: 0 }],
        next: null,
      },
      error: null,
    });
  expect(
    (await leggiSottofasiAvanzamento("company", phaseIds)).map((row) => row.id),
  ).toEqual(["s-first", "s-last"]);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc.mock.calls[0][1]._phases).toEqual(phaseIds.slice(0, 1000));
  expect(rpc.mock.calls[1][1]._phases).toEqual(["p1000"]);
  expect(rpc.mock.calls[1][1]._after_id).toBeNull();
});
it("does not return a partial checklist when a later parent batch is denied", async () => {
  const denied = { code: "42501", message: "revoked" };
  rpc
    .mockResolvedValueOnce({
      data: { rows: [{ id: "s", phase_id: "p0", position: 0 }], next: null },
      error: null,
    })
    .mockResolvedValueOnce({ data: null, error: denied });
  await expect(
    leggiSottofasiAvanzamento(
      "company",
      Array.from({ length: 1001 }, (_, i) => "p" + i),
    ),
  ).rejects.toBe(denied);
  expect(from).not.toHaveBeenCalled();
});
it("loads every progress child page without raw fallbacks or changing the normalized checklist", async () => {
  rpc
    .mockResolvedValueOnce({
      data: {
        rows: [
          { id: "s-a", phase_id: "p", position: 0, name: "Posa", fatta: true },
        ],
        next: { id: "s-a", position: 0 },
      },
      error: null,
    })
    .mockResolvedValueOnce({
      data: {
        rows: [
          {
            id: "s-b",
            phase_id: "p",
            position: 1,
            name: "Finitura",
            fatta: false,
          },
        ],
        next: null,
      },
      error: null,
    });
  const rows = await leggiSottofasiAvanzamento("company", ["p"]);
  expect(rows.map((row) => ({ id: row.id, fatta: row.fatta }))).toEqual([
    { id: "s-a", fatta: true },
    { id: "s-b", fatta: false },
  ]);
  expect(rpc).toHaveBeenNthCalledWith(
    2,
    "authorization_field_progress_subphases",
    {
      _company: "company",
      _phases: ["p"],
      _after_position: 0,
      _after_id: "s-a",
      _limit: 1000,
    },
  );
  expect(from).not.toHaveBeenCalled();
});
it("rejects a repeated continuation instead of creating an incomplete or duplicated checklist", async () => {
  const response: { data: unknown; error: null } = {
    data: {
      rows: [{ id: "s", phase_id: "p", position: 0 }],
      next: { id: "s", position: 0 },
    },
    error: null,
  };
  rpc.mockResolvedValue(response);
  await expect(leggiSottofasiAvanzamento("company", ["p"])).rejects.toThrow(
    /non coerente/,
  );
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(from).not.toHaveBeenCalled();
});
it("discards a continued checklist if its remaining rows disappear after a revocation", async () => {
  rpc
    .mockResolvedValueOnce({
      data: {
        rows: [{ id: "s", phase_id: "p", position: 0 }],
        next: { id: "s", position: 0 },
      },
      error: null,
    })
    .mockResolvedValueOnce({ data: { rows: [], next: null }, error: null });
  await expect(leggiSottofasiAvanzamento("company", ["p"])).rejects.toThrow(
    /non coerente/,
  );
  expect(from).not.toHaveBeenCalled();
});
it("rejects children outside the requested parents and a failed later page without retaining partial rows", async () => {
  rpc.mockResolvedValueOnce({
    data: { rows: [{ id: "s", phase_id: "other", position: 0 }], next: null },
    error: null,
  });
  await expect(
    fetchAuthorizationFieldProgressSubphases("company", ["p"]),
  ).rejects.toThrow(/Risposta delle sottofasi/);
  rpc.mockResolvedValueOnce({
    data: {
      rows: [{ id: "s", phase_id: "p", position: 0 }],
      next: { id: "s", position: 0 },
    },
    error: null,
  });
  const denied = { code: "42501", message: "revoked" };
  rpc.mockResolvedValueOnce({ data: null, error: denied });
  await expect(leggiSottofasiAvanzamento("company", ["p"])).rejects.toBe(
    denied,
  );
  expect(from).not.toHaveBeenCalled();
});
it("does not turn empty parent lists into a company-wide query and propagates abort signals", async () => {
  expect(await leggiSottofasiAvanzamento("company", [])).toEqual([]);
  expect(rpc).not.toHaveBeenCalled();
  const signal = new AbortController().signal,
    abortSignal = vi
      .fn()
      .mockResolvedValue({ data: { rows: [], next: null }, error: null });
  rpc.mockReturnValue({ abortSignal });
  await fetchAuthorizationFieldProgressSubphases(
    "company",
    ["p", "p"],
    null,
    signal,
  );
  expect(abortSignal).toHaveBeenCalledWith(signal);
  expect(rpc).toHaveBeenCalledWith("authorization_field_progress_subphases", {
    _company: "company",
    _phases: ["p"],
    _after_position: null,
    _after_id: null,
    _limit: 1000,
  });
});
