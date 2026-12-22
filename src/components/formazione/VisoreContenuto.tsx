import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { PortalLearningAsset } from "@/lib/portalLearningApi";

function youTubeId(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}
function vimeoId(url: string): string | null {
  const m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m ? m[1] : null;
}

// iOS (Safari/WKWebView) renderizza i PDF in iframe mostrando SOLO la prima pagina,
// senza scroll (limite WebKit) → su iPhone/iPad i materiali multi-pagina vanno aperti
// esternamente. Guard typeof per il prerender Node; Macintosh+maxTouchPoints = iPadOS 13+.
const IS_IOS =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1));

/** Il contenuto come lo vede chi segue il corso. Lo usano «La mia formazione» e «Crea corsi», così chi scrive vede lo stesso. */
export function VisoreContenuto({ asset, url }: { asset: PortalLearningAsset; url: string | null }) {
  const t = useT();
  // Un testo scritto qui si legge qualunque sia il suo tipo: prima procedure e domande senza file non si aprivano.
  if (!url && asset.content?.trim()) {
    return (
      <div className="max-h-[55dvh] overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm leading-6 text-slate-700 sm:max-h-[70dvh]">
        {asset.content}
      </div>
    );
  }
  if (!url) return <p className="py-8 text-center text-sm text-slate-500">{t("Materiale non disponibile.")}</p>;

  if (asset.type === "immagine") {
    return <img src={url} alt={asset.title} className="mx-auto max-h-[72vh] rounded-lg object-contain" />;
  }

  if (asset.type === "video") {
    const yt = youTubeId(url);
    const vm = vimeoId(url);
    if (yt) {
      return (
        <div className="aspect-video w-full overflow-hidden rounded-lg bg-black">
          <iframe
            className="h-full w-full"
            src={`https://www.youtube.com/embed/${yt}`}
            title={asset.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      );
    }
    if (vm) {
      return (
        <div className="aspect-video w-full overflow-hidden rounded-lg bg-black">
          <iframe
            className="h-full w-full"
            src={`https://player.vimeo.com/video/${vm}`}
            title={asset.title}
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
          />
        </div>
      );
    }
    return <video src={url} controls playsInline className="max-h-[60dvh] w-full rounded-lg bg-black sm:max-h-[72dvh]" />;
  }

  // Word e PowerPoint il browser non li mostra: dentro la finestra restava un riquadro vuoto.
  const siMostraQui = !asset.mimeType || asset.mimeType === "application/pdf" || asset.mimeType.startsWith("text/");
  if ((asset.type === "pdf" || asset.type === "documento" || asset.type === "procedura") && siMostraQui) {
    if (IS_IOS) {
      return (
        <div className="rounded-lg bg-slate-50 p-8 text-center">
          <p className="text-sm text-slate-600">{t("Su iPhone e iPad il documento si apre a schermo intero.")}</p>
          <a href={url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block">
            <Button className="gap-2">
              <ExternalLink className="h-4 w-4" /> {t("Apri il documento")}
            </Button>
          </a>
        </div>
      );
    }
    return <iframe src={url} title={asset.title} className="h-[60dvh] w-full rounded-lg border border-slate-200 sm:h-[72dvh]" />;
  }

  // link / quiz / altro non embeddabile → apri esterno
  return (
    <div className="rounded-lg bg-slate-50 p-8 text-center">
      <p className="text-sm text-slate-600">{t("Questo materiale si apre in una nuova scheda.")}</p>
      <a href={url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block">
        <Button className="gap-2">
          <ExternalLink className="h-4 w-4" /> {t("Apri il materiale")}
        </Button>
      </a>
    </div>
  );
}
