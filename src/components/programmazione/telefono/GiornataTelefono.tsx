/**
 * La giornata sul telefono (25/12/2026): i giorni in fila, i lavori uno sotto l'altro, chi è libero. Il tabellone del
 * computer qui era lungo dieci schermate, con 241 pulsanti troppo piccoli. Si tocca un lavoro e si apre lì, con quello che serve.
 */
import { codiceSotto, nomeLavoro } from "./titoloLavoro";
import { PaginaLavoro } from "./PaginaLavoro";
import type { CosaCambiare } from "./usePaginaLavoro";
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { CalendarDays, Copy, ChevronRight, Send, TriangleAlert, Truck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/programmazione/trascina";
import { coloreIntervento } from "@/components/programmazione/aspetto";
import { conteggi, spostaGiorno, type Avviso, type CommessaGiorno, type EsternoGiorno, type Giornata, type Intervento, type MezzoGiorno, type PersonaGiorno } from "@/lib/programmazione/giornata";
import { testoOrario } from "@/lib/programmazione/telefono";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const data = (g: string, o: Intl.DateTimeFormatOptions) => new Date(`${g}T12:00:00Z`).toLocaleDateString(intlCampo(), { ...o, timeZone: "UTC" });

/** Dal giorno prima a due settimane avanti: per il resto c'è «Un'altra data». */
export function StrisciaGiorni({ giorno, oggi, onGiorno }: { giorno: string; oggi: string; onGiorno: (g: string) => void }) {
  const t = useT();
  const striscia = useRef<HTMLDivElement>(null);
  const da = giorno < oggi ? spostaGiorno(giorno, -1) : spostaGiorno(oggi, -1);
  const giorni = Array.from({ length: 15 }, (_, n) => spostaGiorno(da, n));
  if (!giorni.includes(giorno)) giorni.push(giorno);
  useEffect(() => { const s = striscia.current, b = s?.querySelector<HTMLElement>('[aria-current="date"]'); if (s && b) s.scrollLeft = b.offsetLeft - s.clientWidth / 2 + b.offsetWidth / 2; }, [giorno]);
  return <div className="flex items-stretch gap-2">
    <div ref={striscia} role="group" aria-label={t("Scegli il giorno")} className="relative flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none]">
      {giorni.map((g) => { const qui = g === giorno; return (
        <button key={g} type="button" aria-current={qui ? "date" : undefined} aria-label={data(g, { weekday: "long", day: "numeric", month: "long" })} onClick={() => onGiorno(g)}
          className={cn("flex h-14 w-[3.25rem] shrink-0 flex-col items-center justify-center rounded-xl border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", qui && "border-primary bg-primary text-primary-foreground")}>
          <span className={cn("text-xs", !qui && (g === oggi ? "font-semibold text-primary" : "text-muted-foreground"))}>{g === oggi ? t("Oggi") : data(g, { weekday: "short" })}</span>
          <span className="text-[17px] font-bold leading-tight tabular-nums">{Number(g.slice(8))}</span>
        </button>); })}
    </div>
    <label className="relative flex h-14 w-12 shrink-0 items-center justify-center rounded-xl border bg-card">
      <CalendarDays className="size-5" aria-hidden="true" /><span className="sr-only">{t("Un'altra data")}</span>
      <Input type="date" value={giorno} onChange={(e) => { if (e.target.value) onGiorno(e.target.value); }} onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* il browser apre il suo */ } }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </label>
  </div>;
}

/** L'avviso più importante di una scheda, a parole. Il resto si vede controllando prima di pubblicare. */
function avvisoDi(i: Intervento, avvisi: Avviso[], nome: (id: string) => string, t: ReturnType<typeof useT>): string | null {
  const a = (tipo: Avviso["tipo"]) => avvisi.find((x) => x.tipo === tipo && ("interventi" in x ? x.interventi.includes(i.id) : x.interventoId === i.id));
  const orario = a("orario"); if (orario) return t("Orario da correggere");
  const assente = a("assente"); if (assente?.tipo === "assente") return t("{nome} quel giorno è assente", { nome: nome(assente.personaId) });
  const doppio = a("doppio_persona"); if (doppio?.tipo === "doppio_persona") return t("{nome} alla stessa ora è anche altrove", { nome: nome(doppio.personaId) });
  const documenti = a("documenti"); if (documenti?.tipo === "documenti") return t("{nome} ha i documenti scaduti", { nome: nome(documenti.personaId) });
  const mancano = a("mancano"); if (mancano?.tipo === "mancano") return mancano.mancano === 1 ? t("Manca 1 persona") : t("Mancano {n} persone", { n: mancano.mancano });
  return a("doppio_mezzo") ? t("Il mezzo serve anche altrove") : null;
}

export function GiornataTelefono({ giorno, oggi, onGiorno, giornata, lavori, persone, personaDi, mezzoDi, esternoDi, commessaDi, avvisi, modificabile, evidenzia, stato, pubblica, avviso, prossimi, fineLavori, aperto, onApri, onChiudi, onProgramma, onCopia, onRipeti, onCambia, onSposta, onTogli, onDettagli }: {
  giorno: string;
  oggi: string;
  onGiorno: (g: string) => void;
  giornata: Giornata | null;
  /** Le schede da mostrare: senza i passaggi in magazzino, che stanno dentro il loro cantiere. */
  lavori: Intervento[];
  persone: PersonaGiorno[];
  personaDi: Map<string, PersonaGiorno>;
  mezzoDi: Map<string, MezzoGiorno>;
  esternoDi: Map<string, EsternoGiorno>;
  commessaDi: Map<string, CommessaGiorno>;
  avvisi: Avviso[];
  modificabile: boolean;
  /** La scheda appena salvata. */
  evidenzia: string | null;
  stato: ReactNode;
  /** C'è qualcosa che gli operai non vedono ancora. */
  pubblica: { onClick: () => void; inCorso: boolean; /** L'avevano già ricevuta: qualcosa è cambiato dopo. */ dopo: boolean } | null;
  avviso?: ReactNode;
  /** I prossimi giorni di lavoro, dal primo. */
  prossimi: string[];
  fineLavori: (i: Intervento) => string | null;
  /** Il lavoro aperto a tutto schermo. */
  aperto: string | null;
  onApri: (id: string) => void;
  onChiudi: () => void;
  onProgramma: () => void;
  /** Riporta qui la giornata di un altro giorno. */
  onCopia: () => void;
  onRipeti: (i: Intervento, quanti: number | "fine") => void;
  onCambia: (id: string, cosa: CosaCambiare) => void;
  onSposta: (id: string) => void;
  onTogli: (i: Intervento) => void;
  onDettagli: (id: string) => void;
}) {
  const t = useT();
  // Un dito di lato cambia giorno, come nel calendario del telefono. Dal bordo no: lì è il gesto per tornare indietro.
  const dito = useRef<{ x: number; y: number } | null>(null);
  const [verso, setVerso] = useState<{ giorno: string; avanti: boolean } | null>(null);
  const giu = (e: TouchEvent) => { const p = e.touches[0]; dito.current = e.touches.length === 1 && p.clientX > 28 && p.clientX < window.innerWidth - 28 ? { x: p.clientX, y: p.clientY } : null; };
  const su = (e: TouchEvent) => {
    const da = dito.current; dito.current = null;
    if (!da) return;
    const dx = e.changedTouches[0].clientX - da.x, dy = e.changedTouches[0].clientY - da.y;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 2) return;
    const g = spostaGiorno(giorno, dx < 0 ? 1 : -1);
    setVerso({ giorno: g, avanti: dx < 0 }); onGiorno(g);
  };
  const nome = (id: string) => personaDi.get(id)?.nome ?? t("Una persona");
  const vuoto = (i: Intervento) => !i.persone.length && !i.esterni?.length;
  const pronti = lavori.filter((i) => !vuoto(i)), scoperti = lavori.filter(vuoto);
  const presi = giornata ? conteggi(giornata).persone : new Map<string, number>();
  const liberi = persone.filter((p) => !p.assenza && p.ruolo !== "altro" && !presi.get(p.id));
  const assenti = persone.filter((p) => p.assenza && p.ruolo !== "altro");

  const dati = (i: Intervento) => {
    const chi = [...i.persone.map(nome), ...(i.esterni ?? []).map((id) => esternoDi.get(id)?.nome ?? t("Squadra esterna"))];
    const mezzi = i.mezzi.map((id) => mezzoDi.get(id)?.nome).filter(Boolean).join(", ");
    const orario = testoOrario(i) || (i.momento === "prima" ? t("Prima del cantiere") : i.momento === "dopo" ? t("Dopo il cantiere") : t("In giornata"));
    return { chi: chi.join(", "), mezzi, orario, problema: avvisoDi(i, avvisi, nome, t) };
  };
  const scheda = (i: Intervento) => {
    const { chi, mezzi, orario, problema } = dati(i), sotto = [codiceSotto(i.titolo, i.codice), i.indirizzo].filter(Boolean).join(" · ");
    return <li key={i.id} className={cn("overflow-hidden rounded-2xl border bg-card transition-shadow", evidenzia === i.id && "ring-2 ring-primary")} data-lavoro={i.id}>
      <button type="button" onClick={() => onApri(i.id)} className="flex w-full items-start gap-3 p-3 text-left active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span aria-hidden="true" className="mt-0.5 w-1 shrink-0 self-stretch rounded-full" style={{ backgroundColor: coloreIntervento(i) }} />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block text-[13px] font-medium tabular-nums text-muted-foreground">{orario}</span>
          <span className="line-clamp-2 text-base font-semibold leading-snug">{nomeLavoro(i.titolo, i.codice)}</span>
          {sotto && <span className="block truncate text-[13px] text-muted-foreground">{sotto}</span>}
          <span className={cn("block text-[15px]", !chi && "font-semibold text-orange-800 dark:text-orange-300")}>{chi || t("Manca chi ci va")}</span>
          {mezzi && <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Truck className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{mezzi}</span></span>}
          {problema && <span className="flex items-start gap-1.5 text-[13px] text-orange-800 dark:text-orange-300"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{problema}</span>}
        </span>
        <ChevronRight className="size-5 shrink-0 self-center text-muted-foreground" aria-hidden="true" />
      </button>
      {vuoto(i) && modificabile && <div className="px-3 pb-3"><Button type="button" variant="outline" className="h-11 w-full text-[15px]" onClick={() => onCambia(i.id, "chi")}><UserPlus className="mr-2 size-4" aria-hidden="true" />{t("Scegli chi ci va")}</Button></div>}
    </li>;
  };

  const qui = aperto ? giornata?.interventi.find((i) => i.id === aperto) : undefined;
  /** Chi cambia giorno o sparisce non ha più una pagina sua: prima si torna alla giornata. */
  const poi = (f: () => void) => () => { onChiudi(); f(); };

  return <div className="space-y-4">
    {qui && <PaginaLavoro key={qui.id} i={qui} {...dati(qui)} commessa={qui.orderId ? commessaDi.get(qui.orderId) : undefined} giorno={giorno} oggi={oggi} modificabile={modificabile} prossimi={prossimi} fine={fineLavori(qui)}
      onCambia={(cosa) => onCambia(qui.id, cosa)} onSposta={poi(() => onSposta(qui.id))} onRipeti={(n) => poi(() => onRipeti(qui, n))()} onDettagli={() => onDettagli(qui.id)} onTogli={poi(() => onTogli(qui))} onChiudi={onChiudi} />}
    <StrisciaGiorni giorno={giorno} oggi={oggi} onGiorno={onGiorno} />
    <div key={giorno} onTouchStart={giu} onTouchEnd={su} onTouchCancel={() => { dito.current = null; }}
      className={cn("min-h-[50dvh] space-y-4", verso?.giorno === giorno && "motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200", verso?.giorno === giorno && (verso.avanti ? "motion-safe:slide-in-from-right-8" : "motion-safe:slide-in-from-left-8"))}>
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-lg font-bold first-letter:uppercase">{data(giorno, { weekday: "long", day: "numeric", month: "long" })}</h2>
      {giornata && <span className="shrink-0 text-[13px] text-muted-foreground">{lavori.length === 1 ? t("1 lavoro") : t("{n} lavori", { n: lavori.length })}</span>}
    </div>
    {pubblica ? <div className="flex items-center gap-3 rounded-xl border border-orange-300 bg-orange-50 py-2 pl-3 pr-2 dark:border-orange-800 dark:bg-orange-950/40">
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-orange-950 dark:text-orange-100">{pubblica.dopo ? t("Hai cambiato qualcosa: gli operai vedono ancora il programma di prima.") : t("Gli operai non lo vedono ancora.")}</p>
      <Button type="button" variant="outline" className="h-11 shrink-0 bg-background text-[15px]" disabled={pubblica.inCorso} onClick={pubblica.onClick}><Send className="mr-2 size-4" aria-hidden="true" />{pubblica.inCorso ? t("Pubblico…") : t("Pubblica")}</Button>
    </div> : null}
    {stato}
    {avviso}
    {!giornata ? <div role="status" aria-label={t("Leggo la giornata…")} className="space-y-3">{[0, 1, 2].map((n) => <div key={n} className="h-28 animate-pulse rounded-2xl bg-muted" />)}</div> : <>
      {!lavori.length && <div className="rounded-2xl border border-dashed px-4 py-8 text-center">
        <p className="text-base font-semibold">{t("Nessun lavoro in programma")}</p>
        {modificabile && <Button type="button" className="mt-4 h-12 px-5 text-base" onClick={onProgramma}>{t("Programma un lavoro")}</Button>}
        {modificabile && <div className="mt-2"><Button type="button" variant="outline" className="h-12 px-5 text-base" onClick={onCopia}><Copy className="mr-2 size-4" aria-hidden="true" />{t("Copia da un altro giorno")}</Button></div>}
      </div>}
      {pronti.length > 0 && <ul className="space-y-3">{pronti.map(scheda)}</ul>}
      {scoperti.length > 0 && <section aria-label={t("Manca ancora chi ci va")}><h3 className="mb-2 text-[15px] font-bold">{t("Manca ancora chi ci va")} · {scoperti.length}</h3><ul className="space-y-3">{scoperti.map(scheda)}</ul></section>}
      {(liberi.length > 0 || assenti.length > 0) && <section aria-label={t("Chi è libero")}>
        <h3 className="mb-2 text-[15px] font-bold">{t("Chi è libero")} · {liberi.length}</h3>
        {liberi.length > 0 && <ul className="flex flex-wrap gap-x-4 gap-y-2.5 rounded-2xl border bg-card p-3">{liberi.map((p) => <li key={p.id} className="flex items-center gap-2 text-[15px]"><Avatar p={p} />{p.nome} {p.cognome.slice(0, 1)}.</li>)}</ul>}
        {assenti.length > 0 && <p className="mt-2 text-[13px] text-muted-foreground">{t("Assenti: {nomi}", { nomi: assenti.map((p) => `${p.nome} ${p.cognome}`.trim()).join(", ") })}</p>}
      </section>}
    </>}
    </div>
  </div>;
}
