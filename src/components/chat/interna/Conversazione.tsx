/** La conversazione aperta: testata, messaggi, scrittura e informazioni. Si rimonta a ogni conversazione (`key`). */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ArrowLeft, HardHat, PanelRightClose, PanelRightOpen, Search, X } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { supabase } from "@/integrations/supabase/client";
import { chiaveBozza, useBozza } from "@/lib/chat/bozzeChat";
import { togliDaUscita, type MessaggioInUscita } from "@/lib/chat/postaInUscita";
import { normalizzaMetadatiMessaggio } from "@/lib/chat/normalizzaMetadatiMessaggio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AvatarConversazione } from "./AvatarChat";
import { CampoScrittura, type CampoScritturaProps } from "./CampoScrittura";
import { PannelloInformazioni } from "./PannelloInformazioni";
import { VistaMessaggi } from "./VistaMessaggi";
import { profileName, testoInRiga, type Channel, type ChannelMember, type CommessaCollegata, type GenereConversazione, type Message, type Profile } from "./tipi";
import { useMessaggiCanale } from "./useMessaggiCanale";
import type { AzioniMessaggio } from "./Messaggio";

const RICORDA_PANNELLO = "chat-informazioni";

export interface ConversazioneProps {
  canale: Channel;
  genere: GenereConversazione;
  titolo: string;
  persona?: Profile;
  membri: ChannelMember[];
  profili: Map<string, Profile>;
  companyId: string | null;
  io?: string;
  /** Sullo schermo adesso: sul telefono è falso quando si guarda l'elenco. */
  visibile: boolean;
  /** Aperta dal programma e non ancora toccata: guardarla non vuol dire averla letta. */
  toccata: boolean;
  nonLetti: number;
  ultimaLettura: string | null | undefined;
  /** «Cercare nella chat» negato: niente ricerca. */
  puoCercare?: boolean;
  onLetto: (canale: string, finoA: string) => void;
  onNuovoMessaggio: () => void;
  onIndietro: () => void;
  inUscita: MessaggioInUscita[];
  onInvia: (canale: string, testo: string, file: File[], rispostaA: string | null) => void;
  onRiprovaInvio: (id: string) => void;
  onEliminaInvio: (id: string) => void;
  commessa?: CommessaCollegata;
  percorsoCommessa: string | null;
  fissata: boolean;
  onFissa: () => void;
  onAggiungi?: () => void;
  onScriviA: (id: string) => void;
  areaCampo: boolean;
  puoSegnareTutti: boolean;
  azioni: Pick<AzioniMessaggio, "onFissa" | "onReazione" | "onElimina">;
  /** Le aggiunte delle chat con Silvio. */
  silvio?: {
    onChiedi: (testo: string) => Promise<boolean>;
    pensa: boolean;
    mostraCosti: boolean;
    scrittura: Pick<NonNullable<CampoScritturaProps["silvio"]>, "onFile" | "caricamento">;
    primaDelCampo?: (scrivi: (testo: string) => void) => ReactNode;
    testata?: ReactNode;
    avvisi?: ReactNode;
  };
}

export function Conversazione(p: ConversazioneProps) {
  const t = useT();
  const { puoCercare = true, canale, io, profili, silvio, companyId, inUscita, onLetto, onInvia } = p;
  const stretta = useSottoLarghezza(1280);
  const lista = useMessaggiCanale(canale.id, p.nonLetti, p.onNuovoMessaggio);
  const { messages, leggiFinoA } = lista;
  const [bozza, setBozza] = useBozza(chiaveBozza(companyId, io, canale.id));
  // Colonna quando c'è posto (e si ricorda), tendina sopra i messaggi quando non c'è: sono due aperture diverse.
  const [colonna, setColonna] = useState(() => {
    try { return localStorage.getItem(RICORDA_PANNELLO) !== "chiuso"; } catch { return true; }
  });
  const [tendina, setTendina] = useState(false);
  const pannello = stretta ? tendina : colonna;
  const mostraPannello = !silvio;
  const cambiaPannello = (aperto: boolean) => {
    if (stretta) { setTendina(aperto); return; }
    setColonna(aperto);
    try { localStorage.setItem(RICORDA_PANNELLO, aperto ? "aperto" : "chiuso"); } catch { /* vale finché la pagina è aperta */ }
  };

  const { scrivono, staScrivendo } = useChiScrive(canale.id, io, io ? profili.get(io)?.first_name : undefined);

  // ── Messaggi citati che stanno più indietro della parte letta ──
  const mancanti = useMemo(() => {
    const ids = new Set(messages.map((m) => m.id));
    return Array.from(new Set(messages.flatMap((m) => (m.reply_to_id && !ids.has(m.reply_to_id) ? [m.reply_to_id] : [])))).sort();
  }, [messages]);
  const { data: lontani } = useQuery({
    queryKey: ["internal-chat-citati", canale.id, mancanti],
    enabled: mancanti.length > 0,
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.from("internal_chat_messages").select("*").in("id", mancanti);
      if (error) throw error;
      return (data ?? []).map(normalizzaMetadatiMessaggio) as Message[];
    },
  });
  const citati = useMemo(() => new Map([...(lontani ?? []), ...messages].map((m) => [m.id, m])), [lontani, messages]);

  // ── In uscita: appena il messaggio vero arriva, la copia sparisce ──
  const daMostrare = useMemo(() => {
    const ids = new Set(messages.map((m) => m.id));
    return inUscita.filter((m) => !ids.has(m.id));
  }, [inUscita, messages]);
  useEffect(() => {
    const ids = new Set(messages.map((m) => m.id));
    const arrivati = inUscita.filter((m) => ids.has(m.id)).map((m) => m.id);
    if (arrivati.length) togliDaUscita(arrivati);
  }, [inUscita, messages]);

  // ── Andare a un messaggio citato, fissato o trovato ──
  const [evidenziato, setEvidenziato] = useState<string | null>(null);
  const [meta, setMeta] = useState<string | null>(null);
  const vai = useCallback(async (m: Pick<Message, "id" | "created_at">) => {
    setTendina(false);
    if (await leggiFinoA(m.id, m.created_at)) setMeta(m.id);
    else toast.error(t("Non riesco a raggiungere questo messaggio"));
  }, [leggiFinoA, t]);
  useEffect(() => {
    if (!meta) return;
    const nodo = document.getElementById(`msg-${meta}`);
    if (!nodo) return;
    nodo.scrollIntoView({ block: "center" });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- si accende dopo averlo portato sullo schermo
    setEvidenziato(meta);
    setMeta(null);
  }, [meta, messages]);
  useEffect(() => {
    if (!evidenziato) return;
    const fine = setTimeout(() => setEvidenziato(null), 2500);
    return () => clearTimeout(fine);
  }, [evidenziato]);

  // ── Ricerca in tutta la conversazione, non solo nella parte già letta ──
  const [cerca, setCerca] = useState<string | null>(null);
  const testoCercato = useRitardo(cerca?.trim() ?? "", 250);
  const trovati = useQuery({
    queryKey: ["internal-chat-cerca", canale.id, testoCercato],
    enabled: puoCercare && testoCercato.length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase.from("internal_chat_messages").select("id, sender_id, content, created_at")
        .eq("channel_id", canale.id).ilike("content", `%${testoCercato.replace(/[\\%_]/g, "\\$&")}%`)
        .order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data;
    },
  });

  const nomi = useMemo(() => p.membri.flatMap((m) => {
    const x = profili.get(m.user_id);
    return x ? [`${x.first_name ?? ""} ${x.last_name ?? ""}`, x.first_name ?? ""] : [];
  }), [p.membri, profili]);

  const { onFissa, onReazione, onElimina } = p.azioni;
  const chiedi = silvio?.onChiedi;
  const azioni = useMemo<AzioniMessaggio>(() => ({
    onFissa, onReazione, onElimina,
    onRispondi: (m) => setBozza({ rispostaA: m.id }),
    onCopia: (m) => { void navigator.clipboard?.writeText(m.content).then(() => toast.success(t("Testo copiato")), () => toast.error(t("Copia non riuscita"))); },
    onVai: vai,
    onAskFollowup: chiedi ? (testo) => { void chiedi(testo); } : undefined,
  }), [onFissa, onReazione, onElimina, setBozza, t, vai, chiedi]);

  const segnaLetto = useCallback((finoA: string) => onLetto(canale.id, finoA), [onLetto, canale.id]);

  const chiediASilvio = async (testo: string) => {
    if (!chiedi) return;
    // Il testo torna nel campo se la domanda non è partita.
    if (!(await chiedi(testo))) setBozza((b) => (b.testo ? {} : { testo }));
  };
  const invia = () => {
    if (chiedi) {
      const testo = bozza.testo.trim();
      // Con Silvio del superadmin il file è un messaggio come gli altri: a leggerlo è solo quello delle aziende (`onFile`).
      if (bozza.file.length) onInvia(canale.id, "", bozza.file, null);
      setBozza({ testo: "", file: [], rispostaA: null });
      if (testo) void chiediASilvio(testo);
      return;
    }
    onInvia(canale.id, bozza.testo, bozza.file, bozza.rispostaA);
    setBozza({ testo: "", file: [], rispostaA: null });
  };

  const rispostaA = bozza.rispostaA ? citati.get(bozza.rispostaA) : undefined;
  const nomeDi = (id: string) => (id === io ? t("Tu") : t(profileName(profili.get(id))));
  const sotto = scrivono.length > 0
    ? (scrivono.length === 1 ? t("{nomi} sta scrivendo…", { nomi: scrivono[0] }) : t("{nomi} stanno scrivendo…", { nomi: scrivono.join(", ") }))
    : p.genere === "silvio" ? null
    : p.genere === "persona" ? (p.persona?.roles?.includes("subcontractor") ? t("Ditta esterna") : p.persona?.email)
    : p.membri.length === 0 ? null
    : p.membri.length === 1 ? t("{n} partecipante", { n: 1 }) : t("{n} partecipanti", { n: p.membri.length });

  const informazioni = mostraPannello && pannello && (
    <PannelloInformazioni canale={canale} membri={p.membri} profili={profili} io={io} commessa={p.commessa} percorsoCommessa={p.percorsoCommessa}
      fissata={p.fissata} onFissa={p.onFissa} onAggiungi={p.onAggiungi} onVai={vai} onScriviA={p.onScriviA} />
  );
  const etichettaPannello = pannello ? t("Chiudi informazioni") : t("Apri informazioni");
  const testata = <>
    <AvatarConversazione genere={p.genere} profilo={p.persona} id={canale.id} />
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[15px] font-semibold leading-tight">{p.titolo}</span>
      {sotto && <span role={scrivono.length ? "status" : undefined} className={scrivono.length ? "block truncate text-xs text-orange-700" : "block truncate text-xs text-muted-foreground"}>{sotto}</span>}
    </span>
  </>;

  return (
    <div className="flex min-w-0 flex-1">
      <section aria-label={p.titolo} className="flex min-w-0 flex-1 flex-col" data-zona-rilascio>
        <header className="flex h-14 shrink-0 items-center gap-1 border-b bg-card px-2 md:px-3">
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 md:hidden" onClick={p.onIndietro} aria-label={t("Torna alla lista chat")}><ArrowLeft className="h-5 w-5 rtl:rotate-180" /></Button>
          {mostraPannello
            ? <button type="button" onClick={() => cambiaPannello(!pannello)} aria-label={`${p.titolo}: ${etichettaPannello}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{testata}</button>
            : <div className="flex min-w-0 flex-1 items-center gap-2.5 px-1">{testata}</div>}
          {silvio?.testata}
          {p.commessa && p.percorsoCommessa && (
            <Button asChild variant="outline" size="sm" className="h-9 shrink-0 gap-1.5 max-lg:hidden"><Link to={p.percorsoCommessa}><HardHat className="h-4 w-4" />{t("Apri commessa")}</Link></Button>
          )}
          {puoCercare && <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 md:h-9 md:w-9" aria-pressed={cerca !== null} onClick={() => setCerca((c) => (c === null ? "" : null))} aria-label={t("Cerca nei messaggi")} title={t("Cerca nei messaggi")}><Search className="h-5 w-5" /></Button>}
          {mostraPannello && <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 max-md:hidden" aria-expanded={pannello} onClick={() => cambiaPannello(!pannello)} aria-label={etichettaPannello} title={etichettaPannello}>{pannello && !stretta ? <PanelRightClose className="h-5 w-5" /> : <PanelRightOpen className="h-5 w-5" />}</Button>}
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <VistaMessaggi messaggi={messages} pronti={lista.lettoOra || (messages.length > 0 && p.nonLetti === 0)} errore={lista.isError} onRiprova={() => void lista.refetch()}
            altriPrima={lista.hasOlder} caricaPrima={lista.loadOlder} caricandoPrima={lista.isLoadingOlder}
            inUscita={daMostrare} onRiprovaInvio={p.onRiprovaInvio} onEliminaInvio={p.onEliminaInvio}
            io={io} profili={profili} nomi={nomi} aDue={!!canale.is_dm} ultimaLettura={p.ultimaLettura} siLegge={p.visibile && p.toccata && cerca === null}
            onLetto={segnaLetto} citati={citati} evidenziato={evidenziato} puoSegnareTutti={p.puoSegnareTutti} mostraCosti={!!silvio?.mostraCosti} azioni={azioni}
            vuota={<ConversazioneVuota genere={p.genere} titolo={p.titolo} nome={p.persona?.first_name} soli={p.membri.length <= 1} onAggiungi={p.onAggiungi} />}
            coda={silvio?.pensa ? <p role="status" className="mt-3 animate-pulse text-sm text-muted-foreground">{t("Silvio sta pensando...")}</p> : undefined} />

          {puoCercare && cerca !== null && (
            <div className="absolute inset-0 z-20 flex flex-col bg-card">
              <div className="flex shrink-0 items-center gap-1 border-b p-2">
                <Input autoFocus value={cerca} onChange={(e) => setCerca(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setCerca(null); }} placeholder={t("Cerca nei messaggi...")} aria-label={t("Cerca nei messaggi")} inputMode="search" enterKeyHint="search" />
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0" onClick={() => setCerca(null)} aria-label={t("Chiudi ricerca messaggi")}><X className="h-5 w-5" /></Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {testoCercato.length < 2 ? <p className="p-6 text-center text-sm text-muted-foreground">{t("Scrivi almeno due lettere: si cerca in tutta la conversazione.")}</p>
                  : trovati.isError ? <p role="alert" className="p-6 text-center text-sm">{t("Errore nel caricamento.")}</p>
                  : trovati.data?.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">{t("Nessun risultato")}</p>
                  : trovati.data?.map((m) => (
                    <button key={m.id} type="button" onClick={() => { setCerca(null); void vai(m); }} className="block w-full border-b border-border/60 px-4 py-2.5 text-left hover:bg-muted/60">
                      <span className="flex items-baseline gap-2"><span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{nomeDi(m.sender_id)}</span><span className="text-xs tabular-nums text-muted-foreground">{format(new Date(m.created_at), "dd/MM/yy HH:mm")}</span></span>
                      <span className="line-clamp-2 text-sm"><Trovato testo={testoInRiga(m.content)} cerca={testoCercato} /></span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

        {silvio?.avvisi}
        <CampoScrittura bozza={bozza} onBozza={setBozza} risposta={rispostaA ? { messaggio: rispostaA, chi: nomeDi(rispostaA.sender_id) } : null}
          onInvia={invia} occupato={!!silvio?.pensa} onScrive={staScrivendo} areaCampo={p.areaCampo}
          silvio={silvio && { ...silvio.scrittura, onDettato: (testo) => void chiediASilvio(testo), prima: silvio.primaDelCampo?.((testo) => setBozza({ testo })) }} />
      </section>

      {mostraPannello && (stretta ? (
        <Sheet open={pannello} onOpenChange={cambiaPannello}>
          <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 pt-[env(safe-area-inset-top)] sm:max-w-sm">
            <SheetTitle className="flex h-14 shrink-0 items-center border-b px-4 pr-14 text-[15px]"><span className="truncate">{p.titolo}</span></SheetTitle>
            <SheetDescription className="sr-only">{t("Informazioni")}</SheetDescription>
            {informazioni}
          </SheetContent>
        </Sheet>
      ) : pannello && (
        <aside aria-label={t("Informazioni")} className="flex w-72 shrink-0 flex-col border-l bg-card 2xl:w-80">
          <h3 className="flex h-14 shrink-0 items-center border-b px-4 text-sm font-semibold">{t("Informazioni")}</h3>
          {informazioni}
        </aside>
      ))}
    </div>
  );
}

function ConversazioneVuota({ genere, titolo, nome, soli, onAggiungi }: { genere: GenereConversazione; titolo: string; nome?: string; soli: boolean; onAggiungi?: () => void }) {
  const t = useT();
  const [capo, testo] =
    genere === "persona" ? [t("Scrivi il primo messaggio a {nome}", { nome: nome || titolo }), t("Lo leggete solo voi due.")]
    : genere === "commessa" ? [t("La chat di questa commessa è pronta"), t("Scrivi cosa serve in cantiere, manda le foto dei lavori o un documento.")]
    : genere === "silvio" ? [t("Chiedi qualcosa a Silvio"), t("Per esempio: quali commesse sono in ritardo?")]
    : soli ? [t("Per ora nel gruppo ci sei solo tu"), t("Aggiungi le persone, poi scrivi il primo messaggio.")]
    : [t("Scrivi il primo messaggio al gruppo"), t("Lo ricevono tutte le persone del gruppo.")];
  return (
    <div className="m-auto max-w-sm px-4 py-8 text-center">
      <p className="text-[15px] font-semibold">{capo}</p>
      <p className="mt-1 text-sm text-muted-foreground">{testo}</p>
      {genere === "gruppo" && soli && onAggiungi && <Button type="button" variant="outline" size="sm" className="mt-4" onClick={onAggiungi}>{t("Aggiungi persone")}</Button>}
    </div>
  );
}

function Trovato({ testo, cerca }: { testo: string; cerca: string }) {
  const i = testo.toLowerCase().indexOf(cerca.toLowerCase());
  if (i < 0) return <>{testo}</>;
  // La parola trovata resta in vista anche nei messaggi lunghi.
  const da = Math.max(0, i - 60);
  return <>{da > 0 && "…"}{testo.slice(da, i)}<mark className="rounded bg-orange-100 px-0.5 text-orange-900 dark:bg-orange-500/30 dark:text-orange-100">{testo.slice(i, i + cerca.length)}</mark>{testo.slice(i + cerca.length)}</>;
}

function useRitardo(valore: string, ms: number) {
  const [lento, setLento] = useState(valore);
  useEffect(() => { const x = setTimeout(() => setLento(valore), ms); return () => clearTimeout(x); }, [valore, ms]);
  return useDeferredValue(lento);
}

/** «Sta scrivendo»: presenza in diretta, senza niente di salvato. */
function useChiScrive(canale: string, io: string | undefined, mioNome: string | undefined) {
  const [scrivono, setScrivono] = useState<string[]>([]);
  const presenza = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const smette = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detto = useRef(false);
  useEffect(() => {
    if (!io) return;
    const ch = supabase.channel(`typing-${canale}`, { config: { presence: { key: io } } });
    ch.on("presence", { event: "sync" }, () => {
      const stato = ch.presenceState<{ typing: boolean; name: string }>();
      setScrivono(Object.entries(stato).filter(([id, d]) => id !== io && d[0]?.typing).map(([, d]) => d[0]?.name ?? "Qualcuno"));
    }).subscribe();
    presenza.current = ch;
    return () => {
      if (smette.current) clearTimeout(smette.current);
      detto.current = false;
      presenza.current = null;
      void supabase.removeChannel(ch);
    };
  }, [canale, io]);
  const staScrivendo = useCallback(() => {
    if (!presenza.current) return;
    // Una volta basta: prima partiva un segnale a ogni lettera.
    if (!detto.current) { detto.current = true; void presenza.current.track({ typing: true, name: mioNome ?? "Qualcuno" }); }
    if (smette.current) clearTimeout(smette.current);
    smette.current = setTimeout(() => { detto.current = false; void presenza.current?.track({ typing: false, name: "" }); }, 3000);
  }, [mioNome]);
  return { scrivono, staScrivendo };
}
