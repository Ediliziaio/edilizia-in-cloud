/** I numeri e i grafici pronti di «Aggiungi un riquadro»: solo quelli che il database sa calcolare davvero. */
import { describe, expect, it } from "vitest";
import { leggiBlocchi, scriviBlocchi, type Blocco } from "@/lib/cruscotto/blocchi";
import { aspettoMetrica, finestraAndamento, MISURE_GRAFICO, MISURE_NUMERO, mesiPieni, notaIva, urlMetrica, widgetDiMisura } from "@/lib/cruscotto/misure";
import { TINTE } from "@/lib/cruscotto/tinte";
import { definizioneMetrica } from "@/lib/dashboardBuilder/metricRegistry";

const TUTTE = [...MISURE_NUMERO, ...MISURE_GRAFICO];
/** Contano in un altro modo rispetto alle pagine, o il database risponde vuoto: due cifre diverse per la stessa cosa. */
const FUORI = ["revenue_total", "margin_total", "overdue_receivables", "installments_overdue", "leads_new", "appointments_count", "appointments_booked",
  "appointments_completed", "cashflow_forecast_30d", "order_avg_value", "order_avg_duration"];

describe("misure pronte", () => {
  it("ognuna ha una definizione nel catalogo, un nome e un identificativo suoi", () => {
    for (const m of TUTTE) expect(definizioneMetrica(m.config.metric), m.id).not.toBeNull();
    expect(new Set(TUTTE.map((m) => m.id)).size).toBe(TUTTE.length);
    expect(new Set(TUTTE.map((m) => m.nome)).size).toBe(TUTTE.length);
  });

  it("non propone le metriche che darebbero una cifra diversa da quella delle pagine", () => {
    expect(TUTTE.filter((m) => FUORI.includes(m.config.metric!))).toEqual([]);
  });

  it("un numero si confronta col periodo prima solo se è un flusso", () => {
    for (const m of MISURE_NUMERO) expect(m.config.compareTo === "prev_period", m.id).toBe(definizioneMetrica(m.config.metric)!.natura === "flusso");
  });

  it("aggiunta e riletta dal database resta la stessa", () => {
    const blocchi: Blocco[] = [
      { tipo: "numeri", id: "n", titolo: "", voci: MISURE_NUMERO.slice(0, 2).map((m) => ({ id: widgetDiMisura(m).id, widget: widgetDiMisura(m) })) },
      { tipo: "widget", id: widgetDiMisura(MISURE_GRAFICO[0]).id, widget: widgetDiMisura(MISURE_GRAFICO[0]) },
    ];
    const riletti = leggiBlocchi(scriviBlocchi(blocchi));
    expect(riletti.map((b) => b.id)).toEqual(blocchi.map((b) => b.id));
    expect(riletti[0].tipo === "numeri" && riletti[0].voci.map((v) => v.id)).toEqual(MISURE_NUMERO.slice(0, 2).map((m) => widgetDiMisura(m).id));
  });
});

describe("come si presenta una metrica", () => {
  it("ha sempre un'icona e una delle cinque tinte, anche se è di una dashboard vecchia", () => {
    for (const id of [...TUTTE.map((m) => m.config.metric!), ...FUORI, "sconosciuta"]) {
      const a = aspettoMetrica(id);
      expect(a.icona, id).toBeTruthy();
      expect(TINTE).toContain(a.tinta);
    }
  });

  it("dice l'IVA solo dove si sa", () => {
    expect(notaIva("payments_real")).toBe("IVA esclusa");
    expect(notaIva("revenue_real")).toBe("IVA inclusa");
    expect(notaIva("customers_top")).toBe("IVA esclusa");
    expect(notaIva("pipeline_value")).toBeUndefined();
    expect(notaIva("orders_open")).toBeUndefined();
  });

  it("porta alla sua pagina solo chi la può aprire", () => {
    const nessuno = { isAdmin: false } as never;
    expect(urlMetrica("orders_open", nessuno)).toBeUndefined();
    expect(urlMetrica("orders_open", { isAdmin: false, canViewOrders: true } as never)).toBe("/azienda/ordini");
    expect(urlMetrica("stock_low", { isAdmin: true } as never)).toBe("/azienda/magazzino");
  });
});

describe("andamenti", () => {
  it("coprono sempre dodici mesi interi, compreso quello in corso", () => {
    expect(finestraAndamento(new Date(2026, 11, 23))).toEqual({ from: "2026-01-01", to: "2026-12-23" });
    expect(finestraAndamento(new Date(2027, 1, 3))).toEqual({ from: "2026-03-01", to: "2027-02-03" });
  });

  it("un mese senza niente è uno zero, non un mese che manca", () => {
    const mesi = mesiPieni([{ key: "2026-10", label: "ott 26", value: 5 }, { key: "2026-12", label: "dic 26", value: 7 }], new Date(2026, 11, 23));
    expect(mesi).toHaveLength(12);
    expect(mesi.map((m) => m.valore)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 7]);
    expect(mesi[0].key).toBe("2026-01");
    expect(mesi[11].nome).toMatch(/dic/);
  });
});
