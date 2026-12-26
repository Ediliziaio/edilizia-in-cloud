/**
 * «Completa i dati» (26/12/2026): le commesse cominciate a cui manca qualcosa per avere un margine vero, ognuna col
 * collegamento al punto dove si scrive. Le più pesanti per importo stanno in cima.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/formatters";
import { datiMancanti, type AvanzamentoLavoro, type DatoMancante, type RigaEconomica } from "@/lib/marginalita/statoLavoro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

interface RigaDaCompletare extends RigaEconomica {
  id: string;
  order_code: string | null;
  description: string;
  cliente_nome: string;
}

const PRIME = 8;
const DATI: { chiave: DatoMancante; nome: string; dove: (id: string) => string }[] = [
  { chiave: "costi", nome: "Costi", dove: (id) => `/azienda/ordini/${id}?tab=costi` },
  { chiave: "inizio", nome: "Data di inizio lavori", dove: (id) => `/azienda/ordini/${id}/modifica` },
  { chiave: "avanzamento", nome: "Avanzamento lavori", dove: (id) => `/azienda/ordini/${id}?tab=cantiere` },
  { chiave: "ricavo", nome: "Ricavo", dove: (id) => `/azienda/ordini/${id}/modifica` },
];

export function CompletaDatiMargine({ righe, avanzamenti, oggi, senzaPercentuale, senzaObiettivo }: {
  righe: readonly RigaDaCompletare[];
  avanzamenti: ReadonlyMap<string, AvanzamentoLavoro>;
  oggi: string;
  senzaPercentuale: boolean;
  senzaObiettivo: boolean;
}) {
  const t = useT();
  const [scelto, setScelto] = useState<DatoMancante | null>(null);
  const [tutte, setTutte] = useState(false);
  const daCompletare = useMemo(() => righe
    .map((riga) => ({ riga, mancano: datiMancanti(riga, oggi, avanzamenti.get(riga.id)) }))
    .filter((x) => x.mancano.length > 0)
    .sort((a, b) => Number(b.riga.preventivo_totale ?? 0) - Number(a.riga.preventivo_totale ?? 0)), [righe, avanzamenti, oggi]);
  const presenti = DATI.map((d) => ({ ...d, n: daCompletare.filter((x) => x.mancano.includes(d.chiave)).length })).filter((d) => d.n > 0);
  // Se l'ultimo dato di quel tipo è stato completato la scelta non deve lasciare l'elenco vuoto.
  const attivo = presenti.some((d) => d.chiave === scelto) ? scelto : null;
  const elenco = attivo ? daCompletare.filter((x) => x.mancano.includes(attivo)) : daCompletare;
  const visibili = tutte ? elenco : elenco.slice(0, PRIME);
  if (daCompletare.length === 0 && !senzaPercentuale && !senzaObiettivo) return null;

  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400">
        <span className="inline-flex items-center gap-2"><ListChecks aria-hidden="true" className="h-4 w-4 text-orange-600" />{t("Completa i dati")}
          {daCompletare.length > 0 && <span className="rounded bg-orange-100 px-1.5 text-xs text-orange-800">{daCompletare.length}</span>}</span>
        <span className="text-xs font-normal text-muted-foreground group-open:hidden">{t("Mostra")}</span>
        <span className="hidden text-xs font-normal text-muted-foreground group-open:inline">{t("Nascondi")}</span>
      </summary>
      <div className="space-y-3 border-t p-3">
        {(senzaPercentuale || senzaObiettivo) && <p className="text-xs text-muted-foreground">
          {senzaPercentuale && t("La percentuale per affitto, ufficio e costi fissi non è impostata.")}{" "}
          {senzaObiettivo && t("Il margine obiettivo non è impostato: vale il 10%.")}{" "}
          <Link to="/azienda/impostazioni/margini" className="font-medium text-primary underline-offset-2 hover:underline">{t("Apri le impostazioni")}</Link>
        </p>}
        {daCompletare.length > 0 && <>
          <p className="text-xs text-muted-foreground">{t("Commesse già iniziate a cui manca un dato: senza, il margine non si calcola o resta provvisorio.")}</p>
          <div role="group" aria-label={t("Completa i dati")} className="flex flex-wrap gap-1.5">
            {[{ chiave: null, nome: "Tutte", n: daCompletare.length }, ...presenti].map((d) => (
              <Button key={d.chiave ?? "tutte"} type="button" variant="outline" size="sm" aria-pressed={attivo === d.chiave}
                className={cn("h-8 rounded-lg px-2.5 text-xs shadow-none max-md:h-11", attivo === d.chiave && "border-orange-200 bg-orange-50 text-[color:var(--blu)] dark:text-white")}
                onClick={() => { setScelto(d.chiave); setTutte(false); }}>{t(d.nome)} <span className="tabular-nums text-muted-foreground">{d.n}</span></Button>
            ))}
          </div>
          <ul aria-label={t("Completa i dati")} className="divide-y rounded-lg border">
            {visibili.map(({ riga, mancano }) => (
              <li key={riga.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{riga.order_code ? `#${riga.order_code} · ` : ""}{riga.description || t("Commessa")}</p>
                  <p className="truncate text-xs text-muted-foreground">{[riga.cliente_nome, Number(riga.preventivo_totale ?? 0) > 0 && formatCurrency(Number(riga.preventivo_totale))].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex flex-wrap gap-x-3">
                  {DATI.filter((d) => mancano.includes(d.chiave)).map((d) => (
                    <Link key={d.chiave} to={d.dove(riga.id)} aria-label={`${t(d.nome)} · ${riga.order_code ?? riga.description}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline max-md:min-h-11">{t(d.nome)}<ArrowRight aria-hidden="true" className="h-3 w-3" /></Link>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {elenco.length > visibili.length && <Button type="button" variant="ghost" size="sm" className="text-xs max-md:h-11" onClick={() => setTutte(true)}>{t("Mostra altre {n}", { n: elenco.length - visibili.length })}</Button>}
        </>}
      </div>
    </details>
  );
}
