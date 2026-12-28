import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { assegnaPipelineNuovaCommessa } from "@/lib/orders/pipelineCreazione";
import { dimenticaPipelineDaAssegnare, leggiPipelineDaAssegnare } from "@/lib/orders/pipelineDaAssegnare";

interface Props {
  azienda: string;
  /** La commessa appena creata in questa pagina ha già il suo avviso. */
  esclusa: string | null;
  /** Le pipeline sono state lette: prima non si sa se una commessa è già assegnata. */
  lette: boolean;
  /** Le commesse che una pipeline ce l'hanno già: assegnate dalla bacheca, l'avviso non serve più. */
  assegnate: Record<string, string>;
  assegna: (commessa: string, fase: string, precedente: null) => Promise<void>;
}

/** In «Nuova commessa», comunque si apra: le commesse create rimaste senza la loro pipeline. */
export function AvvisoPipelineDaAssegnare({ azienda, esclusa, lette, assegnate, assegna }: Props) {
  const t = useT();
  const [, rileggi] = useState(0);
  const [inCorso, setInCorso] = useState<string | null>(null);
  const togli = (commessa: string) => { dimenticaPipelineDaAssegnare(azienda, commessa); rileggi((n) => n + 1); };
  const righe = leggiPipelineDaAssegnare(azienda).filter((r) => r.commessa !== esclusa && !assegnate[r.commessa]);
  useEffect(() => {
    if (!lette) return;
    for (const r of leggiPipelineDaAssegnare(azienda)) if (assegnate[r.commessa]) dimenticaPipelineDaAssegnare(azienda, r.commessa);
  }, [azienda, lette, assegnate]);
  if (!lette || !righe.length) return null;
  return (
    <Alert className="border-orange-300 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40">
      <AlertTriangle className="h-4 w-4 text-orange-600" />
      <AlertDescription className="space-y-2">
        {righe.map((r) => (
          <div key={r.commessa} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 flex-1 basis-56 text-orange-900 dark:text-orange-200">
              {t("«{nome}» è stata creata, ma la sua pipeline non è assegnata.", { nome: r.nome || t("Commessa") })}
            </span>
            <span className="flex flex-wrap gap-2">
              <Button type="button" size="sm" className="min-h-11 md:min-h-9" disabled={inCorso !== null} onClick={async () => {
                setInCorso(r.commessa);
                try {
                  await assegnaPipelineNuovaCommessa(r, r.commessa, assegna);
                  togli(r.commessa);
                  toast.success(t("Pipeline assegnata alla commessa esistente"));
                } catch (e) {
                  toast.error(t("Assegnazione non completata"), { description: messaggioErrore(e) });
                } finally { setInCorso(null); }
              }}>{inCorso === r.commessa ? t("Assegnazione…") : t("Riprova assegnazione pipeline")}</Button>
              <Button asChild variant="outline" size="sm" className="min-h-11 md:min-h-9"><Link to={`/azienda/ordini/${r.commessa}`}>{t("Apri commessa")}</Link></Button>
              <Button type="button" variant="ghost" size="sm" className="min-h-11 md:min-h-9" disabled={inCorso !== null} onClick={() => togli(r.commessa)}>{t("Togli")}</Button>
            </span>
          </div>
        ))}
      </AlertDescription>
    </Alert>
  );
}
