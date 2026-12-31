import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { erroreFasciaVicini, finestreConfronto, migliorePerFascia, type Fascia } from "./fasce";
import { servizioMappa, type Ambito, type EsitoVicini, type TipoCandidato } from "./servizio";
import type { Coordinate } from "../../../../shared/mappa-operativa/calcoli";

type Opzione = { fascia: Fascia; esito: EsitoVicini };
type Props = {
  fascia: Fascia; company: string; ambito: Ambito; meta: Coordinate;
  tipo: TipoCandidato; qualifica: string; escludi?: string;
  occupato?: (valore: boolean) => void; azzera?: () => void;
  disabilitato: boolean; scegli: (opzione: Opzione) => void;
};

export function ConfrontoFasce({ fascia, company, ambito, meta, tipo, qualifica, escludi, disabilitato, scegli, occupato, azzera }: Props) {
  const t = useT();
  const [pausa, setPausa] = useState(false);
  const [margine, setMargine] = useState(10);
  const [risultati, setRisultati] = useState<Opzione[]>([]);
  const [errore, setErrore] = useState(false);
  const [attesa, setAttesa] = useState(false);
  const richiesta = useRef<AbortController | null>(null);
  useEffect(() => () => { richiesta.current?.abort(); occupato?.(false); }, [occupato]);
  const finestre = finestreConfronto(fascia, pausa);
  const confronta = async () => {
    if (attesa || disabilitato) return;
    const controller = new AbortController();
    richiesta.current = controller;
    azzera?.();
    occupato?.(true);
    setAttesa(true);
    setErrore(false);
    setRisultati([]);
    try {
      // Una sola ricerca alla volta, interrompibile, mai in background all'apertura.
      for (const periodo of finestre) {
        const esito = await servizioMappa<EsitoVicini>(company, ambito, {
          azione: "vicini", ...periodo, tipo, qualifica, meta, escludi: tipo === "vendite" ? escludi : undefined,
        }, controller.signal);
        if (controller.signal.aborted) return;
        setRisultati(prev => [...prev, { fascia: periodo, esito }]);
        if (esito.motivo === "quota" || esito.motivo === "non_configurato") break;
      }
    } catch { if (!controller.signal.aborted) setErrore(true); }
    finally { if (!controller.signal.aborted) { setAttesa(false); occupato?.(false); } }
  };
  return <section className="space-y-2 rounded-md border bg-muted/30 p-3 text-sm">
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2">{t("Margine minimo")}
        <select className="min-h-10 rounded-md border bg-background px-2" value={margine} onChange={e => { azzera?.(); setMargine(Number(e.target.value)); }}>
          {[0, 10, 15, 30].map(m => <option key={m} value={m}>{m} min</option>)}
        </select>
      </label>
      <label className="flex min-h-10 items-center gap-2">
        <input type="checkbox" disabled={attesa} checked={pausa} onChange={e => {
          azzera?.(); setPausa(e.target.checked); setRisultati([]); setErrore(false);
        }} />{t("Escludi la pausa")} 13–14
      </label>
      <Button type="button" className="min-h-10" variant="outline" disabled={attesa || disabilitato || !finestre.length}
        onClick={() => void confronta()}>{t("Confronta fasce")} ({finestre.length})</Button>
    </div>
    <p className="text-xs text-muted-foreground">{finestre.map(f => f.inizio + "–" + f.fine).join(" · ")}</p>
    <div aria-live="polite" className="grid gap-2 sm:grid-cols-3">
      {risultati.map(opzione => {
        const { fascia: f, esito } = opzione;
        const candidato = migliorePerFascia(esito, margine);
        const scaduta = !!erroreFasciaVicini(f.giorno, f.inizio, f.fine, new Date());
        return <button type="button" key={f.inizio} disabled={attesa || disabilitato || !candidato || scaduta}
          className="grid gap-1 rounded-md border bg-card p-3 text-start enabled:border-primary/50 enabled:hover:bg-accent disabled:text-muted-foreground"
          onClick={() => {
            if (!candidato || erroreFasciaVicini(f.giorno, f.inizio, f.fine, new Date())) return;
            scegli({ fascia: f, esito: { ...esito, risultati: [candidato] } });
          }}>
          <strong className="tabular-nums">{f.inizio}–{f.fine}</strong>
          {scaduta ? t("Scegli un orario successivo a quello attuale.") : candidato ? <>
            <span className="break-words">{candidato.nome}</span>
            <span>{t("{n} min stimati", {n: Math.ceil(candidato.secondi! / 60)})}</span>
            <span className="text-xs text-primary">{t("Rivedi assegnazione")}</span>
          </> : esito.metodo === "linea" ? t("Tempi stradali non disponibili.") : t("Nessuna proposta verificata")}
        </button>;
      })}
    </div>
    {attesa && <p role="status">{t("Controllo disponibilità…")} {risultati.length}/{finestre.length}</p>}
    {errore && <p role="alert">{t("Calcolo interrotto. Riprova.")}</p>}
  </section>;
}
