import { expect, it } from "vitest";
import { sezioniRiepilogo } from "../../../supabase/functions/task-riepilogo-email/sezioni";

const oggi = "2026-12-13";
const ieri = "2026-12-12T08:00:00Z";
const utente = { id: "anna", company_id: "a" };
const pref = { task_assigned_email: true, task_due_soon_email: true, task_overdue_email: true };
const riga = { assigned_to: "anna", company_id: "a", due_date: oggi, created_at: ieri };

it("non include nel riepilogo attività di altre aziende o persone", () => {
  const righe = [riga, { ...riga, company_id: "b" }, { ...riga, assigned_to: "leo" }];
  expect(sezioniRiepilogo(righe, utente, pref, oggi, ieri)).toEqual({
    scadute: [], oggiInScadenza: [riga], nuove: [],
  });
  expect(sezioniRiepilogo(righe, { ...utente, company_id: null }, pref, oggi, ieri)).toEqual({
    scadute: [], oggiInScadenza: [], nuove: [],
  });
});

it("usa una sola sezione abilitata anche per attività recenti e già scadute", () => {
  const scaduta = { ...riga, due_date: "2026-12-12" };
  expect(sezioniRiepilogo([scaduta], utente, pref, oggi, ieri)).toEqual({
    scadute: [scaduta], oggiInScadenza: [], nuove: [],
  });
  expect(sezioniRiepilogo([scaduta], utente, { ...pref, task_overdue_email: false }, oggi, ieri).nuove).toEqual([scaduta]);
  expect(sezioniRiepilogo([{ ...riga, due_date: null, created_at: "2026-12-12T08:15:00+01:00" }], utente, pref, oggi, ieri).nuove).toEqual([]);
});
