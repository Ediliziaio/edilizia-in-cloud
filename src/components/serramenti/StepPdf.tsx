import { useState } from "react";
import {pianoRateValido} from "@/lib/serramenti/importiRatePdf";
/**
 * StepPdf — Step 8 wizard: PDF del preventivo e link per la firma del cliente.
 *
 * Il PDF si genera nel browser (SerramentoPDF). «Genera link firma» chiama
 * sr-genera-pdf, che salva la versione HTML e il link da mandare al cliente.
 *
 * Sul telefono niente schede di spiegazione: il riepilogo, cosa manca, e in
 * basso la barra con il PDF (da mandare o guardare) e «Invia per firma», che
 * rigenera la pagina e ne manda il link col foglio di condivisione.
 */
import { FileText, Loader2, Check, AlertCircle, AlertTriangle, ExternalLink, Link2, Copy, Download, Eye } from "lucide-react";
import { nomeCointestatario } from "@/lib/preventivatore/cointestatario";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import type { SrPagamentoMilestone, SrPianoFinanziamento, SrProgettoDetail, SrWizardStep } from "@/types/serramenti";
import { SR_SCHEMI_PAGAMENTO } from "@/types/serramenti";
import { SrCard, SrCallout, SrKpi } from "@/lib/serramenti/wizardUI";
import { formatEuro, formatEuroRangeOrSingle, formatNumero } from "@/lib/serramenti/format";
import { useGeneraPdf, useTemplatePdf, useAziendaPerPdf } from "@/lib/serramenti/queries";
import { renderSerramentoBlob, useSerramentoPDF } from "@/hooks/useSerramentoPDF";
import { generateInterventoSintesi } from "@/lib/serramenti/sintesiIntervento";
import { importiDelPreventivo } from "@/lib/serramenti/righePreventivo";
import { motivoPreventivoDeciso, type MotivoDeciso } from "@/lib/serramenti/preventivoDeciso";
import { InviaFirmaCard } from "@/components/moduli/InviaFirmaCard";
import { ConvertiInCommessaCard } from "@/components/moduli/ConvertiInCommessaCard";
import { CondizioniDelPreventivoCard } from "@/components/moduli/CondizioniDelPreventivoCard";
import { perLaFirma } from "@/lib/preventivi/condizioniDelPreventivo";
import { quoteModelTemplate } from "@/lib/serramenti/quoteModel";

import { useIsMobile } from "@/hooks/use-mobile";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
/** Di chi è il piano di un preventivo già deciso: «resta quello firmato / accettato / della commessa». */
const PIANO_DEL_DECISO: Record<MotivoDeciso, string> = { firmato: "firmato", accettato: "accettato", "in commessa": "della commessa" };

interface Props {
  progettoId: string;
  detail: SrProgettoDetail;
  /** Telefono: la barra in basso del passo (indietro · PDF · invia per firma) la disegna lo step. */
  onIndietro?: () => void;
  /** Telefono: le voci di «Da completare» portano al passo in cui si completano. */
  onVaiAlPasso?: (passo: SrWizardStep) => void;
  /** Scrive sul preventivo la scelta sulle condizioni contrattuali. */
  onCondizioni?: (patch: Partial<import("@/lib/preventivi/condizioniDelPreventivo").CondizioniDelPreventivo>) => void;
}

interface ChecklistItem {
  ok: boolean;
  label: string;
  hint?: string;
  /** Consigliato, non obbligatorio: se manca, PDF, link firma e commessa si fanno lo stesso. */
  facoltativo?: boolean;
  /** Telefono: come si chiama nella riga «Da completare» e in che passo si completa. */
  breve?: string;
  passo?: SrWizardStep;
}

export function StepPdf({ progettoId, detail, onIndietro, onVaiAlPasso, onCondizioni }: Props) {
  const t = useT();
  const isMobile = useIsMobile();
  const p = detail.progetto;
  const generaPdfMut = useGeneraPdf(progettoId);
  const numSerramenti = detail.serramenti.reduce((acc, s) => acc + (s.quantita ?? 1), 0);
  // Sintesi intervento: ora generata SEMPRE dinamicamente dal BOM + tipo
  // intervento. Il campo persistito `p.intervento_sintesi` rimane come
  // fallback/snapshot, ma l'utente non lo edita piu' a mano.
  const sintesiCalcolata = p.intervento_sintesi?.trim()
    || generateInterventoSintesi(detail.serramenti, detail.accessori, p.tipo_intervento);

  // PDF nativo A4 client-side (@react-pdf/renderer, code-split via dynamic import)
  const { downloadPDF, previewPDF, isGenerating: isGeneratingPdf } = useSerramentoPDF();
  const [scaricato, setScaricato] = useState(0);
  const { data: template } = useTemplatePdf();
  // Il modello del documento: quello congelato nel preventivo, se è stato fatto con un modello della libreria,
  // altrimenti quello dell'azienda — lo stesso che userà il PDF (resolveSrDocumentTemplate).
  const modelloDelDocumento = quoteModelTemplate(p) ?? template ?? null;
  // L'anagrafica dell'azienda del preventivo, anche per un super admin entrato in un'altra.
  const { data: company } = useAziendaPerPdf(detail.progetto.company_id);
  // Quale copia si scarica: il preventivo completo, o la copia senza prezzi (prodotti, disegni e lavori).
  const [copia, setCopia] = useState<"prezzi" | "senza">("prezzi");
  // Due preferenze di chi scarica, ricordate su questo computer: valgono per il file scaricato e per «Anteprima PDF».
  const [conData, setConData] = useState(() => localStorage.getItem("sr_pdf_con_data") !== "no");
  const [conPassi, setConPassi] = useState(() => localStorage.getItem("sr_pdf_con_passi") !== "no");
  const ricorda = (chiave: string, acceso: boolean) => { try { localStorage.setItem(chiave, acceso ? "si" : "no"); } catch { /* memoria piena o spenta: vale per questa volta */ } };
  const handleDownloadNative = () => {
    // La copia senza prezzi è per il tecnico: non è il preventivo che va al cliente.
    void downloadPDF({ detail, template: template ?? null, company: company ?? null, useFreshTemplate: true, senzaPrezzi: copia === "senza", senzaData: !conData, senzaPassi: !conPassi })
      .then((r) => { if (r.ok && copia !== "senza") setScaricato((n) => n + 1); });
  };
  const handlePreviewNative = () => {
    void previewPDF({ detail, template: template ?? null, company: company ?? null, useFreshTemplate: true, senzaPrezzi: copia === "senza", senzaData: !conData, senzaPassi: !conPassi });
  };

  // Preventivo da mandare al cliente: PDF con impronta, codice via email, firma (InviaFirmaCard).
  // Imponibile, IVA e totale dalle posizioni, col conto del PDF: dal solo totale diviso `1 + aliquota`
  // l'IVA mista (aliquota -1) dava un imponibile più alto del totale e un'IVA negativa.
  const importiDiFirma = importiDelPreventivo(detail, p);

  // Il finanziamento del PDF (rata e importo finanziato) è quello salvato col piano. Lo step Economia lo riscrive da
  // solo sul totale di adesso, ma solo mentre è aperto: dopo una modifica del totale da un altro passo restava sul
  // totale di prima. Il PDF non lo ricalcola (la rata viene dal TAN o dalla tabella della finanziaria): lo si controlla
  // prima che vada al cliente. Lo stampa solo con uno schema che prevede la finanziaria.
  const schemaCfg = SR_SCHEMI_PAGAMENTO[(p.schema_pagamento ?? "tre_step") as keyof typeof SR_SCHEMI_PAGAMENTO];
  const piani = Array.isArray(p.fin_piani) ? (p.fin_piani as SrPianoFinanziamento[]) : [];
  const finanziamentoNelPdf = piani.length > 0 && Boolean(schemaCfg?.hasFinanziamento);
  const finanziatoAtteso = importiDiFirma.totale * (1 - (Number(p.fin_anticipo_pct) || 0) / 100);
  const pianoSulTotaleVecchio = finanziamentoNelPdf && piani.some((x) => Math.abs(Number(x.finanziato) - finanziatoAtteso) > 1);
  // Un preventivo già firmato, accettato o in commessa non si riscrive da solo (lo step Economia si ferma e lo dice): per
  // lui «riapri Economia, si ricalcola da solo» sarebbe falso, il suggerimento dice com'è e come si cambia.
  const motivoDeciso = motivoPreventivoDeciso(p);

  // Le rate del PDF («Modalità di pagamento») devono coprire tutto il totale: con rate che fanno il 70% il cliente
  // legge un piano a metà. Non ferma il PDF né la commessa (che non ne dipendono), ma il documento non va al cliente
  // così. Senza rate scritte non c'è niente da controllare; 99,99 (33,33 × 3) vale 100.
  const rate = Array.isArray(p.pagamento_milestones) ? (p.pagamento_milestones as SrPagamentoMilestone[]) : [];
  const sommaRate = rate.reduce((acc, m) => acc + (Number(m?.percentuale) || 0), 0);
  const rateAl100 = pianoRateValido(rate.map(m => Number(m?.percentuale ?? NaN)));

  const checks: ChecklistItem[] = [
    {
      ok: !!(p.cliente_nome || p.cliente_cognome),
      label: t("Anagrafica cliente"),
      hint: !p.cliente_nome ? t("Manca il nome") : undefined,
      breve: "cliente", passo: "cliente",
    },
    {
      ok: !!(p.cantiere_indirizzo || p.cliente_indirizzo),
      label: t("Indirizzo dei lavori"),
      hint: !p.cantiere_indirizzo && !p.cliente_indirizzo ? t("Facoltativo: se resta vuoto, nel PDF non esce.") : undefined,
      // Mai obbligatorio, come la presentazione dell'impresa (Florin, 25/12/2026).
      facoltativo: true,
      breve: "indirizzo", passo: "cliente",
    },
    {
      // La sintesi viene SEMPRE auto-generata da BOM + tipo intervento.
      // Il check verifica che ci sia almeno qualcosa nel BOM, altrimenti
      // la sintesi sarebbe vuota.
      ok: !!sintesiCalcolata,
      label: t("Sintesi intervento"),
      hint: !sintesiCalcolata
        ? t("Aggiungi almeno un serramento o complemento: la sintesi si genera da lì.")
        : undefined,
      breve: "serramenti", passo: "bom",
    },
    {
      ok: Array.isArray(p.esigenze) && p.esigenze.filter((e) => e.titolo).length >= 1,
      label: t("Almeno 1 esigenza"),
      // Le esigenze del cliente sono facoltative (la scheda lo dice, il PDF le stampa solo se ci sono): senza, PDF, link di firma e commessa si fanno lo stesso.
      facoltativo: true,
      hint: t("consigliata: più ne metti meglio è (max 3 entrano nel PDF)"),
      breve: "esigenze", passo: "immobile",
    },
    {
      ok: numSerramenti > 0,
      label: t(numSerramenti === 1 ? "{n} serramento nell'offerta" : "{n} serramenti nell'offerta", { n: numSerramenti }),
      hint: numSerramenti === 0 ? t("Mancanti — vai allo Step Serramenti") : undefined,
      breve: "serramenti", passo: "bom",
    },
    {
      ok: Number(p.totale_max ?? p.totale_min ?? 0) > 0,
      label: t("Totale preventivo calcolato"),
      hint: !Number(p.totale_max ?? p.totale_min ?? 0) ? t("Il totale si scrive da solo: aggiungi i serramenti con il loro prezzo, o scrivi il prezzo nel passo Economia") : undefined,
      breve: "totale", passo: "economia",
    },
    ...(finanziamentoNelPdf ? [{
      ok: !pianoSulTotaleVecchio,
      facoltativo: true,
      label: t("Finanziamento calcolato sul totale di adesso"),
      hint: !pianoSulTotaleVecchio
        ? undefined
        : motivoDeciso
          ? t("Il preventivo è già {motivoDeciso}: il piano di finanziamento resta quello {valore}; per cambiarlo serve una nuova revisione.", { motivoDeciso: t(motivoDeciso), valore: t(PIANO_DEL_DECISO[motivoDeciso]) })
          : t("il piano di finanziamento è stato calcolato su un totale diverso: riapri Economia, si ricalcola da solo"),
      breve: "finanziamento", passo: "economia" as SrWizardStep,
    }] : []),
    ...(rate.length > 0 ? [{
      ok: rateAl100,
      facoltativo: true,
      label: t("Rate di pagamento al 100%"),
      hint: rateAl100 ? undefined : t("controlla ogni percentuale e la somma delle rate ({sommaRate}%)", { sommaRate: formatNumero(sommaRate, 2) }),
      breve: "rate", passo: "economia" as SrWizardStep,
    }] : []),
    {
      ok: !!p.consulenza_at,
      label: t("Appuntamento di consulenza"),
      // Il titolare (15/09): la data non è obbligatoria. Senza, il PDF non la scrive.
      facoltativo: true,
      hint: !p.consulenza_at ? t("facoltativo: senza data il PDF non la scrive") : undefined,
    },
  ];

  const ready = checks.every((c) => c.ok || c.facoltativo);
  // «Invia per firma» manda il documento al cliente: lì anche le rate devono tornare.
  const rateSbagliate = rate.length > 0 && !rateAl100;
  const motiviSoloInvio = [...(rateSbagliate ? ["rate"] : []), ...(pianoSulTotaleVecchio ? ["finanziamento"] : [])];
  const erroriCount = checks.filter((c) => !c.ok && !c.facoltativo).length;
  const paginaFirmaUrl = p.public_url ?? p.pdf_html_url;
  // Telefono: al posto della checklist, una riga con quello che manca davvero.
  const mancano = checks
    .filter((c) => !c.ok && !c.facoltativo && c.breve)
    .filter((c, i, tutte) => tutte.findIndex((x) => x.breve === c.breve) === i);
  const titoloInvio = `Preventivo ${p.code ?? ""}`.trim();

  return (
    <div className="space-y-3">
      {/* Telefono: il link di firma già generato, in una riga. */}
      {isMobile && p.public_url && (
        <div className="flex items-center gap-2 rounded-xl bg-orange-50 px-3 py-2 text-orange-900">
          <Link2 className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
            {p.pdf_generated_at ? t("Pagina del cliente del {data}", { data: new Date(p.pdf_generated_at).toLocaleDateString(intlCampo()) }) : t("Pagina del cliente")}
          </span>
          <Button asChild variant="ghost" size="sm" className="tap-compact -my-1 h-8 gap-1.5 px-2 text-xs">
            <a href={p.public_url} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3.5 w-3.5" /> {t("Apri")}
            </a>
          </Button>
        </div>
      )}

      {onCondizioni && (
        <CondizioniDelPreventivoCard
          progetto={p}
          onChange={onCondizioni}
          testoDelModello={modelloDelDocumento?.condizioni_legali_testo}
          modelloAssociatoId={modelloDelDocumento?.condizioni_modello_id}
          spenteNelModello={modelloDelDocumento?.condizioni_legali_attivo === false}
        />
      )}

      {/* Anteprima dati PDF. Da 1280 px in su non serve: a destra c'è il PDF vero (07/11/2026). */}
      <SrCard
        title={t("Anteprima dati preventivo")}
        description={t("Riepilogo di cosa entrerà nel PDF cliente.")}
        icon={<FileText className="h-4 w-4" />}
        className="xl:hidden"
      >
        {/* Telefono: codice e totale sono già nella testata e qui sotto. */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4 max-md:hidden">
          <SrKpi label={t("Codice")} value={p.code} />
          <SrKpi label={t("Serramenti")} value={numSerramenti} />
          <SrKpi label={t("Complementi")} value={detail.accessori.reduce((a, x) => a + (x.quantita ?? 1), 0)} />
          <SrKpi
            label={t("Totale IVA inclusa")}
            value={formatEuroRangeOrSingle(p.totale_min, p.totale_max, 2)}
            variant="primary"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3 max-md:mb-0">
          <div className="border-l-4 border-orange-200 pl-3 py-1">
            <p className="text-[10px] uppercase font-semibold text-muted-foreground mb-1">{t("Pagina 1 — Proposta")}</p>
            <p className="text-sm">
              {[p.cliente_nome, p.cliente_cognome].filter(Boolean).join(" ") || "—"}
              {p.cantiere_citta && ` · ${p.cantiere_citta}`}
              {numSerramenti > 0 && ` · ${t("{n} serramenti", { n: numSerramenti })}`}
            </p>
            <p className="text-xs text-muted-foreground mt-1 italic">
              {sintesiCalcolata || t("Aggiungi serramenti o complementi per generare la sintesi")}
            </p>
          </div>
          <div className="border-l-4 border-orange-200 pl-3 py-1">
            <p className="text-[10px] uppercase font-semibold text-muted-foreground mb-1">{t("Pagina economica")}</p>
            <p className="text-sm font-bold text-orange-600">
              {formatEuroRangeOrSingle(p.totale_min, p.totale_max, 2)}
            </p>
            {p.risparmio_calcolato && p.risparmio_eur_anno && (
              <p className="text-xs text-orange-600 mt-1">{t("⚡ Risparmio: {risparmio_eur_anno}/anno", { risparmio_eur_anno: formatEuro(p.risparmio_eur_anno) })}</p>
            )}
            {Number(p.detrazione_aliquota) > 0 && (
              <p className="text-xs text-orange-600">{t("🏛 Detrazione {detrazione_aliquota}%: {detrazione_eur_totale}", { detrazione_aliquota: formatNumero(p.detrazione_aliquota), detrazione_eur_totale: formatEuro(p.detrazione_eur_totale) })}</p>
            )}
          </div>
        </div>
      </SrCard>

      {isMobile && mancano.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-500" />
          <p>
            {t("Da completare:")}{" "}
            {mancano.map((c, i) => (
              <span key={c.breve}>
                {i > 0 && ", "}
                {onVaiAlPasso && c.passo ? (
                  <button
                    type="button"
                    className="tap-compact font-medium underline underline-offset-2"
                    onClick={() => onVaiAlPasso(c.passo!)}
                  >
                    {t(c.breve ?? "")}
                  </button>
                ) : t(c.breve ?? "")}
              </span>
            ))}
          </p>
        </div>
      )}

      {/* Checklist completezza */}
      <SrCard
        title={t("Checklist completezza")}
        description={t("Tutti gli elementi richiesti per generare un PDF presentabile.")}
        icon={<Check className="h-4 w-4" />}
        variant={ready ? "highlight" : "default"}
        className="max-md:hidden"
      >
        <div className="space-y-1">
          {checks.map((c, i) => (
            <div key={i} className="flex items-start gap-2 text-xs">
              {c.ok ? (
                <Check className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className={`h-4 w-4 shrink-0 mt-0.5 ${c.facoltativo ? "text-slate-400" : "text-orange-500"}`} />
              )}
              <div className="flex-1">
                <span className={c.ok ? "text-foreground" : c.facoltativo ? "text-muted-foreground" : "text-orange-700 font-medium"}>{c.label}</span>
                {c.hint && (
                  <span className="text-muted-foreground ml-1">— {c.hint}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </SrCard>

      {/* Genera PDF nativo A4 (RACCOMANDATO) */}
      <SrCard
        title={t("Scarica il PDF")}
        description={t("A4, pronto da stampare o allegare. Scegli quale copia ti serve.")}
        icon={<Download className="h-4 w-4" />}
        className="max-md:hidden"
      >
        {!ready && (
          <SrCallout variant="warning" className="mb-3">
            {erroriCount === 1 ? t("⚠️ Completa prima l'elemento mancante nella checklist sopra.") : t("⚠️ Completa prima i {n} elementi mancanti nella checklist sopra.", { n: erroriCount })}
          </SrCallout>
        )}

        <div role="radiogroup" aria-label={t("Quale copia")} className="mb-3 grid gap-2 sm:grid-cols-2">
          {([
            { id: "prezzi", titolo: t("Con i prezzi"), testo: t("Il preventivo completo da mandare al cliente: prodotti, totale, pagamenti e pagine da firmare.") },
            { id: "senza", titolo: t("Senza prezzi"), testo: t("Prodotti, disegni, schede e lavori. Niente pagina economica né firme: per il tecnico, il posatore o una prima visione.") },
          ] as const).map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={copia === o.id}
              onClick={() => setCopia(o.id)}
              className={"rounded-md border px-3 py-2.5 text-left transition-colors " + (copia === o.id ? "border-orange-400 bg-orange-50 ring-1 ring-orange-300" : "border-slate-200 bg-white hover:bg-slate-50")}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <span className={"flex h-4 w-4 items-center justify-center rounded-full border " + (copia === o.id ? "border-orange-500" : "border-slate-300")}>
                  {copia === o.id && <span className="h-2 w-2 rounded-full bg-orange-500" />}
                </span>
                {o.titolo}
              </span>
              <span className="mt-1 block text-[11px] leading-snug text-muted-foreground">{o.testo}</span>
            </button>
          ))}
        </div>

        <div className="mb-3 flex flex-wrap gap-x-5 gap-y-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={conData}
              onChange={(e) => { setConData(e.target.checked); ricorda("sr_pdf_con_data", e.target.checked); }} />
            {t("Scrivi la data sul documento")}
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-orange-500" checked={conPassi}
              onChange={(e) => { setConPassi(e.target.checked); ricorda("sr_pdf_con_passi", e.target.checked); }} />
            {t("Metti la pagina finale «Il prossimo passo»")}
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 mb-3">
          {/* Niente scarico su telefono: resta l'anteprima, che con flex-1
              prende tutta la riga invece di lasciarla mezza vuota. */}
          {!isMobile && (
            <Button
              onClick={handleDownloadNative}
              disabled={!ready || isGeneratingPdf}
              className="flex-1 bg-orange-500 hover:bg-orange-600 gap-2"
              size="lg"
            >
              {isGeneratingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {copia === "senza" ? t("Scarica senza prezzi") : t("Scarica PDF (A4)")}
            </Button>
          )}
          <Button
            onClick={handlePreviewNative}
            disabled={!ready || isGeneratingPdf}
            variant="outline"
            size="lg"
            className="flex-1 gap-2 sm:flex-none"
          >
            <Eye className="h-4 w-4" /> {t("Anteprima PDF")}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground mb-2">
          {t("L'aspetto del documento (copertina, pagine, colori) è quello del modello: si cambia da «Modello PDF», in alto.")}
        </p>
      </SrCard>

      {/* In fondo, sotto lo scarico del PDF (07/11/2026): prima si controlla, poi si manda. */}
      {/* Ciclo di chiusura come negli altri preventivatori: invio tracciato, anteprima
          e codice di firma via email, reminder di scadenza (quoteBridge, moduleKey «sr»). */}
      {p.company_id && (
        <InviaFirmaCard statoProgetto={p.stato} commerciale={{ righe: detail.serramenti, prezzoManuale: p.prezzo_manuale, scadenze: rate,
          condizioni: p.condizioni_nel_pdf, condizioniModello: modelloDelDocumento?.condizioni_legali_attivo, finanziamentoDaRicalcolare: pianoSulTotaleVecchio }}
          nomeModello={p.modello_snapshot?.modelId || "Serramenti"}
          companyId={p.company_id}
          moduleKey="sr"
          progettoId={progettoId}
          titolo={titoloInvio}
          clientName={[p.cliente_nome, p.cliente_cognome].filter(Boolean).join(" ") || "Cliente"}
          cointestatario={nomeCointestatario(p) ? { nome: nomeCointestatario(p)!, email: p.cointestatario_email, telefono: p.cointestatario_telefono } : null}
          clientEmail={p.cliente_email}
          clientPhone={p.cliente_telefono}
          subtotal={importiDiFirma.imponibile}
          vatAmount={importiDiFirma.iva}
          total={importiDiFirma.totale}
          validityDays={p.valido_fino_giorni ?? 15}
          pdfDisponibile={ready}
          onIndietro={onIndietro}
          scaricato={scaricato}
          disabled={!ready || motiviSoloInvio.length > 0}
          disabledReason={t("Completa prima: {elenco}", { elenco: [...mancano.map((c) => c.breve), ...motiviSoloInvio].map((voce) => t(voce ?? "")).join(", ") })}
          // In firma le condizioni ci sono sempre: il preventivo firmato è il contratto.
          generaPdfBlob={(destinazione) => renderSerramentoBlob({ detail: destinazione === "firma" ? { ...detail, progetto: perLaFirma(p) } : detail, template: template ?? null, company: company ?? null, useFreshTemplate: true })}
        />
      )}

      {/* Pagina pubblica HTML + firma digitale cliente.
          NON è alternativa al PDF: è il LINK che il cliente apre dal cellulare
          per firmare digitalmente. Funzioni distinte:
          - "Scarica PDF (A4)" sopra → file PDF da inviare via email
          - Questo qui sotto       → URL pubblico per firma digitale */}
      <SrCard
        title={t("Pagina di anteprima per il cliente")}
        description={t("Una pagina che il cliente apre dal telefono per leggere il preventivo. Per la firma usa «Invia per firma» qui sopra: il cliente riceve il codice via email.")}
        icon={<Link2 className="h-4 w-4" />}
        className="max-md:hidden"
      >
        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            onClick={() => generaPdfMut.mutate()}
            disabled={!ready || generaPdfMut.isPending}
            className="flex-1 bg-orange-500 hover:bg-orange-600 gap-2"
          >
            {generaPdfMut.isPending
              ? <Loader2 className="h-4 w-4 animate-spin" />
              : <Link2 className="h-4 w-4" />}
            {paginaFirmaUrl ? t("Aggiorna pagina") : t("Genera pagina")}
          </Button>
          {paginaFirmaUrl && (
            <Button asChild variant="outline" className="gap-2">
              <a href={paginaFirmaUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" /> {t("Apri pagina")}
              </a>
            </Button>
          )}
        </div>

        {p.pdf_generated_at && (
          <p className="text-[11px] text-muted-foreground mt-2">{t("Ultimo link generato: {valore}", { valore: new Date(p.pdf_generated_at).toLocaleString(intlCampo()) })}</p>
        )}

        {p.public_url && (
          <div className="mt-3 p-3 rounded-md bg-orange-50 border border-orange-200">
            <p className="text-[11px] font-semibold text-orange-900 mb-1 flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5" />
              {t("Pagina da condividere con il cliente")}
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <code className="text-xs bg-white px-2 py-1 rounded border border-orange-200 flex-1 min-w-0 truncate font-mono">
                {p.public_url}
              </code>
              <Button
                size="sm" variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(p.public_url!);
                  toast.success(t("Link copiato"));
                }}
                className="gap-1 h-8"
              >
                <Copy className="h-3.5 w-3.5" /> {t("Copia")}
              </Button>
              <Button asChild size="sm" variant="outline" className="gap-1 h-8">
                <a href={p.public_url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" /> {t("Apri")}
                </a>
              </Button>
            </div>
            <p className="text-[10px] text-orange-600 mt-1.5">
              {t("Il cliente apre il preventivo senza login; per firmare usa il link con il codice mandato da «Invia per firma».")}
            </p>
          </div>
        )}

        <SrCallout variant="info" className="mt-3">
          {t("💡 Per far")} <strong>{t("firmare")}</strong> {t("il cliente usa «Invia per firma». Questa pagina serve solo a leggere il preventivo.")}
        </SrCallout>
      </SrCard>

      {/* Il preventivo firmato è il contratto: da qui nasce la commessa con serramenti, accessori, servizi e rate. */}
      <ConvertiInCommessaCard
        modulo="sr"
        progettoId={progettoId}
        ordineId={p.ordine_id ?? null}
        bloccoMotivo={!ready ? t("Completa prima la checklist sopra per creare la commessa.") : null}
        codice={p.code}
        clientName={[p.cliente_nome, p.cliente_cognome].filter(Boolean).join(" ") || null}
      />

    </div>
  );
}
