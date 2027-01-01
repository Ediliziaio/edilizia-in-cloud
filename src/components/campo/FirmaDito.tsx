/**
 * Firma col dito, piccola (26/11/2026): un riquadro bianco, «Cancella» e «Conferma». Restituisce un PNG ridotto
 * (al massimo 360×140) come data URL, abbastanza leggero da stare dentro una riga del database.
 */
import { useState } from "react";
import { useFirma } from "@/hooks/useFirma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function FirmaDito({ onConferma, onAnnulla }: { onConferma: (png: string) => void; onAnnulla: () => void }) {
  const t = useT();
  const [vuota, setVuota] = useState(true);

  const { riquadro, tela, cancella: cancellaFirma } = useFirma({ colore: "#0f172a", sfondo: "#fff", onTratto: () => setVuota(false) });
  const cancella = () => { cancellaFirma(); setVuota(true); };

  return (
    <div className="space-y-2">
      <canvas ref={riquadro} width={360} height={140} aria-label={t("Firma qui col dito")}
        className="h-[140px] w-full touch-none rounded-xl border bg-white" />
      <div className="flex gap-2">
        <button type="button" onClick={onAnnulla} className="min-h-11 flex-1 rounded-xl border text-sm font-semibold">{t("Annulla")}</button>
        <button type="button" onClick={cancella} className="min-h-11 flex-1 rounded-xl border text-sm font-semibold">{t("Cancella")}</button>
        <button type="button" disabled={vuota} onClick={() => tela.current && onConferma(tela.current.toDataURL("image/png"))}
          className="min-h-11 flex-1 rounded-xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">{t("Conferma")}</button>
      </div>
    </div>
  );
}
