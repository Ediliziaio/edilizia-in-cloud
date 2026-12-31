import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, ExternalLink, Info, Printer, QrCode } from "lucide-react";
import { toast } from "sonner";
import { chiaveQrCantiere, useQrCantiere } from "@/hooks/useQrCantiere";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { FoglioFile } from "@/components/ui/foglio-file";
import { GRUPPI_DOCUMENTO_CANTIERE, NOME_CORTO_DOCUMENTO_CANTIERE, URL_DOCUMENTI_CANTIERE, type TipoDocumentoCantiere } from "@/lib/commesse/documentiCantiere";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  orderId: string;
  codice?: string;
  documenti: { id: string; file_name: string; cantiere_tipo?: TipoDocumentoCantiere | null }[];
  /** Documenti di cantiere che il QR non può mostrare: si dice quanti, o sembrano spariti. */
  esclusi?: number;
  onClose: () => void;
}

type AzioneQr = { tipo: "salva" } | { tipo: "revoca"; revisione: string };

/** Il cartello stampato resta in italiano (va appeso in cantiere): `t` serve solo ai messaggi a schermo. */
function stampaQr(png: string, t: ReturnType<typeof useT>, codice?: string) {
  const scheda = window.open("about:blank", "_blank");
  if (!scheda) return toast.error(t("Consenti l’apertura delle finestre per stampare il QR"));
  scheda.opener = null;
  const doc = scheda.document;
  doc.title = "Cartello documenti di cantiere";
  const css = doc.createElement("style");
  css.textContent = `@page{size:A4;margin:12mm}*{box-sizing:border-box}body{margin:0;font:15pt system-ui,sans-serif;color:#112a45;-webkit-print-color-adjust:exact;print-color-adjust:exact}
main{max-width:180mm;margin:12mm auto;border:1.2mm solid #15365b;border-radius:7mm;overflow:hidden;text-align:center}
header{background:#15365b;color:#fff;padding:11mm 8mm 10mm;border-bottom:3mm solid #fb923c}h1{font-size:34pt;line-height:1.1;margin:0}header p{margin:3mm 0 0;font-size:16pt}
img{display:block;width:104mm;height:104mm;margin:7mm auto 3mm}p{margin:0 10mm}.come{font-size:19pt;font-weight:700}.altre{margin:3mm 10mm 10mm;font-size:12pt;line-height:1.5;color:#475569}
button{display:block;margin:8mm auto;padding:.6em 1.4em;font:inherit;font-weight:600;color:#fff;background:#15365b;border:0;border-radius:3mm}@media print{main{margin:0 auto}button{display:none}}`;
  doc.head.append(css);
  const main = doc.createElement("main");
  const testata = doc.createElement("header");
  const titolo = doc.createElement("h1");
  titolo.textContent = "Documenti di cantiere";
  const commessa = doc.createElement("p");
  commessa.textContent = codice ? `Commessa ${codice}` : "";
  const immagine = doc.createElement("img");
  immagine.alt = "QR dei documenti di cantiere";
  immagine.src = png;
  const azione = doc.createElement("p");
  azione.className = "come";
  azione.textContent = "Inquadra il QR con la fotocamera del telefono";
  // In cantiere non tutti leggono l'italiano: la stessa frase in inglese, rumeno e albanese.
  const altre = doc.createElement("p");
  altre.className = "altre";
  altre.textContent = "Scan to open the site documents · Scanează pentru documentele șantierului · Skanoni për dokumentet e kantierit";
  const stampa = doc.createElement("button");
  stampa.textContent = "Stampa";
  stampa.onclick = () => scheda.print();
  testata.append(titolo, commessa);
  main.append(testata, immagine, azione, altre);
  doc.body.append(main, stampa);
  void immagine.decode().then(() => scheda.print()).catch(() => toast.error(t("Impossibile aprire l’immagine del QR")));
}

export function QrCantiereDialog({ orderId, codice, documenti, esclusi = 0, onClose }: Props) {
  const t = useT();
  const key = chiaveQrCantiere(orderId);
  const cache = useQueryClient();
  const query = useQrCantiere(orderId);
  const [bozza, setBozza] = useState<{ revisione: string | null; ids: string[] } | null>(null);
  const [confermaRevoca, setConfermaRevoca] = useState<string | null>(null);
  const [mostraLink, setMostraLink] = useState(false);
  const [png, setPng] = useState<{ url: string; immagine: string } | null>(null);
  const attivo = query.data;
  const correnti = attivo?.documento_ids ?? [];
  const revisione = attivo?.revisione ?? null;
  const cambiatoAltrove = bozza !== null && bozza.revisione !== revisione;
  const setScelta = (ids: string[]) => setBozza({ revisione, ids });
  // Al primo QR si parte da tutti i documenti adatti: di solito si tolgono uno o due, non si spuntano dieci.
  const partenza = attivo ? correnti : documenti.map(doc => doc.id);
  const selezionati = documenti.filter(doc => (bozza?.ids ?? partenza).includes(doc.id)).map(doc => doc.id);
  const tuttiSelezionati = selezionati.length === documenti.length;
  const estranei = correnti.length - correnti.filter(id => documenti.some(doc => doc.id === id)).length;
  const modificato = selezionati.length !== correnti.length || selezionati.some(id => !correnti.includes(id));
  const url = attivo ? new URL(`${URL_DOCUMENTI_CANTIERE}#${attivo.token}`, window.location.origin).href : "";

  const immagine = png?.url === url ? png.immagine : "";
  useEffect(() => {
    if (!url) return;
    let attuale = true;
    void import("qrcode").then(qr => qr.toDataURL(url, { width: 768, margin: 4, errorCorrectionLevel: "M" }))
      .then(png => { if (attuale) setPng({ url, immagine: png }); })
      .catch(() => { if (attuale) toast.error(t("Impossibile generare l’immagine del QR")); });
    return () => { attuale = false; };
  }, [url]);

  const mutazione = useMutation({
    mutationFn: async (azione: AzioneQr) => {
      if (azione.tipo === "revoca") {
        const { data, error } = await supabase.from("commessa_qr_cantiere").delete()
          .eq("order_id", orderId).eq("revisione", azione.revisione).select("order_id").maybeSingle();
        if (error) throw error;
        if (!data) throw new Error(t("QR modificato da un altro utente"));
        return null;
      }
      if (attivo && !bozza || cambiatoAltrove) throw new Error(t("Il QR è stato aggiornato nel frattempo"));
      const tabella = supabase.from("commessa_qr_cantiere");
      const comando = bozza?.revisione
        ? tabella.update({ documento_ids: selezionati, revisione: crypto.randomUUID() }).eq("order_id", orderId).eq("revisione", bozza.revisione)
        : tabella.insert({ order_id: orderId, documento_ids: selezionati });
      const { data, error } = await comando.select("token, documento_ids, revisione").single();
      if (error) throw error;
      return data;
    },
    onSuccess: (risultato, azione) => {
      cache.setQueryData(key, risultato);
      setBozza(null);
      setConfermaRevoca(null);
      setMostraLink(false);
      toast.success(azione.tipo === "revoca" ? t("QR revocato") : attivo ? t("Documenti del QR aggiornati") : t("QR attivato"));
    },
    onError: () => { toast.error(t("Modifiche al QR non salvate. Verifica i permessi e ricarica lo stato.")); void query.refetch(); },
  });

  const gruppi = GRUPPI_DOCUMENTO_CANTIERE
    .map(g => ({ nome: g.nome, documenti: documenti.filter(doc => (g.tipi as readonly string[]).includes(doc.cantiere_tipo ?? "altro")) }))
    .filter(g => g.documenti.length);
  const scegliDocumento = (id: string, valore: boolean) => setScelta(valore ? [...selezionati, id] : selezionati.filter(altro => altro !== id));

  async function copiaLink() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("Link copiato"));
    } catch {
      setMostraLink(true);
    }
  }

  return <>
    <Dialog open onOpenChange={open => { if (!open && !mutazione.isPending) onClose(); }}>
      <DialogContent className="flex max-h-[90dvh] max-w-3xl flex-col gap-3 overflow-y-auto">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><QrCode className="h-5 w-5 text-primary" /> {t("QR documenti di cantiere")}</DialogTitle>
          <DialogDescription>{t("Chiunque abbia il QR può consultare e scaricare i documenti selezionati. Controlla che siano adatti alla condivisione in cantiere.")}</DialogDescription>
        </DialogHeader>
        {query.isPending ? <p role="status" className="text-sm">{t("Caricamento del QR…")}</p> : query.isError ? <div role="alert" className="space-y-2 text-sm">
          <p>{t("Stato del QR non disponibile.")}</p><Button variant="outline" onClick={() => void query.refetch()}>{t("Riprova")}</Button>
        </div> : <>
          <div className={attivo ? "grid gap-4 sm:grid-cols-[212px_minmax(0,1fr)]" : ""}>
          {attivo && <div className="flex gap-3 self-start rounded-xl border bg-muted/40 p-3 sm:flex-col">
            {immagine ? <img src={immagine} alt={t("QR dei documenti di cantiere")} className="size-32 shrink-0 rounded-lg border bg-white sm:size-auto sm:w-full" width={186} height={186} />
              : <span className="aspect-square w-32 shrink-0 animate-pulse rounded-lg bg-muted sm:w-full" aria-hidden="true" />}
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="flex items-center gap-1.5 text-sm font-medium"><span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />{t("QR attivo")}{!correnti.length && ` · ${t("Nessun documento condiviso")}`}</p>
              <Button size="sm" className="w-full gap-2" onClick={() => stampaQr(immagine, t, codice)} disabled={!immagine}><Printer className="size-4" aria-hidden="true" /> {t("Stampa QR")}</Button>
              <Button size="sm" variant="outline" className="w-full gap-2" asChild><a href={url} target="_blank" rel="noreferrer"><ExternalLink className="size-4" aria-hidden="true" /> {t("Apri pagina")}</a></Button>
              <div className="flex gap-1.5">
                <Button size="sm" variant="ghost" className="flex-1 gap-1.5 px-2" onClick={() => void copiaLink()}><Copy className="size-4" aria-hidden="true" /> {t("Copia link")}</Button>
                {immagine && <Button size="icon" variant="ghost" className="size-9 shrink-0" asChild><a href={immagine} download={`QR-cantiere${codice ? `-${codice}` : ""}.png`} title={t("Scarica l’immagine del QR")} aria-label={t("Scarica l’immagine del QR")}><Download className="size-4" aria-hidden="true" /></a></Button>}
              </div>
              {mostraLink && <Input aria-label={t("Link da copiare")} value={url} readOnly onFocus={e => e.currentTarget.select()} />}
            </div>
          </div>}
          <div className="min-w-0 space-y-3">
          {cambiatoAltrove && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted p-3 text-sm">
            <span>{t("La selezione del QR è cambiata mentre la stavi modificando.")}</span>
            <Button size="sm" variant="outline" onClick={() => setBozza(null)}>{t("Carica le modifiche più recenti")}</Button>
          </div>}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">{t("Documenti da mostrare")} <span className="font-normal text-muted-foreground">· {t("{n} selezionati", { n: selezionati.length })}</span></p>
              {documenti.length > 1 && <Button variant="ghost" size="sm" disabled={mutazione.isPending || cambiatoAltrove}
                onClick={() => setScelta(tuttiSelezionati ? [] : documenti.map(doc => doc.id))}>
                {tuttiSelezionati ? t("Azzera selezione") : t("Seleziona tutti")}
              </Button>}
            </div>
            {estranei > 0 && <p className="text-xs text-amber-700">{t("Alcuni documenti del QR sono stati rimossi o hanno cambiato riservatezza o revisione.")}</p>}
            {documenti.length === 0 ? <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{t("Carica un documento di cantiere con accesso operativo. Le revisioni in lavorazione o superate non sono disponibili per il QR.")}</p> :
              <div className="max-h-[46dvh] overflow-y-auto rounded-xl border">
                {gruppi.map(gruppo => <div key={gruppo.nome} role="group" aria-label={t(gruppo.nome)}>
                  <p className="sticky top-0 z-10 border-b bg-muted px-3 py-1 text-xs font-semibold text-[color:var(--blu)] dark:text-white">{t(gruppo.nome)}</p>
                  <div className="divide-y border-b">
                    {gruppo.documenti.map(doc => <label key={doc.id} className="flex cursor-pointer items-center gap-3 px-3 py-1.5 text-[13px] transition-colors hover:bg-orange-50/50 max-sm:min-h-11 dark:hover:bg-orange-500/5">
                      <Checkbox checked={selezionati.includes(doc.id)} disabled={mutazione.isPending || cambiatoAltrove} onCheckedChange={valore => scegliDocumento(doc.id, valore === true)} />
                      <FoglioFile nome={doc.file_name} className="shrink-0" />
                      <span className="min-w-0 flex-1 break-words font-medium [overflow-wrap:anywhere]">{doc.file_name}</span>
                      {doc.cantiere_tipo && gruppo.nome === "Sicurezza" && <span className="shrink-0 text-xs text-muted-foreground">{t(NOME_CORTO_DOCUMENTO_CANTIERE[doc.cantiere_tipo])}</span>}
                    </label>)}
                  </div>
                </div>)}
              </div>}
            {esclusi > 0 && <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />{t("Fuori dal QR: {n}. Hanno l’accesso riservato o una revisione non approvata.", { n: esclusi })}</p>}
          </div>
          </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
            {attivo && <Button variant="ghost" className="mr-auto text-destructive" disabled={mutazione.isPending} onClick={() => setConfermaRevoca(attivo.revisione)}>{t("Revoca QR")}</Button>}
            <Button variant="outline" onClick={onClose} disabled={mutazione.isPending}>{t("Chiudi")}</Button>
            <Button disabled={mutazione.isPending || cambiatoAltrove || (attivo && (!bozza || !modificato)) || (!attivo && selezionati.length === 0)} onClick={() => mutazione.mutate({ tipo: "salva" })}>
              {mutazione.isPending ? t("Salvataggio…") : attivo ? t("Aggiorna documenti") : t("Attiva e genera QR")}
            </Button>
          </div>
        </>}
      </DialogContent>
    </Dialog>
    <AlertDialog open={confermaRevoca !== null} onOpenChange={open => { if (!open) setConfermaRevoca(null); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t("Revocare il QR?")}</AlertDialogTitle>
        <AlertDialogDescription>{confermaRevoca !== revisione
          ? t("Il QR è cambiato. Chiudi questa conferma e aprila di nuovo per revocare il QR attuale.")
          : t("Il cartello già stampato smetterà di aprire la pagina. Se lo riattivi, dovrai stampare il nuovo QR.")}</AlertDialogDescription>
      </AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t("Annulla")}</AlertDialogCancel><AlertDialogAction
        disabled={mutazione.isPending || !confermaRevoca || confermaRevoca !== revisione}
        onClick={() => { if (confermaRevoca) mutazione.mutate({ tipo: "revoca", revisione: confermaRevoca }); }}
      >{t("Revoca QR")}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </>;
}
