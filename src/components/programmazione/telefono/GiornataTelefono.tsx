/**
 * La giornata sul telefono (25/12/2026): i giorni in fila, i lavori uno sotto l'altro, chi è libero. Il tabellone del
 * computer qui era lungo dieci schermate, con 241 pulsanti troppo piccoli. Si tocca un lavoro e si apre lì, con quello che serve.
 */
import { titoloLavoro } from "./titoloLavoro";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, CalendarClock, CalendarPlus, Copy, ChevronDown, ChevronRight, Clock, FileText, FolderOpen, Navigation, Phone, Send, Trash2, TriangleAlert, Truck, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/programmazione/trascina";
import { coloreIntervento } from "@/components/programmazione/aspetto";
import { conteggi, giornoBreve, spostaGiorno, type Avviso, type CommessaGiorno, type EsternoGiorno, type Giornata, type Intervento, type MezzoGiorno, type PersonaGiorno } from "@/lib/programmazione/giornata";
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

export type CosaCambiare = "chi" | "quando" | "mezzi";
export function GiornataTelefono({ giorno, oggi, onGiorno, giornata, lavori, persone, personaDi, mezzoDi, esternoDi, commessaDi, avvisi, modificabile, evidenzia, stato, pubblica, avviso, prossimi, fineLavori, onProgramma, onCopia, onRipeti, onCambia, onSposta, onTogli, onDettagli }: {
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
  const [aperta, setAperta] = useState<string | null>(null);
  const [ripete, setRipete] = useState<string | null>(null);
  const nome = (id: string) => personaDi.get(id)?.nome ?? t("Una persona");
  const vuoto = (i: Intervento) => !i.persone.length && !i.esterni?.length;
  const pronti = lavori.filter((i) => !vuoto(i)), scoperti = lavori.filter(vuoto);
  const presi = giornata ? conteggi(giornata).persone : new Map<string, number>();
  const liberi = persone.filter((p) => !p.assenza && p.ruolo !== "altro" && !presi.get(p.id));
  const assenti = persone.filter((p) => p.assenza && p.ruolo !== "altro");

  const scheda = (i: Intervento) => {
    const c = i.orderId ? commessaDi.get(i.orderId) : undefined, apre = aperta === i.id, problema = avvisoDi(i, avvisi, nome, t);
    const chi = [...i.persone.map(nome), ...(i.esterni ?? []).map((id) => esternoDi.get(id)?.nome ?? t("Squadra esterna"))];
    const mezzi = i.mezzi.map((id) => mezzoDi.get(id)?.nome).filter(Boolean).join(", ");
    const punto = i.punto ?? c?.punto, meta = punto ? `${punto.lat.toFixed(6)},${punto.lng.toFixed(6)}` : i.indirizzo;
    const fine = fineLavori(i), ripeti = (n: number | "fine") => { setRipete(null); setAperta(null); onRipeti(i, n); };
    const orario = testoOrario(i) || (i.momento === "prima" ? t("Prima del cantiere") : i.momento === "dopo" ? t("Dopo il cantiere") : t("In giornata"));
    return <li key={i.id} className={cn("overflow-hidden rounded-2xl border bg-card transition-shadow", evidenzia === i.id && "ring-2 ring-primary")} data-lavoro={i.id}>
      <button type="button" aria-expanded={apre} onClick={() => setAperta(apre ? null : i.id)} className="flex w-full items-start gap-3 p-3 text-left active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span aria-hidden="true" className="mt-0.5 w-1 shrink-0 self-stretch rounded-full" style={{ backgroundColor: coloreIntervento(i) }} />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block text-[13px] font-medium tabular-nums text-muted-foreground">{orario}</span>
          <span className="line-clamp-2 text-base font-semibold leading-snug">{titoloLavoro(i.titolo, i.codice)}</span>
          {i.indirizzo && <span className="block truncate text-[13px] text-muted-foreground">{i.indirizzo}</span>}
          <span className={cn("block text-[15px]", !chi.length && "font-semibold text-orange-800 dark:text-orange-300")}>{chi.join(", ") || t("Manca chi ci va")}</span>
          {mezzi && <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Truck className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{mezzi}</span></span>}
          {problema && <span className="flex items-start gap-1.5 text-[13px] text-orange-800 dark:text-orange-300"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{problema}</span>}
        </span>
        <ChevronDown className={cn("mt-1 size-5 shrink-0 text-muted-foreground transition-transform", apre && "rotate-180")} aria-hidden="true" />
      </button>
      {!apre && vuoto(i) && modificabile && <div className="px-3 pb-3"><Button type="button" variant="outline" className="h-11 w-full text-[15px]" onClick={() => onCambia(i.id, "chi")}><UserPlus className="mr-2 size-4" aria-hidden="true" />{t("Scegli chi ci va")}</Button></div>}
      {apre && <div className="border-t px-3 py-3">
        <div className="grid grid-cols-2 gap-2">
          {meta && <Azione icona={Navigation} href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(meta)}`} fuori>{t("Naviga")}</Azione>}
          {c?.telefono && <Azione icona={Phone} href={`tel:${c.telefono}`}>{t("Chiama")}</Azione>}
          {i.orderId && <Azione icona={FolderOpen} a={`/azienda/ordini/${i.orderId}`}>{t("Apri la commessa")}</Azione>}
          {modificabile && <Azione icona={Users} onClick={() => onCambia(i.id, "chi")}>{t("Chi ci va")}</Azione>}
          {modificabile && <Azione icona={Clock} onClick={() => onCambia(i.id, "quando")}>{t("Orario")}</Azione>}
          {modificabile && <Azione icona={Truck} onClick={() => onCambia(i.id, "mezzi")}>{t("Mezzi")}</Azione>}
          {modificabile && <Azione icona={CalendarClock} onClick={() => onSposta(i.id)}>{t("Altro giorno")}</Azione>}
          {modificabile && prossimi.length > 0 && <Azione icona={CalendarPlus} aperto={ripete === i.id} onClick={() => setRipete(ripete === i.id ? null : i.id)}>{t("Anche altri giorni")}</Azione>}
          {ripete === i.id && <div role="group" aria-label={t("Anche altri giorni")} className="col-span-2 grid gap-2 rounded-xl bg-muted p-2">
            <Azione onClick={() => ripeti(1)}>{prossimi[0] === spostaGiorno(oggi, 1) ? t("Anche domani") : t("Anche {giorno}", { giorno: giornoBreve(prossimi[0]) })}</Azione>
            {[5, 10].map((n) => prossimi[n - 1] && <Azione key={n} onClick={() => ripeti(n)}>{t("Per {n} giorni, fino a {giorno}", { n, giorno: giornoBreve(prossimi[n - 1]) })}</Azione>)}
            {fine && fine > giorno && <Azione onClick={() => ripeti("fine")}>{t("Fino a fine lavori, {giorno}", { giorno: giornoBreve(fine) })}</Azione>}
          </div>}
          <Azione icona={FileText} onClick={() => onDettagli(i.id)}>{t("Dettagli e note")}</Azione>
          {modificabile && <Azione icona={Trash2} rosso onClick={() => { setAperta(null); onTogli(i); }}>{t("Togli")}</Azione>}
        </div>
      </div>}
    </li>;
  };

  return <div className="space-y-4">
    <StrisciaGiorni giorno={giorno} oggi={oggi} onGiorno={onGiorno} />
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
  </div>;
}

function Azione({ icona: Icona, children, a, href, fuori, onClick, rosso, aperto }: { icona?: typeof ChevronRight; aperto?: boolean; children: ReactNode; a?: string; href?: string; fuori?: boolean; onClick?: () => void; rosso?: boolean }) {
  const classe = cn("h-12 justify-start gap-2.5 whitespace-normal px-3 text-left text-[15px] font-medium leading-tight", rosso && "text-rose-700 dark:text-rose-300");
  const dentro = <>{Icona && <Icona className="size-4 shrink-0" aria-hidden="true" />}<span className="min-w-0">{children}</span></>;
  if (a) return <Button variant="outline" className={classe} asChild><Link to={a}>{dentro}</Link></Button>;
  if (href) return <Button variant="outline" className={classe} asChild><a href={href} {...(fuori ? { target: "_blank", rel: "noreferrer" } : {})}>{dentro}</a></Button>;
  return <Button type="button" variant="outline" className={classe} aria-expanded={aperto} onClick={onClick}>{dentro}</Button>;
}
