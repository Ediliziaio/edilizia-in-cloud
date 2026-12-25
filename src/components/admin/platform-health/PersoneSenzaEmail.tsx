import { useState } from "react";
import { format, parseISO } from "date-fns";
import { it } from "date-fns/locale";
import { Mail, Phone, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { dataSalute } from "./data";
import { CAUSE } from "./email";
import { Cerca, ElencoSalute, Filtro, FineElenco, Vuoto } from "./HealthLists";
import { categorie, personeSenzaEmail, type Categoria, type EmailPersa, type Persona } from "./persone";
import { usePersoneSenzaEmail } from "./queries";
import { Tabella } from "./Tabella";

const pagina = 20;
const giorno = (data: string, ora: string | null) => format(parseISO(data), "EEE d MMM", { locale: it }) + (ora ? " · " + ora : "");
const quante = (n: number, una: string, tante: string) => n.toLocaleString("it-IT") + " " + (n === 1 ? una : tante);

function EmailNonArrivata({ email, oggi }: { email: EmailPersa; oggi: string }) {
  return (
    <li className="py-2 first:pt-0 last:pb-0">
      <p className="font-medium">{email.nome}{email.oggetto && <span className="font-normal text-muted-foreground"> · {email.oggetto}</span>}</p>
      <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <span>{dataSalute(email.ultimo, "d MMM · HH:mm")}</span>
        {email.tentativi > 1 && <span>{email.tentativi} tentativi</span>}
        {email.giorno && <span>Appuntamento {email.annullato ? "annullato, era" : email.giorno < oggi ? "del" : "previsto"} {giorno(email.giorno, email.ora)}</span>}
        <span>{CAUSE[email.causa].nome}</span>
      </p>
    </li>
  );
}

const colonne = [
  { titolo: "Nome" }, { titolo: "Azienda", largo: 170, da: 860 }, { titolo: "Telefono", largo: 145, da: 560 }, { titolo: "Cosa manca", largo: 210, da: 740 },
  { titolo: "Appuntamento", largo: 150 }, { titolo: "Email", largo: 60, da: 940, numero: true }, { titolo: "Ultima", largo: 75, da: 440 },
];

function rigaPersona(persona: Persona, oggi: string) {
  const [prima, ...altre] = persona.email;
  const passato = persona.email.find((e) => e.giorno);
  const telefono = persona.telefono && "tel:" + persona.telefono.replace(/[^\d+]/g, "");
  return {
    chiave: persona.chiave,
    nome: persona.nome ?? persona.indirizzo,
    celle: [
      persona.nome ?? persona.indirizzo,
      persona.azienda,
      telefono ? <a key="t" href={telefono} className="tabular-nums underline-offset-2 hover:underline focus-visible:underline">{persona.telefono}</a> : null,
      prima.nome + (altre.length ? " +" + altre.length : ""),
      persona.prossimo ? <strong key="a" className="font-semibold text-destructive">{giorno(persona.prossimo.giorno, persona.prossimo.ora)}</strong>
        : passato?.giorno ? <span key="a" className="text-muted-foreground">{passato.annullato ? "Annullato" : "Era " + giorno(passato.giorno, null)}</span> : null,
      persona.email.length,
      dataSalute(persona.ultima, "d MMM"),
    ],
    dettaglio: <>
      <div className="flex flex-wrap items-center gap-2">
        {telefono && <Button asChild size="sm" variant="outline"><a href={telefono}><Phone aria-hidden="true" className="mr-1.5 h-4 w-4" />Chiama</a></Button>}
        <Button asChild size="sm" variant="outline"><a href={"mailto:" + encodeURIComponent(persona.indirizzo).replace("%40", "@")}><Mail aria-hidden="true" className="mr-1.5 h-4 w-4" />Scrivi</a></Button>
        {persona.contatto && persona.aziendaId === PLATFORM_ADMIN_COMPANY_ID && <Button asChild size="sm" variant="outline">
          <Link to={"/admin/marketing/contatti/" + persona.contatto}><UserRound aria-hidden="true" className="mr-1.5 h-4 w-4" />Apri contatto</Link>
        </Button>}
        <span className="min-w-0 break-all text-xs text-muted-foreground">{persona.indirizzo}</span>
      </div>
      <ul aria-label="Email non arrivate" className="divide-y border-t pt-2">{persona.email.map((email) => <EmailNonArrivata key={email.chiave} email={email} oggi={oggi} />)}</ul>
      {persona.arrivataDopo && <p className="border-t pt-2 text-xs text-muted-foreground">Dopo ha ricevuto altre email, l’ultima il {dataSalute(persona.arrivataDopo, "d MMM · HH:mm")}.</p>}
    </>,
  };
}

export function PersoneSenzaEmail() {
  const [giorni, periodo] = useState(60);
  const [categoria, filtra] = useState<Categoria | "tutte">("tutte");
  const [ricerca, cerca] = useState("");
  const [visibili, mostra] = useState(pagina);
  const lettura = usePersoneSenzaEmail(giorni);
  const oggi = format(new Date(), "yyyy-MM-dd");
  const persone = lettura.data && personeSenzaEmail(lettura.data, oggi);
  const parola = ricerca.trim().toLowerCase();
  const risultati = (persone ?? []).filter((p) => (categoria === "tutte" || p.email.some((e) => e.categoria === categoria))
    && (!parola || [p.nome, p.indirizzo, p.telefono, p.azienda].some((v) => v?.toLowerCase().includes(parola))));

  return (
    <ElencoSalute
      title="Chi non ha ricevuto le email"
      description="Prima chi ha ancora un appuntamento, poi gli altri. Restano fuori gli indirizzi sbagliati o bloccati."
      toolbar={<>
        <Cerca label="Cerca persona o azienda" value={ricerca} onChange={(v) => { cerca(v); mostra(pagina); }} />
        <Filtro label="Tipo di email" value={categoria} onChange={(v) => { filtra(v as Categoria | "tutte"); mostra(pagina); }}>
          <option value="tutte">Tutte le email</option>
          {Object.entries(categorie).map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
        </Filtro>
        <Filtro label="Periodo" value={String(giorni)} onChange={(v) => { periodo(Number(v)); mostra(pagina); }}>
          {[7, 30, 60].map((n) => <option key={n} value={n}>Ultimi {n} giorni</option>)}
        </Filtro>
      </>}
    >
      {lettura.isLoading && <div role="status" aria-label="Caricamento persone" className="p-4"><Skeleton className="h-16 w-full" /></div>}
      {lettura.isError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b p-4 text-sm text-destructive">
        {persone ? "Aggiornamento non riuscito: questo è l’ultimo elenco letto." : "Non riesco a leggere l’elenco delle persone."}
        <Button type="button" variant="outline" size="sm" onClick={() => void lettura.refetch()}>Riprova</Button>
      </div>}
      {lettura.data?.troncato && <p role="note" className="border-b border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800 dark:bg-orange-950/30 dark:text-orange-200 sm:px-4">
        Troppe email per leggerle tutte: l’elenco può non essere completo. Scegli un periodo più breve.
      </p>}
      {persone && (risultati.length ? <>
        <p className="border-b px-3 py-2 text-xs text-muted-foreground sm:px-4">
          {quante(risultati.length, "persona", "persone")} · {quante(risultati.reduce((n, p) => n + p.email.length, 0), "email non arrivata", "email non arrivate")}
        </p>
        <Tabella titolo="Chi non ha ricevuto le email" colonne={colonne} righe={risultati.slice(0, visibili).map((p) => rigaPersona(p, oggi))} />
      </> : <Vuoto>{persone.length ? "Nessuna persona corrisponde alla ricerca." : "Nessuno è rimasto senza email in questo periodo."}</Vuoto>)}
      <FineElenco mostrati={visibili} totale={risultati.length} onMore={() => mostra(visibili + pagina)} />
    </ElencoSalute>
  );
}
