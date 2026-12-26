/**
 * «Dillo a voce»: si parla, la frase diventa testo e il percorso si compila da solo. La registrazione passa dalla stessa
 * funzione degli appunti della programmazione (permessi, limite del giorno e credito li controlla lei) e non resta in archivio.
 */
import { useCallback, useEffect, useRef } from "react";
import { Loader2, Mic, Square, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDettatura } from "@/components/silvio-commessa/useDettatura";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { PULSANTE_FONDO } from "./Schermata";

export function DilloAVoce({ companyId, pronto, onTesto }: { companyId: string; /** Persone, mezzi e cantieri sono arrivati: prima non si saprebbe riconoscerli. */ pronto: boolean; onTesto: (testo: string) => void }) {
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
    if (error || typeof testo !== "string" || !testo.trim()) throw new Error(t("Non sono riuscito a capire l'audio. Riprova, o scegli qui sotto."));
    return testo;
  }, [companyId, t]);
  const voce = useDettatura(trascrivi, onTesto);
  useEffect(() => { durata.current = voce.secondi; }, [voce.secondi]);
  if (!voce.disponibile) return null;
  const occupato = voce.avviando || voce.trascrive;
  return <section aria-label={t("Dillo a voce")} className="mb-5">
    <Button type="button" className={cn(PULSANTE_FONDO, "h-14", voce.registra && "bg-rose-700 bg-none hover:bg-rose-800")} disabled={occupato || (!pronto && !voce.registra)} onClick={voce.tocca}>
      {occupato ? <Loader2 className="mr-2 size-5 animate-spin" aria-hidden="true" /> : voce.registra ? <Square className="mr-2 size-4 fill-current" aria-hidden="true" /> : <Mic className="mr-2 size-5" aria-hidden="true" />}
      {voce.trascrive ? t("Un attimo, scrivo…") : voce.registra ? <>{t("Ho finito")}<span className="ml-2 tabular-nums opacity-90" aria-hidden="true">{Math.floor(voce.secondi / 60)}:{String(voce.secondi % 60).padStart(2, "0")}</span></> : t("Dillo a voce")}
    </Button>
    <p role="status" className="mt-2 text-center text-[13px] text-muted-foreground">{voce.registra ? t("Ti ascolto: dove, quando, chi e con che mezzo.") : <>{t("Per esempio:")} «Domani Luca e Andrea da Rossi, dalle 8 alle 12»</>}</p>
    {voce.errore && <p role="alert" className="mt-2 flex gap-2 text-[15px] text-rose-700 dark:text-rose-300"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{t(voce.errore)}</p>}
  </section>;
}
