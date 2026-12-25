import { useEffect, useState } from 'react';
import { BookOpenText, Loader2, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PaginePdf, usePdf } from '@/components/fea/PaginePdf';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Apre il documento da firmare. Il preventivo fotovoltaico e quello dei
 * serramenti sono pagine HTML: lo storage le manda come testo semplice e il
 * cliente vedeva il codice. La si scarica e la si apre come pagina, come fa il
 * dettaglio del preventivo nell'app. Un PDF si apre com'è, dal link.
 */
export async function apriDocumento(evento: { preventDefault: () => void }, url: string | null | undefined) {
  if (!url) return;
  let pagina = false;
  try {
    pagina = new URL(url).pathname.toLowerCase().endsWith(".html");
  } catch {
    // Indirizzo non leggibile: ci pensa il link.
  }
  if (!pagina) return;
  evento.preventDefault();
  // La scheda si apre subito, dentro il clic: dopo l'attesa il browser la bloccherebbe.
  const finestra = window.open("", "_blank");
  try {
    const risposta = await fetch(url);
    if (!risposta.ok) throw new Error(String(risposta.status));
    const indirizzo = URL.createObjectURL(new Blob([await risposta.text()], { type: "text/html" }));
    if (finestra) finestra.location.href = indirizzo;
    else window.location.href = indirizzo;
    setTimeout(() => URL.revokeObjectURL(indirizzo), 60_000);
  } catch {
    finestra?.close();
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Anteprima del documento dentro la pagina: il cliente lo legge qui, prima del
 * codice. Il PDF si disegna pagina per pagina (PaginePdf), perché sul telefono un
 * iframe ne mostra una sola o nessuna; se non ci si riesce si ripiega sull'iframe.
 * Il preventivo in HTML (fotovoltaico,
 * serramenti: lo storage lo manderebbe come testo) si scarica e si mostra in un
 * iframe isolato, senza script. Se non si carica, non si mostra niente: resta il
 * link per aprirlo a parte.
 *
 * Mai un iframe puntato direttamente allo storage: la CSP della pagina
 * (public/_headers, frame-src) non ammette frame verso supabase.co, e il
 * riquadro restava vuoto. Si scarica con una fetch (connect-src la ammette) e si
 * mostra da blob: o da srcdoc, che frame-src ammette. `classeIframe` cambia solo
 * l'aspetto (il riquadro di default ha bordo e angoli arrotondati).
 *
 * `conLettore`: sul telefono si vede l'inizio della prima pagina e un bottone apre
 * tutto il documento a schermo pieno, con l'ingrandimento. Un riquadro che scorre
 * dentro una pagina che scorre, col dito, non si riesce a usare.
 */
export function AnteprimaDocumento({ url, classeIframe, conLettore = false }: { url: string; classeIframe?: string; conLettore?: boolean }) {
  const t = useT();
  const [html, setHtml] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [file, setFile] = useState<Blob | null>(null);
  const [errore, setErrore] = useState(false);
  const [lettore, setLettore] = useState(false);
  const [zoom, setZoom] = useState(1);
  const { pdf, errore: nonDisegnabile } = usePdf(file);
  const eHtml = (() => {
    try { return new URL(url).pathname.toLowerCase().endsWith('.html'); } catch { return false; }
  })();

  useEffect(() => {
    let annullato = false;
    let creato: string | null = null;
    setHtml(null);
    setPdfUrl(null);
    setFile(null);
    setErrore(false);
    fetch(url)
      .then(async (r) => { if (!r.ok) throw new Error(String(r.status)); return eHtml ? await r.text() : await r.blob(); })
      .then((contenuto) => {
        if (annullato) return;
        if (typeof contenuto === 'string') { setHtml(contenuto); return; }
        // La CSP della pagina (public/_headers, frame-src) non ammette frame verso
        // supabase.co ma ammette blob:, e la fetch sì (connect-src): il PDF si
        // scarica e si mostra da blob:. Il tipo lo forziamo noi: un file che non è
        // un PDF non può eseguire niente nell'origine della pagina.
        const documento = new Blob([contenuto], { type: 'application/pdf' });
        creato = URL.createObjectURL(documento);
        setPdfUrl(creato);
        setFile(documento);
      })
      .catch(() => { if (!annullato) setErrore(true); });
    return () => {
      annullato = true;
      if (creato) URL.revokeObjectURL(creato);
    };
  }, [url, eHtml]);

  if (errore) return null;
  // Il PDF è arrivato ma le pagine non sono ancora pronte: si aspetta, senza mostrare il riquadro del browser.
  if ((eHtml ? html : pdfUrl) === null || (!eHtml && !pdf && !nonDisegnabile)) {
    return (
      <div className="flex h-40 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-600">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />{t("Carico il documento…")}
      </div>
    );
  }
  const riquadro = classeIframe ?? 'w-full h-[70vh] min-h-[420px] rounded-xl border border-slate-200 bg-white';
  const cornice = (classe: string) => (
    <iframe
      title={t("Anteprima del documento")}
      {...(eHtml ? { srcDoc: html ?? '', sandbox: '' } : { src: pdfUrl ?? undefined })}
      className={classe}
    />
  );
  const inPagina = pdf
    ? <div role="region" aria-label={t("Anteprima del documento")} tabIndex={0} className={`${riquadro} overflow-y-auto !bg-slate-100 p-2`}><PaginePdf pdf={pdf} /></div>
    : cornice(riquadro);
  if (!conLettore) return inPagina;

  return (
    <>
      <div className="hidden sm:block">{inPagina}</div>
      <div className="sm:hidden">
        <button type="button" onClick={() => { setZoom(1); setLettore(true); }} aria-label={t("Leggi tutto il documento")}
          className="relative block h-64 w-full overflow-hidden rounded-t-xl border border-b-0 border-slate-300 bg-slate-100 text-left">
          {pdf ? <PaginePdf pdf={pdf} soloPrima /> : <span className="pointer-events-none block h-full" aria-hidden="true">{cornice('h-full w-full bg-white')}</span>}
          <span className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-white to-transparent" aria-hidden="true" />
        </button>
        <Button type="button" variant="outline" onClick={() => { setZoom(1); setLettore(true); }}
          className="h-12 w-full gap-2 rounded-t-none border-slate-300 bg-white text-base font-semibold text-blue-800 hover:bg-blue-50 hover:text-blue-800">
          <BookOpenText className="size-5" aria-hidden="true" />
          {pdf && pdf.numPages > 1 ? t("Leggi tutto ({n} pagine)", { n: pdf.numPages }) : t("Leggi il documento")}
        </Button>
      </div>
      <Dialog open={lettore} onOpenChange={setLettore}>
        <DialogContent className="!left-0 !top-0 flex h-[100dvh] !max-h-none w-screen !max-w-none !translate-x-0 !translate-y-0 flex-col gap-0 rounded-none border-0 bg-slate-100 p-0 text-slate-900">
          <DialogTitle className="shrink-0 border-b border-slate-200 bg-white px-4 py-4 text-base">{t("Documento da firmare")}</DialogTitle>
          <DialogDescription className="sr-only">{t("Scorri per leggere tutte le pagine.")}</DialogDescription>
          <div className="min-h-0 flex-1 overflow-auto p-2">
            {pdf ? <PaginePdf pdf={pdf} zoom={zoom} /> : cornice('h-full w-full bg-white')}
          </div>
          <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {pdf && <>
              <Button type="button" size="icon" variant="outline" className="h-12 w-12 border-slate-300 bg-white" aria-label={t("Riduci")} disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.5))}><Minus className="size-5" /></Button>
              <Button type="button" size="icon" variant="outline" className="h-12 w-12 border-slate-300 bg-white" aria-label={t("Ingrandisci")} disabled={zoom >= 3} onClick={() => setZoom((z) => Math.min(3, z + 0.5))}><Plus className="size-5" /></Button>
            </>}
            <Button type="button" className="h-12 flex-1 bg-slate-900 text-base font-semibold text-white hover:bg-slate-800" onClick={() => setLettore(false)}>{t("Torna alla firma")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
