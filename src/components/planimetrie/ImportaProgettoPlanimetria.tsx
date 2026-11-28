import { useEffect, useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useCreaPlanimetria } from "@/lib/planimetrie/archivio";
import { leggiProgettoModificabile } from "@/lib/planimetrie/progettoModificabile";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";

export function ImportaProgettoPlanimetria({ companyId, datiEconomici }: { companyId: string; datiEconomici: boolean }) {
  const t = useT();
  const crea = useCreaPlanimetria();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const inCorso = useRef(false);
  const attivo = useRef(true);
  const [caricamento, setCaricamento] = useState(false);
  useEffect(() => {
    attivo.current = true;
    return () => { attivo.current = false; };
  }, []);

  const importa = async (file: File) => {
    if (inCorso.current) return;
    inCorso.current = true;
    setCaricamento(true);
    try {
      const risultato = leggiProgettoModificabile(await file.text(), companyId, datiEconomici);
      if (!attivo.current) return;
      const { documento, tavoleDaRicollegare, allegatiUrbanistici, prezziEsclusi } = risultato;
      const titolo = documento.titolo?.trim() || file.name.replace(/\.json$/i, "").trim() || t("Progetto importato");
      const note = [
        tavoleDaRicollegare && t("Tavole da ricollegare nell’azienda corrente: {n}.", { n: tavoleDaRicollegare }),
        allegatiUrbanistici && t("Allegati urbanistici da ricollegare alla nuova pianta: {n}.", { n: allegatiUrbanistici }),
        prezziEsclusi && t("Listino e prezzi delle lavorazioni richiedono il permesso di modifica dei preventivi."),
      ].filter(Boolean).join(" ");
      const nota = [t("Importato da progetto modificabile"), note].filter(Boolean).join(". ");
      const id = await crea.mutateAsync({ companyId, documento, titolo, origine: "importazione", nota });
      if (!attivo.current) return;
      toast.success(t("Progetto importato"), { description: note || undefined });
      const livello = documento.livelli.find(l => l.proposte.length) ?? documento.livelli[0];
      const proposta = livello?.proposte[0];
      navigate(percorsiPlanimetrie.pianta(id, livello?.id, proposta ? `progetto:${proposta.id}` : "fatto"));
    } catch (errore) {
      if (attivo.current) toast.error(t("Importazione non riuscita"), { description: messaggioErrore(errore) });
    } finally {
      inCorso.current = false;
      if (attivo.current) setCaricamento(false);
    }
  };

  return <>
    <Button type="button" variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={caricamento} onClick={() => input.current?.click()}>
      {caricamento ? <Loader2 className="animate-spin" /> : <Upload />}{t("Importa progetto")}
    </Button>
    <input ref={input} type="file" accept=".json,application/json" hidden aria-label={t("File del progetto modificabile")} onChange={e => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = "";
      if (file) void importa(file);
    }} />
  </>;
}
