// «Chi lavora oggi da Marchetti?» dall'ufficio (08/12/2026): prima il bot non sapeva leggere la
// squadra e diceva, falso, che il dato era fuori dai permessi di Giulia.
import { beforeEach, describe, expect, it } from "vitest";
import { DbMinimo } from "../helpers/edgeFinto";
import { squadraCantiere } from "../../../supabase/functions/whatsapp-ai-processor/tools/titolare/squadra_cantiere";
import { DATO_NON_LETTO, esitoConPermessi, senzaPermessiInventati } from "../../../supabase/functions/whatsapp-ai-processor/esitoSenzaStrumento";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";

const C = "company";
const ORD = "11111111-1111-4111-8111-111111111111";
const oggi = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
let db: DbMinimo;
let ctx: ToolCtx;

beforeEach(() => {
  db = new DbMinimo();
  ctx = { supabase: db, company_id: C, user_id: "giulia", employee_id: null, phone: "0", role_grants: [], locale: "it", waNumberId: "n", sessionId: null, kind: "ufficio" } as unknown as ToolCtx;
  db.tabelle.orders = [{ id: ORD, company_id: C, order_code: "ORD-2026-037", client_name: "Nicola Marchetti", status: "in_corso", deleted_at: null }];
  db.tabelle.staff_permissions = [{ company_id: C, user_id: "giulia", can_view_orders: true, can_view_operai: true, can_view_employees: false, can_view_persone: false }];
  for (const t of ["programmazione_incarichi_cantiere", "order_campo_assignments", "order_employees", "order_phase_assignments", "external_teams", "squadre_componenti", "hr_profili", "profiles", "employees"]) db.tabelle[t] = [];
});

describe("chi lavora sul cantiere", () => {
  it("legge il piano del giorno (persone e squadra interna) e la squadra della commessa", async () => {
    db.tabelle.programmazione_incarichi_cantiere = [
      { company_id: C, order_id: ORD, hr_profilo_id: "h1", squadra_id: null, attivo: true, dal: null, al: null, fino_chiusura: false },
      { company_id: C, order_id: ORD, hr_profilo_id: null, squadra_id: "sq", attivo: true, dal: oggi, al: oggi, fino_chiusura: false },
      { company_id: C, order_id: ORD, hr_profilo_id: "h9", squadra_id: null, attivo: true, dal: "2000-01-01", al: "2000-01-02", fino_chiusura: false },
    ];
    db.tabelle.external_teams = [{ id: "sq", company_id: C, name: "Squadra A", responsabile_hr_profilo_id: "h2", is_active: true, kind: "interna" }];
    db.tabelle.squadre_componenti = [{ company_id: C, squadra_id: "sq", hr_profilo_id: "h3" }];
    db.tabelle.hr_profili = [
      { id: "h1", company_id: C, nome: "Mario", cognome: "Rossi", attivo: true },
      { id: "h2", company_id: C, nome: "Luca", cognome: "Bianchi", attivo: true },
      { id: "h3", company_id: C, nome: "Ion", cognome: "Popescu", attivo: true },
      { id: "h9", company_id: C, nome: "Vecchio", cognome: "Incarico", attivo: true },
    ];
    db.tabelle.order_employees = [{ order_id: ORD, employee_id: "e1" }];
    db.tabelle.employees = [{ id: "e1", company_id: C, first_name: "Paolo", last_name: "Verdi", is_active: true }];

    const r = await squadraCantiere(ctx, { query: "ORD-2026-037" }) as { ok: boolean; data: Record<string, unknown>; message?: string };
    expect(r.ok).toBe(true);
    expect(r.data.in_programma).toEqual(["Ion Popescu — Squadra A", "Luca Bianchi — Squadra A (responsabile)", "Mario Rossi"]);
    expect(r.data.assegnati_alla_commessa).toEqual(["Paolo Verdi"]);
    expect(JSON.stringify(r)).not.toContain("Vecchio");
  });

  it("trova il cantiere dal nome del cliente (prova dal vivo: «Marchetti»)", async () => {
    db.rpcs.search_cantieri_by_trigram = () => [];
    const r = await squadraCantiere(ctx, { query: "Marchetti" }) as { ok: boolean; data: Record<string, unknown> };
    expect(r.ok).toBe(true);
    expect(r.data.commessa).toBe("ORD-2026-037");
  });

  it("il codice passato al posto dell'id si cerca come codice (prova dal vivo)", async () => {
    const r = await squadraCantiere(ctx, { order_id: "ORD-2026-037", giorno: "2026-12-09" }) as { ok: boolean; data: Record<string, unknown> };
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ commessa: "ORD-2026-037", giorno: "2026-12-09" });
  });

  it("se non c'è nessuno lo dice, senza parlare di permessi", async () => {
    const r = await squadraCantiere(ctx, { query: "ORD-2026-037" });
    expect(JSON.stringify(r)).toContain("Non risulta nessuno assegnato");
    expect(JSON.stringify(r)).not.toMatch(/permess/i);
  });

  it("chi in ufficio non vede commesse o operai riceve un rifiuto vero", async () => {
    db.tabelle.staff_permissions = [{ company_id: C, user_id: "giulia", can_view_orders: true, can_view_operai: false, can_view_employees: false, can_view_persone: false }];
    const r = await squadraCantiere(ctx, { query: "ORD-2026-037" });
    expect(r).toMatchObject({ ok: false, error: "forbidden" });
  });

  it("un'altra azienda non si legge", async () => {
    db.tabelle.orders = [{ id: ORD, company_id: "altra", order_code: "ORD-2026-037", deleted_at: null }];
    db.rpcs.search_cantieri_by_trigram = () => [];
    const r = await squadraCantiere(ctx, { order_id: ORD });
    expect(r).toMatchObject({ ok: false, error: "not_found" });
  });
});

describe("«non è nei tuoi permessi» solo se è vero", () => {
  const risposta = "I dati della squadra non sono visibili con i tuoi permessi. Puoi vederli nell'app:\n\n*Cantieri & Lavori → Commesse*";
  it("senza nessun rifiuto la frase si sostituisce", () => {
    expect(senzaPermessiInventati(risposta, false)).toBe(`${DATO_NON_LETTO} Puoi vederli nell'app:\n\n*Cantieri & Lavori → Commesse*`);
  });
  it("con un rifiuto vero resta", () => {
    expect(senzaPermessiInventati(risposta, true)).toBe(risposta);
  });
  it("riconosce i rifiuti e i dati nascosti degli strumenti", () => {
    expect(esitoConPermessi({ ok: false, error: "forbidden_scope" })).toBe(true);
    expect(esitoConPermessi({ ok: true, data: { nota: "I valori null non sono accessibili o non sono disponibili" } })).toBe(true);
    expect(esitoConPermessi({ ok: true, data: { commesse: [{ order_code: "ORD-1" }] } })).toBe(false);
  });
  it("il resto del testo non si tocca", () => {
    expect(senzaPermessiInventati("Fatto: 8 ore su Marchetti.", false)).toBe("Fatto: 8 ore su Marchetti.");
  });
});
