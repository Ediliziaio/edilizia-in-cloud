import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProspettiInterniDialog } from "@/components/planimetrie/ProspettiInterniDialog";
import { bagnoRettangolare } from "@/lib/planimetrie/esempiBagno";
import { paretiDelLocale, rispettoAllaParete } from "@/lib/planimetrie/prospettoInterno";
import type { Elemento, Punto } from "../../../shared/planimetrie/modello";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as never }) }));
vi.mock("@/hooks/useBranding", () => ({ useBranding: () => ({ branding: null as never }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

function apri(extra: Partial<Parameters<typeof ProspettiInterniDialog>[0]> = {}) {
  const { locale, stato } = bagnoRettangolare();
  const onSposta = vi.fn<(id: string, campi: { posizione?: Punto; quotaDaPavimento?: number }) => void>();
  const onAggiungi = vi.fn<(e: Elemento) => void>(), onElimina = vi.fn<(id: string) => void>();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProspettiInterniDialog aperto onChiudi={() => undefined} stato={stato} titolo="Casa di prova" localeIniziale={locale.id}
        onSposta={onSposta} onAggiungi={onAggiungi} onElimina={onElimina} {...extra} />
    </QueryClientProvider>,
  );
  return { locale, stato, onSposta, onAggiungi, onElimina };
}

describe("vista Prospetti nell'editor", () => {
  it("senza altezza del rivestimento la si imposta dal prospetto", () => {
    const { stato } = bagnoRettangolare();
    const senza = { ...stato, locali: stato.locali.map(l => ({ ...l, finiture: { ...l.finiture, rivestimento: undefined as never } })) };
    const onRivestimento = vi.fn();
    const { locale } = apri({ stato: senza, onRivestimento });
    fireEvent.change(screen.getByLabelText("Altezza del rivestimento (cm)"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Imposta" }));
    expect(onRivestimento).toHaveBeenCalledWith(locale.id, 120);
  });
  it("tocca una parete nella piantina e la apre", () => {
    apri();
    fireEvent.click(document.querySelector('[data-parete="B"]')!);
    expect(screen.getByRole("tab", { name: /^Parete B,/ })).toHaveAttribute("aria-selected", "true");
  });
  it("mostra le pareti una per una, dalla A della porta", () => {
    apri();
    expect(screen.getAllByRole("tab").map(b => b.textContent)).toEqual(["A167", "B232", "C167", "D232"]);
    expect(screen.getByRole("tab", { name: /^Parete A,/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/167 × 281 cm/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /^Parete D,/ }));
    expect(screen.getByText(/232 × 281 cm/)).toBeInTheDocument();
    expect(screen.getByLabelText("Presa: da sx")).toHaveValue("27");
    expect(screen.getByLabelText("Presa: H")).toHaveValue("110");
    // Gli attacchi dedotti dal lavabo si vedono, con la tilde, ma non si scrivono finché non si fissano.
    expect(screen.getByText("~74,5")).toBeInTheDocument();
  });

  it("scrivere distanza e quota modifica l'elemento della pianta, non una copia", () => {
    const { locale, stato, onSposta } = apri();
    fireEvent.click(screen.getByRole("tab", { name: /^Parete D,/ }));
    const campo = screen.getByLabelText("Presa: da sx");
    fireEvent.change(campo, { target: { value: "40,5" } });
    fireEvent.blur(campo);
    expect(onSposta).toHaveBeenCalledTimes(1);
    const [id, campi] = onSposta.mock.calls[0];
    expect(id).toBe("presa-lavabo");
    const parete = paretiDelLocale(locale, stato)[3];
    expect(rispettoAllaParete(parete, campi.posizione!).u).toBeCloseTo(40.5, 6);
    expect(campi.quotaDaPavimento).toBeUndefined();
    const quota = screen.getByLabelText("Presa: H");
    fireEvent.change(quota, { target: { value: "95" } });
    fireEvent.blur(quota);
    expect(onSposta.mock.calls[1]).toEqual(["presa-lavabo", { quotaDaPavimento: 95 }]);
    // Un testo che non è un numero non scrive niente.
    fireEvent.change(quota, { target: { value: "boh" } });
    fireEvent.blur(quota);
    expect(onSposta).toHaveBeenCalledTimes(2);
  });

  it("riscrivere lo stesso numero su una quota stimata la conferma", () => {
    const { onSposta } = apri();
    // Parete A: l'interruttore ha la quota standard, non una misura.
    const quota = screen.getByLabelText("Interruttore: H");
    expect(quota).toHaveValue("110");
    fireEvent.change(quota, { target: { value: "11" } });
    fireEvent.change(quota, { target: { value: "110" } });
    fireEvent.blur(quota);
    expect(onSposta).toHaveBeenCalledWith("interruttore", { quotaDaPavimento: 110 });
    // Uscire dal campo senza toccarlo non scrive niente.
    fireEvent.blur(screen.getByLabelText("Interruttore: da sx"));
    expect(onSposta).toHaveBeenCalledTimes(1);
  });

  it("fissa un attacco dedotto e toglie un punto", () => {
    const { locale, onAggiungi, onElimina } = apri();
    fireEvent.click(screen.getByRole("tab", { name: /^Parete D,/ }));
    fireEvent.click(screen.getAllByRole("button", { name: "Fissa il punto per correggerlo" })[0]);
    expect(onAggiungi).toHaveBeenCalledTimes(1);
    expect(onAggiungi.mock.calls[0][0]).toMatchObject({ tipo: "punto_acqua", etichetta: "Acqua calda", quotaDaPavimento: 55, localeId: locale.id, origine: "rilevata" });
    const riga = screen.getByLabelText("Presa: H").closest("li")!;
    fireEvent.click(within(riga).getByRole("button", { name: "Togli il punto" }));
    expect(onElimina).toHaveBeenCalledWith("presa-lavabo");
  });

  it("in sola lettura i campi sono fermi e non si aggiunge niente", () => {
    apri({ solaLettura: true });
    fireEvent.click(screen.getByRole("tab", { name: /^Parete D,/ }));
    expect(screen.getByLabelText("Presa: da sx")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Acqua fredda/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Schede per mestiere/ })).toBeEnabled();
  });
});
