import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { esiti, scriviStati, tuttiEsiti, type Esito } from "./esiti";

/** Segna l'esito sull'appuntamento, con gli stessi stati del Calendario. La trattativa non si sposta. */
export function SegnaEsito({ appuntamento, stato, trattativa, nome, segnato, salva, bloccato, occupa }: {
  appuntamento: string | null; stato: string | null; trattativa?: string | null; nome: string; segnato?: Esito; salva: (esito: Esito | null) => void;
  /** Per chi salva anche più righe insieme: un salvataggio alla volta. */
  bloccato?: boolean; occupa?: (occupato: boolean) => void;
}) {
  const [salvando, aspetta] = useState(false);
  const attesa = salvando || !!bloccato;
  // L'errore vale finché l'esito resta quello: se poi viene salvato in altro modo, sparisce.
  const [errore, segnala] = useState<{ esito: string; testo: string } | null>(null);
  if (!appuntamento) return trattativa
    ? <Link to={"/admin/marketing/opportunita?apri=" + trattativa} title="Non c’è un appuntamento in calendario: l’esito si segna nella trattativa"
      className="rounded text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Apri trattativa</Link>
    : <>—</>;

  async function scrivi(nuovo: Esito | null) {
    aspetta(true);
    occupa?.(true);
    segnala(null);
    const prima = stato ?? "confermato";
    const { salvati, blocco } = await scriviStati([{ id: appuntamento!, da: segnato ?? prima, a: nuovo ?? prima }]);
    aspetta(false);
    occupa?.(false);
    if (!salvati.size) segnala({ esito: segnato ?? "", testo: blocco ?? "Non salvato" });
    else salva(nuovo);
  }

  return (
    <span className="flex flex-wrap items-center gap-1">
      {segnato ? <>
        <span role="status">{esiti[segnato]}</span>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={attesa} aria-label={"Annulla l’esito: " + nome} onClick={() => void scrivi(null)}>Annulla</Button>
      </> : tuttiEsiti.map((e) => (
        <Button key={e} type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={attesa} aria-label={esiti[e] + ": " + nome} onClick={() => void scrivi(e)}>{esiti[e]}</Button>
      ))}
      {errore?.esito === (segnato ?? "") && <span role="alert" className="text-xs text-destructive">{errore.testo}</span>}
    </span>
  );
}
