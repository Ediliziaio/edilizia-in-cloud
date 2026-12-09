// «Quante ore ho lavorato oggi?» (09/12/2026): prima il bot inventava ore e orario a caso
// (zero strumenti chiamati), con il rapportino vero diverso. Ora c'è uno strumento di lettura.
import { beforeEach, describe, expect, it } from "vitest";
import { DbMinimo } from "../helpers/edgeFinto";
import { leggiMiaGiornata } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/leggi_mia_giornata";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";

const C = "company";
const oggi = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
let db: DbMinimo;
let ctx: ToolCtx;

beforeEach(() => {
  db = new DbMinimo();
  ctx = { supabase: db, company_id: C, user_id: "marco", employee_id: null, phone: "0", role_grants: [], locale: "it", waNumberId: "n", sessionId: null, kind: "operaio" } as unknown as ToolCtx;
  db.tabelle.hr_profili = [{ id: "h1", company_id: C, user_id: "marco", employee_id: null, attivo: true }];
  db.tabelle.hr_giornate = [];
  db.tabelle.campo_rapportini = [];
  db.tabelle.orders = [];
});

describe("leggi_mia_giornata", () => {
  it("niente timbratura né rapportino: lo dice chiaro", async () => {
    const r = await leggiMiaGiornata(ctx, {}) as { ok: boolean; user_message?: string };
    expect(r.ok).toBe(true);
    expect(r.user_message).toContain("non risulta né una timbratura né un rapportino");
  });

  it("legge la timbratura vera, non una a caso", async () => {
    // prima_entrata/ultima_uscita sono `time without time zone` nel vero database: «08:00:00», non un timestamp.
    db.tabelle.hr_giornate = [{ company_id: C, profilo_id: "h1", data: oggi, ore_lavorate: "4.00", ore_straordinario: "0.00", ore_pausa: "0.00", prima_entrata: "08:00:00", ultima_uscita: "12:00:00", anomalia: false, anomalia_motivo: null }];
    const r = await leggiMiaGiornata(ctx, {}) as { ok: boolean; user_message?: string };
    expect(r.ok).toBe(true);
    expect(r.user_message).toContain("4h lavorate");
    expect(r.user_message).not.toContain("8h");
  });

  it("entrata senza uscita non esplode (prova dal vivo: appena entrato, RangeError Invalid time value)", async () => {
    db.tabelle.hr_giornate = [{ company_id: C, profilo_id: "h1", data: oggi, ore_lavorate: "0.00", ore_straordinario: "0.00", ore_pausa: "0.00", prima_entrata: "21:00:00", ultima_uscita: null, anomalia: false, anomalia_motivo: null }];
    const r = await leggiMiaGiornata(ctx, {}) as { ok: boolean; user_message?: string };
    expect(r.ok).toBe(true);
    expect(r.user_message).toContain("entrato alle 21:00, non ancora uscito");
  });

  it("legge lo stato vero del rapportino (respinto), non 'inviato' a caso", async () => {
    db.tabelle.orders = [{ id: "o1", company_id: C, order_code: "ORD-2026-001" }];
    db.tabelle.campo_rapportini = [{ company_id: C, user_id: "marco", order_id: "o1", data_lavoro: oggi, ore_lavorate: "4.00", ore_straordinario: "0.00", stato: "rifiutato", lavoro_completato: false, firma_cliente_url: null }];
    const r = await leggiMiaGiornata(ctx, {}) as { ok: boolean; user_message?: string };
    expect(r.ok).toBe(true);
    expect(r.user_message).toContain("ORD-2026-001");
    expect(r.user_message).toContain("respinto dall'ufficio");
  });

  it("il collaudo col cliente non è il giornaliero e non entra nella risposta", async () => {
    db.tabelle.orders = [{ id: "o1", company_id: C, order_code: "ORD-2026-001" }];
    db.tabelle.campo_rapportini = [{ company_id: C, user_id: "marco", order_id: "o1", data_lavoro: oggi, ore_lavorate: "4.00", ore_straordinario: "0.00", stato: "inviato", lavoro_completato: true, firma_cliente_url: "https://x/firma.png" }];
    const r = await leggiMiaGiornata(ctx, {}) as { ok: boolean; data: { rapportini: unknown[] } };
    expect(r.ok).toBe(true);
    expect(r.data.rapportini).toEqual([]);
  });
});
