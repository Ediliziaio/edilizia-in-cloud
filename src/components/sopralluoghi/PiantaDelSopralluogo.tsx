/**
 * «Schizzo → pianta» dentro il sopralluogo (18/12/2026).
 *
 * Il tecnico fotografa lo schizzo quotato (o sceglie una foto già caricata): la stessa lettura
 * di «Nuova planimetria» crea la pianta, che resta legata al sopralluogo e all'area. Da qui si
 * vede la miniatura, si riapre nell'editor, si rilegge. I dubbi della lettura stanno in un
 * elenco «da confermare sul posto»; i campi dell'area che la pianta conosce si compilano da
 * soli, e un valore scritto a mano non si tocca senza chiederlo. Lo stesso vale per gli elementi
 * dell'ambiente che il modello prevede («Rilievo del locale»: pareti, porta, finestra; «Rivestimenti»:
 * metri quadri): se l'elemento non c'è ancora, nasce qui con i soli campi che la pianta conosce.
 *
 * Caricato solo quando serve (`lazy` in SurveyWorkspace): si porta dietro il disegno della pianta.
 */
import { useSezioniSpente } from "@/hooks/useSezioni";
import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, CheckCircle2, ClipboardCheck, Loader2, PencilRuler, RefreshCw, Ruler, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { addElement, updateArea, updateElement, uploadMedia, type SurveyDetail } from "@/lib/api/surveys";
import { chiaviPlanimetrie, creaPlanimetria, salvaNuovaVersione, useElencoPlanimetrie, usePlanimetria } from "@/lib/planimetrie/archivio";
import { creaAnteprimaPianta } from "@/lib/planimetrie/anteprime";
import { domandaVerifica } from "@/lib/planimetrie/domandaVerifica";
import { archivioRicalco } from "@/lib/planimetrie/ricalco";
import { chiediLetturaPianta, messaggioErroreLettura, richiestaDaSchizzo, MASSIMO_FOTO_PARETI } from "@/lib/planimetrie/letturaPianta";
import { leggiRispostaAI, misureImmagine } from "@/components/planimetrie/editor/generazione";
import { RispostaSigla } from "@/components/planimetrie/RispostaSigla";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";
import {
  CHIAVE_PIANTA_AREA, campiAreaDallaPianta, campiElementiDallaPianta, chiaveElemento, collegamentoArea, misureDelLocale, mqRivestimento,
  percorsoNuovoBagno, piantaDellArea, ALTEZZA_RIVESTIMENTO_DI_SERIE_M, type ConflittoCampo,
} from "@/lib/bagni/catenaSopralluogo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { riduciFile } from "@/lib/commesse/riduciFoto";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { SurveyAreaRow, SurveyMediaRow } from "@/types/surveys";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import type { VerificaLettura } from "../../../shared/planimetrie/letturaTipi.ts";
import { confermaVerifica, quotaLontana, valoreSulDisegno, verificaConfermata, verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento.ts";

/** Sotto questo lato lungo una foto non porta quote leggibili: si ferma prima di spendere il credito. */
export const LATO_MINIMO_SCHIZZO_PX = 700;

const eImmagine = (m: SurveyMediaRow) => ["photo", "annotated_photo", "sketch"].includes(m.type) && !!m.url && (!m.mime_type || m.mime_type.startsWith("image/"));

export default function PiantaDelSopralluogo({ detail, area, canEdit, ufficio }: {
  detail: SurveyDetail;
  /** L'ambiente a cui legare la pianta; senza (sopralluogo su carta) la pianta è del sopralluogo intero. */
  area?: SurveyAreaRow | null;
  canEdit: boolean;
  /** Dall'ufficio compaiono anche editor, preventivo e render; dal telefono del tecnico solo lettura e conferme. */
  ufficio: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const { canEditPreventivi } = usePermissions();
  const accesso = useFeatureAccess("render_ai").accessLevel;
  const accessLevel = useSezioniSpente().spenta("planimetrie") ? "disabled" : accesso;
  const survey = detail.survey;
  const companyId = survey.company_id;
  const datiArea = area?.area_data, nomeArea = area?.name;
  const collegata = useMemo(() => piantaDellArea(datiArea), [datiArea]);
  const elenco = useElencoPlanimetrie(accessLevel === "enabled" && !area ? companyId : null, { surveyId: survey.id });
  // Nell'area vale il collegamento salvato; nel sopralluogo su carta l'ultima pianta del sopralluogo.
  const piantaId = area ? collegata?.id ?? null : elenco.data?.[0]?.id ?? null;
  const pianta = usePlanimetria(accessLevel === "enabled" ? piantaId : null);
  // Le conferme si raccolgono qui e si salvano insieme: una versione sola, non una per tocco.
  const [bozza, setBozza] = useState<{ base: number; documento: Planimetria; fatte: number } | null>(null);
  const salvato = pianta.data?.versione.documento;
  const documento = bozza && bozza.base === pianta.data?.versione.numero ? bozza.documento : salvato;
  const daSalvare = bozza && bozza.base === pianta.data?.versione.numero ? bozza.fatte : 0;

  const [mediaId, setMediaId] = useState("");
  const [conPareti, setConPareti] = useState(false);
  const [fase, setFase] = useState<"" | "carico" | "preparo" | "leggo" | "salvo">("");
  const [errore, setErrore] = useState("");
  const [aMano, setAMano] = useState<Record<string, string>>({});
  const occupato = useRef(false);

  const fotoArea = useMemo(() => {
    const tutte = detail.media.filter(eImmagine);
    const dellArea = area ? tutte.filter((m) => m.area_id === area.id) : tutte;
    return (dellArea.length ? dellArea : tutte).sort((a, b) => Number(b.type === "sketch") - Number(a.type === "sketch"));
  }, [detail.media, area]);
  const schizzo = fotoArea.find((m) => m.id === mediaId) ?? null;
  const pareti = fotoArea.filter((m) => m.id !== mediaId && m.type !== "sketch").slice(0, MASSIMO_FOTO_PARETI);

  const campi = useMemo(() => detail.template.schema.area_definition?.fields ?? [], [detail.template]);
  const misure = useMemo(() => (documento ? misureDelLocale(documento, { livelloId: collegata?.livelloId, localeId: collegata?.localeId, nome: nomeArea }) : null), [documento, collegata, nomeArea]);
  const livelloMisure = misure?.livelloId;
  const anteprima = useMemo(() => { try { return documento ? creaAnteprimaPianta(documento, livelloMisure).src : null; } catch { return null; } }, [documento, livelloMisure]);
  const dubbi = useMemo(() => (documento ? verificheDelDocumento(documento).filter((v) => !verificaConfermata(documento, v)) : []), [documento]);
  const confermate = documento ? verificheDelDocumento(documento).length - dubbi.length : 0;
  // Gli elementi dell'ambiente: il modello è già quello del tipo di sopralluogo (nel commerciale il «Rilievo del locale» non c'è).
  const tipiElemento = useMemo(() => detail.template.schema.element_types ?? [], [detail.template]);
  const areaId = area?.id;
  const elementiArea = useMemo(() => (areaId ? detail.elements.filter((e) => e.area_id === areaId) : []), [detail.elements, areaId]);
  const propostaArea = misure && area ? campiAreaDallaPianta(misure, campi, area.area_data ?? {}, collegata?.compilati, collegata?.tenuti) : null;
  const propostaElementi = misure && area ? campiElementiDallaPianta(misure, tipiElemento, elementiArea, collegata?.compilatiElementi, collegata?.tenutiElementi) : null;
  const proposta = propostaArea && propostaElementi
    ? { conflitti: [...propostaArea.conflitti, ...propostaElementi.conflitti], daCompilare: Object.keys(propostaArea.patch).length + propostaElementi.campi }
    : null;
  const numero = (n: number, cifre = 2) => n.toLocaleString(intlCampo(), { maximumFractionDigits: cifre });
  const metri = (cm: number) => `${numero(cm / 100)} m`;

  if (accessLevel !== "enabled") return null;

  const aggiorna = async (id?: string | null) => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["sopralluogo", survey.id] }),
      qc.invalidateQueries({ queryKey: ["planimetrie", "elenco"] }),
      ...(id ? [qc.invalidateQueries({ queryKey: chiaviPlanimetrie.dettaglio(id) })] : []),
    ]);
  };

  /**
   * Scrive nell'area e nei suoi elementi i campi che la pianta conosce, e il collegamento. Mai sopra un
   * valore scritto a mano. `forza` / `tieni` sono la scelta del tecnico su un conflitto: per chiave del
   * campo nell'ambiente, per `elemento.campo` negli elementi.
   */
  const scriviArea = async (id: string, doc: Planimetria, scelta: { forza?: Record<string, unknown>; tieni?: Record<string, unknown>; forzaElementi?: Record<string, unknown>; tieniElementi?: Record<string, unknown> } = {}) => {
    if (!area) return;
    const m = misureDelLocale(doc, { livelloId: collegata?.livelloId, localeId: collegata?.localeId, nome: area.name });
    if (!m) return;
    const forza = scelta.forza ?? {};
    const tenuti = { ...collegata?.tenuti, ...scelta.tieni };
    for (const key of Object.keys(forza)) delete tenuti[key];
    const r = campiAreaDallaPianta(m, campi, { ...area.area_data, ...forza }, { ...collegata?.compilati, ...forza }, tenuti);
    const confermati = Object.fromEntries(Object.entries(forza).filter(([, valore]) => valore !== null));
    const tenutiElementi = { ...collegata?.tenutiElementi, ...scelta.tieniElementi };
    for (const key of Object.keys(scelta.forzaElementi ?? {})) delete tenutiElementi[key];
    const el = campiElementiDallaPianta(m, tipiElemento, elementiArea, collegata?.compilatiElementi, tenutiElementi, scelta.forzaElementi);
    // Prima gli elementi: se una scrittura non riesce il collegamento non dice «compilato dalla pianta» per un campo che non lo è.
    let nuovi = 0;
    for (const scrittura of el.scritture) {
      const esistente = scrittura.elementoId ? elementiArea.find((e) => e.id === scrittura.elementoId) : undefined;
      if (esistente) await updateElement(esistente.id, { values: { ...esistente.values, ...scrittura.patch } });
      else await addElement(survey.id, area.id, { element_type: scrittura.elemento, values: scrittura.patch, position: elementiArea.length + nuovi++ });
    }
    await updateArea(area.id, { area_data: { ...area.area_data, ...forza, ...r.patch,
      [CHIAVE_PIANTA_AREA]: collegamentoArea(id, m, { ...r.compilati, ...confermati }, tenuti, { compilati: el.compilati, tenuti: tenutiElementi }) } });
  };

  const leggi = async (file: Blob, fotoPareti: Blob[]) => {
    if (occupato.current) return;
    occupato.current = true;
    setErrore("");
    setFase("preparo");
    let url: string | null = null;
    try {
      url = URL.createObjectURL(file);
      const dimensioni = await misureImmagine(url);
      if (!dimensioni) { setErrore(t("La foto non si legge. Scattala di nuovo: nessun credito è stato usato.")); return; }
      if (Math.max(dimensioni.larghezza, dimensioni.altezza) < LATO_MINIMO_SCHIZZO_PX) {
        setErrore(t("La foto è troppo piccola per leggere le quote ({px} px). Fotografa il foglio più da vicino: nessun credito è stato usato.", { px: Math.max(dimensioni.larghezza, dimensioni.altezza) }));
        return;
      }
      const nome = area?.name ?? "Bagno";
      const appunti = [nome, area?.notes, area?.audio_transcription].filter(Boolean).join(". ");
      const pronta = await richiestaDaSchizzo({ companyId, schizzo: file, nomeAmbiente: nome, appunti, fotoPareti });
      if (!pronta) { setErrore(t("La foto non si legge. Scattala di nuovo: nessun credito è stato usato.")); return; }
      setFase("leggo");
      const esito = await chiediLetturaPianta(pronta.richiesta).catch(() => leggiRispostaAI(null, null));
      if (esito.ok === false) { setErrore(messaggioErroreLettura(esito, t)); return; }
      setFase("salvo");
      let doc = esito.planimetria;
      // La foto letta resta con la pianta: l'editor la mostra accanto ai dubbi. Se non si carica, la pianta si salva lo stesso.
      if (doc.letturaDocumento) {
        try {
          const percorso = await archivioRicalco(companyId).carica(new File([pronta.sorgente.file], "schizzo.png", { type: pronta.sorgente.file.type }));
          doc = { ...doc, letturaDocumento: { ...doc.letturaDocumento, sorgente: { percorso, nome: pronta.sorgente.nome.slice(0, 250), ...(pronta.sorgente.foglio ? { foglio: pronta.sorgente.foglio } : {}) } } };
        } catch { /* senza foto archiviata */ }
      }
      let id = piantaId;
      if (id && pianta.data) {
        await salvaNuovaVersione({ planimetriaId: id, documento: doc, versioneAttesa: pianta.data.versione.numero, origine: "sopralluogo", nota: "Riletta dallo schizzo del sopralluogo" });
      } else {
        id = await creaPlanimetria({
          companyId, titolo: `${nome} · ${t("Sopralluogo")} ${survey.code}`.slice(0, 200), documento: doc, origine: "sopralluogo",
          collegamenti: { surveyId: survey.id, orderId: survey.order_id, contactId: survey.contact_id },
        });
      }
      setBozza(null);
      await scriviArea(id, doc);
      await aggiorna(id);
    } catch (e) {
      setErrore(t("Pianta non salvata: {motivo}", { motivo: messaggioErrore(e) }));
    } finally {
      if (url) URL.revokeObjectURL(url);
      occupato.current = false;
      setFase("");
    }
  };

  const scarica = async (m: SurveyMediaRow) => {
    const r = await fetch(m.url);
    if (!r.ok) throw new Error(t("Allegato non disponibile. Riapri la scheda e riprova."));
    return r.blob();
  };

  const leggiScelta = async () => {
    if (!schizzo || occupato.current) return;
    setFase("carico");
    setErrore("");
    try {
      const file = await scarica(schizzo);
      const altre = conPareti ? await Promise.all(pareti.map(scarica)) : [];
      setFase("");
      await leggi(file, altre);
    } catch (e) {
      setErrore(messaggioErrore(e));
      setFase("");
    }
  };

  /** Foto scattata adesso: entra nel sopralluogo come schizzo dell'area e si legge subito. */
  const fotografa = async (lista: FileList | null) => {
    const scelto = lista?.[0];
    if (!scelto || occupato.current) return;
    setFase("carico");
    setErrore("");
    try {
      const { file } = await riduciFile(scelto);
      const riga = await uploadMedia(survey.id, file, { type: "sketch", areaId: area?.id ?? null, expectedCompanyId: companyId, position: detail.media.length });
      setMediaId(riga.id);
      await qc.invalidateQueries({ queryKey: ["sopralluogo", survey.id] });
      setFase("");
      await leggi(file, []);
    } catch (e) {
      setErrore(t("Foto non caricata: {motivo}", { motivo: messaggioErrore(e) }));
      setFase("");
    }
  };

  const conferma = async (v: VerificaLettura, cm?: number) => {
    if (!documento || !pianta.data) return;
    setErrore("");
    try {
      const attuale = valoreSulDisegno(documento, v);
      let nuovo: Planimetria;
      if (cm !== undefined && (attuale === null || Math.abs(attuale - cm) > 0.05)) {
        // Cambia il disegno: il comando è quello dell'editor, caricato solo qui.
        const { applicaQuotaDocumento } = await import("@/lib/planimetrie/confermaQuoteDocumento");
        nuovo = applicaQuotaDocumento(documento, v.id, cm, "Confermata sul posto");
      } else if (v.tipo === "quota" && attuale !== null) nuovo = confermaVerifica(documento, v.id, { valoreCm: attuale, nota: "Confermata sul posto" });
      else nuovo = confermaVerifica(documento, v.id, { nota: "Verificato sul posto" });
      setBozza({ base: pianta.data.versione.numero, documento: nuovo, fatte: daSalvare + 1 });
    } catch (e) {
      setErrore(messaggioErrore(e));
    }
  };

  const salvaConferme = async () => {
    if (!bozza || !piantaId || occupato.current) return;
    occupato.current = true;
    setFase("salvo");
    setErrore("");
    try {
      await salvaNuovaVersione({ planimetriaId: piantaId, documento: bozza.documento, versioneAttesa: bozza.base, origine: "sopralluogo", nota: "Conferme sul posto" });
      await scriviArea(piantaId, bozza.documento);
      setBozza(null);
      await aggiorna(piantaId);
    } catch (e) {
      setErrore(t("Conferme non salvate: {motivo}", { motivo: messaggioErrore(e) }));
    } finally {
      occupato.current = false;
      setFase("");
    }
  };

  const risolviCampo = async (c: ConflittoCampo, usaPianta: boolean) => {
    if (!piantaId || !salvato) return;
    try {
      const scelta = c.elemento ? { [chiaveElemento(c.elemento, c.key)]: c.proposto } : { [c.key]: c.proposto };
      await scriviArea(piantaId, salvato, c.elemento ? (usaPianta ? { forzaElementi: scelta } : { tieniElementi: scelta }) : usaPianta ? { forza: scelta } : { tieni: scelta });
      await aggiorna();
    } catch (e) { setErrore(messaggioErrore(e)); }
  };

  const compilaCampi = async () => {
    if (!piantaId || !salvato) return;
    try { await scriviArea(piantaId, salvato); await aggiorna(); } catch (e) { setErrore(messaggioErrore(e)); }
  };

  const lavoro = fase !== "";
  const eBagno = detail.template.category === "bagno" || /bagn|wc/i.test(area?.name ?? "") || /bagn|wc/i.test(misure?.nome ?? "");
  // L'altezza del rivestimento scritta sulla pianta, se c'è; altrimenti quella di serie.
  const hRivestimento = misure ? Math.min(misure.rivestimentoAltezzaCm ? misure.rivestimentoAltezzaCm / 100 : ALTEZZA_RIVESTIMENTO_DI_SERIE_M, misure.altezzaM) : 0;
  const rivestimento = misure ? mqRivestimento(misure.perimetroMl, hRivestimento, misure.aperture, misure.zoneRivestimento) : null;
  const torna = `/azienda/sopralluoghi/${survey.id}`;
  const valoreCampo = (v: unknown) => (typeof v === "number" ? numero(v) : v === true ? t("Sì") : String(v ?? ""));

  return (
    <section aria-label={t("Schizzo → pianta")} className="space-y-3 rounded-xl border bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><PencilRuler className="h-4 w-4 text-orange-600" />{t("Schizzo → pianta")}</h3>
        {documento && misure && (
          <p className="text-xs tabular-nums text-muted-foreground">
            {numero(misure.superficieMq)} m² · {t("perimetro")} {numero(misure.perimetroMl)} m · h {numero(misure.altezzaM)} m
            {(misure.stimate.contorno || misure.stimate.altezza || misure.stimate.rivestimento) && <span className="ml-1 text-violet-700">≈ {t("da confermare")}</span>}
          </p>
        )}
      </div>

      {piantaId && pianta.isLoading && <p role="status" className="text-xs text-muted-foreground">{t("Carico la pianta…")}</p>}
      {piantaId && pianta.isError && <p role="alert" className="text-xs text-destructive">{t("Pianta non disponibile: potrebbe essere stata archiviata. Puoi rileggerla dallo schizzo.")}</p>}

      {documento && (
        <div className="flex flex-wrap items-start gap-3">
          {anteprima && (
            <Link to={percorsiPlanimetrie.pianta(piantaId!)} aria-label={t("Apri la pianta")} className="block shrink-0 rounded-lg border bg-muted/20 p-1">
              <img src={anteprima} alt={t("Pianta letta dallo schizzo")} className="h-28 w-28 object-contain sm:h-32 sm:w-32" />
            </Link>
          )}
          <div className="min-w-[12rem] flex-1 space-y-2 text-xs">
            {misure && (
              <p className="text-slate-700">
                {misure.aperture.length > 0 && <>{misure.aperture.map((a) => `${a.tipo === "porta" ? t("Porta") : a.tipo === "varco" ? t("Varco") : t("Finestra")} ${numero(a.larghezzaCm, 1)}×${numero(a.altezzaCm, 1)}${a.davanzaleCm ? ` (${t("davanzale")} ${numero(a.davanzaleCm, 1)})` : ""}`).join(" · ")}<br /></>}
                {misure.elementi.length > 0 && <>{misure.elementi.map((e) => e.etichetta).join(" · ")}<br /></>}
                {rivestimento && <span className="text-muted-foreground">{t("Rivestimento a {h} m: {netto} m² al netto di porte e finestre", { h: numero(hRivestimento), netto: numero(rivestimento.nettoMq, 1) })}</span>}
              </p>
            )}
            {ufficio && (
              <div className="flex flex-wrap gap-1.5">
                <Button asChild size="sm" variant="outline" className="h-8 gap-1.5"><Link to={percorsiPlanimetrie.modifica(piantaId!, misure?.livelloId)}><Ruler className="h-3.5 w-3.5" />{t("Apri nell’editor")}</Link></Button>
                {misure && <Button asChild size="sm" variant="outline" className="h-8 gap-1.5"><Link to={percorsiPlanimetrie.renderStanza(piantaId!, misure.localeId, { livelloId: misure.livelloId, ambito: "fatto", torna })}><Sparkles className="h-3.5 w-3.5" />{t("Render dal progetto")}</Link></Button>}
                {eBagno && canEditPreventivi && (
                  <Button asChild size="sm" className="h-8 gap-1.5">
                    <Link to={percorsoNuovoBagno({ survey_id: survey.id, survey_area_id: area?.id, planimetria_id: piantaId, planimetria_locale_id: misure?.localeId, contact_id: survey.contact_id, opportunity_id: survey.opportunity_id })}>
                      <ClipboardCheck className="h-3.5 w-3.5" />{t("Crea preventivo bagno")}
                    </Link>
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Senza pianta il preventivo si può creare lo stesso: porta cliente, indirizzo e i numeri scritti nell'area. */}
      {!documento && ufficio && eBagno && canEditPreventivi && (
        <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
          <Link to={percorsoNuovoBagno({ survey_id: survey.id, survey_area_id: area?.id, contact_id: survey.contact_id, opportunity_id: survey.opportunity_id })}><ClipboardCheck className="h-3.5 w-3.5" />{t("Crea preventivo bagno")}</Link>
        </Button>
      )}

      {canEdit && (
        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-orange-600 px-3 text-sm font-medium text-white hover:bg-orange-700 ${lavoro ? "pointer-events-none opacity-60" : ""}`}>
              <Camera className="h-4 w-4" />{documento ? t("Rifotografa lo schizzo") : t("Fotografa lo schizzo")}
              <input type="file" className="sr-only" accept="image/*" capture="environment" aria-label={t("Fotografa lo schizzo")} disabled={lavoro}
                onChange={(e) => { void fotografa(e.target.files); e.target.value = ""; }} />
            </label>
            {fotoArea.length > 0 && (
              <UniformSelect aria-label={t("Foto dello schizzo già caricata")} className="h-10 min-w-0 flex-1 rounded-lg border bg-white px-2 text-sm sm:max-w-xs" value={mediaId} disabled={lavoro} onChange={(e) => setMediaId(e.target.value)}>
                <option value="">{t("…oppure scegli una foto del sopralluogo")}</option>
                {fotoArea.map((m, i) => <option key={m.id} value={m.id}>{m.type === "sketch" ? `${t("Schizzo")} · ` : ""}{m.checklist_label || m.filename || t("Foto {i}", { i: i + 1 })}</option>)}
              </UniformSelect>
            )}
            {schizzo && (
              <Button type="button" size="sm" className="h-10 gap-1.5" variant="outline" disabled={lavoro} onClick={() => void leggiScelta()}>
                {documento ? <RefreshCw className="h-4 w-4" /> : <Wand2 className="h-4 w-4" />}{documento ? t("Rileggi · 1 credito") : t("Leggi lo schizzo · 1 credito")}
              </Button>
            )}
          </div>
          {schizzo && pareti.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={conPareti} disabled={lavoro} onChange={(e) => setConPareti(e.target.checked)} />
              {t("Passa anche le {n} foto delle pareti: aiutano a riconoscere finestre e sanitari", { n: pareti.length })}
            </label>
          )}
          {!documento && !lavoro && <p className="text-[11px] text-muted-foreground">{t("Foglio dritto, tutto dentro l’inquadratura, quote leggibili. La lettura costa un credito, rimborsato se non riesce.")}</p>}
          {lavoro && (
            <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {fase === "carico" ? t("Carico la foto…") : fase === "preparo" ? t("Preparo il foglio…") : fase === "leggo" ? t("Leggo muri, quote e aperture: di solito meno di un minuto…") : t("Salvo la pianta…")}
            </p>
          )}
        </div>
      )}

      {errore && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-900">{errore}</p>}

      {proposta && canEdit && proposta.conflitti.length > 0 && (
        <ul aria-label={t("Campi scritti a mano diversi dalla pianta")} className="space-y-1.5 rounded-lg border border-orange-200 bg-orange-50/60 p-2.5 text-xs">
          {proposta.conflitti.map((c) => (
            <li key={c.elemento ? chiaveElemento(c.elemento, c.key) : c.key} className="flex flex-wrap items-center justify-between gap-2">
              <span><strong>{c.label}</strong>: {c.proposto === null ? valoreCampo(c.attuale) : <>{t("scritto a mano")} {valoreCampo(c.attuale)}</>} · {t("dalla pianta")} {c.proposto === null ? t("Assente") : valoreCampo(c.proposto)}</span>
              <span className="flex gap-1.5">
                <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void risolviCampo(c, false)}>{t("Tieni il mio")}</Button>
                <Button type="button" size="sm" className="h-7 px-2 text-xs" onClick={() => void risolviCampo(c, true)}>{c.proposto === null ? t("Rimuovi") : t("Usa la pianta")}</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {proposta && canEdit && proposta.daCompilare > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
          {t("La pianta conosce {n} campi ancora vuoti in questa scheda.", { n: proposta.daCompilare })}
          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void compilaCampi()}>{t("Compila dalla pianta")}</Button>
        </p>
      )}

      {documento && (dubbi.length > 0 || daSalvare > 0) && (
        <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50/50 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-violet-950">{t("Da confermare sul posto")} · {dubbi.length}</h4>
            {daSalvare > 0 && (
              <Button type="button" size="sm" className="h-8 gap-1.5" disabled={lavoro} onClick={() => void salvaConferme()}>
                <CheckCircle2 className="h-3.5 w-3.5" />{t("Salva {n} conferme", { n: daSalvare })}
              </Button>
            )}
          </div>
          {documento.letturaDocumento?.avvisiIniziali.length ? (
            <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-violet-900">{documento.letturaDocumento.avvisiIniziali.slice(0, 6).map((a) => <li key={a}>{a}</li>)}</ul>
          ) : null}
          <ul className="divide-y divide-violet-100">
            {dubbi.slice(0, 40).map((v) => {
              const attuale = valoreSulDisegno(documento, v);
              const alternative = [...new Set(v.valoriLettiCm ?? [])].filter((cm) => attuale === null || (Math.abs(cm - attuale) > 0.05 && !quotaLontana(documento, v, cm)));
              const scritto = aMano[v.id] ?? "";
              const cmScritti = Math.round(Number(scritto.replace(",", ".")) * 100);
              return (
                <li key={v.id} className="space-y-1.5 py-2 text-xs">
                  <p className="text-slate-800">{v.sigla ? `${domandaVerifica(documento, v, t).titolo} (${Math.round(v.sigla.larghezza)} × ${Math.round(v.sigla.profondita)} cm)` : v.descrizione}</p>
                  {canEdit && v.sigla && <RispostaSigla verifica={v} documento={documento} onRisposta={(nuovo) => {
                    if (pianta.data) setBozza({ base: pianta.data.versione.numero, documento: nuovo, fatte: daSalvare + 1 });
                  }} />}
                  {canEdit && !v.sigla && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button type="button" size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={() => void conferma(v)}>
                        {attuale !== null && v.tipo === "quota" ? t("Va bene {misura}", { misura: metri(attuale) }) : t("Verificato")}
                      </Button>
                      {attuale !== null && alternative.map((cm) => (
                        <Button key={cm} type="button" size="sm" variant="outline" className="h-8 border-violet-300 px-2 text-xs" onClick={() => void conferma(v, cm)}>{t("È {misura}", { misura: metri(cm) })}</Button>
                      ))}
                      {attuale !== null && v.riferimento && (
                        <span className="flex items-center gap-1">
                          <Input inputMode="decimal" aria-label={t("Misura vera in metri")} placeholder={t("altra, in m")} className="h-8 w-24 bg-white text-xs" value={scritto}
                            onChange={(e) => setAMano((p) => ({ ...p, [v.id]: e.target.value }))} />
                          <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" disabled={!Number.isFinite(cmScritti) || cmScritti <= 0} onClick={() => void conferma(v, cmScritti)}>{t("Applica")}</Button>
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {dubbi.length > 40 && ufficio && <p className="text-[11px] text-muted-foreground">{t("Gli altri controlli sono nell’editor della pianta.")}</p>}
        </div>
      )}
      {documento && dubbi.length === 0 && daSalvare === 0 && confermate > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />{t("Tutti i dubbi della lettura sono confermati.")}</p>
      )}
    </section>
  );
}
