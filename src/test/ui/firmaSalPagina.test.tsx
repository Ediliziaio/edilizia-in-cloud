/**
 * La pagina pubblica di firma del SAL (/firma-sal/:token): lo stato del verbale è la prima cosa che
 * si legge, l'importo netto sta in evidenza, e una risposta della funzione senza i dati nuovi
 * (bundle in cache, funzione non ancora aggiornata) si disegna lo stesso.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import FirmaSal from "@/pages/public/FirmaSal";

const finto = vi.hoisted(() => ({ risposta: { data: null as unknown, error: null as null } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => finto.risposta) } }));

afterEach(cleanup);

const VOCI = [{ descrizione: "Posa pavimenti", importo_contrattuale: 10000, percentuale_avanzamento: 50, importo_sal: 5000 }];
const BASE = { valid: true, numero_sal: 3, data_emissione: "2026-12-07", importo_totale: 5000, azienda: "Impresa Prova", commessa: "C-12", voci: VOCI };

function apri() {
  return render(
    <MemoryRouter initialEntries={["/firma-sal/abc"]}>
      <Routes><Route path="/firma-sal/:token" element={<FirmaSal />} /></Routes>
    </MemoryRouter>,
  );
}

describe("pagina di firma del SAL", () => {
  it("da approvare: stato, scadenza, netto con le trattenute, contratto e pulsante di firma", async () => {
    const tra = new Date(Date.now() + 5 * 86_400_000).toISOString();
    finto.risposta = { error: null, data: { ...BASE, gia_firmato: false, stato: "emesso", scade_il: tra, azienda_colore: "#0ea5e9", commessa_nome: "Facciata nord", committente: "Comune di Prova",
      quadro: { lordo: 288840, ritenuta: 1444.2, ritenuta_pct: 0.5, recupero: 56768, netto: 230627.8, cig: "Y9X8W7V6U5", cup: "B19H26000010004", periodo_dal: "2026-12-01", periodo_al: "2026-12-07" } } };
    apri();
    expect(await screen.findByText("Da approvare")).toBeInTheDocument();
    expect(screen.getByText(/ancora 5 giorni/)).toBeInTheDocument();
    expect(screen.getByText("Importo netto da liquidare")).toBeInTheDocument();
    expect(screen.getByText(/230\.627,80/)).toBeInTheDocument();
    expect(screen.getByText(/Ritenuta di garanzia 0,5%/)).toBeInTheDocument();
    expect(screen.getByText("Recupero dell'anticipazione")).toBeInTheDocument();
    expect(screen.getByText("CIG Y9X8W7V6U5")).toBeInTheDocument();
    expect(screen.getByText("Comune di Prova")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Firma il verbale/ })).toBeDisabled();
  });

  it("già firmato: dice chi e quando e non offre più la firma", async () => {
    finto.risposta = { error: null, data: { ...BASE, gia_firmato: true, firmato_da: "Mario Rossi", firmato_il: "2026-12-08T09:30:00Z", stato: "firmato" } };
    apri();
    expect(await screen.findByText("Verbale firmato")).toBeInTheDocument();
    expect(screen.getByText(/Firmato da Mario Rossi/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Firma il verbale/ })).toBeNull();
  });

  it("una funzione vecchia, senza i dati nuovi, si disegna lo stesso (totale al posto del netto)", async () => {
    finto.risposta = { error: null, data: { ...BASE, gia_firmato: false } };
    apri();
    expect(await screen.findByText("Totale avanzamento certificato", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Firma il verbale/ })).toBeInTheDocument();
  });

  it("link scaduto e link sconosciuto hanno messaggi diversi", async () => {
    finto.risposta = { error: null, data: { valid: false, reason: "expired" } };
    apri();
    expect(await screen.findByText("Link scaduto")).toBeInTheDocument();
    cleanup();
    finto.risposta = { error: null, data: { valid: false, reason: "token_invalid" } };
    apri();
    expect(await screen.findByText("Link non valido")).toBeInTheDocument();
  });
});
