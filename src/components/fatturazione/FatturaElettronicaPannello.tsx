/**
 * «Stato fattura elettronica» nella schermata del documento (01/10/2026).
 *
 * Un riquadro solo, al centro, sopra l'anteprima: dice a che punto è la fattura
 * verso lo SDI e dà i quattro gesti che servono — Cosa fare, Visualizza la fattura
 * elettronica, Verifica formale, Esporta XML — più Emetti / Invia / Aggiorna
 * quando servono. Prima c'erano un banner, due pulsanti sparsi nella testata e
 * nessun modo di vedere l'XML come fattura o di controllarla prima di spedirla.
 *
 * Per una bozza il riquadro dà anche «Emetti»: il numero definitivo si assegna
 * qui, dove i passi lo descrivono, così si passa a «Da inviare allo SDI» senza
 * dover prima aprire la modifica (12/10/2026).
 */
import { useState } from "react";
import { AlertTriangle, CheckCircle2, CircleSlash, ClipboardCheck, Clock, FileDown, FileSearch, HelpCircle, Info, Loader2, Printer, RefreshCw, Send, XCircle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { faseSdi, motivoSdi, puoInviare, type FaseSdi } from "@/lib/fatturazione/sdiCassetto";
import { leggiXmlFattura } from "@/lib/fatturazione/scaricaXml";
import { fatturaXmlTabellareHtml, generaPdfFatturaXml } from "@/lib/fatturazione/fatturaXmlTabellare";
import { verificaFormale, type RisultatoVerifica } from "@/lib/fatturazione/verificaFormale";
import { stampaPreventivoNativo } from "@/lib/fotovoltaico/htmlToPdf";
import type { AnagraficaAzienda, DocumentoFiscale } from "@/types/fatturazione";
import { avvisoEmissione, emissioneConDataOdierna } from "@/lib/fatturazione/emissioneBozza";
import { ScegliDataEmissione, giorniPerInviare, oggiIso, testoGiorniSdi } from "@/components/fatturazione/ScegliDataEmissione";
import { annoDelDocumento } from "@/lib/fatturazione/primaEmissione";
import { AvvisoNumerazione } from "@/components/fatturazione/AvvisoNumerazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  doc: DocumentoFiscale;
  azienda: AnagraficaAzienda | null | undefined;
  tipoLabel: string;
  onInvia?: () => void;
  isInvio?: boolean;
  onAggiorna?: () => void;
  isAggiorna?: boolean;
  onEsportaXml: () => void;
  /** «Emetti» per una bozza: assegna il numero definitivo e la porta a «Da inviare allo SDI». */
  /** Emette; con una data, il documento prende quella (fine mese). */
  onEmetti?: (data?: string) => void;
  isEmitting?: boolean;
  authorization?: { send: boolean; recover: boolean; emit: boolean; export: boolean };
}

const TONI = {
  attesa: { riquadro: "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30", testo: "text-amber-900 dark:text-amber-200" },
  lavoro: { riquadro: "border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/30", testo: "text-sky-900 dark:text-sky-200" },
  ok: { riquadro: "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30", testo: "text-emerald-900 dark:text-emerald-200" },
  errore: { riquadro: "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30", testo: "text-red-900 dark:text-red-200" },
  neutro: { riquadro: "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40", testo: "text-slate-900 dark:text-slate-200" },
} as const;

const PASSI: Record<FaseSdi | "bozza", string[]> = {
  bozza: [
    "Controlla i dati con «Verifica formale»: ti dice cosa manca prima che lo scopra lo SDI.",
    "Emetti il documento: da quel momento ha il suo numero definitivo.",
    "Premi «Invia allo SDI». Dopo l'invio la fattura non si modifica più.",
  ],
  da_inviare: [
    "Controlla l'anteprima e lancia «Verifica formale».",
    "Premi «Invia allo SDI»: la firma e la trasmette openapi.it.",
    "Dopo l'invio non si modifica più. Se lo SDI la scarta potrai correggerla e rimandarla con lo stesso numero.",
  ],
  stornata_non_inviata: [
    "La fattura è stornata per intero e nessuno dei due documenti è stato inviato allo SDI.",
    "Per sapere se vanno inviati, chiedi al tuo commercialista.",
  ],
  invio_in_corso: ["Non c'è niente da fare: la fattura sta partendo. Non chiudere e non rimandarla."],
  in_elaborazione: [
    "Aspetta: lo SDI controlla la fattura e di solito risponde in pochi minuti (a volte qualche ora).",
    "La pagina si aggiorna da sola; con «Aggiorna stato» chiedi subito l'esito.",
    "Non rimandarla: rischieresti un doppio invio.",
  ],
  inviata: [
    "Fatto: la fattura è stata consegnata al cliente. Non devi fare altro.",
    "Verso la Pubblica Amministrazione, dopo la consegna l'ente ha 15 giorni per accettarla o rifiutarla.",
    "Il file XML trasmesso resta qui: lo scarichi con «Esporta XML». Ricorda la conservazione a norma.",
  ],
  accettata: ["Fatto: la fattura è accettata. Registra l'incasso quando arriva il pagamento."],
  scartata: [
    "Leggi il motivo dello scarto qui sopra.",
    "Premi «Correggi»: i dati tornano modificabili, tranne numero e data.",
    "Correggi e premi «Rimanda allo SDI»: la fattura riparte con lo stesso numero.",
  ],
  rifiutata_ente: [
    "L'ente ha rifiutato la fattura: non si corregge.",
    "Emetti una nota di credito per annullarla e poi una nuova fattura corretta.",
  ],
  manuale: [
    "Scarica l'XML con «Esporta XML».",
    "Caricalo su Fatture e Corrispettivi dell'Agenzia delle Entrate. Se è verso la PA va firmato prima.",
    "Finché non lo carichi, la fattura non è stata trasmessa.",
  ],
};

/** Nota di credito partita e fattura stornata rimasta qui: il server non invia una «stornata», e non si promette il contrario. */
const PASSI_MANCA_FATTURA = [
  "La nota di credito è già allo SDI, la fattura no.",
  "Una fattura stornata non si può inviare da qui: chiedi al tuo commercialista come trasmetterla.",
];

export function FatturaElettronicaPannello({ doc, azienda, tipoLabel, onInvia, isInvio, onAggiorna, isAggiorna, onEsportaXml, onEmetti, isEmitting, authorization }: Props) {
  const t = useT();
  const [cosaFare, setCosaFare] = useState(false);
  const [vista, setVista] = useState<{ html: string; titolo: string } | null>(null);
  const [verifica, setVerifica] = useState<RisultatoVerifica | null>(null);
  const [lavoro, setLavoro] = useState<"vista" | "verifica" | "pdf" | null>(null);
  // La data con cui emettere: oggi, salvo che la si cambi nel dialogo.
  const [dataEmissione, setDataEmissione] = useState(oggiIso);

  const f = faseSdi(doc as never);
  const bozza = doc.stato === "bozza";
  if (!f && !bozza) return null;

  const fase: FaseSdi | "bozza" = f?.fase ?? "bozza";
  const tono = TONI[f ? f.tono : "neutro"];
  const Icona = !f ? Info : f.tono === "ok" ? CheckCircle2 : f.tono === "errore" ? XCircle : f.fase === "invio_in_corso" ? Loader2 : f.tono === "lavoro" ? Clock : f.tono === "neutro" ? CircleSlash : Send;
  const titolo = t(!f ? "Bozza" : ({
    da_inviare: "Da inviare allo SDI", stornata_non_inviata: f.etichetta, invio_in_corso: "Invio in corso…", in_elaborazione: "In elaborazione allo SDI",
    inviata: "Inviata", accettata: "Accettata", scartata: "Scartata dallo SDI", rifiutata_ente: "Rifiutata dall'ente", manuale: "XML da caricare a mano",
  } as Record<FaseSdi, string>)[f.fase]);
  const sottotitolo = !f ? t("Non è ancora stata emessa né inviata: è modificabile.") : t(f.spiegazione);
  const motivo = f?.fase === "scartata" ? motivoSdi(doc.sdi_errori) : null;
  const erroreInvio = f?.fase === "da_inviare" || f?.fase === "stornata_non_inviata" ? motivoSdi(doc.sdi_errori) : null;
  // Emessa ma non ancora partita: quanti giorni restano dei 12 dalla data del
  // documento. Una fattura datata 30/11 e mandata il 5/12 è in tempo; dopo si
  // manda lo stesso, e il riquadro lo dice senza aggiungere altro.
  const attesaSdi = f?.fase === "da_inviare" && doc.data_emissione
    ? giorniPerInviare(String(doc.data_emissione).slice(0, 10))
    : null;
  const inviabile = !!f && puoInviare(doc as never) && !!onInvia && authorization?.send !== false;
  // Bozza: prima dell'invio c'è l'emissione, che assegna il numero definitivo.
  const emettibile = !f && bozza && !!onEmetti && authorization?.emit !== false;
  const scartata = f?.fase === "scartata";

  const apriVista = async () => {
    if (authorization?.export === false) return;
    setLavoro("vista");
    try {
      const { xml } = await leggiXmlFattura(doc, azienda);
      const v = fatturaXmlTabellareHtml(xml, { direzione: 'emessa', dentroIframe: true });
      if (!v) throw new Error(t("L'XML non è leggibile come fattura: lancia «Verifica formale»."));
      setVista(v);
    } catch (e) {
      toast.error(t("Impossibile mostrare la fattura elettronica"), { description: e instanceof Error ? e.message : undefined });
    } finally {
      setLavoro(null);
    }
  };

  const scaricaPdfXml = async () => {
    if (authorization?.export === false) return;
    setLavoro("pdf");
    try {
      const { xml, partito } = await leggiXmlFattura(doc, azienda);
      const bytes = await generaPdfFatturaXml(xml, { direzione: 'emessa' });
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url; a.download = `Fattura_elettronica_${String(doc.numero || "anteprima").replace(/[^a-zA-Z0-9_-]/g,"_")}.pdf`;
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30_000);
      toast.success(partito ? t("PDF dall’XML originale preparato") : t("PDF di anteprima preparato"), { description: partito ? t("Il PDF rappresenta il file XML archiviato.") : t("La fattura non risulta ancora trasmessa allo SDI.") });
    } catch(e) { toast.error(t("PDF da XML non disponibile"), { description: e instanceof Error ? e.message : undefined }); }
    finally { setLavoro(null); }
  };

  const apriVerifica = async () => {
    setLavoro("verifica");
    try {
      let xml: string | null = null;
      try { xml = (await leggiXmlFattura(doc, azienda)).xml; } catch { /* si controlla il resto */ }
      setVerifica(verificaFormale(doc, azienda, xml));
    } finally {
      setLavoro(null);
    }
  };

  const btn = "h-9 gap-1.5 bg-background text-xs font-medium shadow-sm max-sm:h-8";

  return (
    <>
      <section
        className={cn("mx-auto w-full max-w-4xl rounded-xl border px-4 py-4 text-center shadow-sm max-sm:px-3 max-sm:py-3", tono.riquadro, tono.testo)}
        role="status" aria-live="polite" aria-label={t("Stato fattura elettronica")}
      >
        <div className="flex items-center justify-center gap-2">
          <Icona className={cn("h-5 w-5", f?.fase === "invio_in_corso" && "animate-spin")} aria-hidden="true" />
          <p className="text-base font-semibold max-sm:text-sm">
            <span className="font-normal opacity-80">{t("Stato fattura elettronica:")} </span>{titolo}
          </p>
        </div>
        <p className="mx-auto mt-1 max-w-2xl text-sm opacity-90 max-md:hidden">{sottotitolo}</p>
        {motivo && <p className="mt-1 text-sm font-medium">{t("Motivo: {motivo}", { motivo })}</p>}
        {erroreInvio && <p className="mt-1 text-sm font-medium">{t("Ultimo tentativo non riuscito: {erroreInvio}", { erroreInvio })}</p>}
        {attesaSdi !== null && (
          <p className={cn("mt-1 text-sm", attesaSdi <= 0 ? "font-medium" : "opacity-90")} data-testid="giorni-per-sdi">
            {testoGiorniSdi(attesaSdi, t)}
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <Button variant="outline" size="sm" className={cn(btn, "max-sm:hidden")} onClick={() => setCosaFare(true)}>
            <HelpCircle className="h-4 w-4" /> {t("Cosa fare")}
          </Button>
          <Button variant="outline" size="sm" className={btn} onClick={() => void scaricaPdfXml()} disabled={!!lavoro || authorization?.export === false}>
            {lavoro === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} {t("Scarica PDF da XML")}
          </Button>
          <Button variant="outline" size="sm" className={btn} onClick={() => void apriVista()} disabled={!!lavoro || authorization?.export === false}>
            {lavoro === "vista" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />} {t("Visualizza fattura elettronica")}
          </Button>
          <Button variant="outline" size="sm" className={cn(btn, "max-sm:hidden")} onClick={() => void apriVerifica()} disabled={!!lavoro}>
            {lavoro === "verifica" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />} {t("Verifica formale")}
          </Button>
          <Button variant="outline" size="sm" className={cn(btn, "max-sm:hidden")} onClick={onEsportaXml} disabled={authorization?.export === false}>
            <FileDown className="h-4 w-4" /> {t("Esporta XML")}
          </Button>

          {f?.fase === "in_elaborazione" && onAggiorna && (
            <Button variant="outline" size="sm" className={btn} onClick={onAggiorna} disabled={isAggiorna || (doc.stato === "in_invio" && authorization?.recover === false)}>
              {isAggiorna ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {t("Aggiorna stato")}
            </Button>
          )}

          {emettibile && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" className="h-9 gap-1.5 text-xs font-medium shadow-sm max-sm:h-8" disabled={isEmitting}>
                  {isEmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {isEmitting ? t("Emissione…") : t("Emetti")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("Emetti documento")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("Emetti questa {tipoLabel}? {avviso} L'emissione non può essere annullata.", { tipoLabel: t(tipoLabel), avviso: t(avvisoEmissione(doc)) })}</AlertDialogDescription>
                  {/* La numerazione, finché si è in tempo (16/11/2026). */}
                  <AvvisoNumerazione companyId={doc.company_id} tipo={doc.tipo} anno={annoDelDocumento(doc)} />
                  {/* Fine mese: la fattura si data 30/11 anche se la emetti il 1º dicembre. */}
                  {emissioneConDataOdierna(doc) && (
                    <ScegliDataEmissione valore={dataEmissione} onChange={setDataEmissione} disabled={isEmitting} />
                  )}
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                  <AlertDialogAction onClick={() => onEmetti?.(emissioneConDataOdierna(doc) ? dataEmissione : undefined)} disabled={isEmitting}>
                    {isEmitting ? t("Emissione in corso…") : t("Emetti documento")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}

          {inviabile && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" className="h-9 gap-1.5 text-xs font-medium max-sm:h-8" disabled={isInvio}>
                  {isInvio ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {scartata ? t("Rimanda allo SDI") : t("Invia allo SDI")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{scartata ? t("Rimandare la fattura corretta?") : t("Inviare la fattura allo SDI?")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {scartata
                      ? t("{tipo} n. {numero} riparte con lo stesso numero e la stessa data, con i dati come sono adesso. Controlla di aver corretto il motivo dello scarto.", { tipo: t(tipoLabel), numero: doc.numero ?? "" })
                      : t("{tipo} n. {numero} parte verso il Sistema di Interscambio. Dopo l'invio non si modifica più: se lo SDI la scarta, potrai correggerla e rimandarla.", { tipo: t(tipoLabel), numero: doc.numero ?? "" })}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                  <AlertDialogAction onClick={onInvia} className="bg-blue-600 hover:bg-blue-700">{scartata ? t("Rimanda") : t("Invia")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </section>

      {/* Cosa fare */}
      <Dialog open={cosaFare} onOpenChange={setCosaFare}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><HelpCircle className="h-5 w-5" /> {t("Cosa fare adesso")}</DialogTitle>
            <DialogDescription>{titolo}</DialogDescription>
          </DialogHeader>
          <ol className="list-decimal space-y-2 pl-5 text-sm marker:font-semibold">
            {(doc.storno_sdi === "manca_fattura" && fase === "da_inviare" && !puoInviare(doc as never) ? PASSI_MANCA_FATTURA : PASSI[fase]).map((p) => <li key={p}>{t(p)}</li>)}
          </ol>
        </DialogContent>
      </Dialog>

      {/* La fattura elettronica come fattura */}
      <Dialog open={!!vista} onOpenChange={(o) => { if (!o) setVista(null); }}>
        <DialogContent className="flex h-[90dvh] max-w-5xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b px-4 py-3 pr-12">
            <DialogTitle className="flex items-center gap-2 pr-8 text-sm font-medium"><FileSearch className="h-4 w-4" />{vista?.titolo}</DialogTitle>
            <Button
              variant="outline" size="sm" className="h-8 text-xs"
              onClick={() => {
                if (!vista) return;
                stampaPreventivoNativo(vista.html, vista.titolo).catch((e: unknown) =>
                  toast.error(t("Impossibile preparare la stampa"), { description: e instanceof Error ? e.message : undefined }));
              }}
            >
              <Printer className="mr-1.5 h-3.5 w-3.5" /> {t("Stampa / Salva PDF")}
            </Button>
          </DialogHeader>
          <DialogDescription className="sr-only">{t("Dati della fattura elettronica letti dal file XML.")}</DialogDescription>
          {vista && <iframe title={vista.titolo} srcDoc={vista.html} sandbox="" className="min-h-0 w-full flex-1 border-0 bg-white" />}
        </DialogContent>
      </Dialog>

      {/* Verifica formale */}
      <Dialog open={!!verifica} onOpenChange={(o) => { if (!o) setVerifica(null); }}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5" /> {t("Verifica formale")}</DialogTitle>
            <DialogDescription>
              {verifica && (verifica.errori === 0
                ? (verifica.avvisi === 0 ? t("Tutto a posto: non risultano problemi.") : t("Nessun errore, {avvisi} da guardare.", { avvisi: verifica.avvisi }))
                : t(verifica.errori === 1 ? "{n} problema da correggere prima dell'invio." : "{n} problemi da correggere prima dell'invio.", { n: verifica.errori }))}
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1.5 text-sm">
            {verifica?.voci.map((v, i) => (
              <li key={`${i}-${v.testo}`} className="flex items-start gap-2">
                {v.esito === "ok" && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label={t("a posto")} />}
                {v.esito === "avviso" && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-label={t("attenzione")} />}
                {v.esito === "errore" && <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-label={t("errore")} />}
                <span className={cn(v.esito === "errore" && "font-medium text-red-700 dark:text-red-300")}>{v.testo}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t("Controllo sui dati che abbiamo. Il verdetto definitivo lo dà lo SDI.")}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
