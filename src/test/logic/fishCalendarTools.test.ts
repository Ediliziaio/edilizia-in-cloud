import { describe, it, expect, vi, beforeEach } from "vitest";
const state = vi.hoisted(() => ({ slots: vi.fn(), book: vi.fn() }));
vi.mock("../../../supabase/functions/_shared/calendarioPrenotazione", () => ({
  slotLiberiCalendario: (...args: any[]) => state.slots(...args),
  prenotaSuCalendario: (...args: any[]) => state.book(...args),
}));
import { fishCalendarTool } from "../../../supabase/functions/_shared/fishCalendarTools";
import { trovaContattoPerTelefono } from "../../../supabase/functions/_shared/ediliziaCustomerTools";
beforeEach(() => {
  state.slots.mockReset();
  state.book.mockReset();
});
describe("Fish uses the existing calendar booking engine", () => {
  it("scopes availability to the selected company and calendar", async () => {
    state.slots.mockResolvedValue({
      calendario: { id: "calendar-a" },
      slot: ["10:30", "14:00"],
    });
    const result = await fishCalendarTool(
      {},
      "company-a",
      "calendar-a",
      "+3902000001",
      "disponibilita",
      { data: "17/11/2026" },
    );
    expect(result).toMatchObject({ slot: ["10:30", "14:00"] });
    expect(state.slots).toHaveBeenCalledWith({}, "calendar-a", "2026-11-17", {
      companyId: "company-a",
    });
  });
  it("does not confirm a booking when the locked calendar reservation fails", async () => {
    const db: any = {
      from: () => ({
        select: () => ({
          eq: () => ({
            ilike: () => ({ limit: async () => ({ data: [] as unknown[] }) }),
          }),
        }),
      }),
    };
    state.book.mockResolvedValue({
      ok: false,
      motivo: "non_libero",
      messaggio: "Questo orario è stato appena preso.",
    });
    const result = await fishCalendarTool(
      db,
      "company-a",
      "calendar-a",
      "+3902000001",
      "fissa_appuntamento",
      { data: "2026-11-17", ora: "10:30", motivo: "Sopralluogo" },
    );
    expect(result.creato).toBe(false);
    expect(result.risposta).toContain("non è confermato");
    expect(state.book.mock.calls[0][1]).toMatchObject({
      companyId: "company-a",
      calendarId: "calendar-a",
      dataIso: "2026-11-17",
      ora: "10:30",
    });
  });
  it("does not identify a customer from a matching phone suffix alone", async () => {
    const db = (rows: any[]) =>
      ({
        from: () => ({
          select: () => ({
            eq: () => ({
              ilike: () => ({ limit: async () => ({ data: rows }) }),
            }),
          }),
        }),
      }) as any;
    expect(
      await trovaContattoPerTelefono(
        db([{ id: "wrong", phone: "+1202000001" }]),
        "company-a",
        "202000001",
        "+3902000001",
      ),
    ).toBeNull();
    expect(
      await trovaContattoPerTelefono(
        db([
          { id: "one", phone: "+3902000001" },
          { id: "two", phone: "+3902000001" },
        ]),
        "company-a",
        "202000001",
        "+3902000001",
      ),
    ).toBeNull();
  });
});

describe("Preferenze per i sopralluoghi", () => {
  const run = (params: Record<string, string>) =>
    fishCalendarTool({}, "c", "cal", "+3902000001", "disponibilita", {
      data: "2028-02-28",
      ...params,
    });
  it("trova la prima fascia nei cinque giorni e propone solo due orari", async () => {
    state.slots
      .mockResolvedValueOnce({ calendario: {}, slot: ["09:00", "13:00"] })
      .mockResolvedValueOnce({
        calendario: {},
        slot: ["18:00", "16:00", "14:30", "15:00", "14:30", "09:00"],
      });
    const result = await run({
      fascia: "pomeriggio",
      dalle: "14:30",
      entro: "16:00",
      prossimi_giorni: "si",
    });
    expect(result).toMatchObject({
      data: "2028-02-29",
      slot: ["14:30", "15:00", "16:00"],
      orari_pronuncia: ["le quattordici e mezza", "le quindici"],
    });
    expect(state.slots).toHaveBeenCalledTimes(2);
  });
  it("non allarga la ricerca senza permesso e si ferma dopo cinque giorni", async () => {
    state.slots.mockResolvedValue({ calendario: {}, slot: ["10:00"] });
    expect(await run({ fascia: "sera" })).toMatchObject({ trovato: false });
    expect(state.slots).toHaveBeenCalledTimes(1);
    await run({ fascia: "sera", prossimi_giorni: "si" });
    expect(state.slots).toHaveBeenCalledTimes(6);
  });
  it("non tratta un errore di rete come agenda piena", async () => {
    state.slots.mockRejectedValue(new Error("offline"));
    expect(await run({})).toMatchObject({ calendario_indisponibile: true });
  });
  it("rifiuta date impossibili e orari fuori fascia senza prenotare", async () => {
    await run({ data: "2027-02-29" });
    await run({ dalle: "14:00", entro: "13:00" });
    for (const ora of ["10:90", "10:00", "14:30 o 15:00"]) {
      expect(
        await fishCalendarTool(
          {},
          "c",
          "cal",
          "+3902000001",
          "fissa_appuntamento",
          { data: "2028-02-29", ora, fascia: "pomeriggio" },
        ),
      ).toMatchObject({ creato: false });
    }
    expect(state.slots).not.toHaveBeenCalled();
    expect(state.book).not.toHaveBeenCalled();
  });
  it("al conflitto propone alternative verificate senza riprenotare", async () => {
    state.book.mockResolvedValue({ ok: false, motivo: "non_libero" });
    state.slots.mockResolvedValue({
      calendario: {},
      slot: ["09:00", "14:00", "16:00"],
    });
    const db = {
      from: () => ({
        select: () => ({
          eq: () => ({
            ilike: () => ({ limit: async () => ({ data: [] as unknown[] }) }),
          }),
        }),
      }),
    };
    expect(
      await fishCalendarTool(
        db,
        "c",
        "cal",
        "+3902000001",
        "fissa_appuntamento",
        { data: "2028-02-29", ora: "14:00", fascia: "pomeriggio" },
      ),
    ).toMatchObject({ creato: false, conflitto: true, slot: ["16:00"] });
    expect(state.book).toHaveBeenCalledTimes(1);
  });
});
