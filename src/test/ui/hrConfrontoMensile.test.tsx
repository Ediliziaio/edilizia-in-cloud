import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { HrConfrontoMensile } from "@/components/personale/HrConfrontoMensile";
import type { ConfrontoOreMensili } from "@/lib/personale/hrMensileConfronto";

const dati: ConfrontoOreMensili = { giornateHr: 5, orePreviste: 40, oreHr: 38, confrontabili: 2, oreHrConfrontabili: 16,
  oreCantiereConfrontabili: 14, delta: -2, differenze: [
    { personaId: "p1", nome: "Anna", data: "2026-09-10", hr: 8, cantiere: 10, delta: 2 },
    { personaId: "p2", nome: "Bruno", data: "2026-09-11", hr: 8, cantiere: 4, delta: -4 },
  ], giorniInAttesa: 1, hrSenzaCantiere: 2, cantiereSenzaHr: 3, giorniDatiNonValidi: 1 };
const props: ComponentProps<typeof HrConfrontoMensile> = { confronto: dati, caricamento: false, errore: false, cantieriAutorizzati: true,
  cantieriDisponibili: true, filtriCantiere: true, oreNonAttribuite: 12 };
const apri = () => fireEvent.click(screen.getByText("Confronto ore"));
const info = () => fireEvent.click(screen.getByText("Come leggere il confronto"));
afterEach(cleanup);

it("parte chiuso, mostra soltanto tre metriche abbinate e ordina gli scarti per valore assoluto", () => {
  render(<HrConfrontoMensile {...props} />);
  expect(screen.getByLabelText("Confronto delle ore del mese")).not.toHaveAttribute("open");
  expect(screen.getByText(/Le differenze non sono automaticamente errori/)).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  apri();
  const metriche = screen.getByLabelText("Ore sulle giornate abbinate");
  expect(within(metriche).getAllByText(/./, { selector: ".dato-nome > span" }).map(n => n.textContent!.trim())).toEqual(["Ore HR", "Ore di cantiere", "Differenza"]);
  expect(within(metriche).getAllByText(/./, { selector: ".dato-cifra > span" }).map(n => n.textContent)).toEqual(["16 h", "14 h", "-2 h"]);
  const tabella = screen.getByRole("table", { name: /Differenze HR e cantiere/ });
  expect(within(tabella).getAllByRole("rowheader").map(th => th.textContent)).toEqual(["Bruno", "Anna"]);
  expect(screen.getByText("Previste sui giorni registrati")).not.toBeVisible();
  expect(screen.getByText(/rapportini in attesa/)).not.toBeVisible();
  info();
  expect(screen.getByText("Previste sui giorni registrati")).toBeVisible();
  expect(screen.getByText("40 h")).toBeVisible();
  expect(screen.getByText(/2 giornate solo HR/)).toBeVisible();
  expect(screen.getByText(/12 h senza nominativo/)).toBeVisible();
  info();
  expect(screen.getByText("40 h")).not.toBeVisible();
});

it.each([{ cantieriAutorizzati: false, cantieriDisponibili: true }, { cantieriAutorizzati: true, cantieriDisponibili: false }])(
  "rimuove la cache cantiere anche con il dettaglio aperto, conservando i dati HR ($cantieriAutorizzati/$cantieriDisponibili)", flags => {
    const view = render(<HrConfrontoMensile {...props} />);
    apri(); info();
    expect(screen.getByRole("rowheader", { name: "Bruno" })).toBeVisible();
    const cache = { ...dati };
    for (const key of ["differenze", "confrontabili", "oreHrConfrontabili", "oreCantiereConfrontabili", "delta", "giorniInAttesa", "hrSenzaCantiere", "cantiereSenzaHr", "giorniDatiNonValidi"]) {
      Object.defineProperty(cache, key, { get() { throw new Error(`Lettura di dati cantiere memorizzati: ${key}`); } });
    }
    view.rerender(<HrConfrontoMensile {...props} {...flags} confronto={cache} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Ore sulle giornate abbinate")).not.toBeInTheDocument();
    expect(screen.queryByText(/senza nominativo/)).not.toBeInTheDocument();
    expect(screen.getByText("38 h")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(/cantieri non.*disponibili/i);
  },
);

it("distingue ore mancanti e zero, e sostituisce le metriche durante caricamento o errore", () => {
  const zero: ConfrontoOreMensili = { ...dati, differenze: [], oreHrConfrontabili: 0, oreCantiereConfrontabili: 0, delta: 0 };
  const view = render(<HrConfrontoMensile {...props} confronto={zero} />);
  apri();
  expect(within(screen.getByLabelText("Ore sulle giornate abbinate")).getAllByText("0 h")).toHaveLength(3);
  expect(screen.getByText("Nessuna differenza sulle giornate abbinate.")).toBeVisible();
  view.rerender(<HrConfrontoMensile {...props} confronto={{ ...zero, confrontabili: 0, oreHrConfrontabili: null, oreCantiereConfrontabili: null, delta: null }} />);
  expect(within(screen.getByLabelText("Ore sulle giornate abbinate")).getAllByText("—")).toHaveLength(3);
  expect(screen.getByText("Nessuna giornata confrontabile.")).toBeVisible();
  view.rerender(<HrConfrontoMensile {...props} caricamento />);
  expect(screen.getByRole("status")).toHaveTextContent(/Caricamento/);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  view.rerender(<HrConfrontoMensile {...props} errore />);
  expect(screen.getByRole("status")).toHaveTextContent(/fonti HR/);
  expect(screen.queryByLabelText("Ore sulle giornate abbinate")).not.toBeInTheDocument();
});

it("dal confronto si apre la giornata da correggere", () => {
  const onApri = vi.fn();
  render(<HrConfrontoMensile {...props} onApri={onApri} />);
  fireEvent.click(screen.getByText("Confronto ore"));
  fireEvent.click(screen.getByRole("button", { name: "Bruno" }));
  expect(onApri).toHaveBeenCalledWith("p2", "2026-09-11", expect.any(HTMLElement));
});
