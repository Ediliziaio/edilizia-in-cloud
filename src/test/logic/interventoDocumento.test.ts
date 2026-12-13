import { beforeEach, expect, it, vi } from "vitest";
import { creaInterventoDocumento, InterventoDocumentoRifiutato } from "@/lib/orders/interventoDocumento";
const m = vi.hoisted(() => ({
  ticket: null as Record<string, unknown> | null, perso: false, rifiuto: false, disponibile: true,
  insert: vi.fn(), filtri: [] as unknown[][],
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
  const q = { select: () => q, eq: (c: string, v: unknown) => { m.filtri.push([table, c, v]); return q; },
    maybeSingle: async () => ({ data: table === "tickets" ? m.ticket : m.disponibile ? { id: "im1", customer_id: "cliente1", attivo: true } : null, error: null as null }),
    insert: (p: Record<string, unknown>) => {
      m.insert(p);
      return { select: () => ({ single: async () => {
        if (m.rifiuto) return { data: null as null, error: { code: "42501", message: "Permesso negato" } };
        m.ticket = { ...p };
        if (m.perso) { m.perso = false; throw new Error("Risposta persa dopo il commit"); }
        return { data: m.ticket, error: null as null };
      } }) };
    },
  }; return q;
} } }));
const dati = { companyId: "c1", customerId: "cliente1", impiantoId: "im1", requestId: "id-stabile", descrizione: "Controllo annuale" };
beforeEach(() => { vi.clearAllMocks(); m.ticket = null; m.perso = false; m.rifiuto = false; m.disponibile = true; m.filtri = []; });
it("dopo una risposta persa recupera l'intervento già creato senza un secondo inserimento", async () => {
  m.perso = true; await expect(creaInterventoDocumento(dati)).rejects.toThrow("Risposta persa");
  const recuperato = await creaInterventoDocumento(dati);
  expect(recuperato).toMatchObject({ id: "id-stabile", impianto_id: "im1", customer_id: "cliente1", order_id: null });
  expect(m.insert).toHaveBeenCalledTimes(1);
  expect(m.filtri).toContainEqual(["tickets", "company_id", "c1"]);
  expect(m.filtri).toContainEqual(["impianti_cliente", "company_id", "c1"]);
});
it("non crea un intervento per una manutenzione non disponibile o per un altro cliente", async () => {
  m.disponibile = false; await expect(creaInterventoDocumento(dati)).rejects.toBeInstanceOf(InterventoDocumentoRifiutato);
  m.disponibile = true; await expect(creaInterventoDocumento({ ...dati, customerId: "altro" })).rejects.toBeInstanceOf(InterventoDocumentoRifiutato);
  expect(m.insert).not.toHaveBeenCalled();
});
it("restituisce il rifiuto SQL e non finge di aver creato il documento", async () => {
  m.rifiuto = true; await expect(creaInterventoDocumento(dati)).rejects.toBeInstanceOf(InterventoDocumentoRifiutato);
  expect(m.ticket).toBeNull();
});
it("non riutilizza un identificativo che ora appartiene a un altro intervento", async () => {
  m.ticket = { id: "id-stabile", subject: "Altro lavoro", impianto_id: "altro", customer_id: "cliente1" };
  await expect(creaInterventoDocumento(dati)).rejects.toThrow("riferimento dell’intervento è cambiato"); expect(m.insert).not.toHaveBeenCalled();
});
