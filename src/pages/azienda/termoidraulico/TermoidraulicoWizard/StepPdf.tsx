import { leggiModelloPreventivo } from "@/lib/moduli/modelloPreventivo";
import { readPdfPreviewBlob, revokePdfPreviewUrl } from "@/lib/pdfPreviewSource";
import { perLaFirma } from "@/lib/preventivi/condizioniDelPreventivo";
/**
 * StepPdf — step "PDF" del wizard Termoidraulico (Task 22).
 *
 * Sostituisce il placeholder. Mostra:
 *  - anteprima sintetica dei dati che entrano nel PDF (cliente, totale, capitoli)
 *  - checklist di completezza (presenza dati per un PDF presentabile)
 *  - bottoni "Anteprima PDF" / "Scarica PDF" → chiamano `useTermoidraulicoPDF`
 *
 * ⚠️ ANTI-FAIL-SILENZIOSO (bug noto verticali): i bottoni si disabilitano SOLO
 * se il computo è vuoto, e in quel caso mostriamo un avviso CHIARO ("Aggiungi
 * almeno una voce…"). Qualunque errore di generazione passa per il try/catch +
 * toast dell'hook: niente "non succede nulla". `isGenerating` blocca i doppi click.
 *
 * Niente setState-in-effect né `Date.now()`/`Math.random()` in render: i totali
 * derivano da `useMemo`, la company da react-query.
 */
import { useMemo, useState } from "react";
import { OPZIONI_PDF_DI_SERIE, opzioniEffettive, useAziendaDelPdf, type OpzioniPdfComputo } from "@/lib/preventivatore/datiPdfEdile";
import { nomeCointestatario } from "@/lib/preventivatore/cointestatario";
import {
  FileText, Download, Eye, Loader2, Check, AlertCircle, AlertTriangle,
  ClipboardList, Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { calcTotaliComputo } from "@/lib/termoidraulico/calcoli";
import {
  useIdrTemplatePdf,
  useEffectiveCompanyId,
} from "@/hooks/useTermoidraulicoProgetto";
import {
  useTermoidraulicoPDF,
  renderIdrPreviewBlobUrl } from "@/hooks/useTermoidraulicoPDF";
import type { IdrProgetto, IdrComputoVoce, IdrProgettoMedia } from "@/types/termoidraulico";
import { InviaFirmaCard } from "@/components/moduli/InviaFirmaCard";
import { ConvertiInCommessaCard } from "@/components/moduli/ConvertiInCommessaCard";
import { CondizioniDelPreventivoCard } from "@/components/moduli/CondizioniDelPreventivoCard";
import { MODELLO_CONTO_TERMICO } from "@/lib/contoTermico/pdfDelPreventivo";
import { leggiDatiContoTermico } from "@/lib/contoTermico/dati";
import { MODELLO_FULL_ELECTRIC } from "@/lib/fullElectric/pdfDelPreventivo";
import { leggiDatiFullElectric } from "@/lib/fullElectric/dati";

import { useIsMobile } from "@/hooks/use-mobile";
import { IVA_PREDEFINITA_PCT } from "@/lib/preventivi/ivaPredefinita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
interface Props {
  progetto: IdrProgetto;
  computo: IdrComputoVoce[];
  media: IdrProgettoMedia[];
  /** Telefono: la barra in basso del passo (indietro · PDF · invia) la disegna la card di invio. */
  onIndietro?: () => void;
  /** Telefono: le voci di «Da completare» portano al passo in cui si completano. */
  onVaiAlPasso?: (passo: PassoDaCompletare) => void;
  /** Scrive sul preventivo la scelta sulle condizioni contrattuali. */
  onCondizioni?: (patch: Partial<import("@/lib/preventivi/condizioniDelPreventivo").CondizioniDelPreventivo>) => void;
  /** «Come mostrare il computo nel PDF»: le tiene il wizard, perché le usa anche il PDF vero a destra. */
  opzioniPdf?: OpzioniPdfComputo;
  onOpzioniPdf?: (o: OpzioniPdfComputo) => void;
}

type PassoDaCompletare = "cliente" | "immobile" | "computo";

interface ChecklistItem {
  ok: boolean;
  label: string;
  hint?: string;
  /** Mancare non è un problema da correggere (es. foto): icona informativa, non di avviso. */
  opzionale?: boolean;
}

export default function StepPdf({ progetto, computo, media, onIndietro, onVaiAlPasso, onCondizioni, opzioniPdf, onOpzioniPdf }: Props) {
  const t = useT();
  const isMobile = useIsMobile();
  const companyId = useEffectiveCompanyId();
  const { data: templateAzienda } = useIdrTemplatePdf();
  const template = useMemo(() => leggiModelloPreventivo<NonNullable<typeof templateAzienda>>("termoidraulico", progetto.modello_snapshot, progetto.company_id)?.template ?? templateAzienda, [progetto.modello_snapshot, progetto.company_id, templateAzienda]);
  const titoloModello = (template as typeof template & { pdf_cover_hero?: string | null })?.pdf_cover_hero?.trim() || template?.cover_title?.trim();
  const { downloadPDF, previewPDF, isGenerating } = useTermoidraulicoPDF();
  const [scaricato, setScaricato] = useState(0);

  // Come mostrare il computo nel PDF — scelta PER QUESTO PREVENTIVO (non template).
  // Senza il wizard (le prove) le tiene il passo stesso.
  const [opzioniLocali, setOpzioniLocali] = useState<OpzioniPdfComputo>(OPZIONI_PDF_DI_SERIE);
  const opzioni = opzioniPdf ?? opzioniLocali;
  const cambiaOpzioni = (patch: Partial<OpzioniPdfComputo>) => (onOpzioniPdf ?? setOpzioniLocali)({ ...opzioni, ...patch });
  const computoLivello = opzioni.livello;
  const setComputoLivello = (livello: OpzioniPdfComputo["livello"]) => cambiaOpzioni({ livello });
  const mostraPrezzi = opzioni.mostraPrezzi;
  const setMostraPrezzi = (v: boolean) => cambiaOpzioni({ mostraPrezzi: v });
  const mostraQta = opzioni.mostraQta;
  const setMostraQta = (v: boolean) => cambiaOpzioni({ mostraQta: v });
  const mostraSubtotali = opzioni.mostraSubtotali;
  const setMostraSubtotali = (v: boolean) => cambiaOpzioni({ mostraSubtotali: v });
  const soloDettaglio = computoLivello === "dettagliato"; // i toggle colonne hanno senso solo qui

  // Company per intestazione/contatti del PDF (best-effort; l'hook ha comunque
  // un fallback che la rilegge se non la passiamo).
  // Una lettura per azienda, condivisa col PDF vero a destra del wizard.
  const { data: company } = useAziendaDelPdf(companyId);

  const totali = useMemo(
    () =>
      calcTotaliComputo(
        computo.map((v) => ({
          capitolo_nome: v.capitolo_nome,
          quantita: v.quantita,
          prezzo_unitario: v.prezzo_unitario,
          sconto_pct: v.sconto_pct,
          costo_materiali: v.costo_materiali,
          costo_manodopera: v.costo_manodopera,
          opzionale: v.opzionale,
        })),
        {
          sconto_pct: Number(progetto.sconto_pct) || 0,
          iva_pct: Number(progetto.iva_pct ?? IVA_PREDEFINITA_PCT),
          // Il prezzo scritto a mano in Economia: senza, anteprima e firma
          // partivano dalle righe a 0 € e l'invio si bloccava su «totale 0».
          prezzo_manuale: progetto.prezzo_manuale ?? null,
        },
      ),
    [computo, progetto.sconto_pct, progetto.iva_pct, progetto.prezzo_manuale],
  );

  const numCapitoli = totali.perCapitolo.length;
  const computoVuoto = computo.length === 0;
  const logoUrl = company?.logo_url ?? template?.logo_url ?? null;
  const clienteLabel =
    [progetto.cliente_nome, progetto.cliente_cognome].filter(Boolean).join(" ") || t("Cliente da definire");
  const ivaPct = Number(progetto.iva_pct ?? IVA_PREDEFINITA_PCT);
  // Il Conto Termico ha il suo documento: oltre alle pagine di ogni preventivo
  // servono il contributo e le spese annue, senza i quali i conti restano vuoti.
  const contoTermico = progetto.modello_snapshot?.modelId === MODELLO_CONTO_TERMICO;
  const datiCt = contoTermico ? leggiDatiContoTermico(progetto.conto_termico) : null;
  // La Casa Full Electric racconta bollette ed energia: senza, restano pagine a zero.
  const fullElectric = progetto.modello_snapshot?.modelId === MODELLO_FULL_ELECTRIC;
  const datiFe = fullElectric ? leggiDatiFullElectric(progetto.full_electric) : null;

  const haPresentazioneImpresa = Boolean((template?.chi_siamo ?? "").trim()) || (template?.usp ?? []).some((u) => (u.titolo ?? "").trim());

  // ─── Checklist (non bloccante, eccetto computo vuoto) ──────────────────────
  const checks: ChecklistItem[] = [
    {
      ok: !!(progetto.cliente_nome || progetto.cliente_cognome),
      label: t("Anagrafica cliente"),
      hint: !(progetto.cliente_nome || progetto.cliente_cognome) ? t("Aggiungi nome/cognome nello step Cliente") : undefined,
    },
    {
      ok: !!(progetto.cantiere_indirizzo || progetto.cantiere_citta),
      label: t("Indirizzo dei lavori"),
      hint: !(progetto.cantiere_indirizzo || progetto.cantiere_citta) ? t("Facoltativo: se resta vuoto, nel PDF non esce.") : undefined,
      opzionale: true,
    },
    {
      ok: !computoVuoto,
      label: t("{n} voci nel computo ({numCapitoli} capitoli)", { n: computo.length, numCapitoli }),
      hint: computoVuoto ? t("Obbligatorio — aggiungi voci nello step Computo") : undefined,
    },
    {
      ok: totali.totale > 0,
      label: t("Totale preventivo calcolato"),
      hint: totali.totale <= 0 ? t("Verifica quantità e prezzi nel computo") : undefined,
    },
    ...(datiCt ? [
      {
        ok: datiCt.contributo > 0,
        label: t("Contributo del Conto Termico"),
        hint: datiCt.contributo > 0 ? undefined : t("Scrivilo in Prezzi e sconti: è la stima del simulatore del GSE"),
      },
      {
        ok: datiCt.spesa_annua_attuale > datiCt.spesa_annua_nuova,
        label: t("Spese annue di oggi e di domani"),
        hint: datiCt.spesa_annua_attuale > datiCt.spesa_annua_nuova ? undefined : t("Senza, il PDF non mostra il risparmio negli anni"),
      },
    ] : []),
    ...(datiFe ? [
      {
        ok: datiFe.spesa_gas + datiFe.spesa_luce > 0,
        label: t("Bollette di oggi (gas e luce)"),
        hint: datiFe.spesa_gas + datiFe.spesa_luce > 0 ? undefined : t("Scrivile in Prezzi e sconti: senza, il PDF non mostra il risparmio"),
      },
      {
        ok: datiFe.produzione_kwh > 0 && datiFe.consumo_kwh > 0,
        label: t("Produzione e consumi di domani"),
        hint: datiFe.produzione_kwh > 0 && datiFe.consumo_kwh > 0 ? undefined : t("Dalla simulazione del fotovoltaico: servono all'energia mese per mese"),
      },
    ] : []),
    {
      ok: haPresentazioneImpresa,
      label: t("Presentazione impresa (chi siamo / USP)"),
      hint: haPresentazioneImpresa ? undefined : t("Facoltativo"),
      opzionale: true,
    },
    {
      ok: media.length > 0,
      label: t("Foto o render del progetto"),
      hint: media.length === 0 ? t("Opzionale: aggiungi foto nello step Foto") : undefined,
      opzionale: true,
    },
  ];
  const erroriCount = checks.filter((c) => !c.ok && !c.opzionale).length;
  // Telefono: al posto della checklist, una riga con quello che manca davvero.
  const mancano: { etichetta: string; passo: PassoDaCompletare }[] = [];
  if (!(progetto.cliente_nome || progetto.cliente_cognome)) mancano.push({ etichetta: "cliente", passo: "cliente" });
  if (computoVuoto) mancano.push({ etichetta: "voci del computo", passo: "computo" });
  else if (totali.totale <= 0) mancano.push({ etichetta: "prezzi del computo", passo: "computo" });

  const payload = {
    progetto, computo, media, template: template ?? null, company: company ?? null,
    pdfOptions: opzioniEffettive(opzioni),
  };
  const handleDownload = () => { void downloadPDF(payload).then((r) => { if (r.ok) setScaricato((n) => n + 1); }); };
  const handlePreview = () => { void previewPDF(payload); };

  return (
    <div className="space-y-3">
      {onCondizioni && (
        <CondizioniDelPreventivoCard
          progetto={progetto}
          onChange={onCondizioni}
          testoDelModello={(template as unknown as { condizioni_legali_testo?: string | null } | undefined)?.condizioni_legali_testo}
          modelloAssociatoId={(template as unknown as { condizioni_modello_id?: string | null } | undefined)?.condizioni_modello_id}
          spenteNelModello={(template as unknown as { condizioni_legali_attivo?: boolean | null } | undefined)?.condizioni_legali_attivo === false}
        />
      )}

      {/* Il preventivo firmato è il contratto: da qui nasce la commessa, col computo già dentro. */}
      {progetto.id && (
        <div className="max-md:order-last">
          <ConvertiInCommessaCard
            modulo="idr"
            progettoId={progetto.id}
            ordineId={(progetto as { ordine_id?: string | null }).ordine_id ?? null}
            bloccoMotivo={computoVuoto ? t("Aggiungi voci al computo prima di creare la commessa.") : null}
            capitoli={numCapitoli}
            codice={progetto.code}
            clientName={[progetto.cliente_nome, progetto.cliente_cognome].filter(Boolean).join(" ") || null}
          />
        </div>
      )}

      {/* Anteprima del preventivo — mini-documento brandizzato (sul telefono senza la cornice). Da 1280 px in su
          non serve: a destra c'è il PDF vero (07/11/2026). */}
      <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none xl:hidden">
        <CardContent className="space-y-3 p-4 max-md:p-0">
          <div className="flex items-center gap-2 max-md:hidden">
            <FileText className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm font-semibold text-slate-900">{t("Anteprima del preventivo")}</h2>
          </div>

          <div className="overflow-hidden rounded-xl border bg-white">
            {/* Intestazione brandizzata: logo + azienda · totale */}
            <div className="flex items-center justify-between gap-3 border-b bg-slate-50/70 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {logoUrl ? (
                  <img src={logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-md object-contain" />
                ) : (
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-orange-100 text-orange-700">
                    <FileText className="h-4 w-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {company?.ragione_sociale ?? t("La tua azienda")}
                  </p>
                  <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground">
                    {progetto.code ?? t("Preventivo")}
                  </p>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Totale IVA inclusa")}</p>
                <p className="text-base font-bold text-orange-700">{formatCurrency(totali.totale)}</p>
              </div>
            </div>

            {/* Titolo cover + destinatario */}
            <div className="px-4 py-3">
              <p className="text-sm font-semibold text-slate-900">
                {titoloModello || t("Preventivo di termoidraulico")}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("Preparato per")} <span className="font-medium text-slate-700">{clienteLabel}</span>
                {progetto.cantiere_citta && ` · ${progetto.cantiere_citta}`}
              </p>

              {/* Breakdown capitoli + totali */}
              {!computoVuoto ? (
                <div className="mt-3">
                  <div className="space-y-1.5">
                    {totali.perCapitolo.map((c, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 text-xs">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" />
                          <span className="truncate text-slate-700">{c.nome}</span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            · {t(c.voci === 1 ? "{n} voce" : "{n} voci", { n: c.voci })}
                          </span>
                        </span>
                        {/* Col prezzo scritto a mano le righe possono essere a 0 €:
                            l'importo per capitolo non si mostra, come nel PDF. */}
                        {!totali.prezzoManuale && (
                          <span className="shrink-0 font-medium tabular-nums text-slate-900">
                            {formatCurrency(c.imponibile)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="mt-2.5 space-y-1 border-t pt-2.5">
                    <RigaTot label={t("Imponibile")} value={formatCurrency(totali.imponibile)} />
                    <RigaTot label={t("IVA {ivaPct}%", { ivaPct })} value={formatCurrency(totali.iva)} />
                    <RigaTot label={t("Totale")} value={formatCurrency(totali.totale)} strong />
                  </div>
                </div>
              ) : (
                <p className="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground max-md:hidden">
                  {t("Nessuna voce nel computo: il preventivo è ancora vuoto. Aggiungi le lavorazioni nello step Computo.")}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {isMobile && mancano.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-500" />
          <p>
            {t("Da completare:")}{" "}
            {mancano.map((m, i) => (
              <span key={m.etichetta}>
                {i > 0 && ", "}
                {onVaiAlPasso ? (
                  <button
                    type="button"
                    className="tap-compact font-medium underline underline-offset-2"
                    onClick={() => onVaiAlPasso(m.passo)}
                  >
                    {t(m.etichetta)}
                  </button>
                ) : t(m.etichetta)}
              </span>
            ))}
          </p>
        </div>
      )}

      {/* Come mostrare il computo nel PDF — scelta PER QUESTO PREVENTIVO (non template).
          Vale anche per la pagina «voce per voce» del Conto Termico. */}
      {/* Telefono no: l'impaginazione del computo si sceglie dal computer
          (come nel preventivo classico); il PDF usa l'ultima scelta fatta. */}
      {!computoVuoto && (
        <Card className="max-md:hidden">
          <CardContent className="space-y-3 p-4 max-md:p-3">
            <div className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-orange-600" />
              <h2 className="text-sm font-semibold text-slate-900">{t("Come mostrare il computo nel PDF")}</h2>
            </div>
            <p className="-mt-1 text-[11px] text-muted-foreground max-md:hidden">
              {t("Vale solo per questo preventivo — non modifica il template.")}
            </p>
            {/* Livello di dettaglio */}
            <div className="grid grid-cols-3 gap-2">
              {([
                { v: "dettagliato", label: t("Dettagliato"), hint: t("Ogni voce") },
                { v: "sintetico", label: t("Sintetico"), hint: t("Solo capitoli") },
                { v: "corpo", label: t("A corpo"), hint: t("Solo totale") },
              ] as const).map((opt) => {
                const active = computoLivello === opt.v;
                return (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() => setComputoLivello(opt.v)}
                    aria-pressed={active}
                    className={cn(
                      "rounded-lg border px-2 py-2 text-center transition-all",
                      active
                        ? "border-orange-400 bg-orange-50 ring-1 ring-orange-300"
                        : "border-input hover:border-orange-300 hover:bg-orange-50/50",
                    )}
                  >
                    <span className="block text-xs font-semibold">{opt.label}</span>
                    <span className="block text-[10px] text-muted-foreground max-md:hidden">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
            {/* Toggle colonne — solo in modalità "dettagliato" */}
            {soloDettaglio && (
              <div className="space-y-2 border-t pt-3">
                <label className="flex items-center justify-between gap-3">
                  <span className="text-xs">{t("Mostra prezzi unitari")}</span>
                  <Switch checked={mostraPrezzi} onCheckedChange={setMostraPrezzi} />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-xs">{t("Mostra quantità e U.M.")}</span>
                  <Switch checked={mostraQta} onCheckedChange={setMostraQta} />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-xs">{t("Mostra subtotali per capitolo")}</span>
                  <Switch checked={mostraSubtotali} onCheckedChange={setMostraSubtotali} />
                </label>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Checklist */}
      <Card className={cn(computoVuoto ? "border-orange-200" : "", "max-md:hidden")}>
        <CardContent className="space-y-2 p-4">
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm font-semibold text-slate-900">{t("Checklist completezza")}</h2>
          </div>
          <div className="space-y-1">
            {checks.map((c, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                {c.ok ? (
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : c.opzionale ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
                )}
                <div className="flex-1">
                  <span className={c.ok ? "text-foreground" : c.opzionale ? "text-muted-foreground" : "font-medium text-orange-700"}>{c.label}</span>
                  {c.hint && <span className="ml-1 text-muted-foreground">— {c.hint}</span>}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Generazione PDF — sul telefono PDF e invio stanno nella barra in basso */}
      <Card className="max-md:hidden">
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm font-semibold text-slate-900">{t("Scarica il preventivo")}</h2>
          </div>
          <p className="text-[11px] text-muted-foreground max-sm:hidden">
            {contoTermico
              ? t("PDF A4 pronto da allegare via email o stampare: copertina, chi siamo e garanzie, cosa vuol dire il Conto Termico, cosa installiamo voce per voce, foto, contributo, risparmio e beneficio negli anni, recensioni, passaggi, condizioni e firma.")
              : fullElectric
                ? t("PDF A4 pronto da allegare via email o stampare: copertina, chi siamo, il sistema pezzo per pezzo, cosa installiamo voce per voce, foto, energia mese per mese, bollette prima e dopo, incentivi, beneficio negli anni, ambiente, recensioni, passaggi, condizioni e firma.")
                : t("PDF A4 brandizzato pronto da allegare via email o stampare: copertina, presentazione impresa, computo per capitoli, foto, cronoprogramma e condizioni.")}
          </p>

          {computoVuoto ? (
            // AVVISO CHIARO — mai disabilitazione silenziosa.
            <div className="flex items-start gap-2.5 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" />
              <div className="flex-1 text-[11px] text-orange-800">
                <p className="font-medium">{t("Il computo è vuoto: non c'è ancora nulla da mettere nel preventivo.")}</p>
                <p className="text-orange-700/80">{t("Torna allo step Computo e aggiungi almeno una voce per generare il PDF.")}</p>
              </div>
            </div>
          ) : (
            erroriCount > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                <p className="flex-1 text-[11px] text-blue-900">
                  {t(erroriCount === 1
                    ? "Il PDF è generabile. Resta 1 elemento consigliato non compilato (vedi checklist): puoi generarlo comunque, ma compilarli lo rende più convincente."
                    : "Il PDF è generabile. Restano {n} elementi consigliati non compilati (vedi checklist): puoi generarlo comunque, ma compilarli lo rende più convincente.", { n: erroriCount })}
                </p>
              </div>
            )
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            {/* Niente scarico su telefono. Il passo non diventa un vicolo
                cieco: restano «Anteprima PDF» e l'invio per la firma, che
                sono il modo in cui il preventivo arriva al cliente. */}
            {!isMobile && (
              <Button
                onClick={handleDownload}
                disabled={computoVuoto || isGenerating}
                size="lg"
                className="flex-1 gap-2 bg-orange-500 hover:bg-orange-600"
              >
                {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {t("Scarica PDF")}
              </Button>
            )}
            <Button
              onClick={handlePreview}
              disabled={computoVuoto || isGenerating}
              size="lg"
              variant="outline"
              className="gap-2"
            >
              {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
              {t("Anteprima PDF")}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <ClipboardList className="h-3 w-3" /> {t("Generato nel browser, senza attese server")}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Invio e firma online in fondo, sotto «Scarica il preventivo» (07/11/2026, Florin): prima si
          controlla e si scarica, poi si manda. Ciclo di chiusura: invio tracciato + firma + promemoria
          (bridge sulla tabella quotes — vedi src/lib/moduli/quoteBridge.ts). */}
      {progetto.id && progetto.company_id && (
        <InviaFirmaCard statoProgetto={progetto.stato}
          commerciale={{ righe: computo, prezzoManuale: progetto.prezzo_manuale, piano: progetto.piano_pagamento,
            condizioni: progetto.condizioni_nel_pdf, condizioniModello: (template as {condizioni_legali_attivo?: boolean} | null)?.condizioni_legali_attivo }}
          nomeModello={titoloModello}
          companyId={progetto.company_id}
          moduleKey="idr"
          progettoId={progetto.id}
          titolo={`Preventivo ${progetto.code ?? ""}`.trim()}
          clientName={[progetto.cliente_nome, progetto.cliente_cognome].filter(Boolean).join(" ") || "Cliente"}
          cointestatario={nomeCointestatario(progetto) ? { nome: nomeCointestatario(progetto)!, email: progetto.cointestatario_email, telefono: progetto.cointestatario_telefono } : null}
          clientEmail={progetto.cliente_email}
          clientPhone={progetto.cliente_telefono}
          subtotal={totali.imponibile}
          vatAmount={totali.iva}
          total={totali.totale}
          validityDays={template?.default_validita_giorni ?? undefined}
          pdfDisponibile={!computoVuoto}
          onIndietro={onIndietro}
          scaricato={scaricato}
          disabled={computoVuoto}
          disabledReason={t("Aggiungi voci al computo prima di inviare il preventivo.")}
          generaPdfBlob={async (destinazione) => {
            const url = await renderIdrPreviewBlobUrl({ ...payload, progetto: destinazione === "firma" ? perLaFirma(progetto) : progetto });
            try {
              return await readPdfPreviewBlob(url);
            } finally {
              revokePdfPreviewUrl(url);
            }
          }}
        />
      )}
    </div>
  );
}

// ─── Riga totale (imponibile / IVA / totale) ────────────────────────────────────
function RigaTot({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={cn("text-xs", strong ? "font-semibold text-slate-900" : "text-muted-foreground")}>{label}</span>
      <span className={cn("tabular-nums", strong ? "text-sm font-bold text-orange-700" : "text-xs font-medium text-slate-900")}>
        {value}
      </span>
    </div>
  );
}
