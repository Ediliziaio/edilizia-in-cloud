/**
 * «Dillo a voce»: si parla, la frase diventa testo e il percorso si compila da solo. La registrazione passa dalla stessa
 * funzione degli appunti della programmazione (permessi, limite del giorno e credito li controlla lei) e non resta in archivio.
 * Sta in fondo allo schermo, dove arriva il pollice, e non accanto alla ricerca: lì sembrava dettare solo il cantiere (31/12/2026).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, Mic, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IsolaRegistrazione } from "@/components/shared/IsolaRegistrazione";
import { DETTATURA_MAX_SECONDI, useDettatura } from "@/components/silvio-commessa/useDettatura";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

interface Props {
  companyId: string;
  /** Persone, mezzi e cantieri sono arrivati: prima non si saprebbe riconoscerli. */
  pronto: boolean;
  onTesto: (testo: string) => void;
  /** `fondo`: il pulsante grande del primo passo. `riga`: la correzione dal riepilogo. */
  come?: "fondo" | "riga";
}

export function DilloAVoce(props: Props) {
  // «Annulla» smonta il registratore: il microfono si chiude e quello che si è detto non parte.
  const [giro, setGiro] = useState(0);
  return <Registratore key={giro} {...props} onAnnulla={() => setGiro((n) => n + 1)} />;
}

function Registratore({ companyId, pronto, onTesto, come = "fondo", onAnnulla }: Props & { onAnnulla: () => void }) {
  const t = useT();
  const durata = useRef(0);
  const trascrivi = useCallback(async (audio: Blob) => {
    const corpo = new FormData();
    corpo.append("company", companyId);
    corpo.append("audio", audio, audio.type.includes("mp4") ? "nota.m4a" : "nota.webm");
    corpo.append("language", "it");
    // La funzione non accetta meno di 3 secondi, e «domani Luca da Rossi» può durarne due.
    corpo.append("duration_seconds", String(Math.max(3, durata.current)));
    const { data, error } = await supabase.functions.invoke("programmazione-interpreta", { body: corpo, signal: AbortSignal.timeout(70_000) });
    const testo = (data as { testo?: unknown } | null)?.testo;
    if (error || typeof testo !== "string" || !testo.trim()) throw new Error(t("Non sono riuscito a capire l'audio. Riprova, o scegli a mano."));
    return testo;
  }, [companyId, t]);
  const voce = useDettatura(trascrivi, onTesto);
  useEffect(() => { durata.current = voce.secondi; }, [voce.secondi]);
  // Nel riepilogo, su un telefono piccolo, l'isola nascerebbe sotto i pulsanti in fondo.
  const posto = useRef<HTMLDivElement>(null);
  useEffect(() => { if (voce.registra) posto.current?.scrollIntoView?.({ block: "nearest" }); }, [voce.registra]);
  if (!voce.disponibile) return null;
  const occupato = voce.avviando || voce.trascrive;
  const fondo = come === "fondo";
  return <div ref={posto} className="scroll-mb-8 space-y-2">
    {voce.errore && <p role="alert" className="flex gap-2 text-sm text-rose-700 dark:text-rose-300"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t(voce.errore)}</p>}
    <div role="status" className={voce.registra ? "text-balance text-center text-[15px]" : "sr-only"}>
      {voce.registra ? t("Ti ascolto: dove, quando, chi e con che mezzo.") : voce.trascrive ? t("Un attimo, scrivo…") : voce.avviando ? t("Avvio…") : null}
    </div>
    {/* La stessa isola di telefonate e registrazioni; sotto resta «Ho finito», grande, per il pollice. */}
    {voce.registra && <div className="-mx-3 flex justify-center"><IsolaRegistrazione secondi={voce.secondi} massimo={DETTATURA_MAX_SECONDI} flusso={voce.flusso} onFerma={voce.tocca} onScarta={onAnnulla} /></div>}
    {fondo && !voce.registra && !occupato && !voce.errore && <p className="text-balance text-center text-[13px] leading-snug text-muted-foreground [@media(max-height:560px)]:hidden">{t("Per esempio: «Domani Luca e Andrea da Rossi, dalle 8 alle 12»")}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant={fondo && !voce.registra ? "default" : voce.registra ? "destructive" : "scelta"}
        className={cn("h-12 min-w-40 flex-[2] rounded-xl px-4 text-base font-semibold [&_svg]:size-5", voce.registra && "bg-red-600 text-white hover:bg-red-700")}
        disabled={occupato || (!pronto && !voce.registra)} onClick={voce.tocca}>
        {occupato ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : voce.registra ? <Check aria-hidden="true" /> : <Mic aria-hidden="true" />}
        {voce.registra ? t("Ho finito") : voce.trascrive ? t("Un attimo, scrivo…") : voce.avviando ? t("Avvio…") : fondo ? t("Dillo a voce") : t("Correggi a voce")}
      </Button>
    </div>
  </div>;
}
