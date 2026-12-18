/**
 * Adempimenti ricorrenti dello studio: date, chiavi stabili e nessun doppione (modulo puro), e il pannello che le
 * manda allo scadenzario senza toccare quelle già scritte.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdempimentiModello } from "@/components/accountant/area/AdempimentiModello";
import { MODELLI_ADEMPIMENTI, scadenzeModello, vociDaModelli } from "@/lib/commercialista/modelliAdempimenti";
import { unisciScadenze } from "@/lib/commercialista/scadenzarioStudio";
import type { ClienteStudio } from "@/lib/commercialista/clientiStudio";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), risposte: {} as Record<string, unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "io" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc } }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({
  useAccountantFirm: () => ({ data: { id: "studio" } }),
  useAccountantCompanies: () => ({ data: [{ company_id: "a", company: { name: "Alfa" } }, { company_id: "b", company: { name: "Beta" } }], isPending: false, isError: false, refetch: vi.fn() }),
}));

const cliente = (id: string, nome: string): ClienteStudio => ({ company_id: id, nome, piva: null, citta: null, responsabile: "capo", nota: null, iva_periodicita: "mensile", iva_regime: "ordinario" });
const CHIAVE = /^(iva|lipe|adempimento|f24):[0-9a-z:-]{1,60}$/;

describe("modelli di adempimenti", () => {
  it("date di legge spostate al primo giorno lavorativo, chiavi valide per il database e una per periodo", () => {
    expect(scadenzeModello("770", 2027)).toEqual([{ chiave: "adempimento:modello:770:2026", titolo: "Modello 770 2026", scadenza: "2027-11-02" }]); // 31/10 domenica, 1/11 festa
    expect(scadenzeModello("ritenute", 2027).map((s) => s.scadenza)).toEqual([
      "2027-01-18", "2027-02-16", "2027-03-16", "2027-04-16", "2027-05-17", "2027-06-16", "2027-07-16", "2027-08-20", "2027-09-16", "2027-10-18", "2027-11-16", "2027-12-16"]);
    expect(scadenzeModello("ritenute", 2027)[0]).toMatchObject({ chiave: "adempimento:modello:ritenute:2026-12", titolo: "Ritenute e contributi di dicembre" });
    expect(scadenzeModello("imposte", 2026).map((s) => s.scadenza)).toEqual(["2026-06-30", "2026-11-30"]);
    expect(scadenzeModello("sconosciuto", 2026)).toEqual([]);
    for (const m of MODELLI_ADEMPIMENTI) {
      const s = scadenzeModello(m.codice, 2026);
      expect(s.length, m.codice).toBeGreaterThan(0);
      expect(s.every((x) => CHIAVE.test(x.chiave)), m.codice).toBe(true);
      expect(new Set(s.map((x) => x.chiave)).size).toBe(s.length);
    }
  });
  it("riapplicare non rimanda ciò che c'è; nello scadenzario sono attività dello studio, non «superate»", () => {
    const prima = vociDaModelli(["a", "b"], ["cu", "inail"], 2026, new Set());
    expect(prima).toHaveLength(4);
    const dopo = vociDaModelli(["a", "b"], ["cu", "inail"], 2026, new Set(["a|adempimento:modello:cu:2025"]));
    expect(dopo.map((v) => `${v.azienda} ${v.chiave}`)).toEqual(["a adempimento:modello:inail:2026", "b adempimento:modello:cu:2025", "b adempimento:modello:inail:2026"]);
    const v = unisciScadenze([cliente("a", "Alfa")], [{ origine: "studio", id: "s1", company_id: "a", chiave: "adempimento:modello:cu:2025", titolo: "Certificazione Unica 2025",
      scadenza: "2026-03-16", stato: "da_fare", assegnata_a: null, nota: null, importo: null, chiusa_da: null, chiusa_il: null }], "2026-03-01", "2026-03-20").find((x) => x.id === "s1");
    expect(v).toMatchObject({ tipo: "attivita", superata: false, incaricato: "capo" });
  });
});

describe("pannello «Adempimenti dell'anno»", () => {
  beforeEach(() => {
    finto.risposte = {
      studio_elenco_clienti: [{ company_id: "a", responsabile: "capo", nota: null, iva_periodicita: null, iva_regime: null }, { company_id: "b", responsabile: null, nota: null, iva_periodicita: null, iva_regime: null }],
      // Alfa ha già la CU dell'anno, con un incaricato: non va rimandata.
      studio_scadenze: [{ origine: "studio", id: "s1", company_id: "a", chiave: "adempimento:modello:cu:2025", titolo: "Certificazione Unica 2025", scadenza: "2026-03-16",
        stato: "in_corso", assegnata_a: "luca", nota: null, importo: null, chiusa_da: null, chiusa_il: null }],
      studio_segna_scadenze: 1,
    };
    finto.rpc.mockImplementation(async (nome: string) => ({ data: finto.risposte[nome] ?? [], error: null }));
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("manda solo le scadenze che mancano, con chi segue il cliente come incaricato", async () => {
    const chiudi = vi.fn();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AdempimentiModello onChiudi={chiudi} clienti={[cliente("a", "Alfa"), cliente("b", "Beta")]} iniziali={["a", "b"]} oggi="2026-01-10" />
    </QueryClientProvider>);
    fireEvent.click(screen.getByRole("checkbox", { name: /Certificazione Unica/ }));
    const bottone = await screen.findByRole("button", { name: "Aggiungi una scadenza" });
    fireEvent.click(bottone);
    await waitFor(() => expect(finto.rpc.mock.calls.filter((c) => c[0] === "studio_segna_scadenze").map((c) => c[1])).toEqual([{
      p_studio: "studio", p_cambi: { assegnata_a: null },
      p_voci: [{ azienda: "b", chiave: "adempimento:modello:cu:2025", titolo: "Certificazione Unica 2025", scadenza: "2026-03-16" }],
    }]));
    await waitFor(() => expect(chiudi).toHaveBeenCalled());
  });
});
