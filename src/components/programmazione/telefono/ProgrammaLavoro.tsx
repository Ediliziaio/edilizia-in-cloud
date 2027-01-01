/**
 * Programmare un lavoro dal telefono (25/12/2026): dove, quando, chi, e si salva. Una domanda per schermata.
 * Il passo sta nell'indirizzo, così il tasto indietro del telefono torna alla domanda prima; le scelte stanno nella memoria
 * della scheda, così una chiamata o un ricaricamento non le perdono.
 */
import { codiceSotto, nomeLavoro, titoloLavoro } from "./titoloLavoro";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronRight, HardHat, Loader2, Plus, Search, TriangleAlert, Wrench } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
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
import { assenzeDalServer, giaInProgramma, unisciNote, impegniContemporanei, lavoroScelto, leggiScelta, mettiLavoro, orariPronti, PASSI, SCELTA_VUOTA, scriviScelta, testoOrario, type Passo, type Schermata as NomeSchermata, type SceltaLavoro } from "@/lib/programmazione/telefono";
import { correggiPersone, capisci, type Capito } from "@/lib/programmazione/voce";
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
  onSalva: (nuovo: Intervento, sposta: string[], giorni: string[], pubblica?: boolean) => Promise<string | null>;
  /** Fine: con la scheda appena messa; se si è usciti, niente e il giorno da cui si era partiti. */
  onChiudi: (id: string | null, tornaA?: string) => void;
}) {
  const t = useT();
  const naviga = useNavigate(), via = useLocation();
  const parametri = useMemo(() => new URLSearchParams(via.search), [via.search]);
  const { giornata, persone, squadre, mezzi, companyId } = dati;
  const oggi = oggiRoma();
  const [partenza] = useState(giorno);
  const [inUscita, setInUscita] = useState(false);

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
  useEffect(() => { if (!inUscita && giorni[0] && giorni[0] !== giorno) onGiorno(giorni[0]); }, [inUscita, giorni, giorno, onGiorno]);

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
  const chiudi = (id: string | null) => {
    scriviScelta(ambito, null);
    // I passi non restano nella storia: da lì «indietro» riaprirebbe un percorso già finito.
    if (pila > 0) { chiusura.current = { id }; setInUscita(true); naviga(-pila); } else { setInUscita(true); onChiudi(id, id ? undefined : partenza); }
  };
  useEffect(() => {
    if (pila > 0 || !chiusura.current) return;
    const { id } = chiusura.current; chiusura.current = null; onChiudi(id, id ? undefined : partenza);
  }, [pila, onChiudi, partenza]);
  // La X è a un dito dall'orlo: se qualcosa è già scelto si chiede, invece di buttarlo via.
  const [chiedeUscita, setChiedeUscita] = useState(false);
  const esci = () => { if (scelta.lavoro) setChiedeUscita(true); else chiudi(null); };
  const indietro = () => {
    if (pila > 0) naviga(-1);
    else if (passo === "dove") chiudi(null);
    else vai(passo === "nuovo" || passo === "altro" ? "dove" : PASSI[Math.max(0, PASSI.indexOf(passo) - 1)], true);
  };
  const avanti = (p: Passo) => { if (correzione) naviga(-1); else vai(p); };

  // ── Dove ──────────────────────────────────────────────────────────────────
  const [testo, setTesto] = useState("");
  const [voce, setVoce] = useState<Capito | null>(null);
  /** A voce il cantiere non è sicuro: si sceglie tra i possibili, o si cerca. */
  const [daScegliere, setDaScegliere] = useState(false);
  const q = useDebounce(testo.trim(), 250);
  const cerca = useCercaCommesse(q, { enabled: passo === "dove" });
  const scegliLavoro = (lavoro: Intervento, commessa: CommessaGiorno | null) => {
    const pronto = orariPronti(commessa?.inizio)[0];
    const orario = lavoro.inizio ? { inizio: lavoro.inizio, fine: lavoro.fine ?? (lavoro.inizio < "17:00" ? "17:00" : null) } : correzione ? {} : { inizio: pronto.inizio, fine: pronto.fine };
    // Il resto l'ha già detto a voce: mancava solo il cantiere.
    setDaScegliere(false); setNonTrovato(false);
    if (voce && !correzione && !scelta.lavoro) { riempi(voce, lavoro, commessa); return; }
    // Cambiando solo il cantiere, il mezzo e la nota già messi restano.
    setScelta((s) => ({ ...s, lavoro: { ...lavoro, persone: [], note: lavoro.note ?? (correzione ? s.lavoro?.note ?? null : null) }, commessa, ...orario, mezzi: correzione ? s.mezzi : lavoro.mezzi, sposta: [] }));
    avanti("quando");
  };
  // ── A voce ────────────────────────────────────────────────────────────────
  const riempi = (v: Capito, lavoro: Intervento, commessa: CommessaGiorno | null) => {
    const pronto = orariPronti(commessa?.inizio)[0];
    setScelta((s) => ({ lavoro: { ...lavoro, persone: [], note: v.nota ?? lavoro.note }, commessa, giorni: v.giorni.length ? v.giorni : s.giorni,
      inizio: v.inizio ?? lavoro.inizio ?? pronto.inizio, fine: v.inizio ? v.fine : lavoro.inizio ? lavoro.fine : pronto.fine, persone: v.persone, sposta: [], mezzi: v.mezzi.length ? v.mezzi : lavoro.mezzi }));
    vai(v.persone.length && !v.incerti.length ? "conferma" : "chi");
  };
  const [nonTrovato, setNonTrovato] = useState(false);
  /** Dal riepilogo si corregge solo quello che si è detto: il resto resta com'è. */
  const ritocca = (v: Capito, certo: boolean) => {
    const c = certo && v.cantieri.length === 1 && !v.dubbio ? v.cantieri[0] : null;
    setVoce({ ...v, giorni: v.giorni.length ? v.giorni : giorni });
    // I nomi dentro una nota («avvisa Sara») non mandano nessuno in cantiere.
    const senzaNota = v.nota ? v.testo.slice(0, v.testo.lastIndexOf(v.nota)) : v.testo;
    setScelta((s) => {
      const base = c && c.id !== s.lavoro?.orderId ? { ...interventoDaCommessa(c), note: s.lavoro?.note ?? null } : s.lavoro;
      return { ...s, lavoro: base && { ...base, note: v.nota ? unisciNote({ id: "prima", note: base.note }, { id: "dopo", note: v.nota }) : base.note }, commessa: c ?? s.commessa,
        giorni: v.giorni.length ? v.giorni : s.giorni, inizio: v.inizio ?? s.inizio, fine: v.inizio ? v.fine ?? (s.fine && s.fine > v.inizio ? s.fine : null) : s.fine,
        persone: correggiPersone(s.persone, senzaNota, (pezzo) => leggi(pezzo, []).persone), sposta: v.persone.length || v.giorni.length || v.inizio ? [] : s.sposta, mezzi: v.mezzi.length ? v.mezzi : s.mezzi };
    });
    // «Le chiavi dal portiere» non è un cantiere: se non c'è niente da scegliere si resta qui, e lo si dice.
    const nonTrovato = !c && !v.cantieri.length && !v.codice && !!v.parola;
    setNonTrovato(nonTrovato);
    if (!c && !nonTrovato && (v.codice || v.parola)) { setDaScegliere(true); setTesto(v.cantieri.length ? "" : v.cerca); correggi("dove"); }
  };
  const concludi = (v: Capito, certo: boolean, correggo: boolean) => {
    if (correggo) { ritocca(v, certo); return; }
    setVoce(v);
    if (certo && v.cantieri.length === 1 && !v.dubbio) { riempi(v, interventoDaCommessa(v.cantieri[0]), v.cantieri[0]); return; }
    setDaScegliere(true);
    setScelta((s) => ({ ...s, lavoro: null, commessa: null, giorni: v.giorni.length ? v.giorni : s.giorni }));
    setTesto(v.cantieri.length ? "" : v.cerca);
  };
  const leggi = (detto: string, commesse: readonly CommessaGiorno[]) => capisci(detto, { persone, squadre, mezzi, commesse }, oggi, lavorativo);
  // A schermo ci sono solo i cantieri del giorno: prima di dire «è questo» si guarda tra tutti quelli aperti.
  const [daCercare, setDaCercare] = useState<{ detto: string; parola: string; correggo: boolean } | null>(null);
  const cercaVoce = useCercaCommesse(daCercare?.parola ?? "", { enabled: !!daCercare });
  const ascoltato = (detto: string) => {
    const v = leggi(detto, dati.commesse), correggo = passo === "conferma";
    if (v.parola) setDaCercare({ detto, parola: v.parola, correggo }); else concludi(v, true, correggo);
  };
  const [tardi, setTardi] = useState(false);
  useEffect(() => {
    if (!daCercare) return;
    const attesa = setTimeout(() => setTardi(true), 8000);
    return () => { clearTimeout(attesa); setTardi(false); };
  }, [daCercare]);
  const nonRisponde = cercaVoce.isError || cercaVoce.fetchStatus === "paused" || tardi;
  useEffect(() => {
    if (!daCercare || (!cercaVoce.data && !nonRisponde)) return;
    const tutte = new Map([...dati.commesse, ...(cercaVoce.data ?? [])].map((c) => [c.id, c]));
    const certo = !!cercaVoce.data && !cercaVoce.hasNext;
    const dopo = setTimeout(() => {
      setDaCercare(null);
      // Se la ricerca non risponde, o ne ha lasciati fuori, un cantiere solo non è una certezza: si chiede.
      concludi(leggi(daCercare.detto, [...tutte.values()]), certo, daCercare.correggo);
    }, 0);
    return () => clearTimeout(dopo);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- una volta per frase, quando la ricerca risponde
  }, [daCercare, cercaVoce.data, nonRisponde]);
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
  const salva = async (pubblica: boolean) => {
    if (!lavoro || salvo) return;
    setSalvo(true); setGuasto(null);
    try {
      const id = await onSalva(lavoro, scelta.sposta, giorni, pubblica);
      if (id) chiudi(id); else setSalvo(false);
    } catch (e) { setGuasto(messaggioErrore(e)); setSalvo(false); }
  };

  if (inUscita) return null;
  const numero = passo === "nuovo" || passo === "altro" ? undefined : PASSI.indexOf(passo) + 1;
  const domandaUscita = <AlertDialog open={chiedeUscita} onOpenChange={setChiedeUscita}>
    <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-sm rounded-2xl">
      <AlertDialogHeader><AlertDialogTitle>{t("Vuoi uscire?")}</AlertDialogTitle><AlertDialogDescription>{t("Quello che hai scelto non viene salvato.")}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
        <AlertDialogCancel className="m-0 h-12 rounded-xl text-base">{t("Continua a compilare")}</AlertDialogCancel>
        <AlertDialogAction className="h-12 rounded-xl bg-rose-700 text-base text-white hover:bg-rose-800" onClick={() => chiudi(null)}>{t("Esci senza salvare")}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
  const comuni = { onIndietro: indietro, onChiudi: esci, sopra: domandaUscita, passo: correzione ? undefined : numero, di: PASSI.length };
  const cantiere = scelta.lavoro && titoloLavoro(scelta.lavoro.titolo, scelta.lavoro.codice);
  const descrizione = scelta.commessa?.cliente ? scelta.commessa.descrizione?.split("\n")[0].trim() || null : null;
  const testoGiorni = giorni.length === 1 ? nomeGiorno(giorni[0], oggi, t, "lungo") : giorni.map((g) => data(g, { weekday: "short", day: "numeric", month: "short" })).join(", ");
  const fondoCorrezione = t("Fatto");

  const conVoce = !!companyId && (dati.caricamento || dati.nelDatabase);
  const prontoVoce = !dati.caricamento && persone.length > 0 && !daCercare;
  const cercando = daCercare && <p role="status" className="flex items-center gap-2 py-3 text-[15px] text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{t("Cerco il cantiere…")}</p>;
  const descrizioneDi = (i: Intervento) => { const c = i.orderId ? dati.commesse.find((x) => x.id === i.orderId) : null; return c?.cliente ? c.descrizione : null; };

  if (passo === "nuovo" || passo === "altro") return (
    <Schermata titolo={passo === "nuovo" ? t("Nuovo cantiere") : t("Un altro lavoro")} onIndietro={indietro} onChiudi={esci} sopra={domandaUscita}>
      {passo === "nuovo"
        ? <NuovaCommessaVeloce testo={testo} giorno={giorni[0] ?? giorno} onIndietro={indietro} submitLabel={t("Crea e vai avanti")} onFatto={(c) => daCommessa(c)} />
        : <NuovoInterventoLibero genere="ritiro" testo={testo} onIndietro={indietro} submitLabel={t("Avanti")} onAggiungi={(tipo, titolo, extra) => scegliLavoro({
          id: nuovoId(), tipo, orderId: null, codice: null, titolo, indirizzo: null, faseId: null, inizio: null, fine: null, persone: [], capoId: null, mezzi: [], note: null, ...extra }, null)} />}
    </Schermata>
  );

  if (passo === "dove") return (
    <Schermata titolo={t("Dove si lavora?")} {...comuni} fondo={!correzione && conVoce ? <DilloAVoce companyId={companyId!} pronto={prontoVoce} onTesto={ascoltato} /> : undefined}>
      <label className="relative block">
        <span className="sr-only">{t("Cerca cantiere, cliente o via")}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input type="search" enterKeyHint="search" value={testo} onChange={(e) => setTesto(e.target.value)} placeholder={t("Cerca cantiere, cliente o via")} className="h-12 rounded-xl pl-9 text-base" />
      </label>
      {cercando}
      {voce && daScegliere && !daCercare && <section aria-label={t("Ho sentito")} className="mt-4">
        <Sentito voce={voce} />
        <p className="mt-2 text-[15px] font-semibold">{voce.cantieri.length > 1 ? t("Quale di questi?") : voce.cantieri.length ? t("È questo?") : voce.codice ? t("La commessa {codice} non l'ho trovata: scegli qui sotto.", { codice: voce.codice }) : t("Il cantiere non l'ho trovato: toccalo qui sotto.")}</p>
        {voce.cantieri.length > 0 && <ul className="mt-2 space-y-2">{voce.cantieri.map((c) => <li key={c.id}><Cantiere titolo={nomeLavoro(c.cliente || c.descrizione || c.codice || t("Commessa"), c.codice)} sotto={sottoCantiere(c)} onClick={() => daCommessa(c)} /></li>)}</ul>}
      </section>}
      {scoperti.length > 0 && <section aria-label={t("Manca ancora chi ci va")}>
        <h2 className={TITOLETTO}>{t("Manca ancora chi ci va")} · {nomeGiorno(giorno, oggi, t)}</h2>
        <ul className="space-y-2">{scoperti.slice(0, 6).map((i) => <li key={i.id}><Cantiere titolo={nomeLavoro(i.titolo, i.codice)} sotto={sottoCantiere({ codice: codiceSotto(i.titolo, i.codice), descrizione: descrizioneDi(i), indirizzo: i.indirizzo })} orario={testoOrario(i)} onClick={() => scegliLavoro(i, dati.commesse.find((c) => c.id === i.orderId) ?? null)} /></li>)}</ul>
      </section>}
      <section aria-label={t("Cantieri aperti")}>
        <h2 className={TITOLETTO}>{q ? t("Trovati") : t("Cantieri aperti")}</h2>
        <ul className="space-y-2">{cantieri.filter((c) => !giaScoperte.has(c.id)).map((c) => {
          const chi = (giornata?.interventi ?? []).filter((i) => i.orderId === c.id).flatMap((i) => i.persone).map((id) => personaDi.get(id)?.nome).filter(Boolean);
          return <li key={c.id}><Cantiere titolo={nomeLavoro(c.cliente || c.descrizione || c.codice || t("Commessa"), c.codice)} sotto={sottoCantiere(c)}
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
        <p className="mb-3 break-words text-sm font-semibold">{cantiere}{descrizione && <span className="font-normal text-muted-foreground"> · {descrizione}</span>}</p>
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
        <p className="mb-4 break-words text-sm text-muted-foreground">{cantiere} · {testoGiorni} · {testoOrario(scelta)}</p>
        {altreQ.isError ? <p role="alert" className="text-[15px] text-rose-700">{t("Non riesco a leggere gli altri giorni.")} <button type="button" className="min-h-11 font-semibold underline" onClick={() => void altreQ.refetch()}>{t("Riprova")}</button></p>
        : !lette || !lavoro || assenzeQ.isLoading ? <p role="status" className="flex items-center gap-2 text-[15px] text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{t("Guardo chi è libero…")}</p>
        : <SceltaChi persone={persone} squadre={squadre} giornate={giornate} assenze={assenzeQ.data} lavoro={lavoro} scelte={scelta.persone} sposta={scelta.sposta}
            onCambia={(p, s) => cambia({ persone: p, sposta: s })} onOrario={cambia} />}
      </Schermata>
    );
  }

  const nomiMezzi = scelta.mezzi.map((id) => mezzi.find((m) => m.id === id)?.nome).filter(Boolean).join(", ");
  // Lo stesso cantiere è già in giornata: si aggiunge a quella scheda, e chi c'è già ne segue l'orario.
  const giaPronti = !lavoro ? [] : giornate.flatMap((g) => { const i = giaInProgramma(g, lavoro); return i && i.id !== lavoro.id && (i.persone.length || i.note || i.mezzi.length) ? [{ g: g.giorno, i }] : []; });
  const spazioNota = MAX_NOTA - Math.max(0, ...giaPronti.map(({ i }) => i.note ? i.note.length + 1 : 0));
  const notaLunga = (scelta.lavoro?.note?.length ?? 0) > spazioNota;
  const spostati = !lavoro ? [] : scelta.sposta.filter((id) => scelta.persone.includes(id)).flatMap((id) => {
    const da = [...new Set(giornate.flatMap((g) => impegniContemporanei(g, lavoro, id).map((i) => titoloLavoro(i.titolo, i.codice))))];
    return da.length ? [{ id, da: da.join(", ") }] : [];
  });
  const tutti = daVerificare?.[0]?.interventi ?? [], senzaNessuno = tutti.filter((i) => !i.persone.length && !i.esterni?.length).length;
  // Si pubblica la giornata intera, quindi una sola e quella aperta: più giorni si controllano uno per volta.
  const puoPubblicare = dati.nelDatabase && giorni.length === 1 && ciVanno.length > 0 && !problemi.length;
  const bloccato = !lavoro || !lette || !!errore || ferme.length > 0 || verificaQ.isFetching || notaLunga || !!daCercare;
  return (
    <Conferma comuni={comuni} titolo={t("Va bene così?")} salvo={salvo} bloccato={bloccato} controllo={verificaQ.isFetching} onSalva={(p) => void salva(p)} puoPubblicare={puoPubblicare}
      spiega={!dati.nelDatabase || !lette ? null : giorni.length > 1 ? t("Gli operai lo vedono quando pubblichi i singoli giorni.")
        : !puoPubblicare ? t("Gli operai lo vedono quando pubblichi.") : tutti.length > 1 ? `${t("Pubblichi tutta la giornata: {n} lavori.", { n: tutti.length })}${senzaNessuno ? ` ${t("Ancora senza nessuno: {n}.", { n: senzaNessuno })}` : ""}` : t("Se pubblichi, gli operai lo vedono subito.")}>
      {voce && <div className="mb-3"><Sentito voce={voce} />{!voce.giorni.length && <p className="mt-1.5 text-[13px] text-orange-800 dark:text-orange-300">{t("Il giorno non l'hai detto: controlla che sia giusto.")}</p>}{nonTrovato && <p role="status" className="mt-1.5 text-[13px] text-orange-800 dark:text-orange-300">{t("Non ho trovato un altro cantiere: resta questo. Per una nota, inizia con «nota».")}</p>}</div>}
      <dl className="divide-y rounded-xl border bg-card">
        <Voce nome={t("Dove")} onClick={() => correggi("dove")}><strong className="block break-words text-[15px]">{cantiere}</strong>{descrizione && <span className="line-clamp-2 text-[13px]">{descrizione}</span>}{scelta.lavoro?.indirizzo && <span className="block text-[13px] text-muted-foreground">{scelta.lavoro.indirizzo}</span>}</Voce>
        <Voce nome={t("Quando")} onClick={() => correggi("quando")}><strong className="block text-[15px] first-letter:uppercase">{testoGiorni}</strong><span className="block text-[13px] tabular-nums text-muted-foreground">{testoOrario(scelta) || t("Senza orario")}</span></Voce>
        <Voce nome={t("Chi")} onClick={() => correggi("chi")}><strong className={cn("block text-[15px]", !ciVanno.length && "text-orange-800 dark:text-orange-300")}>{ciVanno.map((id) => nome(id) ?? t("Una persona")).join(", ") || t("Ancora nessuno")}</strong></Voce>
      </dl>
      {cercando}
      {conVoce && <div className="mt-3"><DilloAVoce come="riga" companyId={companyId!} pronto={prontoVoce} onTesto={ascoltato} /></div>}
      {giaPronti.length > 0 && <Avviso>{giaPronti.slice(0, 3).map(({ g, i }) => <span key={g} className="block">
        <strong>{giorni.length > 1 ? `${t("È già in programma")} · ${nomeGiorno(g, oggi, t)}` : t("È già in programma")}</strong>{i.persone.length > 0 && <span className="block">{i.persone.map((id) => nome(id) ?? t("Una persona")).join(", ")}</span>}
        {testoOrario(i) !== testoOrario(scelta) && <span className="block">{t("Orario: era {prima}, diventa {dopo} per tutti.", { prima: testoOrario(i) || t("Senza orario"), dopo: testoOrario(scelta) || t("Senza orario") })}</span>}
        {i.note && <span className="block whitespace-pre-line">{t("Nota che c'è già:")} «{i.note}»</span>}</span>)}</Avviso>}
      {spostati.map(({ id, da }) => <Avviso key={id}>{t("{nome} lascia: {lavoro}", { nome: nome(id) ?? t("Una persona"), lavoro: da })}</Avviso>)}
      {ferme.length > 0 && <Avviso>{t("{nomi}: a quest'ora ha già un altro lavoro.", { nomi: ferme.map((id) => nome(id) ?? "").join(", ") })} <button type="button" className="min-h-11 font-semibold underline" onClick={() => correggi("chi")}>{t("Sistema")}</button></Avviso>}
      {problemi.length > 0 && <Avviso>{problemi.slice(0, 4).map((p, n) => <span key={n} className="block first-letter:uppercase">{giorni.length > 1 ? etichettaProblema(p, nome) : motivoProblema(p, nome)}</span>)}
        <span className="block text-muted-foreground">{giorni.length === 1 ? t("Puoi salvare, ma va sistemato prima di pubblicare.") : t("Se salvi, ti chiedo se lasciarli fuori.")}</span></Avviso>}
      {guasto && <Avviso>{!guasto.startsWith("Nessuna giornata") && t("Non è stato salvato niente.")} {guasto}</Avviso>}
      <Mezzi nomi={nomiMezzi} quanti={scelta.mezzi.length}>{lavoro && <SceltaMezzi mezzi={mezzi} giornate={giornate} lavoro={lavoro} scelti={scelta.mezzi} onCambia={(m) => cambia({ mezzi: m })} />}</Mezzi>
      <label className="mt-5 block"><span className={TITOLETTO}>{t("Nota per chi ci va (se serve)")}</span>
        <Textarea rows={2} maxLength={Math.max(0, spazioNota)} value={scelta.lavoro?.note ?? ""} onChange={(e) => { const note = e.target.value; setScelta((s) => s.lavoro ? { ...s, lavoro: { ...s.lavoro, note: note || null } } : s); }} placeholder={t("Es. passare a prendere le chiavi")} className="mt-2 resize-none rounded-xl text-base" />
        {notaLunga && <span role="alert" className="mt-1 block text-[13px] text-rose-700">{t("La nota è troppo lunga: accorciala per salvare.")}</span>}
      </label>
    </Conferma>
  );
}

/** Lo stesso cliente può avere due lavori nella stessa via: il codice, che cosa si fa, poi dove. */
const sottoCantiere = (c: { codice?: string | null; cliente?: string | null; descrizione: string | null; indirizzo: string | null }) => [c.cliente === null && !c.descrizione ? null : c.codice, c.cliente === null ? null : c.descrizione?.split("\n")[0].trim(), c.indirizzo].filter(Boolean).join(" · ") || null;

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
    <span className="min-w-0 flex-1"><span className="block break-words text-[15px] font-semibold leading-snug">{titolo}</span>
      {(sotto || orario) && <span className="line-clamp-2 break-words text-sm text-muted-foreground">{[orario, sotto].filter(Boolean).join(" · ")}</span>}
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
    <label className={cn(RIGA, "relative mt-2 min-h-12 text-[15px]")}><CalendarDays className="size-5 shrink-0 text-primary" aria-hidden="true" /><span className="flex-1 font-semibold">{t("Un'altra data")}</span><ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <Input type="date" min={oggi} value="" onChange={(e) => { const g = e.target.value; if (g && g >= oggi) onCambia(piu ? [...new Set([...scelti, g])].sort() : [g]); }} onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* il browser apre il suo */ } }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" /></label>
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

function Mezzi({ nomi, quanti, children }: { nomi: string; quanti: number; children: React.ReactNode }) {
  const t = useT();
  const [aperti, setAperti] = useState(false);
  // Scelto il mezzo l'elenco si chiude: la nota e «Salva» tornano a portata di pollice. Per un secondo mezzo si riapre.
  const [prima, setPrima] = useState(quanti);
  if (quanti !== prima) { setPrima(quanti); if (quanti > prima) setAperti(false); }
  const riga = useRef<HTMLButtonElement>(null), eranoAperti = useRef(false);
  useEffect(() => {
    if (eranoAperti.current && !aperti) { riga.current?.focus({ preventScroll: true }); riga.current?.scrollIntoView?.({ block: "nearest" }); }
    eranoAperti.current = aperti;
  }, [aperti]);
  return <section aria-label={t("Mezzo")} className="mt-3">
    <button ref={riga} type="button" aria-expanded={aperti} className={cn(RIGA, nomi && RIGA_SCELTA)} onClick={() => setAperti((v) => !v)}>
      <span className="w-16 shrink-0 text-[13px] text-muted-foreground">{t("Mezzo")}</span><span className="min-w-0 flex-1 text-[15px] font-semibold">{nomi || t("Aggiungi un mezzo (se serve)")}</span>
      <ChevronRight className={cn("size-5 shrink-0 text-muted-foreground transition-transform", aperti && "rotate-90")} aria-hidden="true" />
    </button>
    {aperti && <div className="mt-3">{children}</div>}
  </section>;
}

function Conferma({ comuni, titolo, salvo, bloccato, controllo, puoPubblicare, spiega, onSalva, children }: { comuni: { onIndietro: () => void; onChiudi: () => void; sopra?: React.ReactNode; passo?: number; di: number }; titolo: string; salvo: boolean; bloccato: boolean; controllo: boolean; puoPubblicare: boolean; spiega: string | null; onSalva: (pubblica: boolean) => void; children: React.ReactNode }) {
  const t = useT();
  const attesa = salvo ? t("Salvo…") : controllo ? t("Controllo…") : null, spento = bloccato || salvo;
  return <Schermata titolo={titolo} {...comuni} inAttesa={salvo} fondo={<>
    {spiega && <p className="mb-2 text-balance text-center text-[13px] leading-snug text-muted-foreground">{spiega}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant={puoPubblicare ? "outline" : "default"} className="h-12 min-w-28 flex-1 rounded-xl px-3 text-base font-semibold" disabled={spento} onClick={() => onSalva(false)}>
        {!puoPubblicare && salvo && <Loader2 className="mr-2 size-5 animate-spin" aria-hidden="true" />}<span aria-live="polite">{puoPubblicare ? t("Salva bozza") : attesa ?? t("Salva bozza")}</span></Button>
      {puoPubblicare && <Button type="button" className="h-12 min-w-40 flex-[2] rounded-xl px-3 text-base font-semibold" disabled={spento} onClick={() => onSalva(true)}>
        {salvo && <Loader2 className="mr-2 size-5 animate-spin" aria-hidden="true" />}<span aria-live="polite">{attesa ?? t("Salva e pubblica")}</span></Button>}
    </div></>}>
    <fieldset disabled={salvo} className="min-w-0">{children}</fieldset>
  </Schermata>;
}
