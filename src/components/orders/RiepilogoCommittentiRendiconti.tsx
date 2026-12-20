/**
 * «Per committente»: cosa è già fatturato e cosa no, senza aprire ogni commessa.
 * Una riga per committente (si apre sulle commesse), totale in testa. Un click su un numero filtra l'elenco.
 */
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import {
  riepilogoPerCommittente, totaleRiepilogo, NOME_SENZA_COMMITTENTE,
  type Conti, type RigaInput, type Situazione,
  type FiltroFatturazione,
} from "@/lib/rendiconti/riepilogoCommittenti";

/** `chiave` null = tutti i committenti (riga del totale); altrimenti la chiave del gruppo (`chiaveCommittente`). */
export interface FiltroCommittente { chiave: string | null; orderId?: string; situazione: FiltroFatturazione }

const COLONNE: Array<{ s: Situazione; titolo: string }> = [
  { s: "bozza", titolo: "In bozza" },
  { s: "da_sal", titolo: "Da mettere nel rendiconto" },
  { s: "nel_sal", titolo: "Nel rendiconto, da fatturare" },
  { s: "fatturato", titolo: "Fatturato" },
];

export function RiepilogoCommittentiRendiconti({ righe, mostraImporti, onFiltra }: {
  righe: RigaInput[];
  mostraImporti: boolean;
  onFiltra?: (f: FiltroCommittente) => void;
}) {
  const tr = useT();
  const [aperti, setAperti] = useState<Set<string>>(new Set());
  const committenti = useMemo(() => riepilogoPerCommittente(righe), [righe]);
  const totale = useMemo(() => totaleRiepilogo(committenti), [committenti]);

  if (committenti.length === 0) {
    return <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">{tr("Nessun rendiconto da raggruppare")}</p>;
  }

  const alterna = (k: string) => setAperti((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  // Il clic porta all'elenco con ESATTAMENTE le righe contate qui: «Totale» = tutti tranne gli annullati.
  const num = (c: Conti, s: Situazione | "tutti" | "da_fatturare", base?: Omit<FiltroCommittente, "situazione">) => {
    const f: FiltroCommittente | undefined = base && { ...base, situazione: s === "tutti" ? "validi" : s };
    const n = s === "tutti" ? c.interventi : s === "da_fatturare" ? c.daFatturareN : c.conteggi[s];
    const euro = s === "tutti" ? c.totale : s === "da_fatturare" ? c.daFatturare : c.importi[s];
    const testo = mostraImporti ? formatCurrency(euro) : String(n);
    const vuoto = n === 0;
    const classe = cn("tabular-nums", vuoto && "text-muted-foreground/50", s === "da_fatturare" && !vuoto && "font-semibold text-amber-700 dark:text-amber-400");
    if (!f || !onFiltra || vuoto) return <span className={classe}>{vuoto ? "–" : testo}</span>;
    return (
      <button type="button" className={cn(classe, "rounded px-1 hover:bg-muted hover:underline")} onClick={() => onFiltra(f)}
        aria-label={tr("Mostra nell'elenco: {n} rendiconti", { n })}>
        {testo}
        {mostraImporti && <span className="ml-1 text-[10px] text-muted-foreground">({n})</span>}
      </button>
    );
  };

  const barra = (c: Conti) => (
    <div className="flex items-center gap-1.5">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full bg-emerald-500" style={{ width: `${c.percFatturata}%` }} />
      </div>
      <span className="w-9 text-right text-xs tabular-nums" aria-label={tr("Fatturato al {p}%", { p: c.percFatturata })}>{c.percFatturata}%</span>
    </div>
  );

  const celle = (c: Conti, base: Omit<FiltroCommittente, "situazione">) => (
    <>
      <td className="px-2 py-1 text-right">{num(c, "tutti", base)}</td>
      {COLONNE.map(({ s }) => <td key={s} className="px-2 py-1 text-right">{num(c, s, base)}</td>)}
      <td className="bg-amber-50/60 px-2 py-1 text-right dark:bg-amber-950/20">{num(c, "da_fatturare", base)}</td>
      <td className="px-2 py-1">{barra(c)}</td>
    </>
  );

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-xs">
        <caption className="sr-only">{tr("Rendiconti per committente: cosa è fatturato e cosa no")}</caption>
        <thead className="bg-slate-50 text-[11px] text-slate-500">
          <tr>
            <th scope="col" className="min-w-[14rem] px-2 py-1.5 text-left font-medium">{tr("Committente")}</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">{mostraImporti ? tr("Totale") : tr("Interventi")}</th>
            {COLONNE.map(({ s, titolo }) => <th scope="col" key={s} className="px-2 py-1.5 text-right font-medium">{tr(titolo)}</th>)}
            <th scope="col" className="px-2 py-1.5 text-right font-medium text-foreground">{tr("Da fatturare")}</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">{tr("Fatturato")} %</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t bg-muted/30 font-medium">
            <td className="px-2 py-1">{tr("Totale")} · {committenti.length}</td>
            {celle(totale, { chiave: null })}
          </tr>
          {committenti.map((c) => {
            const k = c.chiave;
            const aperto = aperti.has(k);
            return (
              <Fragment key={k}>
                <tr className="border-t hover:bg-muted/20">
                  <td className="px-2 py-1">
                    <button type="button" className="flex items-center gap-1 text-left font-medium" aria-expanded={aperto} onClick={() => alterna(k)}>
                      {aperto ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                      <span>{c.nome === NOME_SENZA_COMMITTENTE ? tr(NOME_SENZA_COMMITTENTE) : c.nome}</span>
                      <span className="text-xs font-normal text-muted-foreground">({c.commesse.length})</span>
                    </button>
                    {c.senzaPrezzo > 0 && <span className="ml-5 text-[11px] text-destructive">{c.senzaPrezzo === 1 ? tr("1 riga senza prezzo") : tr("{n} righe senza prezzo", { n: c.senzaPrezzo })}</span>}
                  </td>
                  {celle(c, { chiave: c.chiave })}
                </tr>
                {aperto && c.commesse.map((m) => (
                  <tr key={m.orderId} className="border-t bg-muted/10">
                    <td className="py-1 pl-8 pr-2">
                      {m.codice && <span className="mr-1 text-xs text-muted-foreground">{m.codice}</span>}{m.nome}
                    </td>
                    {celle(m, { chiave: c.chiave, orderId: m.orderId })}
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
