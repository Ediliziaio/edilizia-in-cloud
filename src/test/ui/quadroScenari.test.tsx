import { QuadroPrevisionale } from "@/components/orders/generali/design/QuadroPrevisionale";
import { numeriOperazione } from "@/lib/orders/generali/numeriOperazione";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FiltriQuadro, QuadroScenari } from "@/components/orders/generali/piano/QuadroScenari";
import { IvaVendite } from "@/components/orders/generali/piano/IvaVendite";
import { usePreferenzeQuadro } from "@/hooks/usePreferenzeQuadro";
import { calcolaPianoEconomico, type VocePiano } from "@/lib/orders/generali/pianoConti";

const auth = vi.hoisted(() => ({ effectiveCompany: { id: "a" }, user: { id: "utente" }, role: "staff" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: [] as never[], error: null as null }),
    from: () => ({
      select: () => ({
        eq: (_: string, id: string) => ({
          maybeSingle: async () => ({
            data: { quadro_piano: id === "a" ? { sviluppo: { vista: "tutte", base: "costi", iva: true } } : {} },
            error: null as null,
          }),
        }),
      }),
    }),
  },
}));
const v: VocePiano = {
  id: "1",
  tipo: "ricavo",
  categoria: "vendite",
  descrizione: "Unità A",
  importo: 200000,
  mese: "2027-07",
  durataMesi: 1,
  figliaId: null,
  categorieCosto: [],
  aFinire: null,
  nota: null,
  ordine: 1,
  origineId: null,
  aliquotaIva: 4,
};
const piano = calcolaPianoEconomico({
  oggi: "2026-12-01",
  generaleId: "g",
  voci: [
    v,
    {
      ...v,
      id: "2",
      tipo: "costo",
      categoria: "terreno",
      descrizione: "Terreno",
      mese: "2027-01",
      importo: 160000,
      aliquotaIva: 0,
    },
  ],
  righe: [],
  incassi: [],
  pagamenti: [],
  figlie: [],
});
function Test({ modello }: { modello: "appalto" | "sviluppo" }) {
  const pref = usePreferenzeQuadro(modello, "g");
  return (
    <>
      <FiltriQuadro pref={pref} modello={modello} />
      {pref.scelte.vista !== "classica" && (
        <QuadroScenari piano={piano} scelte={pref.scelte} link="/piano" riferimento={null} id="g" />
      )}
    </>
  );
}
afterEach(() => {
  cleanup();
  localStorage.clear();
  auth.effectiveCompany.id = "a";
  auth.user.id = "utente";
});
it("IVA, percentuale e vista restano indipendenti per azienda, operatore e modello", async () => {
  const client = new QueryClient();
  const ui = (modello: "sviluppo" | "appalto" = "sviluppo") => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Test modello={modello} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(ui());
  await waitFor(() => expect(screen.getAllByText(/208.000,00/)).toHaveLength(2));
  expect(screen.getAllByText(/25% sui costi/)).toHaveLength(2);
  expect(screen.queryByText("Imposta per l’azienda")).toBeNull();
  const sim = () => screen.getByLabelText(/Simulazione IVA sulle vendite/);
  fireEvent.change(sim(), { target: { value: "10" } });
  expect(sim()).toHaveValue("10");
  expect(screen.getAllByText(/208.000,00/)).toHaveLength(2);
  const vista = () => screen.getByLabelText("Vista della commessa");
  fireEvent.change(vista(), { target: { value: "stima" } });
  fireEvent.change(screen.getByLabelText("Base del margine"), { target: { value: "ricavi" } });
  expect(screen.getByText("20% sui ricavi")).toBeVisible();
  expect(screen.getByText(/40.000,00/, { selector: "strong" })).toBeVisible();
  fireEvent.change(screen.getByLabelText("Importi della commessa"), { target: { value: "0" } });
  expect(screen.queryByText(/208.000,00/)).toBeNull();
  expect(screen.getByText(/40.000,00/, { selector: "strong" })).toBeVisible();
  rerender(ui("appalto"));
  expect(vista()).toHaveValue("classica");
  auth.effectiveCompany.id = "b";
  rerender(ui());
  expect(vista()).toHaveValue("classica");
  auth.effectiveCompany.id = "a";
  auth.user.id = "altro";
  rerender(ui());
  await waitFor(() => expect(vista()).toHaveValue("tutte"));
  auth.user.id = "utente";
  rerender(ui());
  expect(vista()).toHaveValue("stima");
  fireEvent.click(screen.getByText("Ripristina vista aziendale"));
  expect(vista()).toHaveValue("tutte");
  expect(sim()).toHaveValue("");
});
it("seleziona solo vendite prive di aliquota, preserva lo zero esplicito", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IvaVendite
        versione="v"
        voci={[v, { ...v, id: "2", aliquotaIva: 0 }, { ...v, id: "3", aliquotaIva: null, descrizione: "Unità C" }]}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText(/Completa IVA vendite/));
  fireEvent.change(await screen.findByLabelText("Aliquota sulle vendite selezionate"), { target: { value: "4" } });
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(screen.getByText(/Unità C/)).toHaveTextContent("208.000");
});

it("cambia gli importi nelle due righe originali mantenendo reale e margini al netto", () => {
  const quadro = (stima: boolean, iva: boolean) => (
    <MemoryRouter>
      <QuadroPrevisionale
        n={numeriOperazione({
          venditaPrevista: 2496000, costiPrevisti: stima ? 1922660.82 : 1919354.63,
          venduto: null, speso: 744173.17, superficie: null,
        })}
        stima={stima}
        suiCosti
        etichettaVendita="Vendite"
        incassato={null}
        ivaVendite={iva ? { netto: 2496000, lordo: 2595840, simulazione: 4, errore: false } : undefined}
      />
    </MemoryRouter>
  );
  const { rerender } = render(quadro(false, true));
  const tabella = screen.getByRole("table");
  expect(screen.getAllByRole("rowheader")).toHaveLength(2);
  expect(tabella).toHaveTextContent("2.595.840");
  expect(tabella).toHaveTextContent("4% simulata");
  expect(tabella).toHaveTextContent("576.645");
  expect(tabella).toHaveTextContent("30% sui costi");
  expect(tabella).toHaveTextContent("744.173");
  rerender(quadro(true, false));
  expect(screen.getByRole("table")).toBe(tabella);
  expect(tabella).toHaveTextContent("Stima finale");
  expect(tabella).toHaveTextContent("2.496.000");
  expect(tabella).toHaveTextContent("573.339");
  expect(tabella).toHaveTextContent("29,8% sui costi");
  expect(tabella).toHaveTextContent("744.173");
  expect(tabella).not.toHaveTextContent("simulata");
});

it("nel menu Importi cambia il confronto mantenendo indipendenti IVA e base del margine", async () => {
  function Menu() {
    const pref = usePreferenzeQuadro("sviluppo", "g");
    return <FiltriQuadro pref={pref} modello="sviluppo" compatto />;
  }
  render(<QueryClientProvider client={new QueryClient()}><Menu /></QueryClientProvider>);
  const confronto = screen.getByLabelText("Confronta con il reale");
  const iva = screen.getByLabelText("Importi della commessa");
  const base = screen.getByLabelText("Base del margine");
  await waitFor(() => expect(base).toHaveValue("costi"));
  expect(confronto).toHaveValue("classica");
  fireEvent.change(confronto, { target: { value: "stima" } });
  expect(iva).toHaveValue("1");
  fireEvent.change(iva, { target: { value: "0" } });
  expect(confronto).toHaveValue("stima");
  expect(base).toHaveValue("costi");
  expect(screen.queryByLabelText(/Simulazione IVA sulle vendite/)).toBeNull();
  fireEvent.click(screen.getByText("Ripristina vista aziendale"));
  expect(confronto).toHaveValue("classica");
  expect(iva).toHaveValue("1");
});
