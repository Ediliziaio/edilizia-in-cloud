/**
 * L'elenco di «Da pagare» (22/12/2026): su computer una tabella con le colonne a scelta, sul
 * telefono le schede. La riga si apre sotto sé stessa: si legge e si corregge senza perdere il punto.
 */
import { Fragment } from "react";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import type { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { giorniDaOggi } from "@/lib/finance/collegamentiFinanza";
import { formatCurrency } from "@/lib/formatters";
import { dataIt } from "@/lib/scadenzario/esportaScadenzario";
import { perScadenza, type RigaRiba } from "@/lib/scadenzario/ribaFineMese";
import { cn } from "@/lib/utils";

interface Props {
  righe: RigaRiba[];
  tabella: ReturnType<typeof useTabellaAScelta<RigaRiba>>;
  telefono: boolean;
  oggi: string;
  aperta: string | null;
  onAperta: (id: string | null) => void;
  dettaglio: (r: RigaRiba) => React.ReactNode;
  /** Quello che la banca dice di una scadenza arretrata. */
  sotto: (r: RigaRiba) => React.ReactNode;
  /** Presente solo mentre si segnano pagate. */
  scelta?: { puo: (id: string) => boolean; si: (r: RigaRiba) => boolean; cambia: (ids: string[], v: boolean) => void };
  bloccato: boolean;
}

export function DaPagareElenco({ righe, tabella, telefono, oggi, aperta, onAperta, dettaglio, sotto, scelta, bloccato }: Props) {
  const t = useT();
  const ordinata = !telefono && !!tabella.ordinamento;
  const gruppi = ordinata ? [{ data: "", righe: tabella.ordina(righe), totale: 0 }] : perScadenza(righe);
  const nome = (r: RigaRiba) => r.controparte || t("Senza fornitore");
  const ritardo = (r: RigaRiba) => { const g = giorniDaOggi(r.data || null, oggi); return g !== null && g < 0 ? -g : 0; };
  const apri = (r: RigaRiba) => { if (!bloccato) onAperta(aperta === r.id ? null : r.id); };

  const spuntaGruppo = (g: { data: string; righe: RigaRiba[] }) => {
    if (!scelta) return null;
    const possibili = g.righe.filter(r => scelta.puo(r.id));
    const si = possibili.filter(scelta.si).length;
    return <Checkbox className="size-5" aria-label={t("Tutte quelle del {data}", { data: dataIt(g.data) })} disabled={!possibili.length || bloccato}
      checked={si === 0 ? false : si === possibili.length ? true : "indeterminate"} onCheckedChange={() => scelta.cambia(possibili.map(r => r.id), si < possibili.length)} />;
  };
  const spunta = (r: RigaRiba) => scelta && <Checkbox className="size-5" disabled={!scelta.puo(r.id) || bloccato}
    aria-label={t("Segna pagata: {nome}", { nome: `${r.controparte} ${r.numero}`.trim() })}
    checked={scelta.puo(r.id) && scelta.si(r)} onCheckedChange={c => scelta.cambia([r.id], c === true)} />;
  const daRegistrare = <Badge variant="outline" className="whitespace-nowrap border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-900/30 dark:text-amber-300">{t("Da registrare")}</Badge>;
  const freccia = (r: RigaRiba) => <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", aperta === r.id && "rotate-180")} />;
  const testaGruppo = (g: { data: string; righe: RigaRiba[]; totale: number }) => <span className="flex items-center justify-between gap-2 text-sm font-semibold">
    <span className="flex items-center gap-2">{spuntaGruppo(g)}{g.data ? dataIt(g.data) : t("Senza data")} <span className="font-normal text-muted-foreground">({g.righe.length})</span></span>
    <span className="tabular-nums">{formatCurrency(g.totale)}</span>
  </span>;

  if (telefono) return <>{gruppi.map(g => <section key={g.data} aria-label={dataIt(g.data)}>
    <h3 className="sticky top-0 z-10 border-b bg-muted px-3 py-1.5">{testaGruppo(g)}</h3>
    <ul className="divide-y">{g.righe.map(r => <li key={r.id}>
      <div className={cn("flex items-center", scelta && !scelta.puo(r.id) && "opacity-60")}>
        {scelta && <label className="flex min-h-11 cursor-pointer items-center pl-3 pr-1">{spunta(r)}</label>}
        <button type="button" disabled={bloccato} aria-expanded={aperta === r.id} onClick={() => apri(r)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-sm">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{nome(r)}</span>
            <span className="block truncate text-xs text-muted-foreground">{[r.numero && t("Fattura {numero}", { numero: r.numero }), r.modalita, r.cantiere].filter(Boolean).join(" · ") || r.lavorazione}</span>
          </span>
          <span className="shrink-0 text-right"><span className="block tabular-nums">{formatCurrency(r.residuo)}</span>{r.daRegistrare && daRegistrare}</span>
          {freccia(r)}
        </button>
      </div>
      {sotto(r)}
      {aperta === r.id && dettaglio(r)}
    </li>)}</ul>
  </section>)}</>;

  const colonne = tabella.quante + 1 + (scelta ? 1 : 0);
  const testo = (v: string, classe?: string) => <td className={cn("max-w-[16rem] truncate px-2 py-1.5", classe)} title={v}>{v || <span className="text-muted-foreground">—</span>}</td>;
  return <table className="w-full border-separate border-spacing-0 text-sm">
    <thead className="sticky top-0 z-20 bg-background text-xs text-muted-foreground [&_th]:h-9 [&_th]:whitespace-nowrap [&_th]:border-b [&_th]:px-2 [&_th]:font-medium">
      <tr>{scelta && <th scope="col" className="w-10"><span className="sr-only">{t("Scelte")}</span></th>}{tabella.teste()}<th scope="col" className="w-8"><span className="sr-only">{t("Dettagli")}</span></th></tr>
    </thead>
    <tbody>{gruppi.map(g => <Fragment key={g.data || "ordinata"}>
      {!ordinata && <tr><th scope="colgroup" colSpan={colonne} className="border-b bg-muted px-2 py-1.5 text-left">{testaGruppo(g)}</th></tr>}
      {g.righe.map(r => <Fragment key={r.id}>
        <tr onClick={() => apri(r)} className={cn("cursor-pointer hover:bg-muted/50 [&>td]:border-b", aperta === r.id && "bg-muted/50", scelta && !scelta.puo(r.id) && "opacity-60")}>
          {scelta && <td className="px-2" onClick={e => e.stopPropagation()}><span className="flex items-center">{spunta(r)}</span></td>}
          {tabella.celle({
            scadenza: <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{r.data ? dataIt(r.data) : t("Senza data")}{ritardo(r) > 0 && <span className="ml-1 text-xs text-destructive">+{ritardo(r)} {t("gg")}</span>}</td>,
            fornitore: <td className="max-w-[18rem] px-2 py-1.5"><button type="button" disabled={bloccato} aria-expanded={aperta === r.id} title={nome(r)}
              onClick={e => { e.stopPropagation(); apri(r); }} className="block max-w-full truncate rounded text-left font-medium hover:underline focus-visible:outline focus-visible:outline-2">{nome(r)}</button></td>,
            fattura: testo(r.numero, "whitespace-nowrap"),
            cantiere: testo(r.cantiere),
            lavorazione: testo(r.lavorazione),
            modalita: testo(r.modalita, "whitespace-nowrap"),
            importo: <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-muted-foreground">{formatCurrency(r.importo)}</td>,
            residuo: <td className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums">{formatCurrency(r.residuo)}</td>,
            stato: <td className="whitespace-nowrap px-2 py-1.5">{r.daRegistrare ? daRegistrare : <span className={cn("text-xs", ritardo(r) > 0 ? "text-destructive" : "text-muted-foreground")}>{t(r.stato)}</span>}</td>,
            note: testo(r.note),
          })}
          <td className="px-2">{freccia(r)}</td>
        </tr>
        {(() => { const banca = sotto(r); return banca ? <tr><td colSpan={colonne} className="border-b">{banca}</td></tr> : null; })()}
        {aperta === r.id && <tr><td colSpan={colonne} className="border-b">{dettaglio(r)}</td></tr>}
      </Fragment>)}
    </Fragment>)}</tbody>
  </table>;
}
