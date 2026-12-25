/** L'orario: i tre che si usano sempre, a un tocco; gli altri si scrivono. */
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { orarioSbagliato } from "@/lib/programmazione/giornata";
import { orariPronti, testoOrario, type Orario } from "@/lib/programmazione/telefono";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { RIGA, RIGA_SCELTA } from "./Schermata";

export function SceltaOrario({ valore, inizioCommessa, onCambia }: { valore: Orario; inizioCommessa?: string | null; onCambia: (o: Orario) => void }) {
  const t = useT();
  const pronti = orariPronti(inizioCommessa);
  const pronto = pronti.find((o) => o.inizio === valore.inizio && o.fine === valore.fine);
  const [aMano, setAMano] = useState(!pronto);
  const nomi = { giornata: t("Tutto il giorno"), mattina: t("Mattina"), pomeriggio: t("Pomeriggio") };
  const errore = orarioSbagliato(valore);
  return <>
    <div className="grid grid-cols-2 gap-2">
      {pronti.map((o) => { const acceso = !aMano && pronto?.id === o.id; return (
        <button key={o.id} type="button" aria-pressed={acceso} className={cn(RIGA, "flex-col items-start justify-center gap-0", acceso && RIGA_SCELTA)} onClick={() => { setAMano(false); onCambia({ inizio: o.inizio, fine: o.fine }); }}>
          <span className="text-[15px] font-semibold">{nomi[o.id]}</span><span className="text-[13px] tabular-nums text-muted-foreground">{testoOrario(o)}</span>
        </button>); })}
      <button type="button" aria-pressed={aMano} className={cn(RIGA, "flex-col items-start justify-center gap-0", aMano && RIGA_SCELTA)} onClick={() => setAMano(true)}>
        <span className="text-[15px] font-semibold">{t("Altro orario")}</span><span className="text-[13px] text-muted-foreground">{t("Lo scrivi tu")}</span>
      </button>
    </div>
    {aMano && <div className="mt-3 grid grid-cols-2 gap-2">
      <label className="text-[13px] text-muted-foreground">{t("Dalle")}<Input type="time" value={valore.inizio ?? ""} onChange={(e) => onCambia({ ...valore, inizio: e.target.value || null })} className="mt-1 h-12 rounded-xl text-base text-foreground" /></label>
      <label className="text-[13px] text-muted-foreground">{t("Alle")}<Input type="time" value={valore.fine === "24:00" ? "00:00" : valore.fine ?? ""} aria-invalid={!!errore} onChange={(e) => onCambia({ ...valore, fine: e.target.value === "00:00" && valore.inizio ? "24:00" : e.target.value || null })} className="mt-1 h-12 rounded-xl text-base text-foreground" /></label>
    </div>}
    {errore && <p role="alert" className="mt-2 text-[13px] text-rose-700">{errore === "senza_inizio" ? t("Scrivi anche a che ora si comincia.") : t("L'ora di fine deve essere dopo l'inizio.")}</p>}
  </>;
}
