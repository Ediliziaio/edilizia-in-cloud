import { beforeEach, describe, expect, it, vi } from "vitest";
import { tranchePagamento } from "../../../supabase/functions/fv-genera-pdf/tranche";
import { renderFvPdfHtml } from "../../../supabase/functions/_shared/fvHtmlTemplate";
import { fmtEur } from "../../../supabase/functions/_shared/fvCalcoli";
import { buildFvPreviewBase } from "@/lib/moduli-vendita/fvPreviewData";
import { clienteDelProgetto, giorniValiditaFv, haCopiaFirmataOnline } from "@/lib/fotovoltaico/clienteProgetto";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

const testo = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/[\s\u00a0]+/g, " ");
const documento = (cambia: (d: ReturnType<typeof buildFvPreviewBase>) => void) => {
  const d = structuredClone(buildFvPreviewBase({}));
  cambia(d);
  return testo(renderFvPdfHtml(d));
};

describe("tranche del documento: gli importi della commessa", () => {
  const pct = (...p: number[]) => p.map((x, i) => ({ label: `R${i + 1}`, pct: x }));
  it("al centesimo, con somma esatta (stessi numeri di rate_da_piano_preventivo)", () => {
    expect(tranchePagamento(12345.67, pct(30, 40, 30)).map((r) => r.importo_eur)).toEqual([3703.7, 4938.27, 3703.7]);
    const terzi = tranchePagamento(10000, pct(33.33, 33.33, 33.34));
    expect(terzi.map((r) => r.importo_eur)).toEqual([3333, 3333, 3334]);
    expect(terzi[0].pct).toBe(33.33);
  });
  it("se non fanno 100 la differenza va sull'ultima; le righe a zero non si stampano", () => {
    expect(tranchePagamento(11000, pct(30, 50))).toEqual([{ label: "R1", pct: 30, importo_eur: 3300 }, { label: "R2", pct: 70, importo_eur: 7700 }]);
    expect(tranchePagamento(1000, pct(50, 0, 50)).map((r) => r.label)).toEqual(["R1", "R3"]);
    expect(tranchePagamento(0, pct(100))).toEqual([]);
  });
});

describe("documento per il cliente", () => {
  it("la validità finisce alla data contata sul calendario italiano", () => {
    // Le 23:30 UTC del 30 novembre in Italia sono già il primo dicembre.
    expect(documento((d) => { d.progetto.creato_il = "2026-11-30T23:30:00Z"; d.progetto.valido_giorni = 30; }))
      .toContain("30 giorni dalla data del documento, fino al 31 dicembre 2026");
  });
  it("le percentuali delle tranche hanno i decimali quando servono", () => {
    const t = documento((d) => { d.modalita_pagamento = { tipo: "diretto", tranche: tranchePagamento(10000, [{ label: "Prima", pct: 33.33 }, { label: "Seconda", pct: 66.67 }]), note: null }; });
    expect(t).toContain("33,33%");
    expect(t).toContain("66,67%");
    expect(t).toContain(" 100%");
  });
  it("«Perché farlo ora» usa solo i dati del preventivo", () => {
    let consumo = 0;
    const t = documento((d) => {
      consumo = d.progetto.consumo_annuo_kwh;
      d.template = { ...d.template, pdf_pages_order: [{ id: "bollette_240", visible: true }] } as typeof d.template;
      d.progetto.costo_kwh_attuale = 0.3; d.progetto.costi_fissi_annui_eur = 0;
      d.scenario.inflazione_energia_pct = 0.03;
    });
    expect(t).toContain("La tua energia, oggi e nei prossimi anni.");
    expect(t).toMatch(/0,30 €/);
    expect(t).toMatch(/3% all'anno/);
    expect(t).toContain(`Spesa stimata oggi ${fmtEur(consumo * 0.3).replace(/\s/g, " ")}`);
    expect(t).not.toMatch(/Codacons|\bISTAT\b|Confcommercio|\+240|11,5%|\+107|\bNPV\b|payback/);
  });
});

describe("scheda del preventivo", () => {
  it("azienda ed ente col loro nome, il privato con nome e cognome", () => {
    expect(clienteDelProgetto({ cliente_tipo: "pa", cliente_ragione_sociale: " Comune di Prova ", cliente_nome: "Ugo" })).toBe("Comune di Prova");
    expect(clienteDelProgetto({ cliente_tipo: "privato", cliente_ragione_sociale: "Vecchia Srl", cliente_nome: "Ugo", cliente_cognome: "Bo" })).toBe("Ugo Bo");
    expect(clienteDelProgetto({ cliente_tipo: "azienda" })).toBeNull();
  });
  it("firmato su carta: niente copia firmata online da cercare", () => {
    expect(haCopiaFirmataOnline({ stato: "firmato" })).toBe(true);
    expect(haCopiaFirmataOnline({ stato: "firmato", firma_modo: "carta" })).toBe(false);
    expect(haCopiaFirmataOnline({ stato: "emesso" })).toBe(false);
  });
  it("il link di firma dura quanto dice il documento", () => {
    expect(giorniValiditaFv(null, { scadenza_validita_preventivo_giorni: 15 })).toBe(15);
    expect(giorniValiditaFv({ template: { scadenza_validita_preventivo_giorni: 45 } }, { scadenza_validita_preventivo_giorni: 15 })).toBe(45);
    expect(giorniValiditaFv({ template: {} }, { scadenza_validita_preventivo_giorni: 15 })).toBe(30);
    expect(giorniValiditaFv(null, null)).toBe(30);
  });
});

describe("copia dall'elenco", () => {
  beforeEach(() => { rpc.mockReset(); });
  it("è un preventivo nuovo; col database non aggiornato si duplica come prima", async () => {
    const { duplicaProgettoFv } = await import("@/lib/fotovoltaico/queries");
    rpc.mockResolvedValueOnce({ data: "nuovo", error: null });
    expect(await duplicaProgettoFv("p", { comeRevisione: false })).toBe("nuovo");
    expect(rpc).toHaveBeenLastCalledWith("fv_duplica_progetto", { p_progetto_id: "p", p_come_revisione: false });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } }).mockResolvedValueOnce({ data: "vecchio", error: null });
    expect(await duplicaProgettoFv("p", { comeRevisione: false })).toBe("vecchio");
    expect(rpc).toHaveBeenLastCalledWith("fv_duplica_progetto", { p_progetto_id: "p" });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    await expect(duplicaProgettoFv("p", { comeRevisione: false })).rejects.toMatchObject({ code: "42501" });
  });
});
