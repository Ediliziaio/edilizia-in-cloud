import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { analisiVuota, risorsaVuota } from "@/lib/preventivi/analisiCosti";
import type { EsitoVerifica } from "@/lib/preventivi/coordinatore/coordinatore";
import type { DbLettura } from "@/lib/preventivi/coordinatore/agenti";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";
const mock = vi.hoisted(() => ({ hook: vi.fn(), analisi: null as unknown, esito: null as unknown,
  attesa: false, errore: undefined as string | undefined }));
vi.mock("@/hooks/useAnalisiCostiPreventivo", () => ({ useAnalisiCostiPreventivo: (ambito: unknown) => {
  mock.hook(ambito); return { analisi: mock.analisi, attesa: mock.attesa, errore: mock.errore };
} }));
vi.mock("@/lib/preventivi/coordinatore/coordinatore", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/preventivi/coordinatore/coordinatore")>(),
  coordinaVerifica: vi.fn(async () => mock.esito),
}));
import VerificaPrezziFonti from "@/components/computo/VerificaPrezziFonti";

function prepara() {
  const bozza = bozzaVuota();
  bozza.voci = [
    { ...voceVuota(), id: "idrico", descrizione: "Impianto idrico", quantita: "1", prezzo: "1600", unita: "a corpo", corpo: true },
    { ...voceVuota(), id: "altro", descrizione: "Altra lavorazione", quantita: "1", prezzo: "500", costo: "100" },
  ];
  const esito: EsitoVerifica = {
    voci: bozza.voci.map((v): EsitoVerifica["voci"][number] => ({ voceId: v.id, stato: "manuale", vendita: null, costo: null, candidati: [], conflitti: [], proposta: null, avvisi: [], marginePct: null })),
    controlli: [{ gravita: "avviso", codice: "margine_sotto_obiettivo", voceId: null, testo: "Vecchio avviso economico parziale" }],
    profilo: { margineObiettivoPct: 30, margineOrigine: "standard", margineAziendaPct: null, margineMinimoPct: 20, listinoPresente: false },
    economia: { ricavo: 500, costo: 100, marginePct: 80, vociConCosto: 1, vociSenzaCosto: 1 },
    misure: { ms: 0, letture: 0, chiamateAi: 0, vociTotali: 2, abbinamentiRiusati: 0, abbinamentiRifatti: 2, agentiRiletti: [], conFonte: 2, conPrezzo: 2, percentualeConFonte: 100 },
    mancanti: [],
  };
  mock.esito = esito;
  const analisi = analisiVuota();
  analisi.voci.idrico = [{ ...risorsaVuota("subappalto"), nome: "Idraulico", prezzo: "1050" }];
  mock.analisi = analisi;
  return { open: true, onOpenChange: vi.fn(), companyId: "demo", bozza, voci: bozza.voci, vediCosti: true,
    ambitoAnalisi: { draftId: "locale" }, onApplica: vi.fn(), db: {} as DbLettura };
}
beforeEach(() => { mock.hook.mockClear(); mock.attesa = false; mock.errore = undefined; });
describe("verifica prezzi con analisi privata", () => {
  it("mostra il costo delle risorse e sostituisce il vecchio avviso parziale", async () => {
    render(<VerificaPrezziFonti {...prepara()} />);
    await waitFor(() => expect(screen.getByTestId("economia-verifica").textContent?.replace(/\./g, "")).toContain("1150,00"));
    expect(screen.getByTestId("economia-verifica").textContent?.replace(/\./g, "")).toContain("2100,00");
    expect(screen.getByTestId("economia-verifica")).toHaveTextContent("45,2%");
    expect(screen.queryByText("Vecchio avviso economico parziale")).not.toBeInTheDocument();
    expect(mock.hook).toHaveBeenCalledWith({ companyId: "demo", tipo: "computo", id: "locale" });
  });
  it.each(["attesa", "errore"] as const)("%s non ripiega sul margine del vecchio coordinatore", async stato => {
    const props = prepara();
    mock.attesa = stato === "attesa"; mock.errore = stato === "errore" ? "Errore privato" : undefined;
    render(<VerificaPrezziFonti {...props} />);
    await waitFor(() => expect(screen.getByTestId("riepilogo-verifica")).toBeInTheDocument());
    expect(screen.queryByTestId("economia-verifica")).not.toBeInTheDocument();
    expect(screen.queryByText("Vecchio avviso economico parziale")).not.toBeInTheDocument();
    expect(screen.getByText(stato === "attesa" ? /Carico i costi per verificare/ : /Costi non disponibili/)).toBeInTheDocument();
  });
  it("non legge né mostra costi privati senza permesso o a popup chiuso", async () => {
    const props = prepara();
    const view = render(<VerificaPrezziFonti {...props} vediCosti={false} />);
    await waitFor(() => expect(screen.getByTestId("riepilogo-verifica")).toBeInTheDocument());
    expect(mock.hook).not.toHaveBeenCalled();
    expect(screen.queryByTestId("economia-verifica")).not.toBeInTheDocument();
    view.rerender(<VerificaPrezziFonti {...props} open={false} />);
    expect(mock.hook).not.toHaveBeenCalled();
  });
  it("con un prezzo indicativo mostra i costi ma non il margine definitivo", async () => {
    const props = prepara();
    props.bozza.voci[0].progressione_dati = progressioneIniziale({ quantita: 1, vendita: 1600 });
    props.bozza.voci[0].progressione_dati.vendita = { stato: "indicativo" };
    render(<VerificaPrezziFonti {...props} />);
    await waitFor(() => expect(screen.getByTestId("economia-verifica")).toHaveTextContent("non calcolabile"));
    expect(screen.getByTestId("economia-verifica").textContent?.replace(/\./g, "")).toContain("1150,00");
    expect(screen.getByTestId("economia-verifica")).toHaveTextContent("Prezzi o quantità di vendita da completare o confermare.");
  });
});
