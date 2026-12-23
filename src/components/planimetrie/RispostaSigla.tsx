import { useState } from "react";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import type { VerificaLettura } from "../../../shared/planimetrie/letturaTipi.ts";
import { chiarisciSigla, nomeSanitario, oggettoDellaSigla, risposteSigla } from "../../../shared/planimetrie/sigleDaChiarire.ts";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** «Cosa c'è qui?»: un tocco disegna l'oggetto al posto del riquadro e chiude la domanda. */
export function RispostaSigla({ verifica, documento, onRisposta, disabilitata }: {
  verifica: VerificaLettura; documento: Planimetria; onRisposta: (nuovo: Planimetria) => void; disabilitata?: boolean;
}) {
  const t = useT();
  const [errore, setErrore] = useState<string | null>(null);
  if (!verifica.sigla) return null;
  const disegnato = oggettoDellaSigla(documento, verifica)?.tipo;
  const rispondi = (tipo: string | null) => {
    try {
      setErrore(null);
      onRisposta(chiarisciSigla(documento, verifica.id, tipo));
    } catch (e) { setErrore(e instanceof Error ? e.message : t("Verifica non registrata.")); }
  };
  const bottone = (nome: string, tipo: string | null) => <Button key={tipo ?? "nessuno"} type="button" size="sm" disabled={disabilitata}
    variant={tipo && tipo === disegnato ? "secondary" : "outline"} aria-pressed={!!tipo && tipo === disegnato} className="h-9 px-3 text-xs max-sm:h-10" onClick={() => rispondi(tipo)}>{nome}</Button>;
  return <div className="space-y-1.5">
    <div role="group" aria-label={t("Cosa c’è nel riquadro")} className="flex flex-wrap gap-1.5">
      {risposteSigla(verifica.sigla).map(tipo => bottone(t(nomeSanitario(tipo)), tipo))}
      {bottone(t("Nessuno di questi"), null)}
    </div>
    <p className="text-[11px] text-muted-foreground">{t("Se è altro, scegli «Nessuno di questi»: il riquadro sparisce e puoi aggiungere l’oggetto dal catalogo.")}</p>
    {errore && <p role="alert" className="text-xs text-red-700">{errore}</p>}
  </div>;
}
