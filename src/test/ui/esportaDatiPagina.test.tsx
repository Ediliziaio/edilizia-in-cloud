/**
 * Impostazioni → Esporta i dati (rifatta il 22/12/2026).
 *
 *  - Si parte da «A cosa ti serve?»: la risposta sceglie elenchi, periodo e
 *    formato, e tutto resta correggibile.
 *  - La pagina dice cosa NON c'è, e a chi non è amministratore che vede solo la
 *    sua parte.
 *  - Il motivo per cui un elenco manca arriva in italiano, nella pagina e nel file.
 *  - Il registro si scrive prima di consegnare il file.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const stato = vi.hoisted(() => ({
  mobile: false,
  canExportClients: true,
  isAdmin: true,
  filtri: [] as Array<Record<string, unknown>>,
  leggimiExcel: "",
  fogliExcel: [] as string[],
  registroRotto: false,
  tabellaInErrore: null as string | null,
  fileNelloZip: {} as Record<string, string>,
  registrate: [] as Array<Record<string, unknown>>,
  toasts: [] as Array<{ tipo: string; testo: string; descrizione?: string }>,
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.mobile }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canExportClients: stato.canExportClients, isAdmin: stato.isAdmin }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1", name: "Demo Srl" } }) }));
vi.mock("@/utils/logger", () => ({ logger: { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } }));
vi.mock("sonner", () => ({
  toast: Object.assign(
    (testo: string) => stato.toasts.push({ tipo: "neutro", testo }),
    {
      success: (testo: string) => stato.toasts.push({ tipo: "ok", testo }),
      warning: (testo: string, o?: { description?: string }) => stato.toasts.push({ tipo: "avviso", testo, descrizione: o?.description }),
      error: (testo: string, o?: { description?: string }) => stato.toasts.push({ tipo: "errore", testo, descrizione: o?.description }),
    },
  ),
}));
vi.mock("@/lib/export/esportazioniCrm", () => ({
  registraEsportazioneCrm: async (e: Record<string, unknown>) => {
    if (stato.registroRotto) throw new Error("no");
    stato.registrate.push(e);
  },
  messaggioEsportazioneNonRiuscita: () => "Esportazione non riuscita",
}));
vi.mock("@/lib/export/esportaDatiAzienda", async () => {
  const vero = await vi.importActual<typeof import("@/lib/export/esportaDatiAzienda")>("@/lib/export/esportaDatiAzienda");
  return {
    ...vero,
    contaRighe: async () => 7,
    scaricaTabella: async (tabella: string, _azienda: string, filtro: Record<string, unknown>) => {
      stato.filtri.push(filtro);
      if (tabella === stato.tabellaInErrore) throw new Error('permission denied for table "tickets"');
      return [{ id: `${tabella}-1` }];
    },
  };
});
vi.mock("@/lib/export/excelEsportazione", async () => {
  const vero = await vi.importActual<typeof import("@/lib/export/excelEsportazione")>("@/lib/export/excelEsportazione");
  return {
    ...vero,
    risolviNomi: async (): Promise<string[]> => [],
    creaExcel: async (leggimi: string, fogli: Array<{ nome: string }>) => {
      stato.leggimiExcel = leggimi;
      stato.fogliExcel = fogli.map((f) => f.nome);
      return new Blob(["xlsx"]);
    },
  };
});
vi.mock("@/components/settings/ArchivioCompleto", () => ({ default: () => <p>pannello archivio completo</p> }));
vi.mock("jszip", () => ({
  default: class {
    file(nome: string, contenuto: string) { stato.fileNelloZip[nome] = contenuto; }
    async generateAsync() { return new Blob(["zip"]); }
  },
}));

import SettingsEsportaDati from "@/pages/azienda/settings/SettingsEsportaDati";
import { ELENCHI_COMMERCIALISTA, ELENCHI_GESTIONALE } from "@/lib/export/esportaDatiAzienda";

const apri = () => render(
  <QueryClientProvider client={new QueryClient()}><SettingsEsportaDati /></QueryClientProvider>,
);
const casella = (nome: string) => screen.getByRole("checkbox", { name: nome });
let cliccato: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  stato.mobile = false;
  stato.canExportClients = true;
  stato.isAdmin = true;
  stato.registroRotto = false;
  stato.filtri = [];
  stato.tabellaInErrore = null;
  stato.fileNelloZip = {};
  stato.registrate = [];
  stato.toasts = [];
  (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => "blob:finto";
  (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
  cliccato = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Esporta i dati: la scelta iniziale", () => {
  it("parte dal commercialista: Excel, i suoi elenchi, con quante righe", async () => {
    apri();
    expect(screen.getByRole("radio", { name: "Per il commercialista" })).toBeChecked();
    expect(casella("Fatture ricevute")).toBeChecked();
    expect(casella("Commesse")).not.toBeChecked();
    expect(casella("Tutto: Amministrazione")).toBeChecked();
    expect(screen.getByRole("button", { name: "Scarica l'Excel" })).toBeEnabled();
    await waitFor(() => expect(screen.getAllByText("7")).toHaveLength(ELENCHI_COMMERCIALISTA.length));
  });

  it("«Per cambiare gestionale»: CSV e tutti gli elenchi, tranne il registro attività", () => {
    apri();
    fireEvent.click(screen.getByRole("radio", { name: "Per cambiare gestionale" }));
    expect(screen.getByRole("button", { name: "Scarica i CSV (zip)" })).toBeEnabled();
    expect(casella("Contatti")).toBeChecked();
    expect(casella("Registro attività")).not.toBeChecked();
  });

  it("toccare un elenco passa a «Scelgo io»; senza elenchi non si scarica", () => {
    apri();
    fireEvent.click(casella("Costi"));
    expect(screen.getByRole("radio", { name: "Scelgo io" })).toBeChecked();
    expect(casella("Costi")).not.toBeChecked();
    expect(casella("Scadenze")).toBeChecked();
    fireEvent.click(casella("Tutto: Amministrazione"));
    expect(casella("Costi")).toBeChecked();
    fireEvent.click(casella("Tutto: Amministrazione"));
    expect(screen.getByRole("button", { name: "Scegli almeno un elenco" })).toBeDisabled();
  });
});

describe("Esporta i dati: tutto, ma proprio tutto", () => {
  it("l'amministratore passa al pannello del server, senza elenchi né periodo", () => {
    apri();
    fireEvent.click(screen.getByRole("radio", { name: "Tutto, ma proprio tutto" }));
    expect(screen.getByText("pannello archivio completo")).toBeVisible();
    expect(screen.queryByLabelText("Periodo")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Per il commercialista" }));
    expect(screen.getByRole("button", { name: "Scarica l'Excel" })).toBeVisible();
  });

  it("chi non è amministratore non vede la scelta", () => {
    stato.isAdmin = false;
    apri();
    expect(screen.queryByRole("radio", { name: "Tutto, ma proprio tutto" })).toBeNull();
  });
});

describe("Esporta i dati: testi onesti", () => {
  it("dice cosa non c'è", () => {
    apri();
    expect(screen.getByText(/Non ci sono prima nota, movimenti bancari, dipendenti e file allegati/)).toBeVisible();
  });

  it("a chi non è amministratore dice che vede solo la sua parte", () => {
    stato.isAdmin = false;
    apri();
    expect(screen.getByText(/solo i dati che il tuo ruolo può vedere/)).toBeVisible();
    cleanup();
    stato.isAdmin = true;
    apri();
    expect(screen.queryByText(/solo i dati che il tuo ruolo può vedere/)).toBeNull();
  });

  it("senza «Esporta Clienti» non c'è il pulsante e la spiegazione dice cosa serve", () => {
    stato.canExportClients = false;
    apri();
    expect(screen.queryByRole("button", { name: /Scarica/ })).toBeNull();
    expect(screen.getByText(/serve anche il permesso «Esporta Clienti»/)).toBeVisible();
    expect(stato.registrate).toHaveLength(0);
  });

  it("su telefono c'è solo l'avviso «Da computer»", () => {
    stato.mobile = true;
    apri();
    expect(screen.getByText("Da computer")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Esporta i dati: il file", () => {
  it("Excel: solo gli elenchi scelti, col periodo, registrato prima di consegnarlo", async () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Scarica l'Excel" }));
    await waitFor(() => expect(stato.toasts.some((t) => t.tipo === "ok")).toBe(true));
    expect(stato.fogliExcel).toEqual(["Documenti emessi", "Fatture ricevute", "Costi", "Scadenze", "Fornitori"]);
    const anno = new Date().getFullYear();
    expect(stato.filtri[0]).toMatchObject({ periodo: { dal: `${anno}-01-01`, al: `${anno}-12-31` }, conCestino: false });
    expect(stato.registrate).toHaveLength(1);
    expect(stato.registrate[0]).toMatchObject({ companyId: "c1", oggetto: "archivio_azienda", formato: "xlsx", righe: 5 });
    expect(stato.leggimiExcel).toContain("NON COMPRESI (per ora): prima nota");
    expect(cliccato).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Ultimo archivio")).toBeVisible();
    expect(screen.getAllByText("1 riga")).toHaveLength(5);
  });

  it("CSV: un file per elenco, col BOM, e il LEGGIMI", async () => {
    apri();
    fireEvent.click(screen.getByRole("radio", { name: "Per cambiare gestionale" }));
    fireEvent.click(casella("Includi anche cestino e costi annullati"));
    fireEvent.click(screen.getByRole("button", { name: "Scarica i CSV (zip)" }));
    await waitFor(() => expect(stato.toasts.some((t) => t.tipo === "ok")).toBe(true));
    expect(stato.filtri[0]).toMatchObject({ periodo: null, conCestino: true });
    expect(Object.keys(stato.fileNelloZip)).toHaveLength(ELENCHI_GESTIONALE.length + 1);
    // Senza BOM Excel rompe gli accenti.
    expect(stato.fileNelloZip["commesse.csv"].charCodeAt(0)).toBe(0xfeff);
    expect(stato.fileNelloZip["LEGGIMI.txt"]).toContain("Cestino e annullati: compresi");
    expect(stato.registrate[0]).toMatchObject({ formato: "zip" });
  });

  it("se il registro rifiuta, il file non parte", async () => {
    stato.registroRotto = true;
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Scarica l'Excel" }));
    await waitFor(() => expect(stato.toasts.some((t) => t.tipo === "errore")).toBe(true));
    expect(cliccato).not.toHaveBeenCalled();
  });

  it("un elenco che non si legge finisce nel riepilogo con il motivo in italiano", async () => {
    stato.tabellaInErrore = "scadenze";
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Scarica l'Excel" }));
    await waitFor(() => expect(stato.toasts.some((t) => t.tipo === "avviso")).toBe(true));
    expect(stato.toasts.find((t) => t.tipo === "avviso")!.testo).toBe("Archivio scaricato, ma incompleto");
    expect(stato.leggimiExcel).toMatch(/NON ESPORTATO[\s\S]*Scadenze/);
    expect(stato.leggimiExcel).not.toMatch(/permission denied/i);
    expect(await screen.findByText(/non esportato — /)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/permission denied/i);
  });
});
