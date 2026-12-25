/**
 * Un messaggio WhatsApp come arriva sul telefono di chi lo riceve: nome in alto, foto, testo, piede e bottoni.
 * La usano l'elenco dei modelli, chi scrive un modello e chi prepara un invio a molti: una sola, così è uguale ovunque.
 * I colori sono quelli di WhatsApp e non seguono il tema dell'app, apposta.
 */
import { Fragment, type ReactNode } from "react";
import { ExternalLink, FileText, Image, Phone, Reply, Video } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { pezziModello } from "@/lib/whatsapp/modelli";
import { cn } from "@/lib/utils";

export interface MessaggioTelefono {
  titolo?: string;
  media?: "IMAGE" | "VIDEO" | "DOCUMENT" | null;
  mediaUrl?: string;
  testo?: string;
  piede?: string;
  bottoni?: { type?: string; text?: string }[];
}

/** Dai pezzi di Meta al messaggio da mostrare. */
export function messaggioDaModello(json: unknown): MessaggioTelefono {
  const pezzi = pezziModello(json);
  const testata = pezzi.find((p) => p.type === "HEADER");
  const formato = String(testata?.format ?? "").toUpperCase();
  const bottoni = pezzi.find((p) => p.type === "BUTTONS")?.buttons;
  return {
    titolo: formato === "TEXT" ? testata?.text : undefined,
    media: formato === "IMAGE" || formato === "VIDEO" || formato === "DOCUMENT" ? formato : null,
    testo: pezzi.find((p) => p.type === "BODY")?.text,
    piede: pezzi.find((p) => p.type === "FOOTER")?.text,
    bottoni: Array.isArray(bottoni) ? bottoni as { type?: string; text?: string }[] : [],
  };
}

/** *grassetto*, _corsivo_ e ~barrato~, come li mostra WhatsApp. */
function conStile(testo: string): ReactNode[] {
  return testo.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/).map((pezzo, i) => {
    const dentro = pezzo.slice(1, -1);
    if (/^\*[^*\n]+\*$/.test(pezzo)) return <strong key={i}>{dentro}</strong>;
    if (/^_[^_\n]+_$/.test(pezzo)) return <em key={i}>{dentro}</em>;
    if (/^~[^~\n]+~$/.test(pezzo)) return <s key={i}>{dentro}</s>;
    return <Fragment key={i}>{pezzo}</Fragment>;
  });
}

const MEDIA = { IMAGE: { icona: Image, nome: "Foto" }, VIDEO: { icona: Video, nome: "Video" }, DOCUMENT: { icona: FileText, nome: "Documento" } } as const;

export function AnteprimaTelefono({ messaggio, mittente, vuoto, className }: { messaggio: MessaggioTelefono; mittente?: string | null; vuoto?: string; className?: string }) {
  const t = useT();
  const { titolo, media, mediaUrl, testo, piede } = messaggio;
  const bottoni = (messaggio.bottoni ?? []).filter((b) => b.text?.trim());
  const niente = !titolo && !media && !testo && !piede && !bottoni.length;
  const Media = media ? MEDIA[media].icona : null;
  return (
    <figure aria-label={t("Come arriva sul telefono")} className={cn("mx-auto w-full max-w-[300px] overflow-hidden rounded-[1.75rem] border-[6px] border-slate-800 bg-[#efeae2] text-slate-900", className)}>
      <figcaption className="flex items-center gap-2 bg-[#008069] px-3 py-2 text-white">
        <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/25 text-xs font-semibold">{(mittente ?? "").trim().charAt(0).toUpperCase() || "·"}</span>
        <span className="truncate text-sm font-medium">{mittente || t("La tua azienda")}</span>
      </figcaption>
      <div className="min-h-64 p-3">
        {niente ? <p className="px-4 pt-16 text-center text-xs text-slate-600">{vuoto ?? t("Il messaggio compare qui mentre lo scrivi.")}</p> : (
          <div className="max-w-[92%] overflow-hidden rounded-lg rounded-tl-none bg-white text-[13px] leading-snug shadow-sm">
            {media && Media && (media === "IMAGE" && mediaUrl
              ? <img src={mediaUrl} alt="" className="max-h-40 w-full object-cover" />
              : <div className="flex items-center justify-center gap-1.5 bg-slate-200 px-3 py-6 text-xs text-slate-600"><Media aria-hidden="true" className="size-4" />{t(MEDIA[media].nome)}</div>)}
            <div className="break-words px-2.5 py-2">
              {titolo && <p className="mb-1 font-semibold">{titolo}</p>}
              {testo && <p className="whitespace-pre-wrap">{conStile(testo)}</p>}
              {piede && <p className="mt-1 text-xs text-slate-500">{piede}</p>}
            </div>
            {bottoni.map((b, i) => {
              const Icona = b.type === "URL" ? ExternalLink : b.type === "PHONE_NUMBER" ? Phone : Reply;
              return <div key={i} className="flex items-center justify-center gap-1.5 border-t border-slate-200 px-3 py-2 text-[13px] font-medium text-[#0277b5]"><Icona aria-hidden="true" className="size-3.5" />{b.text}</div>;
            })}
          </div>
        )}
      </div>
    </figure>
  );
}
