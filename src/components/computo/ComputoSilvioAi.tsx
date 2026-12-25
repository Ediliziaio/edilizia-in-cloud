import {rigaDaVoce, descrizioneRigaPerEditor} from '@/lib/computo/righePerSilvio';
import { lazy, Suspense, useMemo, useState } from "react";
import QuoteWizardAiDialog, { QuoteWizardAiIssue } from "@/components/quotes/QuoteWizardAiDialog";
import { emptyQuoteProject, type QuoteProject } from "@/lib/preventivi/quoteProject";
import { cloneWizardDraft, computoChatDocument, reconcileComputoDraft, wizardDraftFingerprint, type NativeComputoRow, type WizardAiChange } from "@/lib/preventivi/wizardAiDraft";
import type { ChatDocument } from "@/lib/preventivi/quoteChatDocument";
import { enrichComputoRowsFromListino } from "@/lib/preventivi/wizardAiListino";
import type { WizardAiCommercialDraft } from "@/lib/preventivi/wizardAiCommercial";
import type { QuoteItemPro } from "@/types/quoteItem";
import { QUOTE_LISTINO_SOURCES } from "../../../supabase/functions/_shared/quoteListinoSource";
import { calcolaVoce, numeroEditor, rettificaQuantitaMisurata, voceVuota, type BozzaComputo, type VoceEditor } from "@/lib/computo/editorNativo";
import { riepilogoElencoComputo } from "@/lib/computo/totaleComputo";
import { unitaCompatibili } from "@/lib/prezzario/confronto";
import type { WizardAiSnapshot } from "@/lib/preventivi/wizardAiMemory";
import { AnteprimaComputoSilvio, type RendiPdfComputo } from "./AnteprimaComputoSilvio";
import type { ControlliCostiSilvio } from "@/lib/preventivi/modificaCostoSilvio";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** La chat lavora sulle stesse righe del listino generale dell'edilizia, come Ristrutturazione. */
const MODULO = "ristrutturazione" as const;
/** Oltre, `reconcileComputoDraft` rifiuta la bozza: la chat è pensata per un preventivo, non per un computo d'appalto. */
export const MAX_VOCI_SILVIO = 100;
const MAX_NOME_CAPITOLO = 300;
const AnalisiCostiSilvio = lazy(() => import("./AnalisiCostiSilvio"));

/**
 * La riga con cui la chat legge una voce. La quantità di una voce misurata sta nelle righe di misura, non nel campo «quantità»:
 * senza dirlo la chat la dava «da definire», mostrava «—» al posto dell'importo e, applicando un prezzo, la toglieva dal totale.
 * La chat, le sue bozze e il server accettano solo quantità positive: una detrazione ci entra senza segno, e a sottrarla
 * sono `computo[id].detrazione` (tabella e capitoli) e `commercial.draft.detrazioni` (valori detti in chat).
 * Il segno torna in `quantitaConSegno`, quando la riga ridiventa una voce del computo.
 */
function rigaPerChat(v: VoceEditor, ordine: number, companyId: string, draftId: string): NativeComputoRow {
  const nativa = rigaDaVoce(v, ordine, companyId, draftId);
  const riga = v.detrazione && nativa.quantita !== null ? { ...nativa, quantita: Math.abs(nativa.quantita) } : nativa;
  if (v.misure.length && riga.quantita !== null && !v.progressione_dati && riga.progressione_dati)
    return { ...riga, progressione_dati: { ...riga.progressione_dati, quantita: { stato: "confermato" } } };
  return riga;
}

const quantitaConSegno = (v: VoceEditor, n: number) => v.detrazione && n > 0 ? -n : n;

const cifra = (n: number) => (Number.isFinite(n) ? n.toLocaleString(intlCampo(), { useGrouping: false, maximumFractionDigits: 6 }) : "");


/**
 * Le righe confermate nella chat tornano voci dell'editor. Una voce che la
 * chat non ha toccato resta com'era. Una variazione della quantità aggiunge
 * una rettifica alle misure esistenti.
 */
function vociDaRigheChat(righe: NativeComputoRow[], prima: VoceEditor[], cambi: WizardAiChange[], daCompletare: { prezzo: Set<string>; quantita: Set<string> }, chat: ChatDocument): VoceEditor[] {
  const vecchie = new Map(prima.map(v => [v.id, v]));
  const cambiate = new Set(cambi.map(c => c.id));
  const proposte = new Map(chat.lines.map(l => [l.id, l]));
  return righe.map(r => {
    const vecchia = vecchie.get(r.id);
    if (vecchia && !cambiate.has(r.id)) return vecchia;
    const unita = String(r.unita_misura ?? "").trim();
    let misure = vecchia?.misure ?? [];
    if (vecchia && misure.length && calcolaVoce(vecchia).quantita !== null) {
      misure = rettificaQuantitaMisurata(vecchia, quantitaConSegno(vecchia, r.quantita), proposte.get(r.id)?.quantityBasis);
    }
    const testo = descrizioneRigaPerEditor(r.descrizione, r.descrizione_estesa);
    return {
      ...(vecchia ?? voceVuota()), id: r.id,
      capitolo: (r.capitolo_nome || "Opere edili").slice(0, 300),
      descrizione: vecchia && vecchia.descrizione.trim() === testo.trim() ? vecchia.descrizione : testo.slice(0, 30000),
      // Senza prezzo o senza quantità la voce entra vuota lì: l'editor la segna «da completare», non la prezza a zero.
      unita: unita.slice(0, 40), prezzo: daCompletare.prezzo.has(r.id) ? "" : cifra(r.prezzo_unitario),
      quantita: misure.length || daCompletare.quantita.has(r.id) ? "" : cifra(r.quantita), misure,
      fonte: r.fonte ?? vecchia?.fonte ?? "", provenienza_prezzo: r.provenienza_prezzo, progressione_dati: r.progressione_dati,
      // Una voce agganciata al listino aziendale porta il suo costo (materiali + manodopera); le altre tengono quello che avevano.
      costo: r.listino_voce_id && (r.costo_materiali || 0) + (r.costo_manodopera || 0) > 0
        ? String(Math.round(((r.costo_materiali || 0) + (r.costo_manodopera || 0)) * 100) / 100).replace(".", ",") : vecchia?.costo ?? "",
      corpo: unita === "corpo" || unita === "a corpo",
    };
  });
}

/**
 * «Apri Silvio AI» nel preventivo con computo: la stessa chat dei Bagni e
 * degli altri moduli (`QuoteWizardAiDialog`), che parla col computo di questa
 * bozza. Le modifiche restano nella chat finché l'utente non le rivede e le
 * applica; l'anteprima è il PDF di questo editor.
 */
export default function ComputoSilvioAi({ bozza, companyId, draftId, renderPdf, chiavePdf, open, onOpenChange, onApply, fileIniziale, fileIniziali, capitoloIniziale, initialInput, presentation, initialMessages, autoStart, mostraAnalisiCosti, modificaAnalisiCosti, progettoOperativo, progettoInModifica, apriProgetto, onAggiornaChatPreventivo, continuazione, chiediChiusura, priceSourceId, onPriceSourceChange }: {
  bozza: BozzaComputo; companyId: string; draftId: string;
  priceSourceId?: string;
  onPriceSourceChange?: (id:string,region?:string)=>void;
  renderPdf: RendiPdfComputo;
  chiavePdf: string;
  /** Un file del passo Progetto (la planimetria) da far leggere subito. */
  fileIniziale?: File;
  fileIniziali?: File[];
  capitoloIniziale?: string;
  /** Descrizione già scritta nella chat principale: resta modificabile prima dell'invio. */
  initialInput?: string;
  presentation?: "dialog" | "main-chat";
  initialMessages?: Array<{ role: "user" | "assistant"; text: string }>;
  autoStart?: boolean;
  mostraAnalisiCosti?: boolean;
  modificaAnalisiCosti?: boolean;
  progettoOperativo?: React.ReactNode;
  progettoInModifica?: boolean;
  apriProgetto?: boolean;
  onAggiornaChatPreventivo?: (continuazione: WizardAiSnapshot, chiusura: boolean) => void;
  continuazione?: WizardAiSnapshot;
  chiediChiusura?: boolean | number;
  open: boolean; onOpenChange: (open: boolean) => void;
  /** `titolo`: quello che la chat ha dato al lavoro («Campo da tennis in resina»), se diverso da quello di partenza. */
  onApply: (voci: VoceEditor[], titolo?: string) => void | Promise<void>;
}) {
  const t = useT();
  const titolo = bozza.titolo.trim() || "Preventivo con computo";
  const righeCorrenti = useMemo(() => bozza.voci.map((v, i) => rigaPerChat(v, i, companyId, draftId)), [bozza.voci, companyId, draftId]);
  const [seme] = useState(() => {
    try {
      const base = cloneWizardDraft(righeCorrenti);
      const documento = computoChatDocument(base, titolo);
      documento.lines = documento.lines.map((linea, indice) => {
        const voce = bozza.voci[indice];
        if (!voce.misure.length && !voce.detrazione) return linea;
        const versioni = [...new Set(voce.misure.flatMap(m => m.dallaPianta ? [m.dallaPianta.versione] : []))];
        const baseMisure = !voce.misure.length ? "Quantità già presente nel computo." : `Totale da ${voce.misure.length} righe di misura${versioni.length ? ` collegate alla planimetria v${versioni.join(", v")}` : " del computo"}.`;
        const quantityBasis = `${voce.detrazione ? "Voce in detrazione: l’importo si sottrae dal totale. " : ""}${baseMisure} Qualsiasi variazione è una rettifica da confermare.`.slice(0, 400);
        return { ...linea, quantityBasis, original: { ...linea.original, quantityBasis } };
      });
      return { base, documento, errore: null as string | null };
    } catch (e) {
      return { base: [] as NativeComputoRow[], documento: { revision: 0, title: titolo, lines: [] } as ChatDocument, errore: (e as Error).message };
    }
  });
  if (seme.errore) return presentation === "main-chat" ? <p role="alert" className="p-4 text-sm text-allerta-800">{seme.errore}</p> : <QuoteWizardAiIssue open={open} onOpenChange={onOpenChange} message={seme.errore} />;

  const aliquota = bozza.ivaModalita === "applicata" && /^\d+(?:[.,]\d+)?$/.test(bozza.ivaAliquota.trim()) ? Number(bozza.ivaAliquota.replace(",", ".")) : null;
  const progetto: QuoteProject = { ...emptyQuoteProject(), address: bozza.indirizzo, notes: [bozza.oggetto, bozza.condizioni].filter(s => s.trim()).join("\n\n"),
    tax: { defaultRate: aliquota, lineRates: [], display: "net" as const } };
  const commerciale: WizardAiCommercialDraft = {
    clientName: bozza.committente, discountPercent: 0, prezzoManuale: null, prezzoManualeIvaPct: aliquota,
    nativeTax: { significantGoods: false, significantLineIds: [] },
    detrazioni: bozza.voci.filter(v => v.detrazione).map(v => v.id), percentualiSuCento: true,
    items: seme.base.map((r): QuoteItemPro => ({ client_temp_id: r.id, item_type: "service", item_category: "posa", name: r.descrizione,
      description: r.descrizione, quantity: r.quantita, unit_of_measure: r.unita_misura, unit_price: r.prezzo_unitario,
      discount_percent: 0, vat_rate: aliquota, prezzo_acquisto: 0, mostra_nel_pdf: true, is_optional: false, sort_order: r.ordine })),
  };
  /** Working drafts accept explicitly selected unfinished rows. Commercial inclusion
   * remains separate: no implicit quantity or price is assigned here. */
  const riconcilia = (bozzaChat: ChatDocument, capitoli: Record<string, string> = {}) => {
    const esistenti = new Set(seme.base.map(r => r.id));
    const assegnazioni = { ...capitoli };
    if (capitoloIniziale) {
      for (const linea of bozzaChat.lines) {
        if (!esistenti.has(linea.id)) assegnazioni[linea.id] ??= capitoloIniziale;
      }
    }
    const base = reconcileComputoDraft(seme.base, seme.documento, bozzaChat,
      { companyId, projectId: draftId, chapterMaxLength: MAX_NOME_CAPITOLO }, assegnazioni, { allowIncomplete: true,
        protectedUnitIds: bozza.voci.filter(v => numeroEditor(v.costo) !== null).map(v => v.id) });
    const originali = new Map(bozza.voci.map(v => [v.id, v]));
    const modifiche = base.changes.map(cambio => {
      const voce = originali.get(cambio.id);
      if (!voce?.misure.length || !cambio.after) return cambio;
      if (voce.unita !== cambio.after.unit && !unitaCompatibili(voce.unita, cambio.after.unit)) {
        throw new Error(`Modifica l’unità di «${cambio.title}» nelle righe di misura del computo.`);
      }
      const prima = calcolaVoce(voce).quantita;
      if (prima === null && cambio.before?.quantity !== cambio.after.quantity) throw new Error("Completa le misure della voce prima di rettificarle.");
      const richiesta = cambio.after.quantity;
      if (richiesta === null) throw new Error("Mantieni le misure esistenti o modifica la quantità nelle righe di misura.");
      const nuovo = quantitaConSegno(voce, richiesta);
      if (prima === null || Math.abs(prima - nuovo) < 0.005) return cambio;
      rettificaQuantitaMisurata(voce, nuovo);
      return { ...cambio, nota: "Il nuovo totale entra come rettifica. Le misure originali restano nella voce." };
    });
    const daCompletare = { prezzo: new Set<string>(), quantita: new Set<string>() };
    for (const row of base.rows) {
      if (row.quantita === null) daCompletare.quantita.add(row.id);
      if (row.prezzo_unitario === null) daCompletare.prezzo.add(row.id);
    }
    return { ...base, changes: modifiche, daCompletare };
  };

  const preparaAnteprima = (bozzaChat: ChatDocument, capitoli: Record<string, string>) => {
    try {
      const r = riconcilia(bozzaChat, capitoli);
      return { voci: vociDaRigheChat(r.rows, bozza.voci, r.changes, r.daCompletare, bozzaChat), modifiche: r.changes.length > 0 };
    } catch (e) {
      return { errore: (e as Error).message };
    }
  };

  const totali = (bozzaChat: ChatDocument, capitoli: Record<string, string>) => {
    const { voci } = preparaAnteprima(bozzaChat, capitoli);
    return voci?.length ? riepilogoElencoComputo({ ...bozza, voci }) : null;
  };

  const anteprima = (bozzaChat: ChatDocument, capitoli: Record<string, string>, visibile = true) => {
    const { voci, errore, modifiche } = preparaAnteprima(bozzaChat, capitoli);
    if (errore) return <p role="alert" className="p-3 text-sm text-allerta-800">{errore}</p>;
    return <AnteprimaComputoSilvio renderPdf={renderPdf} chiave={chiavePdf} visibile={visibile}
      proposta={modifiche && voci ? { voci } : undefined} />;
  };
  const anteprimaCosti = (bozzaChat: ChatDocument, capitoli: Record<string, string>, controlli: ControlliCostiSilvio) => {
    const proposta = preparaAnteprima(bozzaChat, capitoli);
    if (proposta.errore) return <p role="alert" className="p-3 text-sm text-allerta-800">{proposta.errore}</p>;
    return <Suspense fallback={<p role="status" className="p-4 text-sm">{t("Carico l’analisi costi…")}</p>}>
      <AnalisiCostiSilvio companyId={companyId} draftId={draftId} bozza={bozza} proposta={proposta.modifiche ? proposta.voci : undefined}
        puoModificare={modificaAnalisiCosti} {...controlli} />
    </Suspense>;
  };

  return <QuoteWizardAiDialog nativeDraftId={draftId} presentation={presentation} initialMessages={initialMessages} autoStart={autoStart} open={open} onOpenChange={onOpenChange} companyId={companyId} title={titolo} document={seme.documento} project={progetto}
    progettoOperativo={progettoOperativo} progettoCollegato={bozza.piantaOrigine}
    progettoInModifica={progettoInModifica} apriProgetto={apriProgetto}
    onAggiornaChatPreventivo={onAggiornaChatPreventivo} continuazione={continuazione} chiediChiusura={chiediChiusura}
    fingerprint={wizardDraftFingerprint(presentation === "main-chat" ? ["main-chat", companyId, draftId] : capitoloIniziale ? [righeCorrenti, companyId, draftId, capitoloIniziale] : [righeCorrenti, companyId, draftId])}
    commercial={{ draft: commerciale, defaultVat: aliquota, module: MODULO }} chapters chapterMaxLength={MAX_NOME_CAPITOLO}
    computo={Object.fromEntries(bozza.voci.map(voce => [voce.id, { capitolo: voce.capitolo, codice: voce.tariffa, detrazione: voce.detrazione }]))}
    initialInput={initialInput ?? (capitoloIniziale ? `Aiutami a preparare le lavorazioni del capitolo «${capitoloIniziale}». Mantieni le voci già inserite e segnala le quantità e i prezzi da verificare.` : undefined)}
    preview={anteprima} totali={totali} costPreview={mostraAnalisiCosti ? anteprimaCosti : undefined}
    costEditable={mostraAnalisiCosti && modificaAnalisiCosti}
    review={(bozzaChat, capitoli) => riconcilia(bozzaChat, capitoli)} listinoSourceId={QUOTE_LISTINO_SOURCES[MODULO].id} preferredSourceId={priceSourceId} onPriceSourceChange={onPriceSourceChange} initialFile={fileIniziale} initialFiles={fileIniziali}
    onApply={async (bozzaChat, capitoli) => {
      const r = riconcilia(bozzaChat, capitoli);
      if (mostraAnalisiCosti) {
        const prima = new Map(bozza.voci.map(v => [v.id,v]));
        const cambiate = r.rows.filter(row => prima.has(row.id) && !unitaCompatibili(prima.get(row.id)!.unita,row.unita_misura));
        if (cambiate.length) {
          const {leggiAnalisiCostiPreventivo} = await import('@/hooks/useAnalisiCostiPreventivo');
          const salvata = await leggiAnalisiCostiPreventivo({companyId,tipo:'computo',id:draftId});
          if (cambiate.some(row => salvata?.analisi.voci[row.id]?.length)) throw new Error('L’unità è cambiata e la voce ha già risorse di costo: verifica prima la composizione nell’editor del computo. I costi non vengono convertiti automaticamente.');
        }
      }
      const titoloChat = bozzaChat.title?.trim();
      await onApply(vociDaRigheChat(await enrichComputoRowsFromListino(MODULO, r.rows), bozza.voci, r.changes, r.daCompletare, bozzaChat), titoloChat && titoloChat !== titolo ? titoloChat.slice(0, 160) : undefined);
    }} />;
}
