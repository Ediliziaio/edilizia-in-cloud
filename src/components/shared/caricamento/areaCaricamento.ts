import { cn } from "@/lib/utils";
import "./caricamento.css";

/**
 * Aspetto unico delle aree «trascina o scegli il file». È una classe e non un componente perché le aree
 * esistenti sono etichette, pulsanti o riquadri, ognuna con i suoi gestori: quelli restano dove sono.
 * Dentro ci va `FogliCaricamento`, che si apre quando il file ci passa sopra.
 */
export function areaCaricamento(sopra: boolean, className?: string) {
  return cn(
    "area-caricamento cursor-pointer rounded-2xl border-2 border-dashed text-center",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
    sopra ? "area-caricamento-sopra border-primary bg-primary/10" : "border-primary/25 bg-primary/[0.03] hover:border-primary/60 hover:bg-primary/[0.06]",
    className,
  );
}

/**
 * La versione piccola: riga «allega», quadratino «aggiungi foto», riquadro del logo. Le icone dentro prendono
 * il colore primario e si muovono al passaggio. Il rilascio dei file lo dà già `RilascioFileGlobale`.
 */
export function casellaCaricamento(className?: string) {
  return cn(
    "casella-caricamento cursor-pointer rounded-xl border-2 border-dashed border-primary/30 bg-primary/[0.04] text-foreground",
    "hover:border-primary/70 hover:bg-primary/[0.08] active:scale-[.985]",
    "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
    "disabled:pointer-events-none disabled:opacity-60",
    className,
  );
}
