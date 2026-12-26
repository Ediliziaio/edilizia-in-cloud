/**
 * Programmare un lavoro dal telefono (25/12/2026): dove, quando, chi, e si salva. Una domanda per schermata.
 * Il passo sta nell'indirizzo, così il tasto indietro del telefono torna alla domanda prima; le scelte stanno nella memoria
 * della scheda, così una chiamata o un ricaricamento non le perdono.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, HardHat, Loader2, Plus, Search, TriangleAlert, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NuovaCommessaVeloce } from "@/components/programmazione/NuovaCommessaVeloce";
import { NuovoInterventoLibero } from "@/components/programmazione/NuovoInterventoLibero";
import { useCercaCommesse, usePuntiCommesse, type useBozzaGiornata } from "@/hooks/useProgrammazioneGiornata";
import { useDebounce } from "@/hooks/useDebounce";
import { oggiRoma } from "@/hooks/useOperai";
import { giorniLavorativiDopo, interventoDaCommessa, nuovoId, orarioSbagliato, spostaGiorno, type CommessaGiorno, type Giornata, type Intervento, type PersonaGiorno } from "@/lib/programmazione/giornata";
import { MAX_NOTA } from "@/lib/programmazione/limitiTesto";
import { etichettaProblema, fermaIlSalvataggio, motivoProblema } from "@/lib/programmazione/salvataggi";
import { assenzeDalServer, giaInProgramma, impegniContemporanei, lavoroScelto, leggiScelta, mettiLavoro, orariPronti, PASSI, SCELTA_VUOTA, scriviScelta, testoOrario, type Passo, type Schermata as NomeSchermata, type SceltaLavoro } from "@/lib/programmazione/telefono";
import { capisci, type Capito } from "@/lib/programmazione/voce";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { DilloAVoce } from "./DilloAVoce";
import { PULSANTE_FONDO, RIGA, RIGA_SCELTA, Schermata, TITOLETTO } from "./Schermata";
import { SceltaChi } from "./SceltaChi";
import { SceltaMezzi } from "./SceltaMezzi";
import { SceltaOrario } from "./SceltaOrario";

type Dati = ReturnType<typeof useBozzaGiornata>;
const data = (g: string, o: Intl.DateTimeFormatOptions) => new Date(`${g}T12:00:00Z`).toLocaleDateString(intlCampo(), { ...o, timeZone: "UTC" });

export function ProgrammaLavoro({ dati, giorno, ambito, lavorativo, onGiorno, onSalva, onChiudi }: {
  dati: Dati;
  giorno: string;
  /** Azienda e persona: le scelte di uno non si trovano nell'altro. */
  ambito: string;
  lavorativo: (g: string) => boolean;
  /** Apre la giornata senza toccare l'indirizzo: qui lo cambia il percorso. */
  onGiorno: (g: string) => void;
  onSalva: (nuovo: Intervento, sposta: string[], giorni: string[]) => Promise<string | null>;
  /** Fine: con la scheda appena messa, o niente se si è usciti. */
  onChiudi: (id: string | null) => void;
}) {
  const t = useT();
  const naviga = useNavigate(), via = useLocation();
  const parametri = useMemo(() => new URLSearchParams(via.search), [via.search]);
  const { giornata, persone, squadre, mezzi, companyId } = dati;
  const oggi = oggiRoma();

  const [scelta, setScelta] = useState<SceltaLavoro>(() => {
    const salvata = leggiScelta(ambito);
    // Una scelta di ieri non vale più: si ricomincia dal giorno aperto.
    if (salvata && salvata.giorni.every((g) => g >= oggi)) return salvata;
    return { ...SCELTA_VUOTA, giorni: [parametri.has("giorno") || lavorativo(giorno) ? giorno : giorniLavorativiDopo(giorno, 1, lavorativo)[0] ?? giorno] };
  });
  const cambia = (p: Partial<SceltaLavoro>) => setScelta((s) => ({ ...s, ...p }));
  useEffect(() => { scriviScelta(ambito, scelta); }, [ambito, scelta]);
  const giorni = useMemo(() => [...scelta.giorni].sort(), [scelta.giorni]);
  // La giornata letta è quella del primo giorno scelto: di lì si sa chi è assente e chi è già impegnato.
  useEffect(() => { if (giorni[0] && giorni[0] !== giorno) onGiorno(giorni[0]); }, [giorni, giorno, onGiorno]);

  // ── Passi e tasto indietro ────────────────────────────────────────────────
  const chiesto = parametri.get("passo") as NomeSchermata | null;
  const passo: NomeSchermata = chiesto === "nuovo" || chiesto === "altro" ? chiesto : !scelta.lavoro || !chiesto || !PASSI.includes(chiesto as Passo) ? "dove" : chiesto;
  const pila = (via.state as { programma?: number } | null)?.programma ?? 0;
  const vai = (p: NomeSchermata, sostituisci = false) => {
    const q = new URLSearchParams(via.search);
    q.set("programma", "1"); q.set("passo", p); q.delete("commessa");
    naviga({ pathname: via.pathname, search: q.toString() }, { replace: sostituisci, state: { ...(via.state as object | null), programma: sostituisci ? pila : pila + 1 } });
  };
  const correzione = parametri.get("torna") === "1";
  /** Dal riepilogo si corregge una cosa sola e ci si torna. */
  const correggi = (p: Passo) => {
    const q = new URLSearchParams(via.search);
    q.set("passo", p); q.set("torna", "1");
    naviga({ pathname: via.pathname, search: q.toString() }, { state: { ...(via.state as object | null), programma: pila + 1 } });
  };
  const chiusura = useRef<{ id: string | null } | null>(null);
  const [inUscita, setInUscita] = useState(false);
  const chiudi = (id: string | null) => {
    scriviScelta(ambito, null);
    // I passi non restano nella storia: da lì «indietro» riaprirebbe un percorso già finito.
    if (pila > 0) { chiusura.current = { id }; setInUscita(true); naviga(-pila); } else { setInUscita(true); onChiudi(id); }
  };
  useEffect(() => {
    if (pila > 0 || !chiusura.current) return;
    const { id } = chiusura.current; chiusura.current = null; onChiudi(id);
  }, [pila, onChiudi]);
  const indietro = () => {
    if (pila > 0) naviga(-1);
    else if (passo === "dove") chiudi(null);
    else vai(passo === "nuovo" || passo === "altro" ? "dove" : PASSI[Math.max(0, PASSI.indexOf(passo) - 1)], true);
  };
  const avanti = (p: Passo) => { if (correzione) naviga(-1); else vai(p); };

  // ── Dove ──────────────────────────────────────────────────────────────────
  const [testo, setTesto] = useState("");
  const [voce, setVoce] = useState<Capito | null>(null);
  const q = useDebounce(testo.trim(), 250);
  const cerca = useCercaCommesse(q, { enabled: passo === "dove" });
  const scegliLavoro = (lavoro: Intervento, commessa: CommessaGiorno | null) => {
    const pronto = orariPronti(commessa?.inizio)[0];
    const orario = lavoro.inizio ? { inizio: lavoro.inizio, fine: lavoro.fine ?? (lavoro.inizio < "17:00" ? "17:00" : null) } : correzione ? {} : { inizio: pronto.inizio, fine: pronto.fine };
    // Il resto l'ha già detto a voce: mancava solo il cantiere.
    if (voce && !correzione && !scelta.lavoro) { riempi(voce, lavoro, commessa); return; }
    setScelta((s) => ({ ...s, lavoro: { ...lavoro, persone: [] }, commessa, ...orario, mezzi: lavoro.mezzi, sposta: [] }));
    avanti("quando");
  };
  // ── A voce ────────────────────────────────────────────────────────────────
  const riempi = (v: Capito, lavoro: Intervento, commessa: CommessaGiorno | null) => {
    const pronto = orariPronti(commessa?.inizio)[0];
    setScelta((s) => ({ lavoro: { ...lavoro, persone: [], note: v.nota ?? lavoro.note }, commessa, giorni: v.giorni.length ? v.giorni : s.giorni,
      inizio: v.inizio ?? lavoro.inizio ?? pronto.inizio, fine: v.inizio ? v.fine : lavoro.inizio ? lavoro.fine : pronto.fine, persone: v.persone, sposta: [], mezzi: v.mezzi.length ? v.mezzi : lavoro.mezzi }));
    vai(v.persone.length && !v.incerti.length ? "conferma" : "chi");
  };
  const ascoltato = (detto: string) => {
    const v = capisci(detto, { persone, squadre, mezzi, commesse: dati.commesse }, oggi, lavorativo);
    setVoce(v);
    if (v.cantieri.length === 1) { riempi(v, interventoDaCommessa(v.cantieri[0]), v.cantieri[0]); return; }
    setScelta((s) => ({ ...s, lavoro: null, commessa: null, giorni: v.giorni.length ? v.giorni : s.giorni }));
    setTesto(v.cantieri.length ? "" : v.cerca);
  };
  const daCommessa = (c: CommessaGiorno) => scegliLavoro(interventoDaCommessa(c), c);
  // Aperto da una commessa: «dove» è già risposto.
  const richiesta = parametri.get("commessa");
  const chiestaQ = usePuntiCommesse(companyId, richiesta ? [richiesta] : []);
  const richiestaLetta = richiesta ? chiestaQ.data?.get(richiesta) : undefined;
  const [presa, setPresa] = useState<string | null>(null);
  if (richiestaLetta && presa !== richiestaLetta.id) {
    const pronto = orariPronti(richiestaLetta.inizio)[0];
    setPresa(richiestaLetta.id);
    setScelta((s) => ({ ...s, lavoro: interventoDaCommessa(richiestaLetta), commessa: richiestaLetta, inizio: pronto.inizio, fine: pronto.fine, persone: [], sposta: [], mezzi: [] }));
  }
  useEffect(() => {
    if (richiesta && scelta.lavoro?.orderId === richiesta) vai("quando", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una volta, quando la commessa è arrivata
  }, [richiesta, scelta.lavoro?.orderId]);

  const scoperti = q ? [] : (giornata?.interventi ?? []).filter((i) => !i.persone.length && !i.esterni?.length && !i.momento);
  const giaScoperte = new Set(scoperti.map((i) => i.orderId).filter(Boolean));
  const cantieri = useMemo(() => {
    const m = new Map<string, CommessaGiorno>();
    if (!q) for (const c of dati.commesse.filter((x) => !x.chiusa).slice(0, 8)) m.set(c.id, c);
    for (const c of cerca.data ?? []) if (!m.has(c.id)) m.set(c.id, c);
    return [...m.values()];
  }, [q, dati.commesse, cerca.data]);

  // ── Le giornate scelte ────────────────────────────────────────────────────
  const altri = giorni.slice(1);
  const altreQ = useQuery({
    queryKey: ["programmazione", "telefono-giorni", companyId, altri.join(",")],
    queryFn: () => Promise.all(altri.map(async (g): Promise<Giornata> => (await dati.leggiGiorno(g)) ?? { giorno: g, interventi: [], parziale: true })),
    enabled: !!companyId && altri.length > 0, staleTime: 0, gcTime: 0, retry: 1, refetchOnMount: "always",
  });
  const giornate = useMemo(() => [giornata?.giorno === giorni[0] ? giornata : null, ...(altri.length ? altreQ.data ?? [] : [])].filter((g): g is Giornata => !!g),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `altri` nasce da `giorni`
    [giornata, giorni, altreQ.data]);
  const lette = giornate.length === giorni.length && !dati.caricamento;

  // Il responsabile della squadra scelta fa da capo, come assegnando la squadra dal computer.
  const capo = squadre.find((s) => s.responsabileId && scelta.persone.includes(s.responsabileId) && s.componenti.filter((id) => scelta.persone.includes(id)).length > 1)?.responsabileId ?? null;
  const lavoro = useMemo(() => {
    const l = lavoroScelto(scelta);
    return l && { ...l, capoId: l.capoId && scelta.persone.includes(l.capoId) ? l.capoId : capo };
  }, [scelta, capo]);
  const giaLi = lavoro ? giaInProgramma(giornate[0], lavoro)?.persone ?? [] : [];
  const personaDi = useMemo(() => new Map(persone.map((p) => [p.id, p])), [persone]);
  const nome = (id: string) => { const p: PersonaGiorno | undefined = personaDi.get(id); return p ? `${p.nome} ${p.cognome}`.trim() : null; };
  const ciVanno = [...new Set([...giaLi, ...scelta.persone])];
  // Cambiato giorno o orario, chi era libero può non esserlo più: lo si dice subito, non al salvataggio.
  const ferme = !lavoro ? [] : scelta.persone.filter((id) => !scelta.sposta.includes(id) && giornate.some((g) => impegniContemporanei(g, lavoro, id).length));
  const errore = lavoro ? orarioSbagliato(lavoro) : null;

  // Chi manca, giorno per giorno. È un controllo in sola lettura: se non risponde restano le assenze dell'elenco.
  const assenzeQ = useQuery({
    queryKey: ["programmazione", "telefono-assenze", companyId, giorni.join(","), persone.length],
    queryFn: async () => assenzeDalServer((await dati.verificaAltriGiorni(giorni.map((g): { giorno: string; interventi: Intervento[] } => ({ giorno: g, interventi: [{
      id: nuovoId(), tipo: "altro" as const, orderId: null, codice: null, titolo: "Chi c'è", indirizzo: null, faseId: null, inizio: null, fine: null, persone: persone.map((p) => p.id), capoId: null, mezzi: [], note: null }] })))).problemi),
    enabled: !!companyId && dati.nelDatabase && persone.length > 0 && giorni.length > 0 && !dati.caricamento, staleTime: 60_000, retry: false, meta: { silent: true },
  });

  // ── Controllo del server prima di salvare ─────────────────────────────────
  const daVerificare = useMemo(() => !lavoro || !lette || passo !== "conferma" ? null : giornate.map((g) => mettiLavoro(g, lavoro, scelta.sposta).giornata), [lavoro, lette, passo, giornate, scelta.sposta]);
  const verificaQ = useQuery({
    queryKey: ["programmazione", "telefono-verifica", companyId, JSON.stringify([lavoro, scelta.sposta, giorni, dati.server?.versione ?? 0])],
    queryFn: () => dati.verificaAltriGiorni(daVerificare!),
    enabled: !!daVerificare && dati.nelDatabase && !ferme.length && !errore, staleTime: 0, gcTime: 0, retry: false,
    meta: { silent: true },
  });
  const problemi = (verificaQ.data?.problemi ?? []).filter(fermaIlSalvataggio)
    // Solo quelli di questo lavoro: gli altri c'erano già e si sistemano nella loro scheda.
    .filter((p) => p.personaId ? ciVanno.includes(p.personaId) : p.interventoId ? (daVerificare ?? []).some((g) => g.giorno === p.giorno && lavoro && giaInProgramma(g, lavoro)?.id === p.interventoId) : false);
  const [salvo, setSalvo] = useState(false);
  const [guasto, setGuasto] = useState<string | null>(null);
  const salva = async () => {
    if (!lavoro || salvo) return;
    setSalvo(true); setGuasto(null);
    try {
      const id = await onSalva(lavoro, scelta.sposta, giorni);
      if (id) chiudi(id); else setSalvo(false);
    } catch (e) { setGuasto(messaggioErrore(e)); setSalvo(false); }
  };

  if (inUscita) return null;
  const numero = passo === "nuovo" || passo === "altro" ? undefined : PASSI.indexOf(passo) + 1;
  const comuni = { onIndietro: indietro, onChiudi: () => chiudi(null), passo: correzione ? undefined : numero, di: PASSI.length };
  const testoGiorni = giorni.length === 1 ? nomeGiorno(giorni[0], oggi, t, "lungo") : giorni.map((g) => data(g, { weekday: "short", day: "numeric", month: "short" })).join(", ");
  const fondoCorrezione = t("Fatto");

  if (passo === "nuovo" || passo === "altro") return (
    <Schermata titolo={passo === "nuovo" ? t("Nuovo cantiere") : t("Un altro lavoro")} onIndietro={indietro} onChiudi={() => chiudi(null)}>
      {passo === "nuovo"
        ? <NuovaCommessaVeloce testo={testo} giorno={giorni[0] ?? giorno} onIndietro={indietro} submitLabel={t("Crea e vai avanti")} onFatto={(c) => daCommessa(c)} />
        : <NuovoInterventoLibero genere="ritiro" testo={testo} onIndietro={indietro} submitLabel={t("Avanti")} onAggiungi={(tipo, titolo, extra) => scegliLavoro({
          id: nuovoId(), tipo, orderId: null, codice: null, titolo, indirizzo: null, faseId: null, inizio: null, fine: null, persone: [], capoId: null, mezzi: [], note: null, ...extra }, null)} />}
    </Schermata>
  );

  if (passo === "dove") return (
    <Schermata titolo={t("Dove si lavora?")} {...comuni}>
      {!correzione && companyId && (dati.caricamento || dati.nelDatabase) && <DilloAVoce companyId={companyId} pronto={!dati.caricamento && persone.length > 0} onTesto={ascoltato} />}
      {voce && !scelta.lavoro && !correzione && <section aria-label={t("Ho sentito")} className="mb-5">
        <Sentito voce={voce} />
        <p className="mt-2 text-[15px] font-semibold">{voce.cantieri.length > 1 ? t("Quale di questi?") : t("Il cantiere non l'ho trovato: toccalo qui sotto.")}</p>
        {voce.cantieri.length > 1 && <ul className="mt-2 space-y-2">{voce.cantieri.map((c) => <li key={c.id}><Cantiere titolo={c.cliente || c.descrizione || c.codice || t("Commessa")} sotto={c.indirizzo ?? c.descrizione ?? c.codice} onClick={() => daCommessa(c)} /></li>)}</ul>}
      </section>}
      <label className="relative block">
        <span className="sr-only">{t("Cerca cantiere, cliente o via")}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input type="search" enterKeyHint="search" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder={t("Cerca cantiere, cliente o via")} className="h-12 rounded-xl pl-9 text-base" />
      </label>
      {scoperti.length > 0 && <section aria-label={t("Manca ancora chi ci va")}>
        <h2 className={TITOLETTO}>{t("Manca ancora chi ci va")} · {nomeGiorno(giorno, oggi, t)}</h2>
        <ul className="space-y-2">{scoperti.slice(0, 6).map((i) => <li key={i.id}><Cantiere titolo={i.titolo} sotto={i.indirizzo ?? i.codice} orario={testoOrario(i)} onClick={() => scegliLavoro(i, dati.commesse.find((c) => c.id === i.orderId) ?? null)} /></li>)}</ul>
      </section>}
      <section aria-label={t("Cantieri aperti")}>
        <h2 className={TITOLETTO}>{q ? t("Trovati") : t("Cantieri aperti")}</h2>
        <ul className="space-y-2">{cantieri.filter((c) => !giaScoperte.has(c.id)).map((c) => {
          const chi = (giornata?.interventi ?? []).filter((i) => i.orderId === c.id).flatMap((i) => i.persone).map((id) => personaDi.get(id)?.nome).filter(Boolean);
          return <li key={c.id}><Cantiere titolo={c.cliente || c.descrizione || c.codice || t("Commessa")} sotto={c.indirizzo ?? c.descrizione ?? c.codice}
            nota={chi.length ? t("Ci va già: {nomi}", { nomi: chi.join(", ") }) : undefined} onClick={() => daCommessa(c)} /></li>;
        })}</ul>
        {(cerca.isFetching || q !== testo.trim()) && <p role="status" className="flex items-center gap-2 py-3 text-[15px] text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{t("Cerco…")}</p>}
        {cerca.isError && !cerca.isFetching && <p role="alert" className="py-3 text-[15px] text-rose-700">{t("Non riesco a leggere i cantieri.")} <button type="button" className="min-h-11 font-semibold underline" onClick={() => void cerca.refetch()}>{t("Riprova")}</button></p>}
        {cerca.data && !cantieri.length && !cerca.isFetching && <p className="py-3 text-[15px] text-muted-foreground">{t("Nessun cantiere con questo nome.")}</p>}
      </section>
      <section aria-label={t("Non è in elenco?")}>
        <h2 className={TITOLETTO}>{t("Non è in elenco?")}</h2>
        <div className="space-y-2">
          <button type="button" className={RIGA} onClick={() => vai("nuovo")}><Plus className="size-5 shrink-0 text-primary" aria-hidden="true" /><span className="flex-1 text-[15px] font-semibold">{t("Nuovo cantiere")}</span></button>
          <button type="button" className={RIGA} onClick={() => vai("altro")}><Wrench className="size-5 shrink-0 text-primary" aria-hidden="true" /><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{t("Un altro lavoro")}</span><span className="block text-[13px] text-muted-foreground">{t("Ritiro, acquisto, assistenza, sopralluogo")}</span></span></button>
        </div>
      </section>
    </Schermata>
  );

  if (passo === "quando") {
    const proposti = [...new Set([...[...new Set([oggi, spostaGiorno(oggi, 1), ...giorniLavorativiDopo(oggi, 12, lavorativo)])].slice(0, 12), ...giorni])].sort();
    return (
      <Schermata titolo={t("Quando?")} {...comuni} fondo={<Button type="button" className={PULSANTE_FONDO} disabled={!!errore || !giorni.length} onClick={() => avanti("chi")}>{correzione ? fondoCorrezione : giorni.length > 1 ? t("Avanti con {n} giorni", { n: giorni.length }) : t("Avanti")}</Button>}>
        <SceltaGiorni proposti={proposti} scelti={giorni} oggi={oggi} lavorativo={lavorativo} onCambia={(g) => cambia({ giorni: g })} />
        <h2 className={TITOLETTO}>{t("A che ora?")}</h2>
        <SceltaOrario valore={scelta} inizioCommessa={scelta.commessa?.inizio} onCambia={cambia} />
      </Schermata>
    );
  }

  if (passo === "chi") {
    const n = ciVanno.length;
    return (
      <Schermata titolo={t("Chi ci va?")} {...comuni} fondo={<Button type="button" className={PULSANTE_FONDO} disabled={!lette} onClick={() => avanti("conferma")}>{correzione ? fondoCorrezione : n === 0 ? t("Avanti, lo decido dopo") : n === 1 ? t("Avanti con 1 persona") : t("Avanti con {n} persone", { n })}</Button>}>
        {voce && !correzione && <div className="mb-3"><Sentito voce={voce} /></div>}
        <p className="mb-4 text-[13px] text-muted-foreground">{scelta.lavoro?.titolo} · {testoGiorni} · {testoOrario(scelta)}</p>
        {altreQ.isError ? <p role="alert" className="text-[15px] text-rose-700">{t("Non riesco a leggere gli altri giorni.")} <button type="button" className="min-h-11 font-semibold underline" onClick={() => void altreQ.refetch()}>{t("Riprova")}</button></p>
        : !lette || !lavoro || assenzeQ.isLoading ? <p role="status" className="flex items-center gap-2 text-[15px] text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{t("Guardo chi è libero…")}</p>
        : <SceltaChi persone={persone} squadre={squadre} giornate={giornate} assenze={assenzeQ.data} lavoro={lavoro} scelte={scelta.persone} sposta={scelta.sposta}
            onCambia={(p, s) => cambia({ persone: p, sposta: s })} onOrario={cambia} />}
      </Schermata>
    );
  }

  const nomiMezzi = scelta.mezzi.map((id) => mezzi.find((m) => m.id === id)?.nome).filter(Boolean).join(", ");
  return (
    <Conferma comuni={comuni} titolo={t("Va bene così?")} salvo={salvo} bloccato={!lavoro || !lette || !!errore || ferme.length > 0 || verificaQ.isFetching} onSalva={() => void salva()}
      etichetta={salvo ? t("Salvo…") : verificaQ.isFetching ? t("Controllo…") : t("Salva il programma")}>
      {voce && <div className="mb-3"><Sentito voce={voce} />{!voce.giorni.length && <p className="mt-1.5 text-[13px] text-orange-800 dark:text-orange-300">{t("Il giorno non l'hai detto: controlla che sia giusto.")}</p>}</div>}
      <dl className="divide-y rounded-xl border bg-card">
        <Voce nome={t("Dove")} onClick={() => correggi("dove")}><strong className="block text-[15px]">{scelta.lavoro?.titolo}</strong>{scelta.lavoro?.indirizzo && <span className="block text-[13px] text-muted-foreground">{scelta.lavoro.indirizzo}</span>}</Voce>
        <Voce nome={t("Quando")} onClick={() => correggi("quando")}><strong className="block text-[15px] first-letter:uppercase">{testoGiorni}</strong><span className="block text-[13px] tabular-nums text-muted-foreground">{testoOrario(scelta) || t("Senza orario")}</span></Voce>
        <Voce nome={t("Chi")} onClick={() => correggi("chi")}><strong className={cn("block text-[15px]", !ciVanno.length && "text-orange-800 dark:text-orange-300")}>{ciVanno.map((id) => nome(id) ?? t("Una persona")).join(", ") || t("Ancora nessuno")}</strong></Voce>
      </dl>
      {ferme.length > 0 && <Avviso>{t("{nomi}: a quest'ora ha già un altro lavoro.", { nomi: ferme.map((id) => nome(id) ?? "").join(", ") })} <button type="button" className="min-h-11 font-semibold underline" onClick={() => correggi("chi")}>{t("Sistema")}</button></Avviso>}
      {problemi.length > 0 && <Avviso>{problemi.slice(0, 4).map((p, n) => <span key={n} className="block first-letter:uppercase">{giorni.length > 1 ? etichettaProblema(p, nome) : motivoProblema(p, nome)}</span>)}
        <span className="block text-muted-foreground">{giorni.length === 1 ? t("Puoi salvare, ma va sistemato prima di pubblicare.") : t("Se salvi, ti chiedo se lasciarli fuori.")}</span></Avviso>}
      {guasto && <Avviso>{!guasto.startsWith("Nessuna giornata") && t("Non è stato salvato niente.")} {guasto}</Avviso>}
      <Mezzi nomi={nomiMezzi}>{lavoro && <SceltaMezzi mezzi={mezzi} giornate={giornate} lavoro={lavoro} scelti={scelta.mezzi} onCambia={(m) => cambia({ mezzi: m })} />}</Mezzi>
      <label className="mt-5 block"><span className={TITOLETTO}>{t("Nota per chi ci va (se serve)")}</span>
        <Textarea rows={2} maxLength={MAX_NOTA} value={scelta.lavoro?.note ?? ""} onChange={(e) => { const note = e.target.value; setScelta((s) => s.lavoro ? { ...s, lavoro: { ...s.lavoro, note: note || null } } : s); }} placeholder={t("Es. passare a prendere le chiavi")} className="mt-2 rounded-xl text-base" />
      </label>
    </Conferma>
  );
}

function nomeGiorno(g: string, oggi: string, t: ReturnType<typeof useT>, come: "breve" | "lungo" = "breve"): string {
  const d = data(g, { weekday: come === "lungo" ? "long" : "short", day: "numeric", month: come === "lungo" ? "long" : "short" });
  return g === oggi ? `${t("Oggi")}, ${d}` : g === spostaGiorno(oggi, 1) ? `${t("Domani")}, ${d}` : d;
}

/** Quello che ha sentito, parola per parola: se ha capito male lo si vede subito. */
function Sentito({ voce }: { voce: Capito }) {
  const t = useT();
  return <div className="rounded-xl bg-muted px-3 py-2.5 text-[15px]"><span className="text-[13px] text-muted-foreground">{t("Ho sentito")}</span><p className="line-clamp-4">«{voce.testo}»</p>
    {voce.incerti.length > 0 && <p className="mt-1 text-orange-800 dark:text-orange-300">{t("Ce n'è più di uno, scegli tu: {nomi}", { nomi: voce.incerti.join(", ") })}</p>}</div>;
}

function Cantiere({ titolo, sotto, nota, orario, onClick }: { titolo: string; sotto?: string | null; nota?: string; orario?: string; onClick: () => void }) {
  return <button type="button" className={RIGA} onClick={onClick}>
    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted"><HardHat className="size-4" aria-hidden="true" /></span>
    <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[15px] font-semibold leading-snug">{titolo}</span>
      {(sotto || orario) && <span className="block truncate text-[13px] text-muted-foreground">{[orario, sotto].filter(Boolean).join(" · ")}</span>}
      {nota && <span className="block truncate text-[13px] text-emerald-800 dark:text-emerald-300">{nota}</span>}</span>
    <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
  </button>;
}

function SceltaGiorni({ proposti, scelti, oggi, lavorativo, onCambia }: { proposti: string[]; scelti: string[]; oggi: string; lavorativo: (g: string) => boolean; onCambia: (g: string[]) => void }) {
  const t = useT();
  const [piu, setPiu] = useState(scelti.length > 1);
  const tocca = (g: string) => {
    if (!piu) { onCambia([g]); return; }
    const dopo = scelti.includes(g) ? scelti.filter((x) => x !== g) : [...scelti, g].sort();
    // Almeno un giorno resta: senza, non c'è niente da programmare.
    if (dopo.length) onCambia(dopo);
  };
  return <section aria-label={t("Giorni")}>
    <div role="group" aria-label={t("Uno o più giorni")} className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
      {[false, true].map((v) => <button key={String(v)} type="button" aria-pressed={piu === v} className={cn("min-h-11 rounded-lg text-[15px] font-semibold", piu === v ? "bg-card shadow-sm" : "text-muted-foreground")}
        onClick={() => { setPiu(v); if (!v && scelti.length > 1) onCambia([scelti[0]]); }}>{v ? t("Più giorni") : t("Un giorno")}</button>)}
    </div>
    <div className="grid grid-cols-4 gap-2">
      {proposti.map((g) => { const acceso = scelti.includes(g); return (
        <button key={g} type="button" aria-pressed={acceso} aria-label={nomeGiorno(g, oggi, t, "lungo")} onClick={() => tocca(g)}
          className={cn("flex min-h-14 flex-col items-center justify-center rounded-xl border bg-card px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", acceso && "border-primary bg-primary text-primary-foreground")}>
          <span className={cn("text-[13px]", !acceso && "text-muted-foreground")}>{g === oggi ? t("Oggi") : g === spostaGiorno(oggi, 1) ? t("Domani") : data(g, { weekday: "short" })}</span>
          <span className="text-[15px] font-semibold tabular-nums">{data(g, { day: "numeric", month: "short" })}</span>
        </button>); })}
    </div>
    <label className="mt-2 flex min-h-12 items-center justify-between gap-3 rounded-xl border bg-card px-3 text-[15px]"><span>{t("Un'altra data")}</span>
      <Input type="date" min={oggi} value="" onChange={(e) => { const g = e.target.value; if (g && g >= oggi) onCambia(piu ? [...new Set([...scelti, g])].sort() : [g]); }} className="h-11 w-auto border-0 bg-transparent px-0 text-base" /></label>
    {scelti.some((g) => !lavorativo(g)) && <p className="mt-2 text-[13px] text-orange-800 dark:text-orange-300">{t("Attenzione: hai scelto un giorno di riposo o festa.")}</p>}
  </section>;
}

function Voce({ nome, onClick, children }: { nome: string; onClick: () => void; children: React.ReactNode }) {
  const t = useT();
  return <div className="relative flex min-h-16 items-center gap-3 px-3 py-2.5">
    <dt className="w-16 shrink-0 text-[13px] text-muted-foreground">{nome}</dt><dd className="min-w-0 flex-1">{children}</dd>
    <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    <button type="button" className="absolute inset-0 rounded-xl active:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("Cambia: {cosa}", { cosa: nome })} onClick={onClick} />
  </div>;
}

function Avviso({ children }: { children: React.ReactNode }) {
  return <div role="alert" className="mt-3 flex gap-2 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2.5 text-[15px] text-orange-950 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-100"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><div className="min-w-0">{children}</div></div>;
}

function Mezzi({ nomi, children }: { nomi: string; children: React.ReactNode }) {
  const t = useT();
  const [aperti, setAperti] = useState(false);
  return <section aria-label={t("Mezzo")} className="mt-3">
    <button type="button" aria-expanded={aperti} className={cn(RIGA, nomi && RIGA_SCELTA)} onClick={() => setAperti((v) => !v)}>
      <span className="w-16 shrink-0 text-[13px] text-muted-foreground">{t("Mezzo")}</span><span className="min-w-0 flex-1 text-[15px] font-semibold">{nomi || t("Aggiungi un mezzo (se serve)")}</span>
      <ChevronRight className={cn("size-5 shrink-0 text-muted-foreground transition-transform", aperti && "rotate-90")} aria-hidden="true" />
    </button>
    {aperti && <div className="mt-3">{children}</div>}
  </section>;
}

function Conferma({ comuni, titolo, etichetta, salvo, bloccato, onSalva, children }: { comuni: { onIndietro: () => void; onChiudi: () => void; passo?: number; di: number }; titolo: string; etichetta: string; salvo: boolean; bloccato: boolean; onSalva: () => void; children: React.ReactNode }) {
  return <Schermata titolo={titolo} {...comuni} fondo={<Button type="button" className={PULSANTE_FONDO} disabled={bloccato || salvo} onClick={onSalva}>{salvo && <Loader2 className="mr-2 size-5 animate-spin" aria-hidden="true" />}{etichetta}</Button>}>{children}</Schermata>;
}
