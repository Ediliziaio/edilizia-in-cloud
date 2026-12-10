import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { ModelliDocumentoPos } from "@/components/sicurezza/pos/ModelliDocumentoPos";
import { TemplateDocumentUse } from "@/components/documenti/TemplateDocumentUse";
import { esempioPdfPos } from "../fixtures/posEsempioPdf";
import type { DocumentoTemplate, DocumentoTemplateField } from "@/types/fea";

const stato = vi.hoisted(() => ({
  company: "a1000000-0000-4000-a000-000000000001", perms: { isAdmin: false, canViewSicurezzaCantiere: true, solaLettura: false },
  templates: [] as DocumentoTemplate[], fields: [] as DocumentoTemplateField[], bytes: new Uint8Array() as Uint8Array | undefined,
  elenco: vi.fn(), file: vi.fn(), gestione: vi.fn(), generici: vi.fn(), carica: vi.fn(), salvaCampi: vi.fn(), posizioni: vi.fn(), compila: vi.fn(), scarica: vi.fn(),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => stato.company }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.perms }));
vi.mock("@/hooks/useDocumentoTemplates", () => ({
  useDocumentoTemplates: () => { stato.elenco(); return { templates: stato.templates, isLoading: false, error: null as unknown, refetch: vi.fn() }; },
  useTemplateFields: () => { stato.generici(); return { fields: stato.fields, isLoading: false, error: null as unknown, refetch: vi.fn() }; },
}));
vi.mock("@/hooks/useDocumentoTemplateFile", () => ({ useDocumentoTemplateFile: () => { stato.file(); return { data: stato.bytes, isLoading: !stato.bytes, error: null as unknown, refetch: vi.fn() }; } }));
vi.mock("@/hooks/usePosTemplateDocumento", () => ({ usePosTemplateDocumento: () => { stato.gestione(); return { fields: stato.fields, isLoading: false, error: null as unknown, busy: false, refetch: vi.fn(), carica: stato.carica, salvaCampi: stato.salvaCampi, salvaPosizioni: stato.posizioni }; } }));
vi.mock("@/components/documenti/TemplatePdfPositions", () => ({ TemplatePdfPositions: () => <div>Mappatura PDF esistente</div> }));
vi.mock("@/lib/mobile/salvaDocumento", () => ({ salvaDocumento: stato.scarica }));
vi.mock("@/lib/sicurezza/posTemplateCompilazione", async original => ({ ...await original<typeof import("@/lib/sicurezza/posTemplateCompilazione")>(), compilaModelloPos: stato.compila }));
const id = "b1000000-0000-4000-a000-000000000001";
const modello = (): DocumentoTemplate => ({ id, company_id: stato.company, nome: "Modello consulente", file_type: "docx", file_url: `${stato.company}/${id}.docx`, tipo_doc: "pos", attivo: true, file_size: 100, anteprima_url: null, descrizione: null, created_by: null, created_at: "", updated_at: "" });
const props = () => ({ companyId: stato.company, posId: "pos-1", dati: esempioPdfPos(), puoScrivere: true });
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(async () => {
  vi.clearAllMocks(); stato.company = "a1000000-0000-4000-a000-000000000001"; stato.perms = { isAdmin: false, canViewSicurezzaCantiere: true, solaLettura: false };
  stato.templates = [modello()];
  stato.fields = [{ id: "f1", template_id: id, company_id: stato.company, nome: "ragione", etichetta: "Impresa", fonte_pos: "azienda_ragione_sociale", tipo: "testo", segnaposto: "{{ragione}}", opzioni_scelta: null, obbligatorio: false, valore_default: null, ordinamento: 0, created_at: "" }];
  const zip = new JSZip(); zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{{ragione}}</w:t></w:r></w:p></w:body></w:document>');
  stato.bytes = new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
  stato.compila.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]), mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", nome: "POS-bozza.docx", mancanti: [] });
  stato.scarica.mockResolvedValue(true); stato.salvaCampi.mockResolvedValue(undefined);
});
afterEach(() => cleanup());
const apri = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Usa modello aziendale" }));
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Modello da compilare" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: "Modello consulente · DOCX" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Scarica copia da modello" })).toBeEnabled());
};

describe("modelli POS nell’anteprima", () => {
  it("non legge cataloghi o file finché l’utente non apre il comando", async () => {
    render(<ModelliDocumentoPos {...props()} />);
    expect(stato.elenco).not.toHaveBeenCalled(); expect(stato.file).not.toHaveBeenCalled();
    await apri(); expect(stato.elenco).toHaveBeenCalled(); expect(stato.file).toHaveBeenCalled();
    expect(screen.getByText("ESEMPIO SINTETICO — IMPRESA DI COLLAUDO")).toBeInTheDocument();
  });
  it("attende il file remoto non ancora disponibile senza accedere a una lettura nulla", async () => {
    const bytes = stato.bytes;
    stato.bytes = undefined;
    const p = props(); const r = render(<ModelliDocumentoPos {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Usa modello aziendale" }));
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Modello da compilare" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: "Modello consulente · DOCX" }));
    expect(screen.getByRole("status")).toHaveTextContent("Lettura del modello");
    expect(screen.getByRole("button", { name: "Scarica copia da modello" })).toBeDisabled();
    stato.bytes = bytes; r.rerender(<ModelliDocumentoPos {...p} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Scarica copia da modello" })).toBeEnabled());
  });

  it("seleziona solo modelli POS della stessa azienda", async () => {
    stato.templates.push({ ...modello(), id: "altra", company_id: "altra", nome: "Modello altra azienda" }, { ...modello(), id: "contratto", tipo_doc: "contratto", nome: "Contratto generico" });
    render(<ModelliDocumentoPos {...props()} />); await apri();
    expect(screen.queryByRole("option", { name: /altra azienda/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Contratto generico/ })).not.toBeInTheDocument();
  });
  it("scarica una copia dalla bozza corrente senza salvare il POS o creare documenti aziendali", async () => {
    const p = props(); render(<ModelliDocumentoPos {...p} />); await apri();
    fireEvent.click(screen.getByRole("button", { name: "Scarica copia da modello" }));
    await waitFor(() => expect(stato.scarica).toHaveBeenCalledOnce());
    expect(stato.compila).toHaveBeenCalledWith(expect.objectContaining({ companyId: p.companyId, dati: p.dati, template: expect.objectContaining({ tipo_doc: "pos" }) }));
    expect(stato.carica).not.toHaveBeenCalled(); expect(stato.salvaCampi).not.toHaveBeenCalled();
  });
  it("blocca doppio click e scarta un risultato se cambia azienda durante la preparazione", async () => {
    let termina!: (v: unknown) => void; stato.compila.mockReturnValueOnce(new Promise(ok => { termina = ok; }));
    const p = props(); const r = render(<ModelliDocumentoPos {...p} />); await apri();
    const bottone = screen.getByRole("button", { name: "Scarica copia da modello" }); fireEvent.click(bottone); fireEvent.click(bottone);
    expect(stato.compila).toHaveBeenCalledOnce(); stato.company = "nuova-azienda"; r.rerender(<ModelliDocumentoPos {...p} />);
    await act(async () => termina({ bytes: new Uint8Array([1]), mime: "application/pdf", nome: "vecchio.pdf", mancanti: [] }));
    expect(stato.scarica).not.toHaveBeenCalled(); expect(screen.queryByRole("button", { name: "Usa modello aziendale" })).not.toBeInTheDocument();
  });
  it("scarta un download se la bozza cambia mentre il modello viene compilato", async () => {
    let termina!: (v: unknown) => void; stato.compila.mockReturnValueOnce(new Promise(ok => { termina = ok; }));
    const p = props(); const r = render(<ModelliDocumentoPos {...p} />); await apri(); fireEvent.click(screen.getByRole("button", { name: "Scarica copia da modello" }));
    const dati = esempioPdfPos(); dati.contenuto.impresa.ragione_sociale = "Nuovo contenuto"; r.rerender(<ModelliDocumentoPos {...p} dati={dati} />);
    await act(async () => termina({ bytes: new Uint8Array([1]), mime: "application/pdf", nome: "vecchio.pdf", mancanti: [] }));
    expect(stato.scarica).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toHaveTextContent("bozza è cambiata");
  });
  it("revocando il permesso non mostra né scarica dati o risultati precedenti", async () => {
    const p = props(); const r = render(<ModelliDocumentoPos {...p} />); await apri();
    stato.perms.canViewSicurezzaCantiere = false; r.rerender(<ModelliDocumentoPos {...p} />);
    expect(screen.queryByText("Modello consulente")).not.toBeInTheDocument(); expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
  it("in sola lettura permette solo la copia e non l’upload o la modifica delle associazioni", async () => {
    stato.perms.solaLettura = true; render(<ModelliDocumentoPos {...props()} />); await apri();
    expect(screen.queryByText("Carica un modello del consulente")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Impresa")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Scarica copia da modello" })).toBeEnabled();
  });
  it("non applica le impostazioni del vecchio cantiere come valori manuali precompilati", async () => {
    stato.fields[0] = { ...stato.fields[0], fonte_pos: null, valore_default: "Valore di un altro cantiere" };
    render(<ModelliDocumentoPos {...props()} />); await apri();
    expect(screen.getByLabelText("Valore per questa copia")).toHaveValue("");
    expect(screen.queryByText("Valore di un altro cantiere")).not.toBeInTheDocument();
  });
});

describe("il percorso generico non aggira i controlli POS", () => {
  it("un POS passato direttamente a TemplateDocumentUse non legge file/campi e non compila", () => {
    render(<TemplateDocumentUse template={modello()} />);
    expect(screen.getByRole("status")).toHaveTextContent("anteprima del POS");
    expect(stato.generici).not.toHaveBeenCalled(); expect(stato.file).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
