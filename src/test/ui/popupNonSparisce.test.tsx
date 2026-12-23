/**
 * Pop-up che sparivano al clic (18/12/2026).
 * Fuori dalla commessa il chip «ODA-…» del riepilogo della fattura ricevuta portava sulla pagina dell'ordine
 * e chiudeva il riepilogo. Adesso l'ordine si apre sopra, Esc chiude solo lui, e il riepilogo resta.
 */
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DocumentiInPopup, DocumentiInPopupSeServe } from "@/components/orders/DocumentiInPopup";

vi.mock("@/pages/azienda/PurchaseOrderDetail", async () => {
  const { useIdDocumento } = await import("@/lib/orders/documentoPopup");
  function OrdineFinto() { return <><p>Ordine aperto: {useIdDocumento("id-della-route")}</p><a href="/azienda/ordini-acquisto/oda-9">Un altro documento</a></>; }
  return { default: OrdineFinto };
});
afterEach(cleanup);

function Posizione() {
  return <output aria-label="Pagina corrente">{useLocation().pathname}</output>;
}

/** Un pop-up come il riepilogo: un collegamento all'ordine dentro un Dialog Radix. */
function Riepilogo() {
  return (
    <DocumentiInPopupSeServe>
      <Dialog open>
        <DialogContent>
          <DialogTitle>Riepilogo fattura</DialogTitle>
          <DialogDescription>Fattura ricevuta</DialogDescription>
          <Link to="/azienda/ordini-acquisto/oda-1">ODA-2026-0064</Link>
        </DialogContent>
      </Dialog>
    </DocumentiInPopupSeServe>
  );
}

function monta(conCommessa: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pagina = conCommessa ? <DocumentiInPopup orderId="c1"><Riepilogo /></DocumentiInPopup> : <Riepilogo />;
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/azienda/documenti/fatture-ricevute"]}>
        {pagina}
        <Posizione />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Un clic vero: il pointerdown è quello che Radix guarda per decidere se si è cliccato fuori. */
function clicca(el: HTMLElement) {
  fireEvent.pointerDown(el, { button: 0, pointerType: "mouse" });
  fireEvent.mouseDown(el, { button: 0 });
  fireEvent.pointerUp(el, { button: 0, pointerType: "mouse" });
  fireEvent.mouseUp(el, { button: 0 });
  fireEvent.click(el, { button: 0 });
}

it("fuori dalla commessa l'ordine si apre sopra il riepilogo, senza cambiare pagina", async () => {
  monta(false);
  clicca(screen.getByRole("link", { name: "ODA-2026-0064" }));

  expect(await screen.findByText("Ordine aperto: oda-1")).toBeInTheDocument();
  // Sotto il pop-up in cima il riepilogo è nascosto ai lettori di schermo, ma c'è ancora.
  expect(screen.getByText("Riepilogo fattura").closest('[role="dialog"]')).toHaveAttribute("data-state", "open");
  expect(screen.getByLabelText("Pagina corrente")).toHaveTextContent("/azienda/documenti/fatture-ricevute");
  expect(screen.getByText("Si apre senza lasciare la pagina.")).toBeInTheDocument();
});

it("un documento aperto da un altro parte dall'inizio, non da dove si era arrivati nel primo", async () => {
  monta(false);
  clicca(screen.getByRole("link", { name: "ODA-2026-0064" }));
  const primo = (await screen.findByText("Ordine aperto: oda-1")).closest<HTMLElement>(".overflow-y-auto")!;
  primo.scrollTop = 420;
  clicca(screen.getByText("Un altro documento"));
  const secondo = (await screen.findByText("Ordine aperto: oda-9")).closest<HTMLElement>(".overflow-y-auto")!;
  expect(secondo).not.toBe(primo);
  expect(secondo.scrollTop).toBe(0);
});

it("Esc chiude solo l'ordine in cima, il riepilogo resta", async () => {
  monta(false);
  clicca(screen.getByRole("link", { name: "ODA-2026-0064" }));
  await screen.findByText("Ordine aperto: oda-1");

  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

  expect(screen.queryByText("Ordine aperto: oda-1")).not.toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "Riepilogo fattura" })).toBeInTheDocument();
});

it("dentro la commessa non si aggiunge un secondo livello: apre il pop-up della commessa", async () => {
  monta(true);
  clicca(screen.getByRole("link", { name: "ODA-2026-0064" }));

  expect(await screen.findAllByText("Ordine aperto: oda-1")).toHaveLength(1);
  expect(screen.getByText("Si apre senza lasciare la commessa.")).toBeInTheDocument();
  expect(screen.getByText("Riepilogo fattura").closest('[role="dialog"]')).toHaveAttribute("data-state", "open");
});

it("il riepilogo della fattura ricevuta è avvolto da chi apre i documenti in pop-up", () => {
  const sorgente = readFileSync("src/components/fatturazione/RiepilogoFatturaRicevuta.tsx", "utf8");
  const radice = /export function RiepilogoFatturaRicevuta\([^)]*\) \{([\s\S]*?)\n\}/.exec(sorgente)?.[1] ?? "";
  expect(radice).toContain("<DocumentiInPopupSeServe>");
});

it("anche un <a href> semplice (il riordino del magazzino) apre il documento sopra, senza ricaricare", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/azienda/magazzino"]}>
        <DocumentiInPopupSeServe>
          <Dialog open>
            <DialogContent>
              <DialogTitle>Riordino</DialogTitle>
              <DialogDescription>Bozza creata</DialogDescription>
              <a href="/azienda/ordini-acquisto/oda-2">Apri bozza ODA</a>
            </DialogContent>
          </Dialog>
        </DocumentiInPopupSeServe>
        <Posizione />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const link = screen.getByRole("link", { name: "Apri bozza ODA" });
  const clic = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  fireEvent.pointerDown(link, { button: 0, pointerType: "mouse" });
  fireEvent.mouseDown(link, { button: 0 });
  link.dispatchEvent(clic);

  expect(clic.defaultPrevented).toBe(true); // il browser non cambia pagina
  expect(await screen.findByText("Ordine aperto: oda-2")).toBeInTheDocument();
  expect(screen.getByText("Riordino").closest('[role="dialog"]')).toHaveAttribute("data-state", "open");
});

it.each([
  ["src/components/warehouse/WarehouseItemDetailDialog.tsx", "<DocumentiInPopupSeServe>"],
  ["src/components/warehouse/LowStockReorderDialog.tsx", "<DocumentiInPopupSeServe>"],
])("%s apre i documenti in pop-up", (file, atteso) => {
  expect(readFileSync(file, "utf8")).toContain(atteso);
});

it("Esc in un campo che si annulla da sé non chiude il pop-up; in un campo qualunque sì", () => {
  function Prova({ locale }: { locale: boolean }) {
    return (
      <Dialog open onOpenChange={() => { document.body.dataset.chiuso = "si"; }}>
        <DialogContent>
          <DialogTitle>Scheda voce</DialogTitle>
          <DialogDescription>Rinomina</DialogDescription>
          <input aria-label="Nuovo nome" {...(locale ? { "data-esc-locale": "" } : {})} />
        </DialogContent>
      </Dialog>
    );
  }
  delete document.body.dataset.chiuso;
  const { unmount } = render(<Prova locale />);
  fireEvent.keyDown(screen.getByLabelText("Nuovo nome"), { key: "Escape" });
  expect(document.body.dataset.chiuso).toBeUndefined();
  unmount();

  render(<Prova locale={false} />);
  fireEvent.keyDown(screen.getByLabelText("Nuovo nome"), { key: "Escape" });
  expect(document.body.dataset.chiuso).toBe("si");
});

it.each([
  ["src/components/orders/SchedaVoce.tsx", 1],
  ["src/components/orders/AffidaContrattoDialog.tsx", 1],
  ["src/components/fatturazione/ContoDiCosto.tsx", 1],
  ["src/components/orders/generali/piano/Celle.tsx", 4],
])("%s: i campi con Esc = annulla sono marcati", (file, quanti) => {
  expect(readFileSync(file, "utf8").match(/data-esc-locale/g)?.length ?? 0).toBeGreaterThanOrEqual(quanti);
});

it.each([
  ["src/pages/azienda/OrderDetail.tsx", "variations.isError && !variations.data"],
  ["src/pages/azienda/RapportiniCommesse.tsx", "letturaRapportini.isError && !letturaRapportini.data"],
  ["src/components/orders/materiali/MaterialiPerFase.tsx", "erroreLettura && !datiMateriali"],
  ["src/components/orders/OrderCommissions.tsx", "erroreLettura && !commercialiLetti"],
  ["src/components/orders/generali/CommessaGeneraleDettaglio.tsx", "(isError && !r)"],
  ["src/hooks/usePermissions.ts", "permissionsIsError && !permissions"],
])("%s: una rilettura fallita con dati già letti non sostituisce la vista (e i suoi pop-up)", (file, regola) => {
  expect(readFileSync(file, "utf8")).toContain(regola);
});

it("l'anteprima del DDT non si chiude da sé a ogni interazione esterna", () => {
  expect(readFileSync("src/components/ddt/DDTFilePreview.tsx", "utf8")).not.toMatch(/onInteractOutside=\{onClose\}/);
});
