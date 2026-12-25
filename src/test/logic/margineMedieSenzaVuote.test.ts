/**
 * Lotto 4, D09: una commessa senza costi (margine 100%) o senza contratto (0%) non entra nelle
 * medie percentuali, e il suo numero si vede. I totali in euro restano quelli di prima.
 */
import { describe, expect, it } from "vitest";
import { copertura } from "@/lib/cruscottoMargine";
import { formatScostamentiForChat, summarizeScostamenti, type OrdineMarginalitaRow } from "@/lib/commesse/scostamenti";
import { scostamentiCommesse } from "../../../supabase/functions/whatsapp-ai-processor/tools/titolare/scostamenti_commesse";
import { margineValutabile, senzaVuote } from "../../../supabase/functions/_shared/baseMargine";

const riga = (id: string, preventivo_totale: number, consuntivo: number): OrdineMarginalitaRow => ({
  id, order_code: id, description: id, cliente_nome: null, preventivo_contratto: preventivo_totale, preventivo_totale,
  variazioni_approvate: 0, costo_acquisti: consuntivo, costo_errori: 0, consuntivo, margine: preventivo_totale - consuntivo,
  margine_perc: preventivo_totale > 0 ? ((preventivo_totale - consuntivo) / preventivo_totale) * 100 : 0,
});
const righe = [riga("AVVIATA", 10000, 8000), riga("SENZA-COSTI", 90000, 0), riga("SENZA-CONTRATTO", 0, 500), riga("VUOTA", 0, 0)];

type Esito = { data: Record<string, unknown>; message?: string; user_message?: string };
const chiama = async (dati: OrdineMarginalitaRow[], args: { solo_in_perdita?: boolean } = {}) => {
  const query = (data: unknown[]) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "not"]) q[m] = () => q;
    q.limit = async (): Promise<{ data: unknown[]; error: Error | null }> => ({ data, error: null });
    return q;
  };
  const ctx = { company_id: "c", supabase: { from: (t: string) => query(t === "orders" ? [] : dati) } };
  const r = await scostamentiCommesse(ctx as unknown as Parameters<typeof scostamentiCommesse>[0], args);
  return { dati: (r as unknown as Esito).data, testo: JSON.stringify(r) };
};

describe("margine medio: le commesse vuote restano fuori, contate", () => {
  it("WhatsApp: 20% su una commessa, non 92% su due; i totali in euro non cambiano", async () => {
    const { dati, testo } = await chiama(righe);
    expect(dati).toMatchObject({ preventivoTotale: 100000, consuntivoTotale: 8000, margineTotale: 92000, nDaCompletare: 1, nSenzaContratto: 2 });
    expect(dati.margineMedioPerc).toBeCloseTo(20, 6);
    expect(testo).toContain("20.0%");
    expect(testo).not.toContain("92.0%");
    expect(testo).not.toContain("100.0%");
    expect(testo).toContain("1 senza costi");
    expect(testo).toContain("2 senza contratto");
    expect(testo).toContain("Contratto meno costi registrati");
  });

  it("WhatsApp: se nessuna commessa è valutabile la media non esiste", async () => {
    const { dati, testo } = await chiama([riga("SENZA-COSTI", 90000, 0)], { solo_in_perdita: true });
    expect(dati.margineMedioPerc).toBeNull();
    expect(testo).not.toContain("100.0%");
  });

  it("il riepilogo dell'app conta anche le senza contratto e dice la base", () => {
    const s = summarizeScostamenti(righe);
    expect(s).toMatchObject({ nCommesse: 2, nConCosti: 1, nDaCompletare: 1, nSenzaContratto: 2, margineTotale: 2000 });
    expect(s.margineMedioPerc).toBeCloseTo(20, 6);
    const testo = formatScostamentiForChat(s, []);
    expect(testo).toContain("Contratto meno costi registrati");
    expect(testo).toContain("2 commesse escluse dal margine: senza contratto");
  });

  it("la copertura del cruscotto conta come valutabile solo chi entra nella media", () => {
    expect(copertura(righe)).toEqual({ conCosti: 1, senzaCosti: 3 });
  });

  it("gli strumenti di Silvio segnano le non valutabili", () => {
    expect(righe.map(margineValutabile)).toEqual([true, false, false, false]);
    expect(senzaVuote(righe)).toEqual({ valutabili: 1, senza_costi: 1, senza_contratto: 2, non_leggibili: 0, margine_medio_perc: 20 });
    expect(senzaVuote([{ preventivo_totale: null, consuntivo: 5 }])).toMatchObject({ senza_contratto: 0, non_leggibili: 1 });
    expect(senzaVuote([righe[1]]).margine_medio_perc).toBeNull();
  });
});
