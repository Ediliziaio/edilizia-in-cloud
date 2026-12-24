/**
 * Pipeline di UNA campagna cold: dove si trovano adesso i suoi contatti.
 *
 *   Nel flusso   Da contattare → Email 1 → … → Email N → Flusso finito
 *   Risposte     Interessati · Domande · Altre risposte · Non interessati
 *   Usciti       Rimbalzate · Esclusi prima dell'invio · Disiscritti · Fermati
 *
 * Ogni colonna si apre sull'elenco dei suoi contatti (con ricerca e pagine):
 * numeri ed elenco vengono dalla stessa definizione di fase nel database
 * (outreach_campagna_iscrizioni), quindi non possono non tornare.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Link } from "react-router-dom";
import {
  ChevronRight, Mail, MessageSquareReply,
  ChevronLeft, CalendarClock,
} from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { Avviso, Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { OutreachConvertContactDialog } from "../OutreachConvertContactDialog";
import { separaCitazione } from "../postaViste";
import {
  costruisciFasi, faseIniziale, percentuale, numeroPasso, numero, followupSchiacciati,
  giorniLeggibili, rimbalziAlti, STATO_CAMPAGNA,
  type FaseVista, type StimaTempi, type RitmoBrand,
} from "./campagneFasi";
import {
  useCampagnaFasi, useCampagnaPassi, useCampagnaContatti, useUltimoFreno, CONTATTI_PER_PAGINA,
  type CampagnaRiepilogo, type ContattoCampagna, type FrenoRimbalzi,
} from "./useCampagneOutreach";

const INTENTO: Record<string, string> = {
  interested: "Interessato",
  question: "Domanda",
  not_interested: "Non interessato",
  unsubscribe: "Disiscrizione",
  other: "Altro",
};

const MOTIVO: Record<string, string> = {
  hard_bounce: "Rimbalzo definitivo: indirizzo inesistente",
  "indirizzo impossibile": "Il dominio non riceve posta",
  "dominio escluso": "Impresa esclusa dalla blocklist (dominio)",
  send_failed: "Invio non riuscito",
  send_rejected: "Rifiutato dal server del destinatario",
  optout_email: "Ha chiesto di non ricevere email",
  "Risposta del destinatario": "Ha risposto",
};

const GIORNI = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];

function dataBreve(iso: string | null | undefined, conOra = true): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const anno = d.getFullYear() !== new Date().getFullYear() ? `/${String(d.getFullYear()).slice(2)}` : "";
  const g = `${GIORNI[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}${anno}`;
  return conOra ? `${g} ${d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}` : g;
}

/**
 * Quando parte il prossimo messaggio: un orario già passato vuol dire «in coda».
 * Con la campagna in pausa non parte niente: «in coda, alla prossima finestra»
 * faceva credere il contrario.
 */
function prossimo(iso: string | null, adesso: number, ferma = false): string {
  if (!iso) return "";
  if (ferma) return "fermo: campagna in pausa";
  const d = new Date(iso);
  if (d.getTime() <= adesso) return "in coda, alla prossima finestra d'invio";
  const oggi = new Date(adesso);
  const domani = new Date(adesso); domani.setDate(oggi.getDate() + 1);
  const ora = d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === oggi.toDateString()) return `oggi alle ${ora}`;
  if (d.toDateString() === domani.toDateString()) return `domani alle ${ora}`;
  return dataBreve(iso, false);
}

export function CampagnaPipeline({ companyId, campagna, stima }: {
  companyId: string;
  campagna: CampagnaRiepilogo;
  /** stima dei tempi al ritmo vero delle caselle (null = campagna ferma o brand senza caselle) */
  stima: (StimaTempi & { brand: RitmoBrand }) | null;
}) {
  const fasiQ = useCampagnaFasi(companyId, campagna.sequence_id);
  const passiQ = useCampagnaPassi(campagna.sequence_id);
  const frenoQ = useUltimoFreno(campagna.sequence_id, campagna.stato === "paused");
  const fasi = useMemo(() => costruisciFasi(fasiQ.data ?? [], passiQ.data ?? []), [fasiQ.data, passiQ.data]);
  // Il genitore monta un componente per campagna (key): cambiando campagna la
  // colonna scelta riparte da capo da sola.
  const [scelta, setScelta] = useState<string | null>(null);
  const [adesso] = useState(() => Date.now());

  const pronta = !!fasiQ.data && !!passiQ.data;
  const attiva = scelta ?? (pronta ? faseIniziale(fasi) : null);
  const faseAttiva = fasi.find((f) => f.chiave === attiva) ?? null;
  const iscritti = fasi.reduce((s, f) => s + f.contatti, 0);
  const flusso = fasi.filter((f) => f.gruppo === "flusso");
  const risposte = fasi.filter((f) => f.gruppo === "risposta");
  const uscite = fasi.filter((f) => f.gruppo === "uscita");
  const totRisposte = risposte.reduce((s, f) => s + f.contatti, 0);
  const totUscite = uscite.reduce((s, f) => s + f.contatti, 0);
  const contattati = iscritti - (fasi.find((f) => f.chiave === "da_contattare")?.contatti ?? 0);
  const caldi = risposte
    .filter((f) => f.chiave === "risposta_interessato" || f.chiave === "risposta_domanda")
    .reduce((s, f) => s + f.contatti, 0);

  // «7 da richiamare» è la cosa da fare: apre l'elenco di chi richiamare e ci
  // porta lì, invece di essere una scritta verde in mezzo a una frase.
  const elenco = useRef<HTMLDivElement>(null);
  const apriDaRichiamare = () => {
    const chiave = ["risposta_interessato", "risposta_domanda"].find((k) => (fasi.find((f) => f.chiave === k)?.contatti ?? 0) > 0);
    if (!chiave) return;
    setScelta(chiave);
    requestAnimationFrame(() => elenco.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  };

  if (fasiQ.error || passiQ.error) {
    return <Avviso ruolo="alert">Non riesco a leggere la pipeline di questa campagna. Riprova tra poco.</Avviso>;
  }

  return (
    <div className={cn("space-y-3 transition-opacity", fasiQ.isFetching && !fasiQ.isLoading && "opacity-80")}>
      <Riepilogo
        campagna={campagna}
        stima={stima}
        iscritti={iscritti}
        contattati={contattati}
        daContattare={fasi.find((f) => f.chiave === "da_contattare")?.contatti ?? 0}
        nelFlusso={contattati - totRisposte - totUscite}
        totRisposte={totRisposte}
        totUscite={totUscite}
        caldi={caldi}
        onDaRichiamare={apriDaRichiamare}
        freno={frenoQ.data ?? null}
        adesso={adesso}
      />

      {stima && campagna.da_contattare > 0 && campagna.in_corso > 0 && followupSchiacciati(stima.brand) && (
        <Avviso>
            <strong className="font-semibold">I follow-up restano indietro.</strong> Ogni casella di {stima.brand.brand} manda al massimo{" "}
            {numero(Math.max(...stima.brand.caselle.map((c) => c.tetto)))} email al giorno e fino a {numero(stima.brand.nuovi_al_giorno ?? 0)} possono
            essere primi contatti: finché ce ne sono, i primi si prendono tutti i posti e le email successive partono in ritardo sul programma.
            Alzando il tetto delle caselle (Deliverability) e lasciando uguali i nuovi al giorno, i follow-up partono in tempo.
        </Avviso>
      )}

      <Riquadro titolo="Il percorso" icona={Mail} nota="dove si trova adesso ogni contatto · clicca una tappa per vedere chi c'è">
        <GrigliaFasi>
          {flusso.map((f) => (
            <Fase key={f.chiave} f={f} attiva={attiva === f.chiave} onClick={() => setScelta(f.chiave)} caricamento={!pronta}
              nota={f.contatti > 0 ? [f.prossimoInvio && prossimo(f.prossimoInvio, adesso, campagna.stato !== "active"), f.inPausa > 0 && `${f.inPausa} in pausa`].filter(Boolean).join(" · ") : ""} />
          ))}
        </GrigliaFasi>
      </Riquadro>

      <Esiti
        risposte={risposte}
        uscite={uscite}
        contattati={campagna.contattati}
        invii={campagna.messaggi_inviati}
        attiva={attiva}
        onScegli={setScelta}
        caricamento={!pronta}
      />

      {faseAttiva && (
        <div ref={elenco} className="scroll-mt-4">
        <ElencoContatti
          key={`${campagna.sequence_id}-${faseAttiva.chiave}`}
          companyId={companyId}
          sequenceId={campagna.sequence_id}
          fase={faseAttiva}
          nPassi={passiQ.data?.length ?? 0}
          adesso={adesso}
          ferma={campagna.stato !== "active"}
        />
        </div>
      )}
    </div>
  );
}

/**
 * Il riepilogo in cima: una frase, una barra, e la riga che dice quando
 * si spedisce davvero.
 *
 * Prima c'erano quattro numeri affiancati e, staccata in un angolo, la stima
 * della fine — il pezzo che interessa di più. E in nessun punto la pagina
 * diceva la cosa che chiunque si chiede guardando «0 contattati oggi»: che
 * di sabato non parte niente perché la finestra d'invio è lun–ven.
 */
function Riepilogo({
  campagna, stima, iscritti, daContattare, nelFlusso, totRisposte, totUscite, caldi, onDaRichiamare, freno, adesso,
}: {
  campagna: CampagnaRiepilogo;
  stima: (StimaTempi & { brand: RitmoBrand }) | null;
  iscritti: number; contattati: number; daContattare: number; nelFlusso: number;
  totRisposte: number; totUscite: number; caldi: number; onDaRichiamare: () => void;
  /** ultima fermata del freno dei rimbalzi, se la campagna è in pausa */
  freno: FrenoRimbalzi | null;
  adesso: number;
}) {
  // «Contattati» = chi ha ricevuto almeno un'email: lo stesso numero della
  // scheda della campagna e delle Statistiche. Prima qui si contava chiunque
  // fosse uscito da «Da contattare», compresi gli indirizzi rimbalzati al primo
  // invio: 417 qui, 390 nella scheda subito sopra.
  const contattati = campagna.contattati;
  const ferma = campagna.stato !== "active";
  const fin = stima ? finestraAdesso(stima.brand.giorni_invio, stima.brand.ora_inizio, stima.brand.ora_fine, new Date(adesso)) : null;

  // La parte fatta a sinistra, quella che resta a destra: prima «Da contattare»
  // riempiva l'inizio della barra e l'avanzamento stava in fondo a destra.
  const segmenti = [
    { chiave: "risposte", etichetta: "Hanno risposto", valore: totRisposte, colore: "bg-emerald-600" },
    { chiave: "in_corso", etichetta: "Nel flusso", valore: Math.max(0, nelFlusso), colore: "bg-primary" },
    { chiave: "uscite", etichetta: "Usciti", valore: totUscite, colore: "bg-muted-foreground/50" },
    { chiave: "da_contattare", etichetta: "Da contattare", valore: daContattare, colore: "bg-muted-foreground/20" },
  ].filter((x) => x.valore > 0);

  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-sm text-foreground">
          <span className="text-lg font-semibold">{numero(contattati)}</span>
          <span className="text-muted-foreground"> contattati su {numero(iscritti)}</span>
          {totRisposte > 0 ? (
            <>
              <span className="text-muted-foreground"> · </span>
              <span className="font-semibold">{numero(totRisposte)}</span>
              <span className="text-muted-foreground"> hanno risposto{contattati > 0 && ` (${percentuale(totRisposte, contattati)})`}</span>
            </>
          ) : (
            <span className="text-muted-foreground"> · nessuna risposta ancora</span>
          )}
        </p>
        {caldi > 0 && (
          <Button size="sm" variant="outline" onClick={onDaRichiamare} className={BOTTONE_SECONDARIO}>
            <MessageSquareReply className="h-3.5 w-3.5" /> {numero(caldi)} da richiamare <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
        {segmenti.map((sg) => (
          <span key={sg.chiave} className={cn("block h-full", sg.colore)} style={{ width: `${(sg.valore / Math.max(1, iscritti)) * 100}%` }} />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {segmenti.map((sg) => (
          <span key={sg.chiave} className="inline-flex items-center gap-1.5">
            <span className={cn("h-2 w-2 rounded-full", sg.colore)} aria-hidden />
            {sg.etichetta} <span className="font-semibold text-foreground">{numero(sg.valore)}</span>
          </span>
        ))}
      </div>

      <div className="mt-2.5 flex flex-wrap items-start gap-x-2 gap-y-1 border-t pt-2.5 text-xs">
        <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-muted-foreground">
          {ferma && freno ? (
            <span className="text-foreground">
              <strong className="font-semibold">Fermata dal freno dei rimbalzi</strong> {dataBreve(freno.fermato_at)}: {numero(freno.rimbalzi)} indirizzi
              inesistenti sulle ultime {numero(freno.prime_email)} prime email. Prima di riattivarla da Sequenze conviene far verificare gli
              indirizzi della lista; ripartendo, il conto ricomincia da zero.
            </span>
          ) : ferma ? (
            <span className="text-foreground">Campagna {(STATO_CAMPAGNA[campagna.stato]?.etichetta ?? campagna.stato).toLowerCase()}: non parte niente finché non la riattivi.</span>
          ) : fin && !fin.aperta ? (
            <>
              <span className="font-semibold text-foreground">Oggi non si spedisce.</span>{" "}
              {stima!.brand.brand} spedisce {giorniLeggibili(stima!.brand.giorni_invio)} dalle {stima!.brand.ora_inizio} alle {stima!.brand.ora_fine}: riprende {fin.riprende}.
            </>
          ) : (
            <span className="font-semibold text-foreground">Si sta spedendo adesso.</span>
          )}
          {!ferma && stima && daContattare > 0 && (
            <>
              {" "}Al ritmo di oggi ({numero(stima.capOggi)} email al giorno){" "}
              {stima.primi
                ? <>i primi contatti finiscono verso <span className="font-semibold text-foreground">{dataBreve(stima.primi.fine.toISOString(), false)}</span>, circa {numero(stima.primi.giorni)} {stima.primi.giorni === 1 ? "giorno" : "giorni"} d'invio.</>
                : stima.oltre
                  ? <span className="text-orange-700 dark:text-orange-400">servirebbero più di tre anni: alza il tetto delle caselle in Deliverability.</span>
                  : <>restano {numero(daContattare)} contatti da raggiungere.</>}
            </>
          )}
        </p>
      </div>
    </div>
  );
}

/** Giorno della settimana (0-6) e ora a Roma: la finestra d'invio vive su quel fuso. */
function oraEGiornoRoma(d: Date): { ora: number; giorno: number } {
  const parti = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Rome", hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(d);
  const nomi: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  let ora = 0, giorno = 0;
  for (const p of parti) {
    if (p.type === "hour") ora = parseInt(p.value, 10) % 24;
    else if (p.type === "weekday") giorno = nomi[p.value] ?? 0;
  }
  return { ora, giorno };
}

const NOMI_GIORNO = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

/**
 * Se adesso si spedisce, e quando riprende se no. Prima guardava solo l'ora
 * di chiusura: alle 6 di un lunedì diceva «si sta spedendo» con la finestra
 * che apriva alle 8.
 */
function finestraAdesso(giorni: number[], oraInizio: number, oraFine: number, d: Date): { aperta: boolean; riprende: string } {
  const { ora, giorno } = oraEGiornoRoma(d);
  if (giorni.includes(giorno)) {
    if (ora >= oraInizio && ora < oraFine) return { aperta: true, riprende: "" };
    if (ora < oraInizio) return { aperta: false, riprende: `oggi alle ${oraInizio}` };
  }
  for (let k = 1; k <= 7; k++) {
    const g = (giorno + k) % 7;
    if (giorni.includes(g)) return { aperta: false, riprende: `${k === 1 ? "domani" : NOMI_GIORNO[g]} alle ${oraInizio}` };
  }
  return { aperta: false, riprende: "quando il brand avrà dei giorni d'invio" };
}

/** Le fasi affiancate: larghe uguali, a capo quando non ci stanno. */
function GrigliaFasi({ children }: { children: ReactNode }) {
  return <div className="-mx-1.5 grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-1">{children}</div>;
}

/** Una fase del percorso, una risposta o un'uscita: si preme per vedere chi c'è. Vuota sbiadisce, ma resta al suo posto. */
function Fase({ f, nota, allerta, attiva, onClick, caricamento }: {
  f: FaseVista; nota?: string; allerta?: boolean; attiva: boolean; onClick: () => void; caricamento: boolean;
}) {
  const vuota = f.contatti === 0;
  return (
    <button type="button" onClick={onClick} aria-pressed={attiva} title={f.sottotitolo}
      className={cn("flex min-w-0 flex-col items-start rounded-lg px-1.5 py-1 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", attiva && "bg-primary/10 hover:bg-primary/10")}>
      <span className="text-xs text-muted-foreground">{f.titolo}</span>
      <span className={cn("text-base font-semibold leading-tight tabular-nums", vuota && "font-normal text-muted-foreground")}>{caricamento ? "…" : numero(f.contatti)}</span>
      {nota && <span className={cn("text-[11px]", allerta ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>{nota}</span>}
    </button>
  );
}

/**
 * Risposte e uscite. Le percentuali sono sui contattati, i rimbalzi sugli invii
 * come nelle Statistiche: sugli iscritti (migliaia mai raggiunti) dicevano tutte
 * «<1%», anche 37 rimbalzi su 621 invii.
 */
function Esiti({ risposte, uscite, contattati, invii, attiva, onScegli, caricamento }: {
  risposte: FaseVista[]; uscite: FaseVista[]; contattati: number; invii: number; attiva: string | null;
  onScegli: (chiave: string) => void; caricamento: boolean;
}) {
  const tutte = [...risposte, ...uscite];
  const usciti = tutte.reduce((s, f) => s + f.contatti, 0);
  const rimbalzi = uscite.find((f) => f.chiave === "rimbalzato")?.contatti ?? 0;
  const allerta = rimbalziAlti(rimbalzi, invii);
  // Gli esclusi non hanno ricevuto niente da qui: una quota non vorrebbe dire nulla.
  const quota = (f: FaseVista) => f.chiave === "escluso" ? "nessuna email partita"
    : f.chiave === "rimbalzato" ? (invii ? `${percentuale(f.contatti, invii)} degli invii` : "") : contattati ? `${percentuale(f.contatti, contattati)} dei contattati` : "";

  return (
    <>
      <Riquadro titolo="Risposte e uscite" icona={MessageSquareReply}
        nota={usciti === 0 ? "nessuno è ancora uscito dal flusso" : `${numero(usciti)} contatti hanno lasciato il flusso · clicca per vedere chi`}>
        <GrigliaFasi>
          {tutte.map((f) => (
            <Fase key={f.chiave} f={f} nota={f.contatti > 0 ? quota(f) : ""} allerta={allerta && f.chiave === "rimbalzato"}
              attiva={attiva === f.chiave} onClick={() => onScegli(f.chiave)} caricamento={caricamento} />
          ))}
        </GrigliaFasi>
      </Riquadro>
      {allerta && (
        <Avviso azione={<Button size="sm" variant="outline" className="h-8 bg-card" onClick={() => onScegli("rimbalzato")}>Vedi chi</Button>}>
          <strong className="font-semibold">Rimbalzi al {percentuale(rimbalzi, invii)} degli invii</strong> (la soglia è il 3%): oltre, i provider
          mandano in spam anche le email buone. Prima di arruolare altri contatti conviene verificare gli indirizzi della lista.
        </Avviso>
      )}
    </>
  );
}

function ElencoContatti({ companyId, sequenceId, fase, nPassi, adesso, ferma }: {
  companyId: string; sequenceId: string; fase: FaseVista; nPassi: number; adesso: number; ferma: boolean;
}) {
  const [testo, setTesto] = useState("");
  const [cerca, setCerca] = useState("");
  const [pagina, setPagina] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => { setCerca(testo); setPagina(0); }, 300);
    return () => clearTimeout(t);
  }, [testo]);

  const q = useCampagnaContatti(companyId, sequenceId, fase.chiave, cerca, pagina);
  const righe = q.data?.righe ?? [];
  const totale = q.data?.totale ?? 0;

  // Solo per le fasi "risposta": chi ha già un'opportunità aperta mostra il
  // chip "Opportunità creata" al posto del pulsante di creazione manuale.
  const contactIds = useMemo(
    () => (fase.gruppo === "risposta" ? (q.data?.righe ?? []).map((r) => r.contact_id).filter((id): id is string => !!id) : []),
    [q.data, fase.gruppo],
  );
  const oppQ = useQuery({
    queryKey: ["outreach-campagne", "opportunita-aperte", companyId, contactIds],
    enabled: contactIds.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .select("id, contact_id")
        .eq("company_id", companyId)
        .eq("status", "open")
        .in("contact_id", contactIds);
      if (error) throw error;
      const m = new Map<string, string>();
      for (const o of (data ?? []) as Array<{ id: string; contact_id: string }>) m.set(o.contact_id, o.id);
      return m;
    },
  });
  const opportunitaPerContatto = oppQ.data ?? new Map<string, string>();
  const da = totale === 0 ? 0 : pagina * CONTATTI_PER_PAGINA + 1;
  const a = Math.min(totale, (pagina + 1) * CONTATTI_PER_PAGINA);
  const passo = numeroPasso(fase.chiave);

  const colonne: [string, boolean?][] = fase.gruppo === "risposta" ? [["Esito"], ["Quando"], ["Risposta"], ["Email prima", true]]
    : fase.gruppo === "uscita" ? [["Motivo"], ["Ultimo invio"], ["Casella"], ["Email ricevute", true]]
      : [["Email ricevute", true], ["Ultimo invio"], ["Casella"], ["Prossimo invio"]];

  return (
    <Riquadro tabella titolo={fase.titolo} nota={<>{numero(fase.contatti)} contatti · <span>{fase.sottotitolo}</span></>}
      destra={<CampoRicerca etichetta="Cerca tra i contatti di questa fase" placeholder="Cerca azienda, email, città…" valore={testo} onCambia={setTesto} />}
      inAttesa={q.isLoading}
      errore={q.error && "Non riesco a caricare i contatti di questa fase."}
      vuoto={!q.isLoading && righe.length === 0 && (cerca ? "Nessun contatto trovato con questa ricerca." : "Nessun contatto in questa fase, per ora.")}>
      <div className={cn("transition-opacity", q.isFetching && "opacity-70")}>
        <Table>
          <TableHeader className="max-md:sr-only">
            <TableRow>
              <TableHead>Contatto</TableHead><TableHead>Persona</TableHead><TableHead>Email</TableHead><TableHead>Zona</TableHead>
              {colonne.map(([nome, numerica]) => <TableHead key={nome} className={cn(numerica && "text-right")}>{nome}</TableHead>)}
              {fase.gruppo === "risposta" && <TableHead><span className="sr-only">Opportunità</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {righe.map((r) => (
              <Riga
                key={r.enrollment_id} r={r} gruppo={fase.gruppo} nPassi={Math.max(nPassi, passo ?? 0)}
                companyId={companyId} adesso={adesso} ferma={ferma}
                opportunitaId={r.contact_id ? opportunitaPerContatto.get(r.contact_id) ?? null : null}
              />
            ))}
          </TableBody>
        </Table>
      </div>
      {totale > 0 && (
        <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
          <span className="tabular-nums">{numero(da)}–{numero(a)} di {numero(totale)}</span>
          <div className="flex gap-1">
            <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" disabled={pagina === 0 || q.isFetching} onClick={() => setPagina((p) => Math.max(0, p - 1))}>
              <ChevronLeft className="h-3.5 w-3.5" /> Indietro
            </Button>
            <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" disabled={a >= totale || q.isFetching} onClick={() => setPagina((p) => p + 1)}>
              Avanti <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </Riquadro>
  );
}

function Riga({ r, gruppo, nPassi, companyId, adesso, ferma, opportunitaId }: {
  r: ContattoCampagna; gruppo: FaseVista["gruppo"]; nPassi: number; companyId: string; adesso: number; ferma: boolean;
  opportunitaId: string | null;
}) {
  const titolo = r.azienda || r.nome || r.email || "Contatto";
  // Nelle liste importate il nome è spesso l'insegna: non ripeterlo sotto il titolo.
  const nomeDiverso = r.nome && r.azienda && r.nome.trim().toLowerCase() !== r.azienda.trim().toLowerCase() ? r.nome : null;
  const zona = [r.citta, r.provincia && r.provincia !== r.citta ? r.provincia : null].filter(Boolean).join(" · ") || "—";
  const ricevute = nPassi > 0 ? `${r.inviati} di ${nPassi}` : String(r.inviati);
  const interessante = r.risposta_intent === "interested" || r.risposta_intent === "question";
  // Le parole della persona, senza la nostra email citata sotto e senza «&amp;nbsp;».
  const risposta = r.risposta_testo ? separaCitazione(r.risposta_testo).testo.replace(/\s+/g, " ").trim() : "";

  const testoLungo = "max-w-64 truncate max-md:col-span-2 max-md:whitespace-normal";

  return (
    <RigaScheda>
      <TableCell className="max-w-64 truncate font-medium max-md:col-span-2" title={titolo}>
        {r.contact_id ? <Link to={`/admin/marketing/contatti/${r.contact_id}`} className="hover:text-primary hover:underline">{titolo}</Link> : titolo}
      </TableCell>
      <Dato nome="Persona" className={cn("max-w-40 truncate", !nomeDiverso && "max-md:hidden")} title={nomeDiverso ?? undefined}>{nomeDiverso ?? "—"}</Dato>
      <Dato nome="Email" className="max-w-60 truncate max-md:col-span-2" title={r.email ?? undefined}>{r.email ?? "—"}</Dato>
      <Dato nome="Zona">{zona}</Dato>
      {gruppo === "risposta" ? (
        <>
          <Dato nome="Esito">{r.risposta_intent ? INTENTO[r.risposta_intent] ?? "Altro" : "Da classificare"}</Dato>
          <Dato nome="Quando" className="tabular-nums">{dataBreve(r.risposta_at)}</Dato>
          <Dato nome="Risposta" className={cn(testoLungo, "md:max-w-80")} title={risposta || undefined}>{risposta ? `«${risposta}»` : "—"}</Dato>
          <Dato nome="Email prima" className="text-right tabular-nums">{ricevute}</Dato>
          <TableCell className="!py-1 text-right max-md:col-span-2">
            {interessante && r.contact_id && (
              opportunitaId ? (
                <Link to={`/admin/marketing/opportunita?apri=${opportunitaId}`} className="text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400">Opportunità creata</Link>
              ) : (
                <OutreachConvertContactDialog
                  companyId={companyId}
                  initialContactId={r.contact_id}
                  trigger={<Button size="sm" variant="outline" className="h-7 px-2 text-xs">Crea opportunità</Button>}
                />
              )
            )}
          </TableCell>
        </>
      ) : gruppo === "uscita" ? (
        <>
          <Dato nome="Motivo" className={testoLungo} title={r.motivo_stop ?? undefined}>{r.motivo_stop ? MOTIVO[r.motivo_stop] ?? r.motivo_stop : "—"}</Dato>
          <Dato nome="Ultimo invio" className="tabular-nums">{dataBreve(r.ultimo_invio_at)}</Dato>
          <Dato nome="Casella" className="max-w-52 truncate" title={r.casella ?? undefined}>{r.casella ?? "—"}</Dato>
          <Dato nome="Email ricevute" className="text-right tabular-nums">{ricevute}</Dato>
        </>
      ) : (
        <>
          <Dato nome="Email ricevute" className="text-right tabular-nums">{ricevute}</Dato>
          <Dato nome="Ultimo invio" className="tabular-nums">{dataBreve(r.ultimo_invio_at)}</Dato>
          <Dato nome="Casella" className="max-w-52 truncate" title={r.casella ?? undefined}>{r.casella ?? "—"}</Dato>
          <Dato nome="Prossimo invio" className="max-md:col-span-2">{r.prossimo_invio_at ? prossimo(r.prossimo_invio_at, adesso, ferma) : "—"}</Dato>
        </>
      )}
    </RigaScheda>
  );
}
