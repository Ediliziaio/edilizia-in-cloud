/**
 * Il pannello «Scadenze» delle fatture ricevute: si sceglie, ed esce il filtro che la
 * lista applica. Qui si prova quello che la logica pura non vede — che i clic arrivino al
 * filtro giusto, che i mesi spuntati e l'intervallo non si contraddicano, e che la
 * modalità scelta resti insieme al periodo.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PannelloScadenze } from "@/components/fatturazione/FiltroScadenzeRicevute";
import { FILTRO_SCADENZE_VUOTO, type FiltroScadenze } from "@/lib/fatturazione/filtroScadenzeRicevute";

const OGGI = "2026-12-01";

afterEach(cleanup);

function mostra(filtro: Partial<FiltroScadenze> = {}, avvisoAnno?: { anno: string; tuttiGliAnni: () => void }) {
  const cambia = vi.fn();
  render(
    <PannelloScadenze
      filtro={{ ...FILTRO_SCADENZE_VUOTO, ...filtro }}
      cambia={cambia}
      mesiDisponibili={["2027-01", "2026-12", "2026-11"]}
      modalitaDisponibili={["Bonifico", "RiBa"]}
      oggi={OGGI}
      avvisoAnno={avvisoAnno}
    />,
  );
  return cambia;
}

describe("pannello delle scadenze", () => {
  it("«Questo mese» chiede il mese di oggi, non l'anno intero", () => {
    const cambia = mostra();
    fireEvent.click(screen.getByRole("button", { name: "Questo mese" }));
    expect(cambia).toHaveBeenCalledWith({ modo: "mesi", mesi: ["2026-12"], da: "", a: "" });
  });

  it("«Mese prossimo» passa l'anno quando serve", () => {
    const cambia = mostra();
    fireEvent.click(screen.getByRole("button", { name: "Mese prossimo" }));
    expect(cambia).toHaveBeenCalledWith({ modo: "mesi", mesi: ["2027-01"], da: "", a: "" });
  });

  it("spuntare un secondo mese li tiene entrambi", () => {
    const cambia = mostra({ modo: "mesi", mesi: ["2026-11"] });
    fireEvent.click(screen.getByRole("checkbox", { name: "dicembre 2026" }));
    expect(cambia).toHaveBeenCalledWith({ modo: "mesi", mesi: ["2026-11", "2026-12"], da: "", a: "" });
  });

  it("togliere la spunta lascia gli altri mesi", () => {
    const cambia = mostra({ modo: "mesi", mesi: ["2026-11", "2026-12"] });
    fireEvent.click(screen.getByRole("checkbox", { name: "novembre 2026" }));
    expect(cambia).toHaveBeenCalledWith({ modo: "mesi", mesi: ["2026-12"], da: "", a: "" });
  });

  it("l'intervallo spegne i mesi spuntati, così non si contraddicono", () => {
    const cambia = mostra({ modo: "mesi", mesi: ["2026-11"] });
    fireEvent.change(screen.getByLabelText("Scadenza dal"), { target: { value: "2026-11-30" } });
    expect(cambia).toHaveBeenCalledWith({ modo: "intervallo", mesi: [], da: "2026-11-30" });
  });

  it("la modalità si scambia senza toccare il periodo", () => {
    const cambia = mostra({ modo: "scadute" });
    fireEvent.click(screen.getByRole("checkbox", { name: /solo rate non pagate/i }));
    expect(cambia).toHaveBeenCalledWith({ soloNonPagate: true });
  });

  it("con modalità e periodo insieme spiega che cerca una sola rata", () => {
    mostra({ modo: "mesi", mesi: ["2026-11"], metodo: "RiBa" });
    expect(screen.getByText(/una rata che sia insieme «RiBa» e nel periodo scelto/)).toBeInTheDocument();
  });

  it("senza periodo non promette niente sulla stessa rata", () => {
    mostra({ metodo: "RiBa" });
    expect(screen.queryByText(/nel periodo scelto/)).not.toBeInTheDocument();
  });

  it("avverte che si sta guardando un anno solo, e offre di guardarli tutti", () => {
    const tuttiGliAnni = vi.fn();
    mostra({ modo: "mesi", mesi: ["2026-11"] }, { anno: "2026", tuttiGliAnni });
    expect(screen.getByText(/solo le fatture del 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guarda tutti gli anni" }));
    expect(tuttiGliAnni).toHaveBeenCalled();
  });

  it("«Azzera» compare solo a filtro acceso e rimette tutto come prima", () => {
    mostra();
    expect(screen.queryByRole("button", { name: /azzera/i })).not.toBeInTheDocument();
    cleanup();
    const cambia = mostra({ modo: "scadute", soloNonPagate: true });
    fireEvent.click(screen.getByRole("button", { name: /azzera/i }));
    expect(cambia).toHaveBeenCalledWith(FILTRO_SCADENZE_VUOTO);
  });
});
