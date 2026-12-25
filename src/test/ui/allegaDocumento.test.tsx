/**
 * «Allega», nella finestra che importa i documenti. Fino al 24/12/2026 non ha mai salvato: chiedeva al database di
 * riconoscere i doppioni con un indice che vale solo per i collegamenti non annullati, e il database rispondeva 42P10.
 * Qui la tabella è finta ma si comporta così: stesso indice, stesse risposte.
 */
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Riga = Record<string, unknown>;
type Errore = { code: string; message: string } | null;
const m = vi.hoisted(() => ({
  invoke: vi.fn(), chiudi: vi.fn(), negaAllegato: false,
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
  allegati: [] as Record<string, unknown>[], scritture: [] as string[],
  /** Il guasto della prossima scrittura; la risposta che si perde dopo aver salvato; un'attesa, per guardare nel frattempo. */
  guasto: null as { code: string; message: string } | null, rispostaPersa: false, attesa: null as Promise<void> | null,
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  isAdmin: false, isLoading: false, actionPolicy: { version: 1, actions: m.negaAllegato ? {
    "trasversale.6.3": { decision: "deny", scope: "company" },
  } : {} },
}) }));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@/lib/files/qualitaDocumento", () => ({ copiaLeggibileDocumento: async (f: File) => f, controllaFotoPrimaInvio: async (): Promise<unknown[]> => [] }));
vi.mock("@/components/documenti/QualitaDocumento", () => ({ QualitaDocumento: (): null => null }));
vi.mock("@/components/computo/AIProcessingStage", () => ({ AIProcessingStage: (): null => null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => {
  const t = (s: string, p: Record<string, unknown> = {}) => s.replace(/\{([^}]+)\}/g, (tutto, k) => (k in p ? String(p[k]) : tutto));
  return { useT: () => t, intlCampo: () => "it-IT" };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" } }) }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const CHIAVE = ["company_id", "entity_table", "entity_id", "storage_path"];
  const from = (tabella: string) => {
    let azione = "lettura", corpo: Riga = {};
    const filtri: ((r: Riga) => boolean)[] = [];
    const esegui = async (): Promise<{ data: Riga[] | null; error: Errore }> => {
      if (tabella !== "entity_attachments") return { data: [], error: null };
      if (azione !== "lettura") {
        m.scritture.push(azione);
        await m.attesa;
        if (m.guasto) { const error = m.guasto; m.guasto = null; return { data: null, error }; }
      }
      if (azione === "upsert") return { data: null, error: { code: "42P10", message: "there is no unique or exclusion constraint matching the ON CONFLICT specification" } };
      if (azione === "insert") {
        if (m.allegati.some((r) => r.deleted_at === null && CHIAVE.every((k) => r[k] === corpo[k]))) return { data: null, error: { code: "23505", message: "duplicate key value" } };
        m.allegati.push({ id: `allegato-${m.allegati.length + 1}`, deleted_at: null, ...corpo });
        if (m.rispostaPersa) { m.rispostaPersa = false; return { data: null, error: { code: "", message: "Rete interrotta" } }; }
        return { data: [{ ...m.allegati.at(-1)! }], error: null };
      }
      const trovate = m.allegati.filter((r) => filtri.every((f) => f(r)));
      if (azione === "update") trovate.forEach((r) => Object.assign(r, corpo));
      return { data: trovate.map((r) => ({ ...r })), error: null };
    };
    const una = async () => { const { data, error } = await esegui(); return { data: data?.[0] ?? null, error }; };
    const scrivi = (nome: string) => (riga: Riga) => { azione = nome; corpo = riga; return q; };
    const uguale = (campo: string, valore: unknown) => { filtri.push((r) => r[campo] === valore); return q; };
    const q = {
      select: () => q, insert: scrivi("insert"), update: scrivi("update"), upsert: scrivi("upsert"), eq: uguale, is: uguale, single: una, maybeSingle: una,
      then: (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) => esegui().then(ok, ko),
    };
    return q;
  };
  return { supabase: { from, storage: { from: () => ({ upload: async (): Promise<unknown> => ({ error: null }) }) }, functions: { invoke: m.invoke } } };
});
import { SmartDocumentImportModal } from "@/components/documenti/SmartDocumentImportModal";

const proposta = (n: number, combined: number) => ({
  entity_table: "purchase_orders", entity_id: `ordine-${n}`, label: `OdA PO-${n} · Fornitore`, reasoning: "Stesso fornitore.", rank: n,
  summary: { oda_number: `PO-${n}`, supplier_name: "Fornitore", total_eur: null as null }, scores: { layer1_supplier: 1, layer2_heuristic: 0.8, layer3_ai: 0.9, combined },
});
const vivi = () => m.allegati.filter((r) => r.deleted_at === null).map((r) => r.entity_id);

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:documento"); URL.revokeObjectURL = vi.fn();
  m.negaAllegato = false; m.allegati = []; m.scritture = []; m.guasto = null; m.rispostaPersa = false; m.attesa = null;
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

/** Importa una bolla fino alla ricerca degli ordini. `automatico`: il primo ordine si collega da solo. */
async function importa({ automatico = false, ricerca }: { automatico?: boolean; ricerca?: Promise<void> } = {}) {
  m.invoke.mockImplementation(async (funzione: string) => {
    if (funzione !== "document-ai-linker") return { error: null, data: { analysis_id: "analisi", doc_type: "ddt", classification_confidence: 0.9, parser_used: "ddt-ai-extract", next_action: { kind: "autoflow" },
      status: "success", structured_fields: { mittente: { ragione_sociale: "Fornitore" }, totali: { totale_documento_eur: 1000 } },
      file: { storage_bucket: "documenti-smart", storage_path: "azienda/bolla.pdf", name: "bolla.pdf", size: 3, mime_type: "application/pdf" } } };
    await ricerca;
    return { error: null, data: { success: true, doc_type: "ddt", suggestions: [proposta(1, 0.95), proposta(2, 0.7)], auto_executable: automatico, policy: { auto_execute_threshold: 0.9, always_confirm: false, show_alternatives: true } } };
  });
  const vista = render(<SmartDocumentImportModal open initialFile={new File(["pdf"], "bolla.pdf", { type: "application/pdf" })} onOpenChange={m.chiudi} />);
  fireEvent.click(screen.getByRole("button", { name: "Analizza e prepara importazione" }));
  fireEvent.click(await screen.findByRole("button", { name: "Vedi dati estratti" }));
  return vista;
}
const pulsanti = async () => { await screen.findByText("OdA PO-2 · Fornitore"); return screen.getAllByRole("button", { name: /^Allega(to)?$/ }); };

describe("Allega scelto a mano", () => {
  it("non scrive il collegamento se il caricamento documenti è negato", async () => {
    m.negaAllegato = true;
    await importa();
    fireEvent.click((await pulsanti())[1]);
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith("Collegare documenti non ti è consentito."));
    expect(m.scritture).toEqual([]);
    expect(m.chiudi).not.toHaveBeenCalled();
  });
  it("salva il collegamento, lo dice e chiude la finestra", async () => {
    await importa(); fireEvent.click((await pulsanti())[1]);
    await waitFor(() => expect(m.chiudi).toHaveBeenCalledWith(false));
    expect(m.allegati).toHaveLength(1);
    expect(m.allegati[0]).toMatchObject({ company_id: "azienda", entity_table: "purchase_orders", entity_id: "ordine-2", storage_bucket: "documenti-smart",
      // Il percorso è quello del file appena caricato, lo stesso dato all'analisi.
      storage_path: m.invoke.mock.calls[0][1].body.original_storage_path,
      file_name: "bolla.pdf", file_size: 3, mime_type: "application/pdf", doc_type: "ddt", attached_by: "utente", ai_suggested: false, user_confirmed: true, link_confidence: 0.7 });
    expect(m.allegati[0]).not.toHaveProperty("ai_payload");
    expect(m.toast.success).toHaveBeenCalledWith("Allegato a OdA PO-2 · Fornitore"); expect(m.toast.error).not.toHaveBeenCalled();
  });

  it("premuto due volte di fila salva una volta sola", async () => {
    await importa(); const [primo] = await pulsanti();
    // Due clic nello stesso istante: il pulsante non ha ancora fatto in tempo a spegnersi.
    act(() => { primo.click(); primo.click(); });
    await waitFor(() => expect(m.chiudi).toHaveBeenCalled());
    expect(m.scritture).toEqual(["insert"]); expect(m.allegati).toHaveLength(1); expect(m.toast.success).toHaveBeenCalledOnce();
  });

  it("mentre salva i pulsanti sono spenti", async () => {
    let salva!: () => void; m.attesa = new Promise((ok) => { salva = ok; });
    await importa(); fireEvent.click((await pulsanti())[0]);
    await waitFor(async () => { for (const pulsante of await pulsanti()) expect(pulsante).toBeDisabled(); });
    await act(async () => { salva(); }); await waitFor(() => expect(m.chiudi).toHaveBeenCalled());
  });

  it("riprovare dopo una risposta persa ritrova il collegamento già salvato: nessun doppione e nessun errore", async () => {
    m.rispostaPersa = true;
    await importa(); fireEvent.click((await pulsanti())[0]);
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith("Allegato fallito: Rete interrotta"));
    expect(m.allegati).toHaveLength(1); expect(m.chiudi).not.toHaveBeenCalled();
    fireEvent.click((await pulsanti())[0]); await waitFor(() => expect(m.chiudi).toHaveBeenCalled());
    expect(m.scritture).toEqual(["insert", "insert"]); expect(m.allegati).toHaveLength(1);
    expect(m.toast.success).toHaveBeenCalledWith("Allegato a OdA PO-1 · Fornitore"); expect(m.toast.error).toHaveBeenCalledOnce();
  });

  it("se il database rifiuta lo dice, non finge e lascia riprovare", async () => {
    m.guasto = { code: "42501", message: "Non hai i permessi" };
    await importa(); fireEvent.click((await pulsanti())[0]);
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith("Allegato fallito: Non hai i permessi"));
    expect(m.toast.success).not.toHaveBeenCalled(); expect(m.chiudi).not.toHaveBeenCalled(); expect(m.allegati).toEqual([]);
    fireEvent.click((await pulsanti())[0]); await waitFor(() => expect(m.chiudi).toHaveBeenCalled()); expect(vivi()).toEqual(["ordine-1"]);
  });
});

describe("Collegamento automatico", () => {
  it("salva davvero; annullato si può rifare, e quello annullato resta nella storia", async () => {
    await importa({ automatico: true });
    fireEvent.click(await screen.findByRole("button", { name: "Annulla collegamento" }));
    await waitFor(() => expect(m.toast.info).toHaveBeenCalledWith("Allegato annullato"));
    expect(m.allegati).toMatchObject([{ entity_id: "ordine-1", ai_suggested: true, user_confirmed: false, deleted_by: "utente", deleted_at: expect.any(String) }]);
    expect(screen.queryByRole("button", { name: "Annulla collegamento" })).not.toBeInTheDocument();
    const [primo] = await pulsanti(); expect(primo).toHaveTextContent("Allega"); expect(primo).toBeEnabled();
    fireEvent.click(primo); await waitFor(() => expect(m.chiudi).toHaveBeenCalled());
    expect(m.allegati).toHaveLength(2); expect(vivi()).toEqual(["ordine-1"]);
  });

  it("se non si salva non dice «Allegato automaticamente» e il pulsante resta da premere", async () => {
    m.guasto = { code: "42501", message: "Non hai i permessi" };
    await importa({ automatico: true });
    const [primo] = await pulsanti();
    expect(m.toast.error).toHaveBeenCalledWith("Allegato fallito: Non hai i permessi"); expect(m.toast.success).not.toHaveBeenCalled();
    expect(screen.queryByText("Auto-collegato")).not.toBeInTheDocument(); expect(primo).toHaveTextContent("Allega"); expect(primo).toBeEnabled();
  });

  it("se annullare non riesce lo dice, e il collegamento resta segnato", async () => {
    await importa({ automatico: true });
    const annulla = await screen.findByRole("button", { name: "Annulla collegamento" });
    m.guasto = { code: "57014", message: "Tempo scaduto" }; fireEvent.click(annulla);
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith("Annullamento non riuscito", { description: "Tempo scaduto" }));
    // Nessuna riga cambiata: qualcun altro l'ha tolta, o non si può toccare.
    m.allegati = []; fireEvent.click(annulla);
    await waitFor(() => expect(m.toast.error).toHaveBeenLastCalledWith("Annullamento non riuscito"));
    expect(m.toast.info).not.toHaveBeenCalled(); expect(screen.getByRole("button", { name: "Annulla collegamento" })).toBeInTheDocument();
  });

  it("«Annulla» nell'avviso si può premere anche con la finestra aperta, e non la chiude", async () => {
    await importa({ automatico: true });
    await screen.findByRole("button", { name: "Annulla collegamento" });
    // Con una finestra aperta la pagina dietro non riceve clic: l'avviso li riceve solo se lo chiede.
    expect(m.toast.success.mock.calls[0][1]).toMatchObject({ className: "pointer-events-auto", action: { label: "Annulla" } });
    const avvisi = document.body.appendChild(document.createElement("ol")); avvisi.setAttribute("data-sonner-toaster", ""); const fuori = document.body.appendChild(document.createElement("div"));
    fireEvent.pointerDown(avvisi); expect(m.chiudi).not.toHaveBeenCalled();
    fireEvent.pointerDown(fuori); expect(m.chiudi).toHaveBeenCalledWith(false); avvisi.remove(); fuori.remove();
  });

  it("«Annulla» nell'avviso funziona anche a finestra chiusa", async () => {
    const { unmount } = await importa({ automatico: true });
    await screen.findByRole("button", { name: "Annulla collegamento" });
    const [, { action }] = m.toast.success.mock.calls[0]; unmount();
    action.onClick(); await waitFor(() => expect(m.toast.info).toHaveBeenCalledWith("Allegato annullato"));
    expect(vivi()).toEqual([]);
  });

  it("chi chiude la finestra mentre si cercano gli ordini non si ritrova il documento collegato", async () => {
    let trovati!: () => void; const ricerca = new Promise<void>((ok) => { trovati = ok; });
    await importa({ automatico: true, ricerca });
    fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    await waitFor(() => expect(m.chiudi).toHaveBeenCalledWith(false));
    await act(async () => { trovati(); await ricerca; });
    expect(m.scritture).toEqual([]); expect(m.toast.success).not.toHaveBeenCalled();
  });
});
