/**
 * Flusso 1 della catena bagno: nel sopralluogo lo schizzo diventa una pianta legata
 * all'area, i campi si compilano da soli e un valore scritto a mano non si sovrascrive.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bagnoConSigla } from "../fixtures/bagnoDaVerificare";
import { makeSurveyDetail } from "../fixtures/surveyDetail";
import { ambientiDaAppunti, bozzaDaAmbienti } from "@/lib/planimetrie/avvioGuidato";
import { collegamentoArea, misureDelLocale } from "@/lib/bagni/catenaSopralluogo";
import modelloBagno from "@/test/fixtures/modelloSopralluogoBagno.json";
import type { SurveyAreaRow, SurveyElementRow } from "@/types/surveys";

const finti = vi.hoisted(() => ({
  pianta: { data: undefined as unknown, isLoading: false, isError: false },
  creaPlanimetria: vi.fn(), salvaNuovaVersione: vi.fn(), updateArea: vi.fn(), uploadMedia: vi.fn(), addElement: vi.fn(), updateElement: vi.fn(),
  chiediLetturaPianta: vi.fn(), richiestaDaSchizzo: vi.fn(), misureImmagine: vi.fn(),
}));

vi.mock("@/hooks/useFeatureAccess", () => ({ useFeatureAccess: () => ({ accessLevel: "enabled" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditPreventivi: true }) }));
vi.mock("@/lib/planimetrie/archivio", () => ({
  chiaviPlanimetrie: { dettaglio: (id: string) => ["planimetrie", "dettaglio", id] },
  creaPlanimetria: finti.creaPlanimetria, salvaNuovaVersione: finti.salvaNuovaVersione,
  useElencoPlanimetrie: () => ({ data: [] as never[] }), usePlanimetria: () => finti.pianta,
}));
vi.mock("@/lib/planimetrie/anteprime", () => ({ creaAnteprimaPianta: () => ({ src: "data:image/svg+xml,pianta" }) }));
vi.mock("@/lib/planimetrie/ricalco", () => ({ archivioRicalco: () => ({ carica: async () => "az/schizzo.png" }) }));
vi.mock("@/lib/planimetrie/letturaPianta", () => ({
  MASSIMO_FOTO_PARETI: 6, chiediLetturaPianta: finti.chiediLetturaPianta, richiestaDaSchizzo: finti.richiestaDaSchizzo,
  messaggioErroreLettura: (e: { messaggio: string }) => `${e.messaggio} Il credito è stato rimborsato.`,
}));
vi.mock("@/components/planimetrie/editor/generazione", () => ({ misureImmagine: finti.misureImmagine, leggiRispostaAI: vi.fn() }));
vi.mock("@/lib/api/surveys", () => ({ updateArea: finti.updateArea, uploadMedia: finti.uploadMedia, addElement: finti.addElement, updateElement: finti.updateElement }));
vi.mock("@/lib/commesse/riduciFoto", () => ({ riduciFile: async (file: File) => ({ file }) }));

import PiantaDelSopralluogo from "@/components/sopralluoghi/PiantaDelSopralluogo";

const PIANTA = "11111111-1111-4111-8111-111111111111";
const documento = bozzaDaAmbienti(ambientiDaAppunti("Bagno 2,10 × 2,40 m, altezza 270 cm"), "sopralluogo", "");
const misure = misureDelLocale(documento, { nome: "Bagno" })!;

const area = (area_data: Record<string, unknown>): SurveyAreaRow => ({
  id: "area1", survey_id: "survey1", name: "Bagno", position: 0, area_data, notes: null, audio_url: null,
  audio_transcription: null, is_complete: false, created_at: "", updated_at: "",
});

const elemento = (id: string, element_type: string, values: Record<string, unknown>): SurveyElementRow => ({
  id, survey_id: "survey1", area_id: "area1", element_type, element_label: null, position: 0, values, quantity: 1, notes: null,
  audio_url: null, audio_transcription: null, is_complete: false, missing_required_fields: [], created_at: "", updated_at: "",
});

function monta(a: SurveyAreaRow, opzioni: { canEdit?: boolean; ufficio?: boolean; modelloNuovo?: boolean; elementi?: SurveyElementRow[] } = {}) {
  const base = makeSurveyDetail();
  const detail = { ...base, template: { ...base.template, category: "bagno" as const, ...(opzioni.modelloNuovo ? { schema: modelloBagno } : {}) }, areas: [a], media: [] as never[],
    ...(opzioni.elementi ? { elements: opzioni.elementi } : {}) };
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <PiantaDelSopralluogo detail={detail as never} area={a} canEdit={opzioni.canEdit ?? true} ufficio={opzioni.ufficio ?? true} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const foto = () => new File([new Uint8Array(8)], "schizzo.jpg", { type: "image/jpeg" });

beforeEach(() => {
  finti.pianta = { data: undefined, isLoading: false, isError: false };
  for (const f of [finti.creaPlanimetria, finti.salvaNuovaVersione, finti.updateArea, finti.uploadMedia, finti.addElement, finti.updateElement, finti.chiediLetturaPianta, finti.richiestaDaSchizzo, finti.misureImmagine]) f.mockReset();
  finti.uploadMedia.mockResolvedValue({ id: "media1" });
  finti.updateArea.mockResolvedValue(undefined);
  finti.updateElement.mockResolvedValue(undefined);
  finti.addElement.mockResolvedValue({ id: "nuovo" });
  finti.creaPlanimetria.mockResolvedValue(PIANTA);
  finti.richiestaDaSchizzo.mockResolvedValue({ richiesta: { ingresso: "schizzo" }, sorgente: { file: foto(), nome: "schizzo.jpg" } });
  URL.createObjectURL = vi.fn(() => "blob:schizzo");
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe("Sopralluogo: schizzo → pianta", () => {
  it("una foto troppo piccola si ferma prima della lettura: nessun credito", async () => {
    finti.misureImmagine.mockResolvedValue({ larghezza: 320, altezza: 240 });
    monta(area({}));
    fireEvent.change(screen.getByLabelText("Fotografa lo schizzo"), { target: { files: [foto()] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("troppo piccola");
    expect(screen.getByRole("alert")).toHaveTextContent("nessun credito è stato usato");
    expect(finti.chiediLetturaPianta).not.toHaveBeenCalled();
    expect(finti.creaPlanimetria).not.toHaveBeenCalled();
  });

  it("legge lo schizzo, crea la pianta legata al sopralluogo e compila i campi vuoti dell'area", async () => {
    finti.misureImmagine.mockResolvedValue({ larghezza: 1600, altezza: 1200 });
    finti.chiediLetturaPianta.mockResolvedValue({ ok: true, planimetria: documento, generazione: {}, origine: "ai" });
    monta(area({}));
    fireEvent.change(screen.getByLabelText("Fotografa lo schizzo"), { target: { files: [foto()] } });
    await waitFor(() => expect(finti.updateArea).toHaveBeenCalled());
    expect(finti.uploadMedia).toHaveBeenCalledWith("survey1", expect.any(File), expect.objectContaining({ type: "sketch", areaId: "area1" }));
    expect(finti.chiediLetturaPianta).toHaveBeenCalledTimes(1);
    expect(finti.creaPlanimetria).toHaveBeenCalledWith(expect.objectContaining({
      companyId: "company1", origine: "sopralluogo", collegamenti: expect.objectContaining({ surveyId: "survey1" }),
    }));
    const [id, patch] = finti.updateArea.mock.calls[0];
    expect(id).toBe("area1");
    expect(patch.area_data.superficie).toBe(5.04);
    expect(patch.area_data._pianta).toMatchObject({ id: PIANTA, localeId: misure.localeId, compilati: { superficie: 5.04 } });
    // Il modello di questo sopralluogo non ha il «Rilievo del locale»: nessun elemento nasce o cambia.
    expect(finti.addElement).not.toHaveBeenCalled();
    expect(finti.updateElement).not.toHaveBeenCalled();
    expect(patch.area_data._pianta).not.toHaveProperty("compilatiElementi");
  });

  it("col modello nuovo la lettura compila anche il «Rilievo del locale» e i «Rivestimenti», creandoli se mancano", async () => {
    finti.misureImmagine.mockResolvedValue({ larghezza: 1600, altezza: 1200 });
    finti.chiediLetturaPianta.mockResolvedValue({ ok: true, planimetria: documento, generazione: {}, origine: "ai" });
    monta(area({}), { modelloNuovo: true, elementi: [elemento("riv1", "rivestimenti", { pavimento_tipo_nuovo: "resina" })] });
    fireEvent.change(screen.getByLabelText("Fotografa lo schizzo"), { target: { files: [foto()] } });
    await waitFor(() => expect(finti.updateArea).toHaveBeenCalled());
    // Il rilievo non c'era: nasce con le sole chiavi che la pianta conosce.
    expect(finti.addElement).toHaveBeenCalledTimes(1);
    const [surveyId, areaId, nuovo] = finti.addElement.mock.calls[0];
    expect([surveyId, areaId, nuovo.element_type]).toEqual(["survey1", "area1", "rilievo_locale"]);
    expect(nuovo.values).toEqual({ forma_locale: "rettangolare", parete_a_lunghezza: 210, parete_b_lunghezza: 240, parete_c_lunghezza: 210, parete_d_lunghezza: 240, altezza_locale: 270 });
    // I rivestimenti c'erano: si aggiungono i metri quadri senza toccare il resto.
    expect(finti.updateElement).toHaveBeenCalledWith("riv1", { values: { pavimento_tipo_nuovo: "resina", pavimento_mq: 5.04, pareti_mq_totali: 24.3 } });
    const dati = finti.updateArea.mock.calls[0][1].area_data;
    expect(dati).toMatchObject({ mq: 5.04, altezza_soffitto: 270 });
    expect(dati._pianta.compilatiElementi).toMatchObject({ "rilievo_locale.parete_a_lunghezza": 210, "rivestimenti.pavimento_mq": 5.04 });
  });

  it("un campo del rilievo scritto a mano resta una domanda: «Tieni il mio» o «Usa la pianta»", async () => {
    finti.pianta = { data: { riga: { id: PIANTA, titolo: "Bagno" }, versione: { numero: 1, documento } }, isLoading: false, isError: false };
    const rilievo = elemento("ril1", "rilievo_locale", { forma_locale: "rettangolare", parete_a_lunghezza: 210, parete_b_lunghezza: 240, parete_c_lunghezza: 210, parete_d_lunghezza: 240, altezza_locale: 250 });
    const rivestimenti = elemento("riv1", "rivestimenti", { pavimento_mq: 5.04, pareti_mq_totali: 24.3 });
    monta(area({ mq: 5.04, altezza_soffitto: 270, _pianta: collegamentoArea(PIANTA, misure, {}) }), { modelloNuovo: true, elementi: [rilievo, rivestimenti] });
    const conflitti = screen.getByRole("list", { name: "Campi scritti a mano diversi dalla pianta" });
    expect(conflitti).toHaveTextContent("Rilievo del locale · Altezza locale");
    expect(conflitti).toHaveTextContent("250");
    expect(finti.updateElement).not.toHaveBeenCalled();

    fireEvent.click(within(conflitti).getByRole("button", { name: "Tieni il mio" }));
    await waitFor(() => expect(finti.updateArea).toHaveBeenCalledTimes(1));
    expect(finti.updateElement).not.toHaveBeenCalled();
    expect(finti.updateArea.mock.calls[0][1].area_data._pianta.tenutiElementi).toEqual({ "rilievo_locale.altezza_locale": 270 });

    fireEvent.click(within(conflitti).getByRole("button", { name: "Usa la pianta" }));
    await waitFor(() => expect(finti.updateElement).toHaveBeenCalledTimes(1));
    expect(finti.updateElement).toHaveBeenCalledWith("ril1", { values: { ...rilievo.values, altezza_locale: 270 } });
    await waitFor(() => expect(finti.updateArea).toHaveBeenCalledTimes(2));
    expect(finti.updateArea.mock.calls[1][1].area_data._pianta.compilatiElementi).toEqual({ "rilievo_locale.altezza_locale": 270 });
    expect(finti.addElement).not.toHaveBeenCalled();
  });

  it("se la lettura non riesce lo dice, col credito, e non crea niente", async () => {
    finti.misureImmagine.mockResolvedValue({ larghezza: 1600, altezza: 1200 });
    finti.chiediLetturaPianta.mockResolvedValue({ ok: false, motivo: "non_riuscita", credito: "rimborsato", messaggio: "Lo schizzo non si legge." });
    monta(area({}));
    fireEvent.change(screen.getByLabelText("Fotografa lo schizzo"), { target: { files: [foto()] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Lo schizzo non si legge. Il credito è stato rimborsato.");
    expect(finti.creaPlanimetria).not.toHaveBeenCalled();
    expect(finti.updateArea).not.toHaveBeenCalled();
  });

  it("con la pianta collegata mostra misure e collegamenti, e chiede prima di toccare un valore scritto a mano", async () => {
    finti.pianta = { data: { riga: { id: PIANTA, titolo: "Bagno" }, versione: { numero: 1, documento } }, isLoading: false, isError: false };
    const a = area({ superficie: 4.8, _pianta: collegamentoArea(PIANTA, misure, {}) });
    monta(a);
    expect(screen.getByRole("img", { name: "Pianta letta dallo schizzo" })).toBeInTheDocument();
    const bagno = screen.getByRole("link", { name: "Crea preventivo bagno" }).getAttribute("href")!;
    expect(bagno).toContain("/azienda/bagni/nuovo?");
    expect(bagno).toContain("sopralluogo=");
    expect(bagno).toContain(`pianta=${PIANTA}`);
    expect(screen.getByRole("link", { name: "Render dal progetto" }).getAttribute("href")).toContain(`/${PIANTA}/stanza/`);
    expect(screen.getByRole("link", { name: "Apri nell’editor" })).toBeInTheDocument();

    const conflitti = screen.getByRole("list", { name: "Campi scritti a mano diversi dalla pianta" });
    expect(conflitti).toHaveTextContent("Superficie");
    expect(finti.updateArea).not.toHaveBeenCalled();

    fireEvent.click(within(conflitti).getByRole("button", { name: "Tieni il mio" }));
    await waitFor(() => expect(finti.updateArea).toHaveBeenCalledTimes(1));
    let dati = finti.updateArea.mock.calls[0][1].area_data;
    expect(dati.superficie).toBe(4.8);
    expect(dati._pianta.tenuti).toEqual({ superficie: 5.04 });

    fireEvent.click(within(conflitti).getByRole("button", { name: "Usa la pianta" }));
    await waitFor(() => expect(finti.updateArea).toHaveBeenCalledTimes(2));
    dati = finti.updateArea.mock.calls[1][1].area_data;
    expect(dati.superficie).toBe(5.04);
  });

  it("una lettera sola sul foglio: chi è sul posto dice cos'è, e solo allora l'oggetto entra nella pianta", async () => {
    const letta = bagnoConSigla(), sue = misureDelLocale(letta, { nome: "Bagno" })!;
    finti.pianta = { data: { riga: { id: PIANTA, titolo: "Bagno" }, versione: { numero: 3, documento: letta } }, isLoading: false, isError: false };
    finti.salvaNuovaVersione.mockResolvedValue(4);
    monta(area({ _pianta: collegamentoArea(PIANTA, sue, {}) }), { ufficio: false });
    const domanda = screen.getByText("Sul foglio c’è scritto solo «D.»: cosa c’è qui? (80 × 95 cm)").closest("li")!;
    expect(within(domanda).queryByRole("button", { name: "Verificato" })).not.toBeInTheDocument();
    fireEvent.click(within(domanda).getByRole("button", { name: "Doccia" }));
    expect(screen.queryByText(/«D\.»: cosa c’è qui/)).not.toBeInTheDocument();
    expect(finti.salvaNuovaVersione).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salva 1 conferme" }));
    await waitFor(() => expect(finti.salvaNuovaVersione).toHaveBeenCalledTimes(1));
    const salvata = finti.salvaNuovaVersione.mock.calls[0][0];
    expect(salvata).toMatchObject({ planimetriaId: PIANTA, versioneAttesa: 3 });
    expect(salvata.documento.livelli[0].fatto.elementi.map((e: { tipo: string }) => e.tipo)).toEqual(["vasca", "doccia"]);
    expect(salvata.documento.letturaDocumento.verifiche[0].conferma.nota).toBe("Doccia");
  });

  it("dal telefono del tecnico niente editor né preventivo; senza permesso di modifica niente lettura", () => {
    finti.pianta = { data: { riga: { id: PIANTA, titolo: "Bagno" }, versione: { numero: 1, documento } }, isLoading: false, isError: false };
    monta(area({ _pianta: collegamentoArea(PIANTA, misure, {}) }), { ufficio: false, canEdit: false });
    expect(screen.queryByRole("link", { name: "Crea preventivo bagno" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Apri nell’editor" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Fotografa lo schizzo")).not.toBeInTheDocument();
  });
});
