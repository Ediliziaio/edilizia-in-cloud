import { useState, type ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { ElencoSalute, Filtro, Vuoto } from "@/components/admin/platform-health/Pezzi";
import { Tabella } from "@/components/admin/platform-health/Tabella";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ElencoAziende, ElencoPersone } from "./ElencoPersone";
import {
  confrontabile, misure, nelPeriodo, numero, periodi, quante, quota, raggruppa, raggruppamenti, type Misura, type Periodo, type Persona, type Raggruppamento, type Report,
} from "./dati";

export function ReportLead({ query, periodo, per, dentro, filtroPercorso, scrivi, salvato }: {
  query: UseQueryResult<Report>;
  periodo: Periodo;
  per: Raggruppamento;
  dentro: (percorso: string | null) => boolean;
  filtroPercorso: ReactNode;
  scrivi: (valori: Record<string, string>) => void;
  salvato: () => void;
}) {
  const [aperto, apri] = useState<{ titolo: string; persone: Persona[] } | null>(null);
  const [aziende, apriAziende] = useState(false);
  const dati = query.data;
  const tutte = dati?.persone.filter((p) => per === "percorso" || dentro(p.pipeline)) ?? [];
  const persone = dati ? nelPeriodo(tutte, (p) => p.arrivo, periodo, dati.al) : [];
  const prima = dati ? nelPeriodo(tutte, (p) => p.arrivo, periodo, dati.al, 1) : [];
  const senzaContatto = dati ? nelPeriodo(dati.senza_contatto, (a) => a.creata, periodo, dati.al) : [];
  const gruppi = raggruppa(persone, prima, per);
  const confronto = !!dati && per !== "mese" && confrontabile(dati.persone, periodo, dati.al);

  /** Numero che si apre sull'elenco delle persone che conta. */
  const cella = (misura: Misura, gruppo: string, elenco: Persona[]) => {
    const n = quante(elenco, misura);
    if (!n) return <span key={misura} className="text-muted-foreground">0</span>;
    const titolo = gruppo + " · " + misure[misura].nome.toLowerCase();
    return (
      <button key={misura} type="button" aria-label={titolo + ": " + numero(n)} onClick={() => apri({ titolo, persone: elenco.filter(misure[misura].filtro) })}
        className="-mx-1 rounded px-1 py-0.5 text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {numero(n)}
      </button>
    );
  };
  const celle = (nome: string, elenco: Persona[], quantePrima: number) => [
    nome, cella("persone", nome, elenco), ...(confronto ? [numero(quantePrima)] : []), cella("ferme", nome, elenco), cella("demo", nome, elenco), cella("esito", nome, elenco),
    cella("prove", nome, elenco), quota(quante(elenco, "prove"), elenco.length), cella("clienti", nome, elenco),
  ];

  return (
    <>
      {query.isError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm">
        <span>{dati ? "Aggiornamento non riuscito. Sono visibili gli ultimi dati letti." : "Impossibile caricare il report."}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>Riprova</Button>
      </div>}
      <ElencoSalute
        title="Dai contatti ai clienti"
        description="Che fine hanno fatto le persone arrivate nel periodo. Premi un numero per vedere chi sono."
        toolbar={<>
          <Filtro label="Periodo" value={periodo} onChange={(v) => scrivi({ periodo: v === "90" ? "" : v })}>
            {(["30", "90", "365", "tutto"] as const).map((v) => <option key={v} value={v}>{periodi[v]}</option>)}
          </Filtro>
          <Filtro label="Dividi per" value={per} onChange={(v) => scrivi({ per: v === "provenienza" ? "" : v })}>
            {Object.entries(raggruppamenti).map(([v, nome]) => <option key={v} value={v}>Per {nome.toLowerCase()}</option>)}
          </Filtro>
          {per !== "percorso" && filtroPercorso}
        </>}
      >
        {query.isPending && <div role="status" aria-label="Caricamento del report" className="space-y-2 p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-24 w-full" /></div>}
        {dati && !persone.length && <Vuoto>
          Nessuna persona arrivata in questo periodo.
          {periodo !== "tutto" && <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => scrivi({ periodo: "tutto" })}>Guarda gli ultimi 24 mesi</Button>}
        </Vuoto>}
        {persone.length > 0 && <Tabella
          titolo="Dai contatti ai clienti"
          colonne={[
            { titolo: raggruppamenti[per] }, { titolo: "Persone", largo: 80, numero: true }, ...(confronto ? [{ titolo: "Periodo prima", largo: 110, da: 900, numero: true }] : []),
            { titolo: "Ferme all’inizio", largo: 120, da: 620, numero: true }, { titolo: "Demo", largo: 65, da: 360, numero: true }, { titolo: "Demo senza esito", largo: 130, da: 760, numero: true },
            { titolo: "Registrate", largo: 90, da: 460, numero: true }, { titolo: "% registrate", largo: 100, da: 1000, numero: true }, { titolo: "Paganti", largo: 75, da: 540, numero: true },
          ]}
          righe={gruppi.map((g) => ({ chiave: per + g.chiave, nome: g.nome, celle: celle(g.nome, g.persone, g.prima) }))}
          totale={celle("Totale", persone, prima.length)}
        />}
      </ElencoSalute>

      {dati && <div className="space-y-1 px-1 text-xs text-muted-foreground">
        {senzaContatto.length > 0 && <p>
          {senzaContatto.length === 1 ? "Un’altra azienda si è registrata" : "Altre " + numero(senzaContatto.length) + " aziende si sono registrate"} nel periodo senza un contatto riconoscibile: non {senzaContatto.length === 1 ? "è" : "sono"} in tabella.{" "}
          <button type="button" onClick={() => apriAziende(true)} className="rounded font-medium text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Vedi quali</button>
        </p>}
        <details>
          <summary className="cursor-pointer rounded font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Come leggere i numeri</summary>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>Persone: chi si è fatto avanti nel periodo. Le liste importate non contano, tranne chi poi ha aperto una trattativa o si è registrato.</li>
            <li>Tutte le colonne seguono le stesse persone: una demo di oggi conta nel periodo in cui la persona è arrivata. Chi è arrivato da poco ha avuto meno tempo.</li>
            <li>Ferme all’inizio: trattativa ancora al primo passo, senza demo né azienda registrata.</li>
            <li>Demo: appuntamento non annullato, o trattativa passata da un passo di demo, appuntamento o «No show».</li>
            <li>Demo senza esito: la data è passata, ma nessuno ha segnato se è stata fatta. Premi il numero e segnala con «Fatta» o «Non presentata»: vale anche nel Calendario, la trattativa resta dov’è.</li>
            <li>Registrate: aziende con la stessa email o lo stesso telefono della persona. Ogni azienda conta una volta, per la prima persona arrivata. Chi si registra con dati diversi non si riconosce.</li>
            <li>Paganti: aziende registrate con un abbonamento attivo pagato con carta (Stripe). Chi paga con bonifico e chi è in omaggio non compare qui.</li>
          </ul>
        </details>
      </div>}

      {aperto && <ElencoPersone {...aperto} chiudi={() => apri(null)} salvato={salvato} />}
      {aziende && <ElencoAziende aziende={senzaContatto} chiudi={() => apriAziende(false)} />}
    </>
  );
}
