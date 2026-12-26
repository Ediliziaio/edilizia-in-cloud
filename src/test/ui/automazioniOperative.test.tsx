// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { EccezioniOperative } from "@/components/operazioni/EccezioniOperative";
import { DistintePagamenti } from "@/components/scadenzario/DistintePagamenti";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn<(nome: string, args: Record<string, unknown>) => Promise<unknown>>() }));
vi.mock("@/lib/operazioni/operazioni", async (originale) => ({
  ...await originale<typeof import("@/lib/operazioni/operazioni")>(),
  operazioniRpc: rpc,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "operatore" }, role: "company_staff", effectiveCompany: {id:"azienda"} }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => true }));

const monta = (elemento: ReactNode) => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {elemento}
  </QueryClientProvider></MemoryRouter>,
);

beforeEach(() => rpc.mockReset());
afterEach(cleanup);

describe("Operazioni prima del pagamento", () => {
  it("mostra un’unica attività con i due DDT da collegare e la persona assegnata", async () => {
    rpc.mockResolvedValue([{
      id: "attivita", tipo: "ddt", origine_id: "fattura-1", titolo: "Completa i DDT della fattura 881/A",
      scadenza: "2026-11-26", nome_responsabile: "Operatore acquisti", puo_prendere: false,
      dati: { data: "2026-01-15", ddt: [{ numero: "609/A", candidati: 0 }, { numero: "610/A", candidati: 0 }] },
    }]);
    monta(<EccezioniOperative companyId="azienda" />);
    expect(await screen.findAllByText("Completa i DDT della fattura 881/A")).toHaveLength(1);
    expect(screen.getByText(/Bolla 609\/A/)).toBeVisible();
    expect(screen.getByText(/Bolla 610\/A/)).toBeVisible();
    expect(screen.getAllByText(/da reperire/)).toHaveLength(2);
    expect(screen.getByText(/Data documento/)).toBeVisible();
    expect(screen.getByText("Operatore acquisti")).toBeVisible();
    expect(screen.getByRole("link", { name: "Apri fattura" })).toHaveAttribute("href", "/azienda/documenti/fatture-ricevute?fattura=fattura-1");
  });

  it("consente la bozza di una RiBa, richiede la verifica e disabilita l’approvazione", async () => {
    const riga = {
      fonte_id: "rata-1", tipo: "rata_fornitore", documento: "Fattura 882/A · rata 1",
      fornitore: "Forniture di prova", metodo: "MP12", scadenza: "2026-11-26",
      riferimenti: "Fattura n. 882/A", verifiche: [{ id: "fattura-1", numero: "882/A" }],
    };
    rpc.mockImplementation(async (nome) => {
      if (nome === "distinta_pagamenti_proposte") return { righe: [{ ...riga, residuo: 50 }], altre: false };
      if (nome === "distinta_pagamenti_crea") return "distinta-1";
      return [{
        id: "distinta-1", stato: "bozza", totale: 50, in_banca: 0, partite: 1,
        righe: [{ ...riga, importo: 50, in_banca: 0 }],
      }];
    });
    monta(<DistintePagamenti companyId="azienda" />);
    fireEvent.click(screen.getByRole("button", { name: "Distinte pagamenti" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Fattura 882\/A/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
    expect(await screen.findByRole("button", { name: "Approva distinta" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Scarica CSV" })).toBeNull();
    expect(screen.getByRole("link", { name: "Fattura 882/A" })).toBeVisible();
    expect(rpc).toHaveBeenCalledWith("distinta_pagamenti_crea", expect.objectContaining({
      p_scelte: [{ tipo: "rata_fornitore", fonte_id: "rata-1", importo: 50 }],
    }));
  });
});


it("aggiorna la coda dai residui della fonte simulata, anche dopo riapertura",async()=>{
  for(const count of [5,3,0,1]){
    rpc.mockResolvedValue(count ? [{
      id:"e",tipo:"ddt",origine_id:"f",titolo:"Verifica bolla",
      responsabile:"operatore",scadenza:"2026-11-26",puo_prendere:false,
      dati:{ddt:Array.from({length:count},(_,i)=>({numero:"00"+(i+1),candidati:0}))},
    }]:[]);
    const view=monta(<EccezioniOperative companyId="azienda"/>);
    if(count){
      expect(await screen.findByText(count > 3 ? count+" bolle citate in fattura ancora da caricare o collegare" : "Bolla 001 · da reperire")).toBeVisible();
      fireEvent.click(screen.getByRole("button",{name:/^Da assegnare/}));
      expect(screen.queryByText("Verifica bolla")).toBeNull();
      fireEvent.click(screen.getByRole("button",{name:/^In carico a me/}));
      expect(screen.getByText("Verifica bolla")).toBeVisible();
    }else expect(await screen.findByText("Nessuna attività aperta.")).toBeVisible();
    view.unmount();
  }
  expect(rpc.mock.calls.every(([name])=>name==="operazioni_eccezioni_elenco")).toBe(true);
});

it("cerca anche per fornitore e azzera insieme ricerca e filtro", async () => {
  rpc.mockResolvedValue(["Rossi","Bianchi"].map((fornitore,i)=>({
    id:String(i),tipo:"ddt",origine_id:"f",titolo:"Verifica "+i,
    responsabile:i ? null : "operatore",scadenza:"2026-11-26",dati:{fornitore,ddt:[] as never[]},
  })));
  monta(<EccezioniOperative companyId="azienda"/>);
  fireEvent.change(await screen.findByRole("searchbox"),{target:{value:"rossi"}});
  expect(screen.queryByText("Verifica 1")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/^Da assegnare/}));
  expect(screen.queryByText("Verifica 0")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Azzera filtri"}));
  expect(screen.getAllByRole("rowheader")).toHaveLength(2);
});

it("incrocia tipo e ricerca per DDT o materiale e ripristina i filtri passando alle chiuse", async () => {
  const rows = [
    { id: "1", titolo: "Controlla consegna", tipo: "cantiere", commessa_id: "c1", scadenza: "2026-03-15",
      dati: { materiale: "Laterizi", mancante: 4, serve: "2026-03-16", ordini: [{ ordine_id: "o", numero: "ODA-42", residuo: 4 }] } },
    { id: "2", titolo: "Verifica documento", tipo: "ddt", origine_id: "f", scadenza: "2026-02-01",
      dati: { ddt: [{ numero: "B-18", candidati: 0 }] } },
  ];
  rpc.mockResolvedValue(rows.map(row => ({ ...row, puo_prendere: true })));
  monta(<EccezioniOperative companyId="azienda" />);
  const search = await screen.findByRole("searchbox");
  expect((await screen.findAllByRole("link")).map(l => l.textContent).indexOf("Apri fattura")).toBe(0);
  fireEvent.change(search, { target: { value: "b-18" } });
  expect(screen.queryByText("Controlla consegna")).toBeNull();
  expect(screen.getByText("Verifica documento")).toBeVisible();
  fireEvent.change(search, { target: { value: "ODA-42" } });
  expect(screen.getByRole("link", { name: "Apri commessa" })).toHaveAttribute("href", "/azienda/ordini/c1");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "ddt" } });
  expect(screen.getByText("Nessuna corrispondenza in questa pagina")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Chiuse" }));
  expect(await screen.findByRole("searchbox")).toHaveValue("");
  expect(screen.getByRole("combobox")).toHaveValue("all");
  expect(await screen.findAllByText("Chiusa")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Prendi in carico" })).toBeNull();
  expect(rpc).toHaveBeenLastCalledWith("operazioni_eccezioni_elenco", expect.objectContaining({ p_chiuse: true, p_offset: 0 }));
});
