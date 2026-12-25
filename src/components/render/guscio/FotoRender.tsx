/**
 * La foto di partenza, uguale in tutti i render. Ogni problema si dice subito e lì dove si è caricata: formato che il
 * browser non legge (HEIC), file troppo pesante, foto troppo piccola. La foto si alleggerisce prima dell'invio.
 */
import { useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import { AlertTriangle, Camera, ImagePlus, Images, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { compressRenderPhoto, type CompressedRenderPhoto } from "@/lib/render/compressRenderPhoto";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type MetaFoto = CompressedRenderPhoto["meta"];
const MAX_BYTE = 20 * 1024 * 1024;
/** Sotto questa misura il dettaglio non basta: si avvisa, non si blocca. */
const PIXEL_MINIMI = 800 * 600;

export function FotoRender({ anteprima, meta, titolo, suggerimento, onFoto, disabled, children }: {
  anteprima: string | null;
  meta?: { width: number; height: number } | null;
  titolo: string;
  /** Come scattarla, in una riga. */
  suggerimento: string;
  onFoto: (file: File, meta: MetaFoto) => void;
  /** Mentre si carica o si genera la foto non si cambia. */
  disabled?: boolean;
  /** Al posto della foto semplice: `ZoneFoto`, che la disegna con le zone sopra. */
  children?: ReactNode;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const galleria = useRef<HTMLInputElement>(null);
  const fotocamera = useRef<HTMLInputElement>(null);
  const [leggo, setLeggo] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [sopra, setSopra] = useState(false);

  const prendi = async (file: File | null | undefined) => {
    if (!file || disabled) return;
    setErrore(null);
    if (file.size > MAX_BYTE) {
      setErrore(t("La foto pesa più di 20 MB. Scegline una più leggera."));
      return;
    }
    setLeggo(true);
    try {
      const pronta = await compressRenderPhoto(file);
      onFoto(pronta.file, pronta.meta);
    } catch (e) {
      setErrore(t(e instanceof Error ? e.message : "Formato immagine non leggibile dal browser. Usa una foto JPG o PNG."));
    } finally {
      setLeggo(false);
    }
  };
  const lascia = (e: DragEvent) => {
    e.preventDefault();
    setSopra(false);
    void prendi(e.dataTransfer.files?.[0]);
  };
  // Azzerato a ogni scelta: riprendere lo stesso file dopo un errore deve funzionare.
  const scelto = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    void prendi(f);
  };
  const piccola = !!meta && meta.width * meta.height < PIXEL_MINIMI;

  return (
    <div className="space-y-2" onDragOver={(e) => { e.preventDefault(); if (!disabled) setSopra(true); }} onDragLeave={() => setSopra(false)} onDrop={lascia}>
      <input ref={galleria} type="file" accept="image/*" className="hidden" aria-label={t("Scegli una foto")} onChange={scelto} />
      {telefono && <input ref={fotocamera} type="file" accept="image/*" capture="environment" className="hidden" aria-label={t("Scatta una foto")} onChange={scelto} />}
      {anteprima ? (
        <div className={cn("relative", sopra && "rounded-xl ring-2 ring-orange-400")}>
          {children ?? (
            <img src={anteprima} alt={titolo} className="mx-auto block max-h-[36dvh] w-full rounded-xl border bg-muted object-contain md:max-h-[68dvh]" />
          )}
          {!disabled && (
            <Button type="button" variant="outline" size="sm" className="mt-2 h-8 gap-1.5 text-xs max-md:h-11 max-md:text-sm" onClick={() => galleria.current?.click()} disabled={leggo}>
              {leggo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}{t("Cambia foto")}
            </Button>
          )}
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => (telefono ? fotocamera : galleria).current?.click()}
            disabled={leggo}
            className={cn(
              "flex h-[clamp(260px,46dvh,460px)] w-full flex-col items-center justify-center gap-3 rounded-xl border-2 !border-dashed px-6 text-center transition-colors",
              sopra ? "border-orange-500 bg-orange-100 dark:bg-orange-500/20" : "border-orange-300 bg-orange-50/60 hover:bg-orange-50 dark:border-orange-500/40 dark:bg-orange-500/10",
            )}
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-card text-orange-600 shadow-sm dark:text-orange-300">
              {leggo ? <Loader2 className="h-6 w-6 animate-spin" /> : telefono ? <Camera className="h-6 w-6" /> : <ImagePlus className="h-6 w-6" />}
            </span>
            <span>
              <span className="block font-semibold">{titolo}</span>
              <span className="mt-1 block text-sm text-muted-foreground">
                {leggo ? t("Preparo la foto…") : telefono ? t("Tocca per scattare") : t("Trascinala qui o premi per sceglierla")}
              </span>
            </span>
          </button>
          {telefono && (
            <Button type="button" variant="outline" className="w-full gap-2 max-md:h-12" onClick={() => galleria.current?.click()} disabled={leggo}>
              <Images className="h-4 w-4" />{t("Scegli dalla galleria")}
            </Button>
          )}
        </>
      )}
      {(errore || piccola) && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {errore ?? t("Foto piccola ({w}×{h}): il render verrà poco nitido. Meglio almeno 800×600.", { w: meta!.width, h: meta!.height })}
        </p>
      )}
      {!anteprima && !errore && <p className="text-xs text-muted-foreground">{suggerimento}</p>}
    </div>
  );
}

/** Prima di caricare: che cosa succede, quanto costa, e il pulsante per andare avanti. */
export function InizioRender({ titolo, consigli, onAvanti, pronto, inCorso, children }: {
  titolo: string;
  consigli: string[];
  onAvanti: () => void;
  pronto: boolean;
  inCorso: boolean;
  children?: ReactNode;
}) {
  const t = useT();
  const telefono = useIsMobile();
  // Telefono: finché non c'è la foto parla solo il riquadro per scattarla.
  if (telefono && !pronto) return children ? <>{children}</> : null;
  return (
    <div className="space-y-4">
      {!telefono && (
        <div>
          <h2 className="text-base font-semibold">{titolo}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {consigli.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </div>
      )}
      <Button className="w-full gap-2 bg-orange-600 text-white hover:bg-orange-700 max-md:h-12 max-md:text-base" onClick={onAvanti} disabled={!pronto || inCorso}>
        {inCorso && <Loader2 className="h-4 w-4 animate-spin" />}
        {inCorso ? t("Carico la foto…") : t("Vai alle scelte")}
      </Button>
      <p className="text-xs text-muted-foreground">{t("Leggere la foto non costa. Il credito si usa solo quando premi «Genera render».")}</p>
      {children}
    </div>
  );
}

/** La lettura automatica della foto: gira mentre si sceglie, non è un passo da aspettare. */
export function StatoLettura({ inCorso, errore, pronta, onRiprova }: { inCorso: boolean; errore?: string | null; pronta?: ReactNode; onRiprova?: () => void }) {
  const t = useT();
  if (inCorso) return <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t("Leggo la foto: intanto puoi scegliere.")}</p>;
  if (errore) return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-200">
      <span className="min-w-0 flex-1" title={errore}>{t("Non ho letto bene la foto. Puoi generare lo stesso, oppure riprovare.")}</span>
      {onRiprova && <Button variant="outline" size="sm" className="h-7 text-xs max-md:h-11 max-md:text-sm" onClick={onRiprova}>{t("Riprova analisi")}</Button>}
    </div>
  );
  return pronta ? <p className="text-xs text-muted-foreground">{pronta}</p> : null;
}
