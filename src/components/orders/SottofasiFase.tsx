// src/components/orders/SottofasiFase.tsx
import { useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, CalendarDays, CalendarRange, Layers, ListChecks, MoreHorizontal, Pencil, Plus, Scale, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { giornoLocale } from "@/lib/orders/cronoprogramma";
import type { CalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import { format, parseISO } from "date-fns";
import { dateFnsCampo, intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  dateFaseConSottofasi, fineDaGiorni, giorniFinestra, intervalloSottofase, fasiDaSpostare, pesiDaGiorni, pianoInSequenza, realeSottofase, riepilogoSottofasi, type Sottofase, type VoceSottofase,
} from "@/lib/orders/sottofasi";

export interface PianoSottofase {
  data_inizio: string | null;
  data_fine: string | null;
  giorni: number | null;
}

const breve = (d: string) => format(parseISO(d), "dd/MM", { locale: dateFnsCampo() });

/** «12/10 → 15/10 · 3 gg», o null se la sottofase non ha né date né giorni. */
export function testoPiano(s: Pick<Sottofase, "data_inizio" | "data_fine" | "giorni">): string | null {
  const i = intervalloSottofase(s);
  const parti = [i ? (i[0] === i[1] ? breve(i[0]) : `${breve(i[0])} → ${breve(i[1])}`) : null, s.giorni ? `${s.giorni} gg` : null].filter(Boolean);
  return parti.length ? parti.join(" · ") : null;
}

interface SottofasiFaseProps {
  nomeFase: string;
  sottofasi: Sottofase[];
  /** Le date previste della fase: l'editor dice se la sottofase la farà allungare. */
  dateFase?: { start_date: string | null; end_date: string | null };
  /** Se la fase è già avviata (o chiusa) e non ha ancora sottofasi: l'avanzamento che ha adesso. */
  avviata?: { percentuale: number; chiusa: boolean } | null;
  /** L'ufficio aggiunge, rinomina e toglie. */
  puoModificare: boolean;
  /** Spuntare: l'ufficio, o chi lavora sul cantiere. */
  puoSegnare: boolean;
  onSegna: (id: string, fatta: boolean) => void;
  onAggiungi: (nome: string) => void;
  onRinomina: (id: string, nome: string) => void;
  /** Date e tempo necessario della sottofase. */
  onPianifica?: (id: string, piano: PianoSottofase) => void;
  /** Il piano in fila: giorni e date calcolate di più sottofasi insieme. */
  onPianificaTutte?: (passi: Array<{ id: string } & PianoSottofase>) => void;
  /** I giorni di lavoro del cantiere; senza, conta ogni giorno. */
  calendario?: CalendarioCantiere;
  /** Il nuovo ordine delle sottofasi (id). */
  onRiordina?: (ids: string[]) => void;
  /** Insieme alla precedente invece che dopo. */
  onParallelo?: (id: string, inParallelo: boolean) => void;
  /** Le fasi che vengono dopo questa, per dire se si sovrappongono. */
  fasiDopo?: Array<{ id: string; name: string; start_date: string | null; end_date: string | null }>;
  /** Sposta di `giorni` le fasi successive (id). */
  onSpostaFasiDopo?: (giorni: number, ids: string[]) => void;
  /** I numeri della voce del computo di ogni sottofase (id sottofase); solo per chi vede i costi. */
  voci?: Map<string, VoceSottofase>;
  /** Chi vede gli importi di vendita: il venduto della voce. */
  vediVenduto?: boolean;
  /** Voci del computo di questa fase senza sottofase, e il comando che le crea. */
  vociSenzaSottofase?: number;
  onSottofasiDalleVoci?: () => void;
  /** Quante persone ci lavorano. */
  onRisorse?: (id: string, risorse: number | null) => void;
  /** Pesa le sottofasi per i loro giorni. */
  onPesa?: (pesi: Array<{ id: string; peso: number }>) => void;
  onElimina: (id: string) => void;
  /** Apre il popup della sottofase (dal popup della fase). */
  onApri?: (id: string) => void;
  className?: string;
}

/** I passi di una fase: spuntati, ne decidono l'avanzamento. */
export function SottofasiFase({
  nomeFase, sottofasi, dateFase, avviata, puoModificare, puoSegnare, onSegna, onAggiungi, onRinomina, onPianifica, onPianificaTutte, calendario, onRiordina, onParallelo, fasiDopo, onSpostaFasiDopo, voci, vediVenduto = false, vociSenzaSottofase = 0, onSottofasiDalleVoci, onRisorse, onPesa, onElimina, className, onApri
}: SottofasiFaseProps) {
  const t = useT();
  const [nuova, setNuova] = useState("");
  const [aperta, setAperta] = useState(false);
  const [inModifica, setInModifica] = useState<string | null>(null);
  const [bozza, setBozza] = useState("");
  const [inPiano, setInPiano] = useState<string | null>(null);
  // Semplice di base (31/10/2026): i comandi di una riga dietro «⋯», giorni e persone solo in «Pianifica».
  const [pianifica, setPianifica] = useState(false);
  // Con tante sottofasi: ricerca e solo quelle da fare, come nel rapportino.
  const [cerca, setCerca] = useState("");
  const [soloDaFare, setSoloDaFare] = useState(true);
  const { fatte, totale } = riepilogoSottofasi(sottofasi);
  const tante = sottofasi.length > 8;
  const pesi = pesiDaGiorni(sottofasi);
  // I giorni scritti sulle righe e non ancora salvati.
  const [giorniBozza, setGiorniBozza] = useState<Record<string, string>>({});
  const conGiorni = sottofasi.map((s) => {
    const b = giorniBozza[s.id];
    if (b === undefined) return s;
    const n = Number(b);
    return { ...s, giorni: b !== "" && Number.isInteger(n) && n >= 1 && n <= 3650 ? n : null };
  });
  const pianoAttivo = pianifica && puoModificare && !!onPianificaTutte && totale > 0;
  const piano = pianoAttivo ? pianoInSequenza(dateFase ?? { start_date: null, end_date: null }, conGiorni, giornoLocale(new Date().toISOString()), calendario?.lavorativo) : null;
  const passoDi = new Map(piano?.passi.map((p) => [p.id, p]) ?? []);
  const daSalvare = piano?.passi.filter((p) => {
    if (p.ferma) return false;
    const s = sottofasi.find((x) => x.id === p.id);
    return !s || s.data_inizio !== p.data_inizio || s.data_fine !== p.data_fine || s.giorni !== p.giorni;
  }) ?? [];
  // La fine della fase dopo il piano (o com'è adesso): se tocca le fasi dopo, si dice.
  const fineFase = [dateFase?.end_date ?? null, piano?.fine ?? null].reduce<string | null>((m, d) => (d && (!m || d > m) ? d : m), null);
  const spostamento = puoModificare ? fasiDaSpostare(fineFase, fasiDopo ?? []) : null;
  const sposta = (i: number, verso: -1 | 1) => {
    const ids = sottofasi.map((x) => x.id);
    const j = i + verso;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    onRiordina?.(ids);
  };

  if (totale === 0 && !puoModificare) return null;

  // Una fase senza sottofasi resta com'era: solo un invito discreto a dividerla.
  const dalleVoci = puoModificare && onSottofasiDalleVoci && vociSenzaSottofase >= 2 ? (
    <Button type="button" variant="outline" size="sm" className="h-8 w-fit px-2 text-xs" onClick={onSottofasiDalleVoci}>
      <ListChecks className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{t(totale === 0 ? "Dividi nelle {n} voci del computo" : "Aggiungi nelle {n} voci del computo", { n: vociSenzaSottofase })}
    </Button>
  ) : null;

  if (totale === 0 && !aperta) {
    return (
      <div className={cn("flex flex-wrap items-center gap-1", className)}>
        <Button type="button" variant="ghost" size="sm" className="h-8 w-fit px-2 text-xs text-muted-foreground" onClick={() => setAperta(true)}>
          <ListChecks className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{t("Dividi in sottofasi")}
        </Button>
        {dalleVoci}
        {dalleVoci && avviata && <span className="text-[11px] text-orange-800 dark:text-orange-300">{t("La fase è già al {pct}%: con le sottofasi l'avanzamento si calcola da quelle fatte.", { pct: avviata.percentuale })}</span>}
      </div>
    );
  }

  const aggiungi = () => {
    const nome = nuova.trim();
    if (!nome) return;
    onAggiungi(nome);
    setNuova("");
  };

  const conferma = (s: Sottofase) => {
    const nome = bozza.trim();
    setInModifica(null);
    if (nome && nome !== s.name) onRinomina(s.id, nome);
  };

  return (
    <section aria-label={t("Sottofasi di {fase}", { fase: nomeFase })} className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[13px] font-semibold">
          {t("Sottofasi")}
        </h4>
        <div className="flex items-center gap-2">
          {totale > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground" title={t("L'avanzamento della fase si calcola dalle sottofasi, pesate sull'importo")}>
              {t("{n} di {totale}", { n: fatte, totale })}
            </span>
          )}
          {puoModificare && onPianificaTutte && totale > 0 && (
            <Button type="button" size="sm" variant={pianifica ? "secondary" : "outline"} className="h-8 px-2 text-xs max-md:hidden" aria-pressed={pianifica}
              onClick={() => setPianifica(!pianifica)}>
              <CalendarRange className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{pianifica ? t("Fine") : t("Pianifica i giorni")}
            </Button>
          )}
        </div>
      </div>
      {totale === 0 && avviata && (
        <p role="note" className="text-xs font-medium text-orange-800 dark:text-orange-300">
          {avviata.chiusa
            ? t("Questa fase è chiusa. Aggiungendo sottofasi da fare la riapri, finché non sono tutte fatte.")
            : t("Questa fase è già al {pct}%. Dividendola in sottofasi, l'avanzamento si calcola da quelle fatte: segna subito quelle già completate.", { pct: avviata.percentuale })}
        </p>
      )}
      {tante && (
        <div className="flex flex-wrap items-center gap-2">
          <Input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca una sottofase…")} aria-label={t("Cerca nelle sottofasi di {fase}", { fase: nomeFase })} className="h-8 max-w-xs text-sm" />
          <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" aria-pressed={!soloDaFare} onClick={() => setSoloDaFare((v) => !v)}>
            {soloDaFare ? t("Mostra anche le fatte ({n})", { n: fatte }) : t("Solo da fare ({n})", { n: totale - fatte })}
          </Button>
        </div>
      )}
      <ul className="divide-y rounded-xl border">
        {sottofasi.map((s, i) => {
          const q = cerca.trim().toLocaleLowerCase("it-IT");
          if (q ? !s.name.toLocaleLowerCase("it-IT").includes(q) : tante && soloDaFare && s.fatta) return null;
          const p = passoDi.get(s.id);
          const testo = p ? testoPiano(p) : testoPiano(s);
          const reale = realeSottofase(s);
          const v = voci?.get(s.id);
          const euro = (n: number) => `${new Intl.NumberFormat(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" as unknown as boolean }).format(n)} €`;
          // Una riga sola di informazioni: piano, reale, lavoro dai rapportini.
          const info = [
            s.in_parallelo && i > 0 ? t("in parallelo") : null,
            testo ? `${testo}${p?.oltreLaFase ? ` · ${t("oltre la fase")}` : ""}` : null,
            s.iniziata_il && !s.fatta ? `${t("lavorata dal {data}", { data: breve(s.iniziata_il) })}${s.giorni_lavorati ? `, ${s.giorni_lavorati} gg` : ""}` : null,
          ].filter(Boolean).join(" · ");
          return (
          <li key={s.id} className="px-3 py-1.5">
            <div className="flex items-start gap-2">
              <Checkbox
                className="mt-0.5"
                checked={s.fatta}
                disabled={!puoSegnare}
                onCheckedChange={(v) => onSegna(s.id, v === true)}
                aria-label={`${s.name}: ${s.fatta ? t("fatta") : t("da fare")}`}
              />
              {inModifica === s.id ? (
                <Input
                  autoFocus
                  value={bozza}
                  aria-label={t("Nome della sottofase {nome}", { nome: s.name })}
                  onChange={(e) => setBozza(e.target.value)}
                  onBlur={() => conferma(s)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); conferma(s); }
                    else if (e.key === "Escape") setInModifica(null);
                  }}
                  className="h-8 min-w-0 flex-1 text-sm"
                />
              ) : (
                <div className="min-w-0 flex-1 text-[13px] lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-4">
                  <p className={cn("min-w-0 break-words", s.fatta && "text-muted-foreground line-through")}>
                    {onApri ? <button type="button" onClick={() => onApri(s.id)} className="rounded text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{s.name}</button> : s.name}
                    {!s.fatta && !!s.percentuale && <span className="ml-1.5 text-xs font-medium tabular-nums text-primary">{s.percentuale}%</span>}
                  </p>
                  {puoModificare && onPianifica && !s.fatta && inPiano !== s.id ? (
                    <button type="button" onClick={() => setInPiano(s.id)} aria-label={t("Date di {nome}", { nome: s.name })}
                      className={cn("block rounded text-left text-[11px] lg:text-right sm:text-xs tabular-nums hover:underline max-md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", p?.oltreLaFase ? "font-medium text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>
                      {info || t("Senza date · aggiungi")}
                    </button>
                  ) : info ? <p className={cn("text-[11px] tabular-nums lg:text-right sm:text-xs", p?.oltreLaFase ? "font-medium text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>{info}</p>
                    : onApri && !s.fatta && <p className="text-[11px] text-muted-foreground max-md:hidden lg:text-right sm:text-xs">{t("Senza date")}</p>}
                  {reale && intervalloSottofase(s) && <p className={cn("text-[11px] tabular-nums lg:col-start-2 lg:row-start-2 lg:text-right sm:text-xs", reale.scarto > 0 ? "text-rose-700" : "text-emerald-700")}>
                    {t("finita il {data}", { data: breve(reale.finita) })}{reale.scarto !== 0 ? ` (${reale.scarto > 0 ? "+" : ""}${reale.scarto} gg)` : `, ${t("in tempo")}`}
                  </p>}
                  {v && <p className="text-[11px] tabular-nums text-muted-foreground lg:col-start-1 lg:row-start-2 sm:text-xs">
                    {onApri && puoModificare ? <button type="button" className="text-primary underline decoration-dotted underline-offset-2"
                      aria-label={t("Modifica quantità di {nome}", { nome: s.name })} onClick={() => onApri(s.id)}>
                      {v.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 6 })} {v.unita}
                    </button> : `${v.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })}${v.unita ? ` ${v.unita}` : ""}`} · {v.costo > 0 ? <>{t("costo previsto {importo}", { importo: euro(v.costo) })}</> : <span className="text-orange-800 dark:text-orange-300">{t("senza costo nel listino")}</span>}
                    {vediVenduto && v.importo != null && <> · {t("venduto {importo}", { importo: euro(v.importo) })}</>}
                    {s.risorse && s.giorni ? <> · {t("{n} giorni-uomo", { n: s.risorse * s.giorni })}</> : null}
                  </p>}
                </div>
              )}
              {puoModificare && inModifica !== s.id && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground" aria-label={t("Altro per {nome}", { nome: s.name })}><MoreHorizontal className="h-4 w-4" /></Button>
                  </DropdownMenuTrigger>
                  {/* Chiudendosi il menu rimetterebbe il cursore su di sé: il campo del nome si chiuderebbe subito. */}
                  <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
                    {onPianifica && <DropdownMenuItem onClick={() => setInPiano(s.id)}><CalendarDays className="mr-2 h-3.5 w-3.5" />{t("Date e giorni")}</DropdownMenuItem>}
                    <DropdownMenuItem onClick={() => { setBozza(s.name); setInModifica(s.id); }}><Pencil className="mr-2 h-3.5 w-3.5" />{t("Rinomina")}</DropdownMenuItem>
                    {onRiordina && sottofasi.length > 1 && <>
                      <DropdownMenuItem disabled={i === 0} onClick={() => sposta(i, -1)}><ArrowUp className="mr-2 h-3.5 w-3.5" />{t("Sposta su")}</DropdownMenuItem>
                      <DropdownMenuItem disabled={i === sottofasi.length - 1} onClick={() => sposta(i, 1)}><ArrowDown className="mr-2 h-3.5 w-3.5" />{t("Sposta giù")}</DropdownMenuItem>
                    </>}
                    <DropdownMenuItem className="text-rose-700" onClick={() => onElimina(s.id)}><Trash2 className="mr-2 h-3.5 w-3.5" />{t("Elimina")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            {pianoAttivo && !p?.ferma && (
              <div className="mt-1 flex flex-wrap items-center gap-2 pl-6 text-[11px] text-muted-foreground">
                <label className="flex items-center gap-1">
                  <Input type="number" inputMode="numeric" min={1} max={3650} placeholder="—" aria-label={t("Giorni per {nome}", { nome: s.name })}
                    value={giorniBozza[s.id] ?? (s.giorni ? String(s.giorni) : "")}
                    onChange={(e) => setGiorniBozza({ ...giorniBozza, [s.id]: e.target.value })}
                    className="h-8 w-16 px-1.5 text-right text-sm tabular-nums" />{t("giorni")}
                </label>
                {onRisorse && (
                  <label className="flex items-center gap-1" title={t("Quante persone ci lavorano")}>
                    <Input type="number" inputMode="numeric" min={1} max={99} placeholder="—" aria-label={t("Persone per {nome}", { nome: s.name })}
                      defaultValue={s.risorse ?? ""} key={`${s.id}-${s.risorse ?? ""}`}
                      onBlur={(e) => {
                        const n = e.target.value === "" ? null : Number(e.target.value);
                        if (n !== null && (!Number.isInteger(n) || n < 1 || n > 99)) return;
                        if (n !== (s.risorse ?? null)) onRisorse(s.id, n);
                      }}
                      className="h-8 w-14 px-1.5 text-right text-sm tabular-nums" />{t("persone")}
                  </label>
                )}
                {onParallelo && i > 0 && (
                  <button type="button" aria-pressed={!!s.in_parallelo} aria-label={t("{nome} insieme alla precedente", { nome: s.name })}
                    onClick={() => onParallelo(s.id, !s.in_parallelo)}
                    className={cn("flex h-8 items-center gap-1 rounded-md border px-2", s.in_parallelo ? "border-orange-200 bg-orange-50 font-medium text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "border-border")}>
                    <Layers className="h-3.5 w-3.5" aria-hidden="true" />{t("Insieme alla precedente")}
                  </button>
                )}
              </div>
            )}
            {inPiano === s.id && onPianifica && (
              <PianoRiga
                sottofase={s}
                nomeFase={nomeFase}
                dateFase={dateFase}
                onAnnulla={() => setInPiano(null)}
                onSalva={(piano) => { onPianifica(s.id, piano); setInPiano(null); }}
              />
            )}
          </li>
          );
        })}
      </ul>
      {piano && (piano.passi.length > 0 || Object.keys(giorniBozza).length > 0) && (
        <RiepilogoPiano
          nomeFase={nomeFase}
          piano={piano}
          dateFase={dateFase}
          daSalvare={daSalvare.length}
          calendario={calendario}
          onSalva={() => {
            onPianificaTutte?.(daSalvare.map((p) => ({ id: p.id, data_inizio: p.data_inizio, data_fine: p.data_fine, giorni: p.giorni })));
            setGiorniBozza({});
          }}
        />
      )}
      {spostamento && spostamento.giorni > 0 && fineFase && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 px-3 py-2 text-xs font-medium text-orange-800 dark:border-orange-500/40 dark:text-orange-300">
          <span>
            {t(dateFase?.end_date && fineFase > dateFase.end_date ? "«{fase}» finirebbe il {data}: si sovrappone a {fasi}." : "«{fase}» finisce il {data}: si sovrappone a {fasi}.", { fase: nomeFase, data: breve(fineFase), fasi: spostamento.sovrapposte.map((n) => `«${n}»`).join(", ") })}
          </span>
          {onSpostaFasiDopo && (
            <Button size="sm" variant="outline" className="h-8 text-foreground" onClick={() => onSpostaFasiDopo(spostamento.giorni, spostamento.daSpostare)}>
              {t(spostamento.daSpostare.length === 1 ? "Sposta la fase successiva di {giorni} gg" : "Sposta le {n} fasi successive di {giorni} gg", { n: spostamento.daSpostare.length, giorni: spostamento.giorni })}
            </Button>
          )}
        </div>
      )}
      {dalleVoci}
      {pianoAttivo && onPesa && pesi.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs text-muted-foreground">
          <span>{t("Le sottofasi hanno tutte i giorni: una da 10 giorni può contare più di una da 1.")}</span>
          <Button size="sm" variant="outline" className="h-7" onClick={() => onPesa(pesi)}>
            <Scale className="mr-1 h-3.5 w-3.5" />{t("Pesa per giorni")}
          </Button>
        </div>
      )}
      {puoModificare && (
        <div className="flex items-center gap-2">
          <Input
            value={nuova}
            onChange={(e) => setNuova(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); aggiungi(); } }}
            placeholder={t("Aggiungi una sottofase")}
            aria-label={t("Aggiungi una sottofase a {fase}", { fase: nomeFase })}
            className="h-8 min-w-0 flex-1 text-sm"
          />
          <Button size="sm" variant="outline" className={cn(!nuova.trim() && "max-md:hidden")} onClick={aggiungi} disabled={!nuova.trim()}>
            <Plus className="mr-1 h-4 w-4" />{t("Aggiungi")}
          </Button>
        </div>
      )}
    </section>
  );
}

/** Inizio, fine e giorni di una sottofase. Inizio e giorni danno la fine; due date danno i giorni. */
function PianoRiga({ sottofase, nomeFase, dateFase, onSalva, onAnnulla }: {
  sottofase: Sottofase;
  nomeFase: string;
  dateFase?: { start_date: string | null; end_date: string | null };
  onSalva: (piano: PianoSottofase) => void;
  onAnnulla: () => void;
}) {
  const t = useT();
  const [inizio, setInizio] = useState(sottofase.data_inizio ?? "");
  const [fine, setFine] = useState(sottofase.data_fine ?? "");
  const [giorni, setGiorni] = useState(sottofase.giorni ? String(sottofase.giorni) : "");
  const n = Number(giorni);
  const giorniOk = giorni === "" || (Number.isInteger(n) && n >= 1 && n <= 3650);
  const invertite = !!inizio && !!fine && fine < inizio;

  // La fase si allarga solo se ha già delle date: senza, prende quelle della sottofase.
  const allungata = (() => {
    if (!dateFase?.start_date || !dateFase.end_date || invertite || !giorniOk) return null;
    const dopo = dateFaseConSottofasi(dateFase, [{ data_inizio: inizio || null, data_fine: fine || null, giorni: giorni ? n : null }]);
    return dopo.start_date !== dateFase.start_date || dopo.end_date !== dateFase.end_date ? dopo : null;
  })();

  const cambiaInizio = (v: string) => {
    setInizio(v);
    // Con i giorni già scritti, spostare l'inizio sposta la fine.
    if (v && Number.isInteger(n) && n >= 1 && n <= 3650 && giorni) setFine(fineDaGiorni(v, n));
  };
  const cambiaGiorni = (v: string) => {
    setGiorni(v);
    const g = Number(v);
    if (inizio && Number.isInteger(g) && g >= 1 && g <= 3650) setFine(fineDaGiorni(inizio, g));
  };
  const cambiaFine = (v: string) => {
    setFine(v);
    if (inizio && v && v >= inizio && !giorni) setGiorni(String(giorniFinestra(inizio, v)));
  };

  return (
    <div className="flex basis-full flex-wrap items-end gap-2 pb-1 pl-6">
      <label className="grid gap-0.5 text-[11px] text-muted-foreground">{t("Inizio")}
        <Input type="date" value={inizio} onChange={(e) => cambiaInizio(e.target.value)} className="h-8 w-36 text-sm" aria-label={t("Inizio di {nome}", { nome: sottofase.name })} />
      </label>
      <label className="grid gap-0.5 text-[11px] text-muted-foreground">{t("Fine")}
        <Input type="date" value={fine} min={inizio || undefined} onChange={(e) => cambiaFine(e.target.value)} className="h-8 w-36 text-sm" aria-label={t("Fine di {nome}", { nome: sottofase.name })} />
      </label>
      <label className="grid gap-0.5 text-[11px] text-muted-foreground">{t("Giorni necessari")}
        <Input type="number" inputMode="numeric" min={1} max={3650} value={giorni} onChange={(e) => cambiaGiorni(e.target.value)} className="h-8 w-24 text-sm" aria-label={t("Giorni necessari per {nome}", { nome: sottofase.name })} />
      </label>
      <Button size="sm" className="h-8" disabled={!giorniOk || invertite}
        onClick={() => onSalva({ data_inizio: inizio || null, data_fine: fine || null, giorni: giorni ? n : null })}>{t("Salva")}</Button>
      <Button size="sm" variant="ghost" className="h-8" onClick={onAnnulla}>{t("Annulla")}</Button>
      {invertite && <p role="alert" className="basis-full text-xs text-rose-700">{t("La fine è prima dell'inizio.")}</p>}
      {allungata?.start_date && allungata.end_date
        ? <p role="status" className="basis-full text-xs text-orange-800 dark:text-orange-300">{t("«{fase}» si allunga: dal {dal} al {al}. Le squadre che seguono la fase si spostano con lei.", { fase: nomeFase, dal: breve(allungata.start_date), al: breve(allungata.end_date) })}</p>
        : <p className="basis-full text-[11px] text-muted-foreground">{t("Se la sottofase esce dalle date della fase, la fase si allunga per contenerla.")}</p>}
    </div>
  );
}

/** Quanto occupano le sottofasi in fila rispetto alla fase, e cosa non torna. */
function RiepilogoPiano({ nomeFase, piano, dateFase, daSalvare, calendario, onSalva }: {
  calendario?: CalendarioCantiere;
  nomeFase: string;
  piano: ReturnType<typeof pianoInSequenza>;
  dateFase?: { start_date: string | null; end_date: string | null };
  daSalvare: number;
  onSalva: () => void;
}) {
  const t = useT();
  const fase = dateFase?.start_date && dateFase.end_date
    ? t("{dal} → {al}, {n} giorni", { dal: breve(dateFase.start_date), al: breve(dateFase.end_date), n: piano.giorniFase })
    : t("senza date: si parte da oggi");
  return (
    <div aria-label={t("Piano delle sottofasi di {fase}", { fase: nomeFase })} className={cn("space-y-1 rounded-xl border px-3 py-2 text-xs", piano.giorniInPiu > 0 && "border-orange-200 dark:border-orange-500/40")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-foreground">
          <CalendarRange className="mr-1.5 inline h-3.5 w-3.5 align-[-2px] text-muted-foreground" aria-hidden="true" />
          {piano.fine ? <>{t("In fila:")} <b className="tabular-nums">{t("dal {dal} al {al}", { dal: breve(piano.inizio), al: breve(piano.fine) })}</b></> : t("In fila: nessuna sottofase con i giorni")}
          <span className="text-muted-foreground"> · {t("fase {fase}", { fase })}</span>
        </span>
        <Button size="sm" variant="outline" className="h-8" disabled={daSalvare === 0} onClick={onSalva}>
          {piano.giorniInPiu > 0 ? t("Metti le date e allunga la fase di {n} gg", { n: piano.giorniInPiu }) : t("Metti le date")}
        </Button>
      </div>
      {piano.giorniInPiu > 0 && piano.fine && (
        <p role="alert" className="flex items-start gap-1.5 font-medium text-orange-800 dark:text-orange-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t(piano.giorniInPiu === 1 ? "1 giorno in più della fase: «{fase}» finirebbe il {data}. Accorcia una sottofase o allunga la fase." : "{n} giorni in più della fase: «{fase}» finirebbe il {data}. Accorcia una sottofase o allunga la fase.", { n: piano.giorniInPiu, fase: nomeFase, data: breve(piano.fine) })}
        </p>
      )}
      {piano.giorniInPiu === 0 && piano.giorniLiberi > 0 && (
        <p className="text-muted-foreground">{t(piano.giorniLiberi === 1 ? "Resta 1 giorno libero nella fase." : "Restano {n} giorni liberi nella fase.", { n: piano.giorniLiberi })}</p>
      )}
      {piano.senzaGiorni.length > 0 && (
        <p className="text-orange-800 dark:text-orange-300">{t("Senza giorni, restano senza date: {elenco}.", { elenco: piano.senzaGiorni.join(", ") })}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-muted-foreground">
        <span>{calendario ? t("Giorni di lavoro: niente domeniche né festività.") : t("Conta ogni giorno di calendario.")}{daSalvare > 0 && ` ${t("Le già fatte restano dove sono; le altre vanno una dopo l'altra.")}`}</span>
        {calendario && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={calendario.sabato} onChange={(e) => calendario.setSabato(e.target.checked)} className="h-3.5 w-3.5 accent-orange-600" />
            {t("Si lavora il sabato")}
          </label>
        )}
      </div>
    </div>
  );
}
