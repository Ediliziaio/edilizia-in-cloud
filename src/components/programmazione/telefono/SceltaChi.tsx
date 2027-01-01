/**
 * Chi ci va: prima le squadre, poi chi è libero a quell'ora. Chi è già altrove si vede con il perché, e si risolve qui:
 * lo si porta su questo lavoro o si prende l'orario in cui è libero. Il server non accetta due lavori alla stessa ora.
 */
import { titoloLavoro } from "./titoloLavoro";
import { useState } from "react";
import { Check, ChevronDown, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/programmazione/trascina";
import { documentiScaduti, giornoBreve, type Giornata, type Intervento, type PersonaGiorno, type SquadraGiorno } from "@/lib/programmazione/giornata";
import { disponibilita, fasciaLibera, giaInProgramma, impegniDi, testoOrario, type Disponibilita, type Orario } from "@/lib/programmazione/telefono";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { RIGA, RIGA_SCELTA, TITOLETTO } from "./Schermata";

export function SceltaChi({ persone, squadre, giornate, lavoro, scelte, sposta, onCambia, onOrario, assenze, modifica = false }: {
  persone: PersonaGiorno[];
  squadre: SquadraGiorno[];
  giornate: Giornata[];
  /** Il lavoro con giorno e orario: è lui che dice chi è libero. */
  lavoro: Intervento;
  scelte: string[];
  sposta: string[];
  onCambia: (persone: string[], sposta: string[]) => void;
  /** Prende la fascia in cui quella persona è libera. */
  onOrario?: (o: Orario) => void;
  /** I giorni in cui ognuno manca, letti dal server. */
  assenze?: ReadonlyMap<string, ReadonlySet<string>>;
  /** Si sta cambiando chi c'è già: si può anche togliere. */
  modifica?: boolean;
}) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const [aperta, setAperta] = useState<string | null>(null);
  const q = cerca.trim().toLowerCase();
  const dette = new Map<string, Disponibilita>(persone.map((p) => {
    const d = disponibilita(p, giornate, lavoro, assenze?.get(p.id));
    return [p.id, modifica && d.stato === "qui" ? { stato: "libero" } : d];
  }));
  const stato = (id: string) => dette.get(id)?.stato;
  const nome = (p: PersonaGiorno) => `${p.nome} ${p.cognome}`.trim();
  const scelta = (id: string) => scelte.includes(id);
  const metti = (ids: string[], porta = false) => onCambia([...new Set([...scelte, ...ids])], porta ? [...new Set([...sposta, ...ids])] : sposta);
  const togli = (ids: string[]) => onCambia(scelte.filter((x) => !ids.includes(x)), sposta.filter((x) => !ids.includes(x)));

  // L'ufficio di solito non esce: si trova cercandolo, o se è già scelto.
  const viste = persone.filter((p) => q ? [nome(p), p.mansione].filter(Boolean).join(" ").toLowerCase().includes(q) : p.ruolo !== "altro" || scelta(p.id) || stato(p.id) === "qui");
  const prima = (a: PersonaGiorno, b: PersonaGiorno) => Number(b.ruolo === "operaio") - Number(a.ruolo === "operaio") || nome(a).localeCompare(nome(b));
  const gruppo = (s: Disponibilita["stato"][]) => viste.filter((p) => s.includes(stato(p.id)!)).sort(prima);
  const libere = gruppo(["libero", "qui"]), occupate = gruppo(["occupato"]), assenti = gruppo(["assente"]);
  const libereDi = (s: SquadraGiorno) => s.componenti.filter((id) => stato(id) === "libero");
  const pronte = q ? [] : squadre.filter((s) => libereDi(s).length > 0);

  /** Dove sta già, una volta per lavoro: tre giorni sullo stesso cantiere sono una riga sola. */
  const dove = (d: Disponibilita): string[] => {
    if (d.stato !== "occupato") return [];
    const righe = new Map<string, string[]>();
    for (const { giorno, lavoro: l } of d.dove) { const k = `${titoloLavoro(l.titolo, l.codice)}, ${testoOrario(l) || t("tutto il giorno")}`; righe.set(k, [...(righe.get(k) ?? []), giorno]); }
    return [...righe].map(([k, g]) => giornate.length < 2 || g.length === giornate.length ? k : `${k} (${g.map(giornoBreve).join(", ")})`);
  };
  const segno = (acceso: boolean) => <span aria-hidden="true" className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border", acceso ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{acceso && <Check className="size-4" />}</span>;

  return (
    <>
      {persone.length > 8 && <label className="relative mb-4 block">
        <span className="sr-only">{t("Cerca una persona")}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input type="search" enterKeyHint="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca una persona")} className="h-12 rounded-xl pl-9 text-base" />
      </label>}

      {pronte.length > 0 && <section aria-label={t("Squadre")}>
        <h2 className={TITOLETTO}>{t("Squadre")}</h2>
        <ul className="space-y-2">{pronte.map((s) => {
          const ids = libereDi(s), tutta = ids.every(scelta), fuori = s.componenti.length - ids.length;
          return <li key={s.id}><button type="button" aria-pressed={tutta} className={cn(RIGA, tutta && RIGA_SCELTA)} onClick={() => tutta ? togli(ids) : metti(ids)}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted"><Users className="size-4" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{s.nome}</span>
              <span className="block text-[13px] text-muted-foreground">{ids.length === 1 ? t("1 persona libera") : t("{n} persone libere", { n: ids.length })}{fuori > 0 && ` · ${fuori === 1 ? t("1 non disponibile") : t("{n} non disponibili", { n: fuori })}`}</span></span>
            {segno(tutta)}
          </button></li>;
        })}</ul>
      </section>}

      <section aria-label={t("Persone libere")}>
        <h2 className={TITOLETTO}>{t("Persone libere")}</h2>
        {!libere.length ? <p className="text-[15px] text-muted-foreground">{q ? t("Nessuno con questo nome.") : t("A quest'ora sono tutti impegnati o assenti.")}</p>
        : <ul className="space-y-2">{libere.map((p) => {
          const qui = stato(p.id) === "qui", acceso = qui || scelta(p.id), d = dette.get(p.id)!, manca = d.stato === "libero" && d.assenteIl?.length ? t("Assente {giorni}", { giorni: d.assenteIl.map(giornoBreve).join(", ") }) : null;
          const documenti = documentiScaduti(p, giornate[0]?.giorno ?? "") ? t("Documenti scaduti") : null, nota = qui ? t("Ci va già") : manca ?? documenti ?? p.mansione;
          return <li key={p.id}><button type="button" aria-pressed={acceso} disabled={qui} className={cn(RIGA, acceso && RIGA_SCELTA, "disabled:opacity-100")} onClick={() => scelta(p.id) ? togli([p.id]) : metti([p.id])}>
            <span className="scale-125 px-1"><Avatar p={p} /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{nome(p)}</span>{nota && <span className={cn("block truncate text-[13px]", !qui && (manca || documenti) ? "text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>{nota}</span>}</span>
            {segno(acceso)}
          </button></li>;
        })}</ul>}
      </section>

      {occupate.length > 0 && <section aria-label={t("Già impegnati a quest'ora")}>
        <h2 className={TITOLETTO}>{t("Già impegnati a quest'ora")}</h2>
        <ul className="space-y-2">{occupate.map((p) => {
          const d = dette.get(p.id)!, acceso = scelta(p.id), righe = dove(d), sua = aperta === p.id && !acceso;
          const libera = onOrario && fasciaLibera(impegniDi(p.id, giornate, lavoro));
          return <li key={p.id} className={cn("rounded-xl border bg-card", acceso && RIGA_SCELTA)}>
            <button type="button" aria-pressed={acceso} aria-expanded={acceso ? undefined : sua} className={cn(RIGA, "border-0 bg-transparent")} onClick={() => acceso ? togli([p.id]) : setAperta(sua ? null : p.id)}>
              <span className="scale-125 px-1"><Avatar p={p} /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{nome(p)}</span>
                <span className="block text-[13px] text-orange-800 dark:text-orange-300">{acceso ? t("Lo sposti da: {dove}", { dove: righe.join(", ") }) : t("È già a: {dove}", { dove: righe.slice(0, 2).join(", ") })}{!acceso && righe.length > 2 && ` +${righe.length - 2}`}</span></span>
              {acceso ? segno(true) : <ChevronDown aria-hidden="true" className={cn("size-5 shrink-0 text-muted-foreground transition-transform", sua && "rotate-180")} />}
            </button>
            {sua && <div className="space-y-2 px-3 pb-3">
              <Button type="button" variant="outline" className="h-11 w-full text-[15px]" onClick={() => { metti([p.id], true); setAperta(null); }}>{t("Spostalo su questo lavoro")}</Button>
              {libera && <Button type="button" variant="outline" className="h-11 w-full text-[15px]" onClick={() => { onOrario!(libera); setAperta(null); }}>{t("È libero {orario}: usa questo orario", { orario: testoOrario(libera) })}</Button>}
            </div>}
          </li>;
        })}</ul>
      </section>}

      {assenti.length > 0 && <section aria-label={t("Assenti")}>
        <h2 className={TITOLETTO}>{t("Assenti")}</h2>
        <ul className="divide-y rounded-xl border text-[15px] text-muted-foreground">{assenti.map((p) => <li key={p.id} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2"><span className="min-w-0 truncate">{nome(p)}</span><span className="shrink-0 text-[13px]">{p.assenza ?? t("Assente o a riposo")}</span></li>)}</ul>
      </section>}
      {q === "" && giaInProgramma(giornate[0], lavoro)?.esterni?.length ? <p className="mt-4 text-[13px] text-muted-foreground">{t("Ci va anche una squadra esterna.")}</p> : null}
    </>
  );
}
