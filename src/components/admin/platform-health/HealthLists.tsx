import { useState } from "react";
import type { TonoNumero } from "@/components/admin/NumeriPagina";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  dataSalute, formattaPercentuale, latenzaSalute, messaggioLeggibile, nomeFunzione, ordineStatiJob, statoJob, statiJob, tempoSalute,
  type FunzioneRiga, type JobRiga,
} from "./data";
import { CAUSE, riepilogoEmail, servizioEmail, tipoInvio, type ServizioRiga } from "./email";
import { frequenzaInParole, partenzaSuccessiva } from "./pianificazione";
import { useInviiEmail, useSchermateInErrore, useSegnalazioni } from "./queries";
import { Cerca, ElencoSalute, Filtro, FineElenco, Vuoto } from "./Pezzi";
import { Dettagli, Tabella, Voce } from "./Tabella";

export { Cerca, ElencoSalute, Filtro, FineElenco, Vuoto };

const pagina = 20;

/** Zero in grigio, il resto in evidenza: a colpo d’occhio si vede dove guardare. */
function Errori({ numero }: { numero: number }) {
  return <span className={numero > 0 ? "font-semibold text-destructive" : "text-muted-foreground"}>{numero.toLocaleString("it-IT")}</span>;
}

const tonoJob: Record<keyof typeof statiJob, TonoNumero> = {
  guasti: "critico",
  fermi: "critico",
  rientrati: "attenzione",
  regolari: "buono",
  "senza-esecuzioni": "spento",
  disattivati: "spento",
};

export function JobPianificati({ job, jobFalliti, riferimento, filtroIniziale = "tutti" }: {
  job: JobRiga[];
  jobFalliti: JobRiga[];
  riferimento: string;
  filtroIniziale?: string;
}) {
  const [ricerca, cerca] = useState("");
  const [filtro, filtra] = useState<string>(filtroIniziale);
  const [visibili, mostra] = useState(pagina);
  const termini = ricerca.trim().toLocaleLowerCase("it");
  const perJob = new Map(jobFalliti.map((entry) => [entry.job, entry]));
  const adesso = Date.parse(riferimento);
  const righe = job.map((entry) => {
    const storico = perJob.get(entry.job);
    return { entry, storico, stato: statoJob(entry, storico, riferimento), frequenza: frequenzaInParole(entry.schedule, adesso) };
  });
  const risultati = righe
    .filter(({ entry, stato, frequenza }) => (filtro === "tutti" || stato === filtro) &&
      [entry.job, entry.schedule ?? "", frequenza].join(" ").toLocaleLowerCase("it").includes(termini))
    .sort((a, b) => ordineStatiJob[a.stato] - ordineStatiJob[b.stato] || b.entry.falliti - a.entry.falliti || a.entry.job.localeCompare(b.entry.job));

  return (
    <ElencoSalute
      title="Lavori automatici"
      description="Quello che la piattaforma fa da sola: invii, sincronizzazioni, backup. Conteggi delle ultime 24 ore, orari italiani."
      toolbar={<>
        <Cerca label="Cerca lavoro o frequenza" value={ricerca} onChange={(value) => { cerca(value); mostra(pagina); }} />
        <Filtro label="Stato dei lavori" value={filtro} onChange={(value) => { filtra(value); mostra(pagina); }}>
          <option value="tutti">Tutti gli stati ({job.length})</option>
          {Object.entries(statiJob).map(([key, label]) => (
            <option key={key} value={key}>{label} ({righe.filter(({ stato }) => stato === key).length})</option>
          ))}
        </Filtro>
      </>}
    >
      {risultati.length ? (
        <Tabella
          titolo="Lavori automatici"
          colonne={[
            { titolo: "Lavoro" }, { titolo: "Stato", largo: 130 }, { titolo: "Frequenza", largo: 180, da: 620 }, { titolo: "Ultima", largo: 140, da: 440 },
            { titolo: "Prossima", largo: 175, da: 900 }, { titolo: "Esecuzioni", largo: 90, da: 760, numero: true }, { titolo: "Errori", largo: 65, da: 760, numero: true },
          ]}
          righe={risultati.slice(0, visibili).map(({ entry, storico, stato, frequenza }) => {
            const prossima = stato === "disattivati" ? null : partenzaSuccessiva(entry.schedule, adesso);
            const errore = entry.ultimo_errore ?? storico?.errore;
            return {
              chiave: entry.job,
              nome: entry.job,
              celle: [
                <span key="n" title={entry.job} className="font-mono text-[13px]">{entry.job}</span>,
                <Stato key="s" tono={tonoJob[stato]}>{statiJob[stato]}</Stato>,
                frequenza,
                entry.ultima ? tempoSalute(entry.ultima, riferimento) : "Non in 24 ore",
                prossima ? tempoSalute(prossima.toISOString(), riferimento) : null,
                entry.esecuzioni,
                <Errori key="e" numero={entry.falliti} />,
              ],
              dettaglio: <>
                <Dettagli>
                  <Voce nome="Nome completo"><span className="break-all">{entry.job}</span></Voce>
                  <Voce nome="Orario tecnico"><code className="break-all">{entry.schedule}</code></Voce>
                  <Voce nome="Ultima esecuzione">{dataSalute(entry.ultima ?? storico?.ultima)}</Voce>
                  <Voce nome="Prossima esecuzione">{dataSalute(prossima?.toISOString())}</Voce>
                  {storico && <Voce nome="Errori nelle ultime 48 ore">{storico.falliti} su {storico.esecuzioni} esecuzioni</Voce>}
                </Dettagli>
                {errore && <p className="whitespace-pre-wrap break-words border-t pt-2 text-xs">{errore}</p>}
              </>,
            };
          })}
        />
      ) : <Vuoto>{job.length ? "Nessun lavoro corrisponde ai filtri." : "Nessun lavoro automatico registrato."}</Vuoto>}
      <FineElenco mostrati={visibili} totale={risultati.length} onMore={() => mostra(visibili + pagina)} />
    </ElencoSalute>
  );
}

export function FunzioniMisurate({ funzioni, riferimento }: { funzioni: FunzioneRiga[]; riferimento: string }) {
  const [ricerca, cerca] = useState("");
  const [filtro, filtra] = useState("tutte");
  const [ordina, cambiaOrdine] = useState("errori");
  const [visibili, mostra] = useState(pagina);

  const risultati = funzioni
    .filter((entry) => (filtro !== "errori" || entry.errori > 0) && (entry.funzione + " " + (nomeFunzione(entry.funzione) ?? "")).toLocaleLowerCase("it").includes(ricerca.trim().toLocaleLowerCase("it")))
    .sort((a, b) => {
      if (ordina === "latenza") return (b.latenza_media_ms ?? -1) - (a.latenza_media_ms ?? -1);
      if (ordina === "chiamate") return b.chiamate - a.chiamate;
      return b.errori - a.errori || b.chiamate - a.chiamate;
    });
  return (
    <ElencoSalute
      title="Funzioni"
      description="I servizi usati nelle ultime 24 ore: quante volte, con quali errori e quanto ci mettono."
      toolbar={<>
        <Cerca label="Cerca funzione" value={ricerca} onChange={(value) => { cerca(value); mostra(pagina); }} />
        <Filtro label="Esito funzioni" value={filtro} onChange={(value) => { filtra(value); mostra(pagina); }}>
          <option value="tutte">Tutte le funzioni</option>
          <option value="errori">Solo con errori</option>
        </Filtro>
        <Filtro label="Ordina funzioni" value={ordina} onChange={(value) => { cambiaOrdine(value); mostra(pagina); }}>
          <option value="errori">Più errori</option>
          <option value="latenza">Più lente</option>
          <option value="chiamate">Più chiamate</option>
        </Filtro>
      </>}
    >
      {risultati.length ? (
        <Tabella
          titolo="Funzioni"
          colonne={[
            { titolo: "Funzione" }, { titolo: "Chiamate", largo: 90, da: 440, numero: true }, { titolo: "Errori", largo: 65, numero: true }, { titolo: "% errori", largo: 80, da: 760, numero: true },
            { titolo: "Tempo medio", largo: 110, numero: true }, { titolo: "Massimo", largo: 100, da: 620, numero: true }, { titolo: "Ultima", largo: 180, da: 700 },
          ]}
          righe={risultati.slice(0, visibili).map((entry) => {
            const nome = nomeFunzione(entry.funzione);
            return {
              chiave: entry.funzione,
              nome: nome ?? entry.funzione,
              celle: [
                nome ?? <span key="n" title={entry.funzione} className="font-mono text-[13px]">{entry.funzione}</span>,
                entry.chiamate.toLocaleString("it-IT"),
                <Errori key="e" numero={entry.errori} />,
                formattaPercentuale(entry.chiamate > 0 ? entry.errori / entry.chiamate * 100 : null),
                latenzaSalute(entry.latenza_media_ms),
                latenzaSalute(entry.latenza_max_ms),
                tempoSalute(entry.ultima, riferimento),
              ],
              dettaglio: <Dettagli>
                <Voce nome="Nome tecnico"><span className="break-all font-mono">{entry.funzione}</span></Voce>
                <Voce nome="Ultima chiamata">{dataSalute(entry.ultima)}</Voce>
              </Dettagli>,
            };
          })}
        />
      ) : <Vuoto>{funzioni.length ? "Nessuna funzione corrisponde ai filtri." : "Nessuna chiamata misurata nelle ultime 24 ore."}</Vuoto>}
      <FineElenco mostrati={visibili} totale={risultati.length} onMore={() => mostra(visibili + pagina)} />
    </ElencoSalute>
  );
}

const origini: Record<string, string> = { edge: "Funzione", cron: "Lavoro automatico", commesse: "Commesse", schermata: "Schermata dell’utente" };

type FiltriErrori = { filtroIniziale?: string; ricercaIniziale?: string };

export function ErroriRecenti(props: FiltriErrori) {
  const piattaforma = useSegnalazioni();
  const schermate = useSchermateInErrore();
  return <ListaErrori {...props} piattaforma={piattaforma} schermate={schermate} />;
}

export function ListaErrori({ piattaforma, schermate, filtroIniziale = "", ricercaIniziale = "" }: FiltriErrori & {
  piattaforma: ReturnType<typeof useSegnalazioni>;
  schermate: ReturnType<typeof useSchermateInErrore>;
}) {
  const { isLoading, error } = piattaforma;
  const segnalazioni = [...(piattaforma.data ?? []), ...(schermate.data ?? [])].sort((a, b) => b.avvenuto_il.localeCompare(a.avvenuto_il));
  const adesso = new Date(Math.max(piattaforma.dataUpdatedAt, schermate.dataUpdatedAt)).toISOString();
  const refetch = () => { void piattaforma.refetch(); void schermate.refetch(); };
  const [ricerca, cerca] = useState(ricercaIniziale);
  const [filtro, filtra] = useState(["schermate", "errore_tecnico", "azione_richiesta"].includes(filtroIniziale) ? filtroIniziale : "tutte");
  const [visibili, mostra] = useState(pagina);
  const termine = ricerca.trim().toLocaleLowerCase("it");
  const risultati = segnalazioni.filter((entry) =>
    (filtro === "tutte" || (filtro === "schermate" ? entry.origine === "schermata" : entry.categoria === filtro)) && [
      entry.componente, nomeFunzione(entry.componente ?? ""), entry.messaggio, entry.azienda_nome, entry.origine, origini[entry.origine],
      entry.codice == null ? "" : "HTTP " + entry.codice,
    ].join(" ").toLocaleLowerCase("it").includes(termine),
  );

  return (
    <ElencoSalute
      title="Segnalazioni"
      description={piattaforma.data?.length === 100
        ? "Le 100 cause più recenti delle ultime 48 ore."
        : "Tutti gli errori delle ultime 48 ore, raggruppati per causa."}
      toolbar={<>
        <Cerca label="Cerca componente, azienda o codice" value={ricerca} onChange={(value) => { cerca(value); mostra(pagina); }} />
        <Filtro label="Tipo di segnalazione" value={filtro} onChange={(value) => { filtra(value); mostra(pagina); }}>
          <option value="tutte">Tutte le segnalazioni</option>
          <option value="errore_tecnico">Errori tecnici</option>
          <option value="azione_richiesta">Azioni richieste</option>
          <option value="schermate">Schermate degli utenti</option>
        </Filtro>
      </>}
    >
      {isLoading && <div role="status" aria-label="Caricamento segnalazioni" className="p-4"><Skeleton className="h-16 w-full" /></div>}
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b p-4 text-sm text-destructive">
        Non riesco a caricare le segnalazioni.
        <Button type="button" variant="outline" size="sm" onClick={refetch}>Riprova</Button>
      </div>}
      {schermate.error && !error && <p role="alert" className="border-b px-4 py-3 text-sm sm:px-5">Non riesco a leggere gli errori delle schermate: l’elenco è incompleto.</p>}
      {!isLoading && !schermate.isLoading && !error && !schermate.error && risultati.length === 0 && (
        <Vuoto>{segnalazioni.length ? "Nessuna segnalazione corrisponde ai filtri." : "Nessun errore registrato nelle ultime 48 ore."}</Vuoto>
      )}
      {risultati.length > 0 && (
        <Tabella
          titolo="Segnalazioni"
          colonne={[
            { titolo: "Errore" }, { titolo: "Tipo", largo: 140, da: 560 }, { titolo: "Dove", largo: 190, da: 760 }, { titolo: "Azienda", largo: 150, da: 960 },
            { titolo: "Codice", largo: 90, da: 860 }, { titolo: "Eventi", largo: 65, numero: true }, { titolo: "Ultimo", largo: 140, da: 440 },
          ]}
          righe={risultati.slice(0, visibili).map((entry) => {
            const messaggio = messaggioLeggibile(entry.messaggio, entry.codice);
            return {
              chiave: entry.origine + "-" + entry.id,
              nome: messaggio,
              celle: [
                messaggio,
                <Stato key="t" tono={entry.categoria === "azione_richiesta" ? "attenzione" : "critico"}>
                  {entry.categoria === "azione_richiesta" ? "Azione richiesta" : "Errore tecnico"}
                </Stato>,
                entry.componente ? nomeFunzione(entry.componente) ?? entry.componente : null,
                entry.azienda_nome,
                entry.codice != null ? "HTTP " + entry.codice : null,
                entry.numero_eventi,
                tempoSalute(entry.avvenuto_il, adesso),
              ],
              dettaglio: <>
                <p className="whitespace-pre-wrap break-words">{entry.messaggio && !/^HTTP \d+$/.test(entry.messaggio) ? entry.messaggio : messaggio}</p>
                <Dettagli>
                  <Voce nome="Origine">{origini[entry.origine] ?? entry.origine}</Voce>
                  <Voce nome="Gravità">{entry.gravita}</Voce>
                  <Voce nome="Primo evento">{dataSalute(entry.primo_evento)}</Voce>
                  <Voce nome="Ultimo evento">{dataSalute(entry.avvenuto_il)}</Voce>
                </Dettagli>
              </>,
            };
          })}
        />
      )}
      <FineElenco mostrati={visibili} totale={risultati.length} onMore={() => mostra(visibili + pagina)} />
    </ElencoSalute>
  );
}

const statiEmail: Record<ServizioRiga["stato"], { nome: string; tono: TonoNumero }> = {
  fermo: { nome: "Non partono", tono: "critico" },
  errori: { nome: "Con errori", tono: "attenzione" },
  ripartito: { nome: "Ripartite", tono: "neutro" },
  ok: { nome: "Nessun blocco", tono: "buono" },
};

export function InviiEmail() {
  const invii = useInviiEmail();
  return <ListaInvii invii={invii} />;
}

export function ListaInvii({ invii }: { invii: ReturnType<typeof useInviiEmail> }) {
  const [filtro, filtra] = useState("tutte");
  const [visibili, mostra] = useState(pagina);
  const dati = invii.data && riepilogoEmail(invii.data);
  const normali = ["indirizzo", "azienda-credito"];
  const risultati = (dati?.cause ?? []).filter((riga) => filtro === "tutte" || (filtro === "guasti") !== normali.includes(riga.causa));
  const numero = (n: number) => n.toLocaleString("it-IT");

  return (
    <ElencoSalute
      title="Email"
      description="Invii delle ultime 48 ore: cosa è partito, cosa no e perché."
      toolbar={<Filtro label="Cause da mostrare" value={filtro} onChange={(value) => { filtra(value); mostra(pagina); }}>
        <option value="tutte">Tutte le cause</option>
        <option value="guasti">Solo guasti di invio</option>
        <option value="normali">Indirizzi e credito aziende</option>
      </Filtro>}
    >
      {invii.isLoading && <div role="status" aria-label="Caricamento email" className="p-4"><Skeleton className="h-16 w-full" /></div>}
      {invii.isError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b p-4 text-sm text-destructive">
        {dati ? "Aggiornamento non riuscito: questi sono gli ultimi dati letti." : "Non riesco a leggere gli invii email: stato non verificato."}
        <Button type="button" variant="outline" size="sm" onClick={() => void invii.refetch()}>Riprova</Button>
      </div>}
      {dati?.incompleto && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b p-4 text-sm text-destructive">
        Non riesco a controllare gli invii più vecchi di 48 ore: lo stato non è completo.
        <Button type="button" variant="outline" size="sm" onClick={() => void invii.refetch()}>Riprova</Button>
      </div>}
      {dati?.vuoto && <Vuoto>Nessuna email inviata o tentata nelle ultime 48 ore.</Vuoto>}
      {dati && (!dati.vuoto || dati.servizi.length > 0) && <>
        {dati.troncato && <p role="note" className="border-b bg-orange-50 px-4 py-2 text-xs text-orange-800 dark:bg-orange-950/30 dark:text-orange-200 sm:px-5">
          Troppi invii per leggerli tutti ({numero(dati.partite)} partiti, {numero(dati.fallite)} non partiti): qui sotto ci sono solo i più recenti.
        </p>}
        <div className="border-b"><Tabella
          titolo="Riepilogo per servizio"
          colonne={[
            { titolo: "Servizio" }, { titolo: "Stato", largo: 135 }, { titolo: "Partite", largo: 80, da: 440, numero: true }, { titolo: "Non partite", largo: 95, da: 440, numero: true },
            { titolo: "Ultima riuscita", largo: 140, da: 680 }, { titolo: "Ultima non partita", largo: 150, da: 820 },
          ]}
          righe={dati.servizi.map((servizio) => ({
            chiave: servizio.provider ?? "",
            nome: servizioEmail(servizio.provider).nome,
            celle: [
              servizioEmail(servizio.provider).nome,
              <Stato key="s" tono={statiEmail[servizio.stato].tono}>{statiEmail[servizio.stato].nome}</Stato>,
              numero(servizio.partite),
              <Errori key="n" numero={servizio.fallite} />,
              dataSalute(servizio.ultimoOk, "d MMM · HH:mm"),
              dataSalute(servizio.ultimoKo, "d MMM · HH:mm"),
            ],
            dettaglio: servizio.nota && <p className="text-xs text-muted-foreground">{servizio.nota}</p>,
          }))}
        /></div>
        {dati.vuoto ? null : risultati.length ? (
          <Tabella
            titolo="Perché non sono partite"
            colonne={[
              { titolo: "Perché non sono partite" }, { titolo: "Servizio", largo: 130, da: 560 }, { titolo: "Email", largo: 70, numero: true }, { titolo: "Persone", largo: 80, da: 440, numero: true },
              { titolo: "Aziende", largo: 80, da: 680, numero: true }, { titolo: "Ultima", largo: 150, da: 820 },
            ]}
            righe={risultati.slice(0, visibili).map((riga) => ({
              chiave: (riga.provider ?? "") + riga.causa,
              nome: CAUSE[riga.causa].nome,
              celle: [CAUSE[riga.causa].nome, servizioEmail(riga.provider).nome, numero(riga.volte), numero(riga.persone), numero(riga.aziende), tempoSalute(riga.ultimo, dati.al)],
              dettaglio: <>
                <p>{CAUSE[riga.causa].causa} <span className="font-medium">{CAUSE[riga.causa].rimedio}</span></p>
                <Dettagli>
                  <Voce nome="Tipo di invio">{riga.flussi.map(tipoInvio).join(", ")}</Voce>
                  <Voce nome="Prima volta nel periodo">{dataSalute(riga.primo)}</Voce>
                  <Voce nome="Ultima volta">{dataSalute(riga.ultimo)}</Voce>
                </Dettagli>
                <p className="whitespace-pre-wrap break-words border-t pt-2 text-xs text-muted-foreground">{riga.messaggio}</p>
              </>,
            }))}
          />
        ) : <Vuoto>{dati.cause.length ? "Nessuna causa corrisponde al filtro." : "Tutte le email sono partite."}</Vuoto>}
        <FineElenco mostrati={visibili} totale={risultati.length} onMore={() => mostra(visibili + pagina)} />
      </>}
    </ElencoSalute>
  );
}
