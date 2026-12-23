import { describe, expect, it } from "vitest";
import { scelteDopoCollegamento } from "../../../supabase/functions/outlook-calendar-auth/scelteCalendari";

const calendari = [{ id: "p", name: "Principale", isDefaultCalendar: true }, { id: "c", name: "Cantieri" }];

describe("Outlook: ricollegare non cancella i calendari scelti", () => {
  it("primo collegamento: solo il predefinito", () => {
    expect(scelteDopoCollegamento(calendari, { primary_calendar_id: null, synced_calendar_ids: null })?.synced_calendar_ids).toEqual(["p"]);
  });
  it("ricollegato: restano le scelte, senza i calendari eliminati", () => {
    expect(scelteDopoCollegamento(calendari, { primary_calendar_id: "c", synced_calendar_ids: ["c", "p", "eliminato"] }))
      .toEqual({ primary_calendar_id: "c", primary_calendar_name: "Cantieri", synced_calendar_ids: ["c", "p"] });
  });
  it("altro account: nessuna scelta vale più, si riparte dal predefinito", () => {
    expect(scelteDopoCollegamento(calendari, { primary_calendar_id: "x", synced_calendar_ids: ["x"] })?.synced_calendar_ids).toEqual(["p"]);
  });
  it("nessun calendario: niente da scrivere", () => { expect(scelteDopoCollegamento([], null)).toBeNull(); });
});
