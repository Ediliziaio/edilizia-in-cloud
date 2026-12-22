import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Togli { domanda: string; inCorso: boolean; onTogli: () => void; /** «12 di 37…» quando ci vuole un po'. */ avanti?: string }
/** Pulsanti in fondo alle finestre del calendario. «Togli» chiede conferma qui, senza aprire un'altra finestra. */
export function PiedeFesta({ togli, onClose, salva }: { togli?: Togli; onClose: () => void; /** Manca quando c'è solo da togliere. */ salva?: { pronto: boolean; inCorso: boolean; testo?: string } }) {
  const t = useT();
  const [conferma, setConferma] = useState(false);
  const fermo = !!togli?.inCorso || !!salva?.inCorso;

  if (togli && conferma) return <div className="flex flex-wrap items-center justify-end gap-2">
    <p className="mr-auto text-sm font-medium" role="alert">{togli.domanda}</p>
    <Button type="button" variant="outline" disabled={fermo} onClick={() => setConferma(false)}>{t("No")}</Button>
    <Button type="button" variant="destructive" disabled={fermo} onClick={togli.onTogli}>
      {togli.inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{togli.inCorso && togli.avanti ? togli.avanti : t("Sì, togli")}
    </Button>
  </div>;

  return <div className="flex flex-wrap items-center justify-end gap-2">
    {togli && <Button type="button" variant="ghost" className="mr-auto text-destructive hover:text-destructive" disabled={fermo} onClick={() => setConferma(true)}>{t("Togli")}</Button>}
    <Button type="button" variant="outline" disabled={fermo} onClick={onClose}>{salva ? t("Annulla") : t("Chiudi")}</Button>
    {salva && <Button type="submit" disabled={fermo || !salva.pronto}>{salva.inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{salva.testo ?? t("Salva")}</Button>}
  </div>;
}
