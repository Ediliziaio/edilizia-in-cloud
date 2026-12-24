import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi, beforeEach } from "vitest";
import { ConfrontoSubappalto } from "@/components/orders/ConfrontoSubappalto";
import { PrevisioneFineLavori } from "@/components/orders/PrevisioneFineLavori";
import { scegliNelMenu, setupRadixMenus } from "@/test/helpers/radixMenus";
setupRadixMenus();
const stato = vi.hoisted(() => ({ mutate: vi.fn(), errore: false }));
vi.mock("@/hooks/useConfrontoSubappalto", () => ({
  useConfrontoSubappalto: () => ({
    query: {
      isError: stato.errore,
      data: {
        contratto: { importo_contrattuale: 18000, elenco_lavori: [] as never[] },
        sal: [] as never[],
        misure: [] as never[],
        fatture: [] as never[],
        ritenute: [] as never[],
        varianti: [] as never[],
        quadri: [] as never[],
        storico: [] as never[],
      },
    },
    salva: { mutate: stato.mutate },
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewCosts: true, canEditOrders: true }),
}));
vi.mock("@/hooks/useStimeAFinire", () => ({
  useStimeAFinire: (id: string) => ({
    isSuccess: true,
    data: { companyId: "A", stime: id === "008" ? {} : id === "008-stimata" ? { altri: 0 } : { materiali: 30000 }, quando: {} },
  }),
  useSalvaStimeAFinire: () => ({ mutate: stato.mutate }),
}));
const props = {
  companyId: "A",
  orderId: "O",
  contrattoId: "C",
  titolo: "Posa",
  chiudi: () => {},
};
beforeEach(() => {
  stato.errore = false;
  stato.mutate.mockClear();
});
it("solo lettura, nessuna misura equivale a informazione assente", () => {
  render(<ConfrontoSubappalto {...props} modifica={false} />);
  expect(screen.queryByText("Salva versione")).toBeNull();
  expect(screen.getByText(/Quadro misure assente/)).toBeTruthy();
});
it("salva solo una revisione manuale, conserva zero e consente la virgola", () => {
  render(<ConfrontoSubappalto {...props} modifica />);
  fireEvent.keyDown(screen.getByRole("tab", {name:"Contratto"}), {key:"Enter"});
  fireEvent.change(screen.getByLabelText("Budget interno (€)"), {
    target: { value: "0" },
  });
  fireEvent.change(screen.getByLabelText("Offerta ditta (€)"), {
    target: { value: "17200,50" },
  });
  fireEvent.change(screen.getByLabelText(/Documento di riferimento/), {
    target: { value: "Offerta 123" },
  });
  fireEvent.click(screen.getByText("Salva versione"));
  expect(stato.mutate).toHaveBeenCalledExactlyOnceWith({
    budget: 0,
    offerta: 17200.5,
    motivo: "Offerta 123",
    versione: 1,
  });
});
it("un errore non diventa un saldo a zero", () => {
  stato.errore = true;
  render(<ConfrontoSubappalto {...props} modifica />);
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Fatturato netto")).toBeNull();
});
it("ritardo di un mese, 11000 diventano 8000, azzerabile e senza salvataggio", async () => {
  const view = render(
    <PrevisioneFineLavori
      orderId="C"
      mostraMargini
      maturatoStimato={false}
      impegniOda={{ materiali: 19000 }}
      subappaltiDaMaturare={0}
      quotaMensile={3000}
      ricavi={{ budget: 120000, maturati: 60000, finali: 120000 }}
      struttura={{ budget: 12000, maturata: 6000, futura: 6000 }}
      righe={[
        {
          key: "materiali",
          label: "Materiali",
          preventivo: 90000,
          consuntivo: 67000,
          gruppo: "diretti",
        },
      ]}
    />,
  );
  expect(view.container.textContent).toContain("11.000,00");
  const grafico = screen.getByRole("group", { name: "Dal ricavo al risultato" });
  expect(grafico.textContent).toContain("11.000,00");
  await scegliNelMenu("Simula un ritardo", "Ritardo di 1 mese");
  expect(grafico.textContent).toContain("8.000,00");
  expect(view.container.textContent).toContain("6,67%");
  await scegliNelMenu("Simula un ritardo", "Nessun ritardo");
  expect(view.container.textContent).toContain("11.000,00");
  expect(stato.mutate).not.toHaveBeenCalled();
});

it("a chi non vede gli importi di vendita la riga dei ricavi è «—», i costi restano", () => {
  const previsione = (ricaviRiservati: boolean) => <PrevisioneFineLavori orderId="C" mostraMargini={false} maturatoStimato impegniOda={{ materiali: 0 }} subappaltiDaMaturare={0}
    ricavi={{ budget: 0, maturati: 0, finali: 0 }} struttura={{ budget: null, maturata: null, futura: null }} ricaviRiservati={ricaviRiservati}
    righe={[{ key: "materiali", label: "Materiali", preventivo: 90000, consuntivo: 67000, gruppo: "diretti" }]} />;
  const vista = render(previsione(true));
  // `hidden`: la spiegazione aperta copre la tabella ai lettori di schermo.
  const riga = (nome: string) => screen.getByRole("button", { name: nome, hidden: true }).closest("tr")!.textContent!;
  expect(riga("Ricavi")).toContain("—");
  expect(riga("Ricavi")).not.toMatch(/\d/);
  expect(riga("Materiali")).toContain("67.000,00");
  fireEvent.click(screen.getByRole("button", { name: "Ricavi" }));
  expect(vista.container.textContent + document.body.textContent!).toContain("Solo chi vede gli importi di vendita");
  vista.rerender(previsione(false));
  expect(riga("Ricavi")).toContain("0,00");
});

it("apre le lavorazioni nella stessa tabella senza modificare stime o totali", () => {
  const view = render(
    <PrevisioneFineLavori
      orderId="C" mostraMargini maturatoStimato={false}
      impegniOda={{ materiali: 0 }} subappaltiDaMaturare={12600}
      ricavi={{ budget: 85000, maturati: 30000, finali: 85000 }}
      struttura={{ budget: null, maturata: null, futura: null }}
      righe={[{ key: "subappalti", label: "Subappalti e ditte", gruppo: "diretti", preventivo: 16500, consuntivo: 5400 }]}
      righeSubappalti={(voce, _, celle) => voce && <tr><th>Posa</th>{celle(voce)}</tr>}
    />,
  );
  const voce = screen.getByRole("button", { name: "Subappalti e ditte" });
  const totale = screen.getByRole("button", { name: "Costi diretti" }).closest("tr");
  const prima = totale?.textContent;
  expect(screen.queryByText("Posa")).toBeNull();
  fireEvent.click(voce);
  const posa = screen.getByText("Posa").closest("tr");
  expect(voce.closest("tr")?.nextElementSibling).toBe(posa);
  expect(posa?.querySelectorAll("td")).toHaveLength(5);
  expect(posa?.textContent).toContain("5.400,00");
  expect(posa?.textContent).toContain("12.600,00");
  expect(totale?.textContent).toBe(prima);
  expect(view.container.querySelectorAll("table")).toHaveLength(1);
  fireEvent.click(voce);
  expect(screen.queryByText("Posa")).toBeNull();
  expect(stato.mutate).not.toHaveBeenCalled();
});

it("gli ordini aperti non riappaiono tra gli acquisti maturati", () => {
  render(
    <PrevisioneFineLavori
      mostraMargini maturatoStimato={false}
      impegniOda={{ materiali: 19000 }} subappaltiDaMaturare={0}
      ricavi={{ budget: 85000, maturati: 30000, finali: 85000 }}
      struttura={{ budget: null, maturata: null, futura: null }}
      righe={[{ key: "materiali", label: "Materiali", gruppo: "diretti", preventivo: 70000, consuntivo: 67000 }]}
      dettagli={{ materiali: [{ id: "acquisti", label: "Acquisti", value: 67000 }] }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Materiali" }));
  expect(screen.getByText("Acquisti al netto degli ordini aperti").closest("tr")?.textContent).toContain("48.000,00");
  expect(screen.getByText("Coperto da ordini e contratti").closest("tr")?.textContent).toContain("19.000,00");
});

it("mantiene la bozza passando fra contratto, SAL e lavorazioni senza salvare", () => {
  render(<ConfrontoSubappalto {...props} modifica />);
  const scheda = (name: string) => screen.getByRole("tab", { name });
  expect(scheda("Lavorazioni").getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(scheda("Contratto"), { key: "Enter" });
  const budget = screen.getByLabelText("Budget interno (€)");
  fireEvent.change(budget, { target: { value: "16500,00" } });
  fireEvent.keyDown(scheda("SAL e fatture"), { key: "Enter" });
  expect(screen.getByText("Fatturato netto")).toBeTruthy();
  expect(screen.getByText("Stati di avanzamento · 0")).toBeTruthy();
  expect(screen.getByText("Fatture e note di credito · 0")).toBeTruthy();
  fireEvent.keyDown(scheda("Contratto"), { key: "Enter" });
  expect((screen.getByLabelText("Budget interno (€)") as HTMLInputElement).value).toBe("16500,00");
  expect(stato.mutate).not.toHaveBeenCalled();
});

it("008 distingue la perdita già a budget dallo scostamento, anche nella vista ad oggi", () => {
  const renderizza = (visibile: boolean, orderId = "008-stimata") => <PrevisioneFineLavori key={orderId}
    orderId={orderId} mostraMargini={visibile} maturatoStimato={false} impegniOda={{ materiali: 11748 }} subappaltiDaMaturare={0}
    ricavi={{ budget: 15800, maturati: null, finali: 15800 }}
    struttura={{ budget: null, maturata: null, futura: null }}
    righe={[
      { key: "materiali", label: "Materiali", preventivo: 15248, consuntivo: 15248, gruppo: "diretti" },
      { key: "altri", label: "Altro", preventivo: 1131.33, consuntivo: 1131.33, gruppo: "diretti" },
    ]} />;
  const vista = render(renderizza(true));
  expect(vista.container.textContent).toContain("Perdita diretta prevista · 579,33");
  fireEvent.click(screen.getByRole("button", { name: "Fine lavori" }));
  expect(vista.container.textContent).toContain("Perdita a budget");
  expect(vista.container.textContent).toContain("16.379,33");
  vista.rerender(renderizza(false));
  expect(vista.container.textContent).not.toContain("Perdita diretta prevista");
  expect(vista.container.textContent).not.toContain("Perdita a budget");
  // Senza la stima, la voce che ha finito il budget a lavori in corso tiene aperto il finale.
  vista.rerender(renderizza(true, "008"));
  expect(vista.container.textContent).toContain("Perdita minima sui costi noti · 579,33");
  expect(vista.container.textContent).toContain("Per chiudere il finale manca la stima di: Altro.");
  fireEvent.click(screen.getByRole("button", { name: "Fine lavori" }));
  expect(vista.container.textContent).toContain("Perdita minima sui costi noti · 579,33");
  const limite = screen.getByRole("cell", { name: /^≤ -?−?579,33/ });
  expect(limite.className).toContain("text-red-700");
  expect(vista.container.textContent).toMatch(/≥ 16\.379,33/);
  fireEvent.click(screen.getByRole("button", { name: "Margine diretto" }));
  fireEvent.click(screen.getByRole("button", { name: "Come si calcola" }));
  expect(screen.getByRole("dialog").textContent).toMatch(/≤ .?579,33/);
});

it("con la struttura nota la perdita minima la comprende, anche se il margine diretto resta positivo", () => {
  const vista = render(<PrevisioneFineLavori orderId="008" mostraMargini maturatoStimato={false} impegniOda={{ materiali: 0 }} subappaltiDaMaturare={0}
    ricavi={{ budget: 1000, maturati: 500, finali: 1000 }} struttura={{ budget: 300, maturata: 100, futura: 200 }}
    righe={[{ key: "manodopera", label: "Manodopera", preventivo: 900, consuntivo: 900, gruppo: "diretti" }]} />);
  expect(vista.container.textContent).toContain("Perdita minima dopo struttura · 200,00");
  expect(vista.container.textContent).toMatch(/≤ .?200,00/);
});

it("a fine lavori nasconde la stima a zero ma permette di aprirla senza salvare", () => {
  render(<PrevisioneFineLavori orderId="008" mostraMargini lavoriTerminati maturatoStimato={false}
    impegniOda={{ materiali: 0 }} subappaltiDaMaturare={0} ricavi={{budget:100,maturati:100,finali:100}}
    struttura={{budget:0,maturata:0,futura:0}}
    righe={[{key:"materiali",label:"Materiali",preventivo:80,consuntivo:60,gruppo:"diretti"}]} />);
  fireEvent.click(screen.getByRole("button", {name:"Materiali"}));
  expect(screen.queryByRole("spinbutton")).toBeNull();
  fireEvent.click(screen.getByRole("button", {name:/Aggiungi spesa a finire/}));
  expect(screen.getByRole("spinbutton")).toHaveAttribute("placeholder","0");
  expect(stato.mutate).not.toHaveBeenCalled();
});

it("mantiene la voce aperta quando il conto si rimonta, senza trasferire stime o aperture ad altre commesse", () => {
  const commessa = { chiave: "A-008", voci: new Set<string>() };
  const vista = (aperturaConto: typeof commessa) => <PrevisioneFineLavori aperturaConto={aperturaConto}
    orderId="008" mostraMargini lavoriTerminati maturatoStimato={false} impegniOda={{ materiali: 0 }} subappaltiDaMaturare={0}
    ricavi={{budget:100,maturati:100,finali:100}} struttura={{budget:0,maturata:0,futura:0}}
    righe={[{key:"materiali",label:"Materiali",preventivo:80,consuntivo:60,gruppo:"diretti"}]} />;
  const voce = () => screen.getByRole("button", {name:"Materiali"});
  const prima = render(vista(commessa));
  fireEvent.click(voce());
  fireEvent.click(screen.getByRole("button", {name:/Aggiungi spesa a finire/}));
  prima.unmount();
  const seconda = render(vista(commessa));
  expect(voce()).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByRole("spinbutton")).toBeNull();
  seconda.unmount();
  render(vista({chiave:"B-008",voci:new Set()}));
  expect(voce()).toHaveAttribute("aria-expanded", "false");
  expect(stato.mutate).not.toHaveBeenCalled();
});
