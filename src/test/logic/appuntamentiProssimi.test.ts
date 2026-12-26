import { expect, it } from "vitest";
import { contaAppuntamentiProssimi } from "../../../supabase/functions/_shared/appuntamentiProssimi";
import { DbFinto } from "../helpers/dbFinto";
import { clienteSevero } from "../helpers/clienteSevero";

const riga = (appointment_date: string, appointment_time: string | null, altro = {}) =>
  ({ company_id: "a", appointment_date, appointment_time, cancelled_at: null as string | null, is_blocked_slot: false, ...altro });

it("conta le prossime 48 ore in ora italiana, senza annullati, blocchi e altre aziende", async () => {
  // 23:30 UTC del 25 = 00:30 del 26 in Italia.
  const adesso = new Date("2026-12-25T23:30:00Z");
  const db = new DbFinto({ appointments: [
    riga("2026-12-26", "09:00:00"), riga("2026-12-28", "00:30:00"), riga("2026-12-27", null),
    riga("2026-12-25", "23:45:00"), riga("2026-12-26", "00:10:00"), riga("2026-12-28", "09:00:00"),
    riga("2026-12-26", "10:00:00", { cancelled_at: "2026-12-20T00:00:00Z" }),
    riga("2026-12-26", "10:00:00", { is_blocked_slot: true }), riga("2026-12-26", "10:00:00", { company_id: "b" }),
  ] });
  expect(await contaAppuntamentiProssimi(clienteSevero(db) as never, "a", adesso)).toBe(3);
  db.erroriProssimi["appointments:select"] = "guasto";
  await expect(contaAppuntamentiProssimi(db.client, "a", adesso)).rejects.toThrow("guasto");
});
