import { createContext, lazy, Suspense, useContext, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BookOpen, ChevronRight, Search, X } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { creaMetricheGuide, ContestoStatistiche } from "./statisticheGuide";
import { GiudizioGuida, RiepilogoGuide } from "./MetricheGuide";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

import type { Procedura } from "./ancore";
import { ContestoVociMenu } from "./vociMenu";
const Percorso = lazy(() => import("./Procedura"));
const GuideImpostazioni = lazy(() => import("./GuideImpostazioni"));
const RisposteGuide = lazy(() => import("./RisposteGuide"));
/** Accesa per tutti col via del titolare (27/12/2026). VITE_GUIDE_PASSI="false" riporta il pannello di prima. */
const risposteAttive = import.meta.env.VITE_GUIDE_PASSI !== "false";

const catalogo = [
  { id: "riprendi", area: "formazione", titolo: "Riprendere un corso", testo: "Trova il corso in La mia formazione e continua dal prossimo materiale." },
  { id: "vuoto", area: "formazione", titolo: "Non vedo i miei corsi", testo: "Controlla la ricerca, la pubblicazione e gli errori di caricamento dell’elenco vuoto." },
  { id: "gestisci", area: "corsi", titolo: "Trovare un corso da gestire", testo: "Usa i filtri di Crea corsi e distingui le bozze dai corsi pubblicati." },
  { id: "team", area: "assistenza", titolo: "Scrivere al team", testo: "Apri la chat con il supporto di Edilizia in Cloud." },
  { id: "ticket", area: "assistenza", titolo: "Aprire un ticket con Silvio", testo: "Descrivi il problema a Silvio e verifica cosa viene inviato al team." },
  { id: "telefono", area: "assistenza", titolo: "Richiedere una telefonata", testo: "Indica numero e orario preferito per la richiamata." },
] as const;

type Guida = typeof catalogo[number];
type Area = Guida["area"];
const sezioni = { formazione: "La mia formazione", corsi: "Crea corsi", assistenza: "Assistenza" };
const Contesto = createContext<{
  apri: (filtro?: string) => void;
  chiudi: () => void;
  assistenza?: () => void;
  guida?: Guida;
} | null>(null);

const sinonimi: Record<Guida["id"], string> = {
  riprendi: "riprendo riprendere continuare lezione lezioni video materiale formazione corsi",
  vuoto: "manca mancano spariti assenti trovo corso elenco vuoto formazione",
  gestisci: "creare modifica modificare pubblicare bozza bozze corsi lezioni",
  team: "contattare contatto scrivere operatore umano persona supporto aiuto",
  telefono: "telefonare telefono chiamata chiamare richiamata richiamatemi richiamare numero supporto",
  ticket: "aprire segnalare segnalazione problema errore ai chat supporto",
};

function normalizza(testo: string) {
  return testo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function corrisponde(g: Guida, domanda: string) {
  const filtro = normalizza(domanda).split(" ").filter(p =>
    !["come", "posso", "il", "la", "lo", "i", "un", "una", "di", "al", "del", "con", "mi", "a", "da", "per"].includes(p));
  const parole = normalizza([sezioni[g.area], g.titolo, g.testo, sinonimi[g.id]].join(" ")).split(" ");
  return filtro.every(p => parole.some(parola => parola.startsWith(p)));
}

export function CercaPrimaDellaChat({ chiudi }: { chiudi: () => void }) {
  const ctx = useContext(Contesto);
  const t = useT();
  if (!ctx?.assistenza || ctx.guida?.area === "assistenza" || import.meta.env.VITE_EIC_GUIDE_ASSISTENZA === "false") return null;
  return (
    <Button type="button" className="h-auto w-full justify-start gap-3 rounded-xl p-3 text-left" variant="outline" onClick={() => { chiudi(); ctx.apri(); }}>
      <BookOpen className="h-5 w-5 shrink-0 text-primary" aria-hidden /> {t("Guide e video del gestionale")}
    </Button>
  );
}

export function PulsanteGuide({ mobile = false, impostazioni = false, centro = false }: { mobile?: boolean; impostazioni?: boolean; centro?: boolean }) {
  const guide = useContext(Contesto);
  if (!guide) return null;
  const titolo = centro ? "Centro guide" : impostazioni ? "Guide delle impostazioni" : "Guide";
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => guide.apri(impostazioni ? "Impostazioni" : "")} aria-label={titolo} title={titolo}
      className={mobile ? "min-h-14 w-full justify-start gap-3 rounded-xl px-4" : "h-9 rounded-full px-2.5 lg:px-3.5"}>
      <BookOpen className="h-4 w-4" aria-hidden />
      <span className={mobile || impostazioni || centro ? "" : "hidden lg:inline"}>{titolo}</span>
    </Button>
  );
}

export function PassoGuida({ testi }: { testi: Partial<Record<Guida["id"], string>> }) {
  const ctx = useContext(Contesto);
  const guida = ctx?.guida;
  if (!guida || !testi[guida.id]) return null;
  return (
    <aside aria-live="polite" className="flex shrink-0 items-start gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm">
      <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <div className="flex-1"><strong>{guida.titolo}</strong><p>{testi[guida.id]}</p>
        <GiudizioGuida key={guida.id} assistenza={guida.area === "assistenza" ? undefined : ctx.assistenza} />
      </div>
      <button type="button" className="rounded p-1 hover:bg-muted" aria-label="Chiudi guida" onClick={ctx.chiudi}><X className="h-4 w-4" /></button>
    </aside>
  );
}

/** Quello che serve alla pagina «Guide», che sta fuori dal pannello. */
export const ContestoPagina = createContext<{ vociMenu: string[]; assistenza?: () => void; avvia: (p: Procedura) => void } | null>(null);

type Props = {
  scope: string;
  children: ReactNode;
  accesso: Record<Area, boolean> & { impostazioni?: boolean };
  apriCanali: () => void;
  assistenzaAperta: boolean;
};

export function GuideAzienda({ scope, children, accesso, apriCanali, assistenzaAperta }: Props) {
  const [metriche, cambiaMetriche] = useState(creaMetricheGuide);
  const [percorso, imposta] = useState<Procedura>();
  const [vociMenu, segnalaVoci] = useState<string[]>([]);
  const [ricercaContata, contaRicerca] = useState(false);
  const [aperto, setAperto] = useState(false);
  const [ricerca, setRicerca] = useState("");
  const [scelta, scegli] = useState<Guida>();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const disponibili = catalogo.filter(g => accesso[g.area]);
  const guida = scelta && accesso[scelta.area] &&
    (scelta.area === "assistenza" ? assistenzaAperta : pathname === "/azienda/" + scelta.area)
    ? scelta : undefined;

  // La destinazione può arrivare dopo la chiusura del pannello. Azzera
  // la guida solo quando si lascia la pagina o si chiude l’assistenza.
  const [precedente, aggiorna] = useState({ scope, pathname, assistenzaAperta });
  if (scope !== precedente.scope || pathname !== precedente.pathname || assistenzaAperta !== precedente.assistenzaAperta) {
    aggiorna({ scope, pathname, assistenzaAperta });
    if (scope !== precedente.scope) {
      cambiaMetriche(creaMetricheGuide());
      imposta(undefined);
      scegli(undefined);
      setAperto(false);
      setRicerca("");
    } else if (scelta?.area === "assistenza" ? !assistenzaAperta : pathname !== precedente.pathname && !guida) {
      scegli(undefined);
    }
  }

  if (percorso && (!accesso.impostazioni || assistenzaAperta)) imposta(undefined);

  function chiudiPannello() {
    setAperto(false);
    setRicerca("");
  }

  function avvia(g: Guida) {
    metriche.registra("apertura");
    scegli(g);
    chiudiPannello();
    if (g.area === "assistenza") {
      metriche.registra("canali");
      apriCanali();
    } else if (pathname !== "/azienda/" + g.area) navigate("/azienda/" + g.area);
  }

  const vaiAllaPagina = () => { metriche.registra("destinazione"); scegli(undefined); chiudiPannello(); };

  const assistenza = accesso.assistenza ? () => {
    metriche.registra("canali");
    scegli(undefined);
    chiudiPannello();
    apriCanali();
  } : undefined;
  const risultati = disponibili.filter(g => corrisponde(g, ricerca));
  const pagina = pathname === "/azienda/formazione" ? "formazione" : pathname === "/azienda/corsi" ? "corsi" : undefined;
  const ordine = Object.entries(sezioni).sort(([a], [b]) => Number(b === pagina) - Number(a === pagina));

  const vuoto = !risultati.length && (!disponibili.length && !ricerca.trim()
    ? <p className="text-sm">Per questo profilo non ci sono ancora guide. Chiedi al responsabile aziendale di verificare i tuoi accessi.</p>
    : <div className="text-sm"><p role="status">Nessuna guida trovata. Prova con altre parole.</p><Button variant="link" onClick={() => { contaRicerca(false); setRicerca(""); }}>Mostra tutte</Button></div>);

  const sezioniBase = ordine.map(([area, nome]) => {
              const elenco = risultati.filter(g => g.area === area);
              return elenco.length > 0 && (
                <section key={area} className="mb-6">
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{nome}{!ricerca.trim() && area === pagina && " · In questa pagina"}</h3>
                  <div className="divide-y rounded-xl border">
                    {elenco.map(g => (
                      <button type="button" key={g.id} onClick={() => avvia(g)} className="flex w-full items-center gap-2 rounded-lg p-3 text-left text-sm hover:bg-muted">
                        <span className="flex-1"><strong className="font-medium">{g.titolo}</strong><span className="mt-1 block text-muted-foreground">{g.testo}</span></span>
                        <ChevronRight className="h-4 w-4" aria-hidden />
                      </button>
                    ))}
                  </div>
                </section>
              );
            });

  return (
    <ContestoStatistiche.Provider value={metriche}>
      <Contesto.Provider value={{ guida, assistenza, chiudi: () => scegli(undefined), apri: (filtro = "") => { imposta(undefined); contaRicerca(false); setRicerca(filtro); setAperto(true); } }}>
        <ContestoPagina.Provider value={{ vociMenu, assistenza, avvia: procedura => {
          imposta(procedura);
          if (pathname !== procedura.percorso) navigate(procedura.percorso);
        } }}>
          <ContestoVociMenu.Provider value={segnalaVoci}>{children}</ContestoVociMenu.Provider>
        </ContestoPagina.Provider>
        {percorso && accesso.impostazioni && !aperto && (
          <Suspense fallback={null}>
            <Percorso key={percorso.numero} guida={percorso} chiudi={() => imposta(undefined)} />
          </Suspense>
        )}
        <Sheet open={aperto} onOpenChange={v => { if (!v) chiudiPannello(); }}>
          <SheetContent className="overflow-y-auto sm:max-w-md">
            <SheetHeader>
              <SheetTitle>Guide</SheetTitle>
              <SheetDescription>Cerca un’attività o scegli una guida per vedere i passaggi.</SheetDescription>
            </SheetHeader>
            <div className="relative my-5">
              <Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input className="pl-9" placeholder={risposteAttive ? "Cosa vuoi fare? Prova “creare un utente”" : "Cerca nelle guide"} aria-label="Cerca nelle guide" value={ricerca} autoComplete="off" maxLength={150} onChange={e => {
                if (!ricercaContata && e.target.value.trim()) metriche.registra("ricerca");
                contaRicerca(Boolean(e.target.value.trim()));
                setRicerca(e.target.value);
              }} />
            </div>
            {assistenza && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-1 text-sm">
                <span>Preferisci parlare con il team?</span>
                <Button type="button" size="sm" variant="outline" onClick={assistenza}>Apri assistenza</Button>
              </div>
            )}
            {!accesso.impostazioni && vuoto}
            {accesso.impostazioni && (
              <Button type="button" variant="secondary" className="mb-4 w-full" onClick={() => { chiudiPannello(); navigate("/azienda/guide"); }}>
                <BookOpen aria-hidden className="mr-2 h-4 w-4" />Tutte le guide e i video
              </Button>
            )}
            {!accesso.impostazioni && sezioniBase}
            {accesso.impostazioni && (
              <Suspense fallback={<p role="status">Caricamento delle guide…</p>}>
                {risposteAttive ? (
                  <RisposteGuide ricerca={ricerca} vociMenu={vociMenu} assistenza={assistenza} chiudi={vaiAllaPagina} avvia={procedura => {
                    scegli(undefined);
                    chiudiPannello();
                    imposta(procedura);
                    if (pathname !== procedura.percorso) navigate(procedura.percorso);
                  }}>
                    {trovata => <GuideImpostazioni ricerca={ricerca} vuoto={trovata ? null : vuoto} assistenza={assistenza} chiudi={vaiAllaPagina} />}
                  </RisposteGuide>
                ) : <GuideImpostazioni ricerca={ricerca} vuoto={vuoto} assistenza={assistenza} chiudi={vaiAllaPagina} />}
              </Suspense>
            )}
            {/* Con le guide del gestionale, queste poche voci stanno in fondo: sopra va quello che serve alla pagina aperta. */}
            {accesso.impostazioni && sezioniBase}
            <RiepilogoGuide />
          </SheetContent>
        </Sheet>
      </Contesto.Provider>
    </ContestoStatistiche.Provider>
  );
}
