// La riga sotto il conto economico: «Numeri completi» oppure «3 cose da sistemare · 4.200 € in dubbio».
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { ControlloFallito, EsitoAffidabilita } from "@/lib/orders/affidabilitaConto";

const m = vi.hoisted(() => ({ stato: {} as Record<string, unknown> }));
vi.mock("@/hooks/useAffidabilitaConto", () => ({ useAffidabilitaConto: () => m.stato }));

import { AffidabilitaConto } from "@/components/orders/AffidabilitaConto";

const controllo = (over: Partial<ControlloFallito>): ControlloFallito => ({
  codice: "fatture_fornitore_non_collegate", gravita: "margine",
  frase: "{n} fatture di fornitori di questa commessa non sono collegate a nessuna commessa", parametri: { n: 2 },
  spiegazione: "Il fornitore ha ordini su questa commessa: se la fattura è sua, il costo qui manca.",
  azione: "Apri le fatture ricevute", percorso: "/azienda/documenti/fatture-ricevute",
  righe: 2, importo: 4000, importoStimato: false, tipoRighe: "fattura_ricevuta", ids: ["f1", "f2"], ...over,
});

const esito = (over: Partial<EsitoAffidabilita> = {}): EsitoAffidabilita => ({
  controlli: [], daSistemare: 0, inDubbio: 0, inDubbioPerDifetto: false, nonControllati: [], completo: true, ...over,
});

const apri = (stato: Record<string, unknown>, onApri?: (k: ControlloFallito) => void) => {
  m.stato = { esito: esito(), parziale: false, visibile: true, isLoading: false, isError: false, ...stato };
  return render(<MemoryRouter><AffidabilitaConto orderId="o1" onApri={onApri} /></MemoryRouter>);
};

afterEach(cleanup);

it("tutto a posto: Numeri completi", () => {
  apri({});
  expect(screen.getByText("Numeri completi")).toBeTruthy();
});

it("chi non vede i costi non vede niente", () => {
  const { container } = apri({ visibile: false });
  expect(container.innerHTML).toBe("");
});

it("niente di rotto ma una fonte non letta: non dice «completi»", () => {
  apri({ esito: esito({ completo: false, nonControllati: ["ore_senza_costo"] }) });
  expect(screen.queryByText("Numeri completi")).toBeNull();
  expect(screen.getByText("Non controllato: ore lavorate.")).toBeTruthy();
});

it("riga compatta con il conto delle cose e l'importo in dubbio, che si apre nell'elenco", () => {
  const controlli = [
    controllo({}),
    controllo({ codice: "ore_senza_costo", frase: "{n} ore lavorate senza costo", parametri: { n: 7 }, importo: 200, importoStimato: true, azione: "Apri ore e persone", percorso: "/azienda/ordini/o1?tab=costi&vista_costi=manodopera" }),
    controllo({ codice: "costi_senza_fase", gravita: "dettaglio", frase: "{n} costi senza fase di lavoro", parametri: { n: 3 }, importo: 900, azione: "Assegna la fase", percorso: "/azienda/ordini/o1?tab=costi&vista_costi=tutte" }),
  ];
  apri({ esito: esito({ controlli, daSistemare: 3, inDubbio: 4200, completo: false }) });
  const riga = screen.getByRole("button", { name: /3 cose da sistemare/ });
  expect(riga.textContent).toMatch(/3 cose da sistemare · 4\.200,00\s€ in dubbio/);
  expect(screen.queryByText("7 ore lavorate senza costo")).toBeNull();
  fireEvent.click(riga);
  expect(screen.getByText("2 fatture di fornitori di questa commessa non sono collegate a nessuna commessa")).toBeTruthy();
  expect(screen.getByText("7 ore lavorate senza costo")).toBeTruthy();
  expect(screen.getByText("circa")).toBeTruthy();
  expect(screen.getAllByText("Cambia il margine")).toHaveLength(2);
  expect(screen.getAllByText("Solo dettaglio")).toHaveLength(1);
  expect(screen.getByRole("link", { name: /Apri ore e persone/ }).getAttribute("href")).toBe("/azienda/ordini/o1?tab=costi&vista_costi=manodopera");
});

it("una sola cosa, senza importo stimabile: lo dice e non mostra euro in testa", () => {
  const unico = controllo({ codice: "ore_senza_costo", frase: "{n} ora lavorata senza costo", parametri: { n: 1 }, importo: null });
  apri({ esito: esito({ controlli: [unico], daSistemare: 1, inDubbio: 0, inDubbioPerDifetto: true, completo: false }) });
  const riga = screen.getByRole("button", { name: /1 cosa da sistemare/ });
  expect(riga.textContent).not.toMatch(/in dubbio/);
  fireEvent.click(riga);
  expect(screen.getByText("importo non stimabile")).toBeTruthy();
});

it("il contenitore può aprire le righe da sé", () => {
  const onApri = vi.fn();
  const k = controllo({});
  apri({ esito: esito({ controlli: [k], daSistemare: 1, inDubbio: 4000, completo: false }) }, onApri);
  fireEvent.click(screen.getByRole("button", { name: /1 cosa da sistemare/ }));
  fireEvent.click(screen.getByRole("button", { name: /Apri le fatture ricevute/ }));
  expect(onApri).toHaveBeenCalledWith(k);
});
