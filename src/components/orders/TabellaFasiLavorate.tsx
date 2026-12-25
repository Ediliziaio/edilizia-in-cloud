// src/components/orders/TabellaFasiLavorate.tsx
import { Fragment, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { avanzamentoDaSottofasi, intervalloSottofase, percentualeDaQuantita, type Sottofase } from "@/lib/orders/sottofasi";
import { giornoLocale } from "@/lib/orders/cronoprogramma";
import { testoPiano } from "@/components/orders/SottofasiFase";
import { useIsMobile } from "@/hooks/use-mobile";
import { Input } from "@/components/ui/input";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { DatoAvanzata } from "@/components/campo/SottofasiRapportino";

export interface FaseConSottofasi {
  id: string;
  nome: string;
  /** Percentuale già registrata sulla fase, quando non è divisa in lavorazioni. */
  percentuale: number;
  sottofasi: Sottofase[];
}

interface Props {
  /** Tutte le fasi della commessa, non solo quelle lavorate oggi. */
  fasi: FaseConSottofasi[];
  /** Id delle fasi lavorate oggi: si accendono da sole scrivendo su una loro lavorazione. */
  selezionate: string[];
  onSeleziona: (id: string, selezionata: boolean) => void;
  /** Id delle sottofasi finite in questo rapportino. */
  spunte: string[];
  onSpunta: (id: string, spuntata: boolean) => void;
  /** Id delle sottofasi su cui si è lavorato oggi senza finirle. */
  lavorate: string[];
  onLavorata: (id: string, lavorata: boolean) => void;
  quantitaDi?: ReadonlyMap<string, { quantita: number; unita: string | null }>;
  avanzate: Readonly<Record<string, DatoAvanzata>>;
  onAvanzata: (id: string, dato: DatoAvanzata | null) => void;
  /** Avanzamento diretto delle fasi senza lavorazioni, per id fase. */
  percentuali: Readonly<Record<string, number>>;
  onPercentualeFase: (id: string, value: number) => void;
}

type Vista = "corso" | "tutte" | "compilate";

/**
 * Le lavorazioni del giorno nel rapportino d'ufficio (rifatta il 25/12/2026): tutte le fasi e le loro
 * lavorazioni in una tabella sola, con la ricerca. Prima si sceglieva la fase in un elenco a sinistra e solo
 * dopo comparivano le righe: con un computo lungo erano due posti da guardare per scrivere un numero. Adesso
 * si scrive sulla riga e la fase risulta lavorata da sé; il nome della fase resta un pulsante, per dire
 * «ci abbiamo lavorato» anche senza un numero.
 */
export function TabellaFasiLavorate({ fasi, selezionate, onSeleziona, spunte, onSpunta, lavorate, onLavorata, quantitaDi, avanzate, onAvanzata, percentuali, onPercentualeFase }: Props) {
  const t = useT();
  const stretto = useIsMobile(1100);
  const num = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });
  const oggi = giornoLocale(new Date().toISOString());

  const fatta = (s: Sottofase) => s.fatta || spunte.includes(s.id);
  const puntoDi = (s: Sottofase) => {
    const prima = Number(s.percentuale) || 0;
    const dato = avanzate[s.id];
    if (!dato) return prima;
    const q = quantitaDi?.get(s.id);
    if (dato.quantita && q) {
      const giaFatta = Number(s.quantita_fatta) || (q.quantita * prima) / 100;
      return Math.max(prima, percentualeDaQuantita(giaFatta + dato.quantita, q.quantita) ?? prima);
    }
    return Math.max(prima, dato.percentuale ?? 0);
  };
  const gia = (s: Sottofase, totale: number) => Number(s.quantita_fatta) || (totale * (Number(s.percentuale) || 0)) / 100;
  const resta = (s: Sottofase, q?: { quantita: number; unita: string | null }) => {
    if (!q) return 0;
    return Math.max(0, q.quantita - gia(s, q.quantita) - (spunte.includes(s.id) ? q.quantita : (avanzate[s.id]?.quantita ?? 0)));
  };
  const inRitardo = (s: Sottofase) => { const i = intervalloSottofase(s); return !fatta(s) && !!i && i[1] < oggi; };
  const compilata = (s: Sottofase) => spunte.includes(s.id) || lavorate.includes(s.id) || s.id in avanzate;

  // Le fasi accese scrivendo su una riga: si rispengono se la riga torna vuota. Quelle accese a mano restano.
  const [accese, setAccese] = useState<string[]>([]);
  const accendi = (id: string) => {
    if (selezionate.includes(id)) return;
    setAccese((x) => [...x, id]);
    onSeleziona(id, true);
  };
  const spegniSeVuota = (f: FaseConSottofasi, menoQuesta: string) => {
    if (!accese.includes(f.id) || f.sottofasi.some((s) => s.id !== menoQuesta && compilata(s))) return;
    setAccese((x) => x.filter((y) => y !== f.id));
    onSeleziona(f.id, false);
  };
  const premiFase = (f: FaseConSottofasi) => {
    setAccese((x) => x.filter((y) => y !== f.id));
    if (!selezionate.includes(f.id)) { onSeleziona(f.id, true); return; }
    // Spegnere una fase toglie anche quello che si era scritto sulle sue righe: resterebbe a schermo senza valere.
    for (const s of f.sottofasi) {
      if (spunte.includes(s.id)) onSpunta(s.id, false);
      if (lavorate.includes(s.id)) onLavorata(s.id, false);
      if (s.id in avanzate) onAvanzata(s.id, null);
    }
    if (!f.sottofasi.length && f.id in percentuali) onPercentualeFase(f.id, f.percentuale ?? 0);
    onSeleziona(f.id, false);
  };
  const premiFinita = (f: FaseConSottofasi, s: Sottofase) => {
    const si = !spunte.includes(s.id);
    onSpunta(s.id, si);
    if (si) {
      if (lavorate.includes(s.id)) onLavorata(s.id, false);
      onAvanzata(s.id, null);
      accendi(f.id);
    } else spegniSeVuota(f, s.id);
  };
  const scrivi = (f: FaseConSottofasi, s: Sottofase, dato: DatoAvanzata | null) => {
    onAvanzata(s.id, dato);
    onLavorata(s.id, !!dato);
    if (dato) accendi(f.id); else spegniSeVuota(f, s.id);
  };

  // «In corso» si decide su quello che è già salvato, non su quello che si sta scrivendo: la riga non deve
  // sparire da sotto le dita mentre si cancella un numero.
  const inCorso = (s: Sottofase) => {
    if (s.fatta) return false;
    const i = intervalloSottofase(s);
    return (Number(s.percentuale) || 0) > 0 || (Number(s.quantita_fatta) || 0) > 0 || (!!i && i[0] <= oggi);
  };
  const faseInCorso = (f: FaseConSottofasi) => !f.sottofasi.length && f.percentuale > 0 && f.percentuale < 100;
  const faseCompilata = (f: FaseConSottofasi) => selezionate.includes(f.id) && !f.sottofasi.some(compilata);
  const nInCorso = fasi.reduce((n, f) => n + f.sottofasi.filter(inCorso).length + (faseInCorso(f) ? 1 : 0), 0);
  const nTutte = fasi.reduce((n, f) => n + (f.sottofasi.length || 1), 0);
  const nCompilate = fasi.reduce((n, f) => n + f.sottofasi.filter(compilata).length + (faseCompilata(f) ? 1 : 0), 0);

  const [cerca, setCerca] = useState("");
  const [scelta, setScelta] = useState<Vista | null>(null);
  const vista: Vista = scelta ?? (nInCorso > 0 ? "corso" : "tutte");
  const compilateOra = () => fasi.flatMap((f) => [...(selezionate.includes(f.id) ? [f.id] : []), ...f.sottofasi.filter(compilata).map((s) => s.id)]);
  // Le righe compilate quando si è cambiata vista: restano lì anche se poi si svuotano.
  const [tenute, setTenute] = useState<string[]>(compilateOra);
  const cambiaVista = (v: Vista) => { setTenute(compilateOra()); setScelta(v); setCerca(""); };
  const cambiaCerca = (testo: string) => { setTenute(compilateOra()); setCerca(testo); };

  // Il testo che si sta scrivendo: «30» passa da «3», che può essere meno di quanto già fatto, e non va cancellato.
  const [bozza, setBozza] = useState<{ id: string; testo: string } | null>(null);
  const pct = (f: FaseConSottofasi) => f.sottofasi.length
    ? (avanzamentoDaSottofasi(f.sottofasi.map((s) => ({ peso: s.peso, fatta: fatta(s), percentuale: puntoDi(s) }))) ?? 0)
    : (percentuali[f.id] ?? f.percentuale ?? 0);
  const d = cerca.trim().toLocaleLowerCase();
  const visibili = fasi.flatMap((f) => {
    if (d) {
      if (f.nome.toLocaleLowerCase().includes(d)) return [{ f, righe: f.sottofasi }];
      const righe = f.sottofasi.filter((s) => s.name.toLocaleLowerCase().includes(d));
      return righe.length ? [{ f, righe }] : [];
    }
    if (vista === "tutte") return [{ f, righe: f.sottofasi }];
    const righe = f.sottofasi.filter((s) => tenute.includes(s.id) || compilata(s) || (vista === "corso" && inCorso(s)));
    return righe.length || tenute.includes(f.id) || selezionate.includes(f.id) || (vista === "corso" && faseInCorso(f)) ? [{ f, righe }] : [];
  });
  const viste = ([["corso", t("In corso"), nInCorso], ["tutte", t("Tutte"), nTutte], ["compilate", t("Compilate"), nCompilate]] as const)
    .filter(([v]) => v !== "corso" || nInCorso > 0);
  const CAMPO = cn("h-8 px-2 text-right text-[13px] tabular-nums max-sm:h-10", stretto ? "w-14" : "w-20");
  const UNITA = "w-9 shrink-0 truncate text-left text-xs text-muted-foreground";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[11rem] flex-1 sm:max-w-xs">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => cambiaCerca(e.target.value)} aria-label={t("Cerca una lavorazione")} placeholder={t("Cerca una lavorazione")}
            className="h-9 pl-8 pr-8 text-[13px]" />
          {cerca && <button type="button" aria-label={t("Pulisci ricerca")} onClick={() => cambiaCerca("")}
            className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
        </div>
        <div role="group" aria-label={t("Lavorazioni")} className="ml-auto flex rounded-lg bg-muted p-0.5 max-sm:ml-0 max-sm:w-full">
          {viste.map(([v, nome, n]) => (
            <button key={v} type="button" aria-pressed={vista === v && !d} onClick={() => cambiaVista(v)}
              className={cn("h-8 whitespace-nowrap rounded-md px-3 text-[13px] font-medium text-muted-foreground hover:text-foreground max-sm:h-10 max-sm:flex-1",
                vista === v && !d && "bg-background font-semibold text-foreground shadow-sm")}>
              {nome} <span className="tabular-nums">{n}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="max-h-[min(48dvh,430px)] overflow-y-auto rounded-lg border" role="region" aria-label={t("Fasi lavorate, tabella scorribile")} tabIndex={0}>
        <table className="w-full table-fixed border-separate border-spacing-0 text-[13px] [&_td]:border-t [&_td]:px-3 max-lg:[&_td]:px-2">
          <caption className="sr-only">{t("Quanto si è fatto oggi di ogni lavorazione")}</caption>
          <colgroup>
            <col /><col className={stretto ? "w-28" : "w-40"} />{!stretto && <><col className="w-28" /><col className="w-40" /></>}<col className={stretto ? "w-14" : "w-16"} />
          </colgroup>
          <thead className="sticky top-0 z-10 text-xs text-muted-foreground">
            <tr className="[&>th]:h-9 [&>th]:bg-muted [&>th]:px-3 [&>th]:font-semibold max-lg:[&>th]:px-2">
              <th className="text-left">{t("Lavorazione")}</th><th className="text-right"><span className="pr-[42px]">{t("Oggi")}</span></th>
              {!stretto && <><th className="text-right">{t("Già fatto")}</th><th className="text-right">{t("Resta")}</th></>}<th className="text-center">{t("Finita")}</th>
            </tr>
          </thead>
          <tbody>
            {visibili.length === 0 && <tr><td colSpan={5} className="h-20 text-center text-muted-foreground">{t("Nessuna lavorazione trovata")}</td></tr>}
            {visibili.map(({ f, righe }) => {
              const si = selezionate.includes(f.id);
              const nomeFase = (
                <button type="button" aria-pressed={si} aria-label={f.nome} title={f.nome} onClick={() => premiFase(f)}
                  className="flex min-h-9 w-full min-w-0 items-center gap-2 text-left font-semibold max-sm:min-h-11">
                  <span aria-hidden className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded border", si ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background")}>
                    {si && <Check className="h-3 w-3" />}
                  </span>
                  <span aria-hidden className="truncate">{f.nome}</span>
                </button>
              );
              if (!f.sottofasi.length) return (
                <tr key={f.id} className={cn(si && "bg-orange-50/60 dark:bg-orange-500/10")}>
                  <td>{nomeFase}</td>
                  <td><div className="flex items-center justify-end gap-1.5">
                    <Input type="number" min={0} max={100} inputMode="decimal" className={CAMPO}
                      aria-label={t("Avanzamento di {nome}", { nome: f.nome })} value={percentuali[f.id] ?? f.percentuale ?? 0} onFocus={(e) => e.target.select()}
                      onChange={(e) => { onPercentualeFase(f.id, Math.max(0, Math.min(100, Number(e.target.value) || 0))); accendi(f.id); }} />
                    <span className={UNITA}>%</span>
                  </div></td>
                  {!stretto && <><td className="text-right tabular-nums text-muted-foreground">{Number(f.percentuale) || 0}%</td>
                    <td className="text-right tabular-nums">{Math.max(0, 100 - pct(f))}%</td></>}
                  <td />
                </tr>
              );
              return (
                <Fragment key={f.id}>
                  <tr className="bg-muted/40">
                    <td colSpan={stretto ? 2 : 4}>{nomeFase}</td>
                    <td className="text-center text-xs font-semibold tabular-nums text-primary">{Math.round(pct(f))}%</td>
                  </tr>
                  {righe.map((s) => {
                    const q = quantitaDi?.get(s.id);
                    const dato = avanzate[s.id];
                    const finita = spunte.includes(s.id);
                    const piano = testoPiano(s);
                    const ritardo = inRitardo(s);
                    const manca = q ? resta(s, q) : finita ? 0 : Math.max(0, 100 - puntoDi(s));
                    const testoResta = q ? `${num(manca)} / ${num(q.quantita)} ${q.unita ?? ""}` : `${num(manca)}%`;
                    return (
                      <tr key={s.id} className={cn(compilata(s) && "bg-orange-50/60 dark:bg-orange-500/10")}>
                        <td className={cn("py-1", stretto ? "!pl-3" : "!pl-9")}>
                          <span className={cn("block", stretto ? "whitespace-normal" : "truncate", s.fatta && "text-muted-foreground")} title={s.name}>{s.name}</span>
                          {!s.fatta && stretto && <span className="block text-[11px] text-muted-foreground">{t("Resta")} {testoResta}</span>}
                          {!s.fatta && (piano || ritardo) && (
                            <span className={cn("block text-[11px]", !stretto && "truncate", ritardo ? "font-medium text-rose-700 dark:text-rose-400" : "text-muted-foreground")}>
                              {piano}{ritardo ? `${piano ? " · " : ""}${t("in ritardo")}` : ""}
                            </span>
                          )}
                        </td>
                        <td>{!s.fatta && (
                          <div className="flex items-center justify-end gap-1.5">
                            {q ? <Input type="number" inputMode="decimal" min={0} step="any" placeholder="0" className={CAMPO}
                              aria-label={t("{nome}: quantità fatta oggi", { nome: s.name })} value={dato?.quantita ?? ""}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                scrivi(f, s, e.target.value !== "" && Number.isFinite(n) && n > 0 ? { quantita: n } : null);
                              }} />
                              : <Input type="number" min={0} max={100} inputMode="decimal" className={CAMPO}
                                aria-label={t("{nome}: percentuale raggiunta oggi", { nome: s.name })} value={bozza?.id === s.id ? bozza.testo : dato?.percentuale ?? ""} onBlur={() => setBozza(null)}
                                onChange={(e) => {
                                  setBozza({ id: s.id, testo: e.target.value });
                                  const testo = e.target.value.trim();
                                  const n = Math.max(0, Math.min(100, Number(testo) || 0));
                                  scrivi(f, s, testo !== "" && n > (Number(s.percentuale) || 0) ? { percentuale: n } : null);
                                }} />}
                            <span className={UNITA} title={q?.unita ?? undefined}>{q ? q.unita ?? "" : "%"}</span>
                          </div>
                        )}</td>
                        {!stretto && <><td className="text-right tabular-nums text-muted-foreground">{s.fatta ? "" : q ? num(gia(s, q.quantita)) : `${Number(s.percentuale) || 0}%`}</td>
                        <td className={cn("truncate text-right tabular-nums", (s.fatta || manca <= 0) && "font-medium text-emerald-700 dark:text-emerald-400")}>
                          {s.fatta ? t("Già fatta") : manca <= 0 ? t("Completa") : testoResta}
                        </td></>}
                        <td className="text-center">
                          {s.fatta ? <Check role="img" aria-label={t("Già fatta")} className="mx-auto h-4 w-4 text-emerald-700 dark:text-emerald-400" /> : (
                            <button type="button" aria-pressed={finita} aria-label={t("{nome}: finita", { nome: s.name })} onClick={() => premiFinita(f, s)}
                              className={cn("my-1 inline-flex h-8 w-8 items-center justify-center rounded-md border align-middle max-sm:h-10 max-sm:w-10",
                                finita ? "border-emerald-600 bg-emerald-600 text-white" : "border-input bg-background text-muted-foreground hover:border-emerald-600 hover:text-emerald-700")}>
                              <Check className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t("Valgono quando il rapportino viene approvato, con la data di questo rapportino.")}</p>
    </div>
  );
}
