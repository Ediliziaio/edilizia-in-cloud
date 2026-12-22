import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTogliFeste } from "@/hooks/useHrFestivita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Pulsanti in fondo alle finestre del calendario. «Togli» chiede conferma qui, senza aprire un'altra finestra. */
export function PiedeFesta({ righe, ogniAnno = false, onClose, salva }: { /** Le righe da togliere; vuoto se si sta aggiungendo. */ righe: string[]; /** Una festa che si ripete sparisce da tutti gli anni: lo si dice prima. */ ogniAnno?: boolean; onClose: () => void; /** Manca quando c'è solo da togliere. */ salva?: { pronto: boolean; inCorso: boolean } }) {
  const t = useT();
  const togli = useTogliFeste();
  const [conferma, setConferma] = useState(false);
  const fermo = togli.isPending || !!salva?.inCorso;

  if (conferma) return <div className="flex flex-wrap items-center justify-end gap-2">
    <p className="mr-auto text-sm font-medium" role="alert">{ogniAnno ? t("La togli per tutti gli anni?") : t("La togli dal calendario?")}</p>
    <Button type="button" variant="outline" disabled={fermo} onClick={() => setConferma(false)}>{t("No")}</Button>
    <Button type="button" variant="destructive" disabled={fermo} onClick={() => togli.mutate(righe, { onSuccess: onClose })}>
      {togli.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Sì, togli")}
    </Button>
  </div>;

  return <div className="flex flex-wrap items-center justify-end gap-2">
    {righe.length > 0 && <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive" disabled={fermo} onClick={() => setConferma(true)}>{t("Togli")}</Button>}
    <Button type="button" variant="outline" disabled={fermo} onClick={onClose}>{salva ? t("Annulla") : t("Chiudi")}</Button>
    {salva && <Button type="submit" disabled={fermo || !salva.pronto}>{salva.inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Salva")}</Button>}
  </div>;
}
