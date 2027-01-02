import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import RisorsePagina from "@/components/silvio/RisorsePagina";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

vi.mock("@/components/guide/useGuideAmmesse", () => {
  const guide = [
    { id: "comm-guadagno", titolo: "Come verifico il margine?", verificata: true, percorso: "/azienda/ordini" },
    { id: "bozza", titolo: "Guida interna", verificata: false, percorso: "/azienda/ordini" },
    { id: "fattura", titolo: "Come creo una fattura?", verificata: true, percorso: "/azienda/documenti" },
  ];
  const archivio = { dettaglio: async () => ({ passi: ["Apri «Commesse» e poi la commessa.", "Apri «Cantiere».", "Controlla i dati."] }) };
  return { useGuideAmmesse: () => ({ guide, archivio }) };
});

it("propone le guide della commessa e cerca solo fra le guide verificate", () => {
  const scegli = vi.fn();
  render(<RisorsePagina pagina="/azienda/ordini/123" scegli={scegli} />);
  expect(screen.getByText(/margine/)).toBeVisible();
  expect(screen.queryByText(/interna|fattura/)).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "FATTURA" } });
  fireEvent.click(screen.getByText(/fattura/));
  expect(scegli).toHaveBeenCalledWith("fattura");
});

it("salta la commessa già aperta e segue la selezione reale della scheda", async () => {
  const scegli = vi.fn();
  render(<MemoryRouter><Tabs defaultValue="panoramica">
    <TabsList data-order-navigation="">
      <TabsTrigger value="panoramica">Panoramica</TabsTrigger>
      <TabsTrigger value="cantiere">Cantiere</TabsTrigger>
    </TabsList>
  </Tabs><RisorsePagina pagina="/azienda/ordini/123" scelta="comm-guadagno" scegli={scegli} /></MemoryRouter>);
  const tab = screen.getByRole("tab", {name: "Cantiere"});
  tab.getBoundingClientRect = () => new DOMRect(10,20,110,50);
  await waitFor(() => expect(tab).toHaveAttribute("data-silvio-evidenziato"));
  expect(document.querySelector("[data-silvio-luce]")).toBeTruthy();
  expect(screen.getByText("2/3")).toBeVisible();
  expect(tab).toHaveAttribute("aria-selected", "false");
  fireEvent.mouseDown(tab, { button: 0 });
  expect(await screen.findByText("3/3")).toBeVisible();
  expect(tab).not.toHaveAttribute("data-silvio-evidenziato");
  expect(document.querySelector("[data-silvio-luce]")).toBeNull();
  fireEvent.click(screen.getByText("Fine"));
  expect(scegli).toHaveBeenCalledOnce();
});
