import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Cerca, FineElenco, Vuoto } from "@/components/admin/platform-health/Pezzi";
import { Tabella, type Colonna } from "@/components/admin/platform-health/Tabella";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { giorno, numero } from "@/components/admin/report-lead/dati";
import { Azienda, collegamento, riquadro } from "@/components/admin/report-lead/ElencoPersone";
import { esiti, scriviStati, tuttiEsiti, type Esito } from "@/components/admin/report-lead/esiti";
import { SegnaEsito } from "@/components/admin/report-lead/SegnaEsito";
import { NomeConScelta, SceltaTutte } from "./Scelta";
import { euro, giorniFa, nomeDi, quandoVideo, situazioni, testiDi, testoEsito, type Abbonamento, type Trattativa, type Vendita, type Videochiamata } from "./dati";

const pagina = 30;

export function Finestra<T extends { id: string }>({ titolo, descrizione, righe, testi, colonne, celle, nome, chiudi, azioni, cercato }: {
  titolo: string; descrizione: string; righe: T[]; testi: (r: T) => (string | null)[]; colonne: Colonna[]; celle: (r: T) => ReactNode[]; nome: (r: T) => string; chiudi: () => void;
  /** Comandi sulle righe trovate, sotto la ricerca. */
  azioni?: (trovate: T[]) => ReactNode; cercato?: () => void;
}) {
  const [cerca, scrivi] = useState("");
  const [mostrate, mostra] = useState(pagina);
  const t = cerca.trim().toLocaleLowerCase("it");
  const trovate = t ? righe.filter((r) => testi(r).some((v) => v?.toLocaleLowerCase("it").includes(t))) : righe;
  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) chiudi(); }}>
      <DialogContent className={riquadro}>
        <DialogHeader className="space-y-1 border-b p-4 pr-12 text-left sm:px-5 sm:pr-12">
          <DialogTitle>{titolo}</DialogTitle>
          <DialogDescription>{descrizione}</DialogDescription>
          {righe.length > 8 && <div className="flex pt-2"><Cerca label="Cerca nome, azienda o telefono" value={cerca} onChange={(v) => { scrivi(v); mostra(pagina); cercato?.(); }} /></div>}
          {azioni?.(trovate)}
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
          {trovate.length ? <Tabella titolo={titolo} colonne={colonne} righe={trovate.slice(0, mostrate).map((r) => ({ chiave: r.id, nome: nome(r), celle: celle(r) }))} />
            : <Vuoto>Nessuna riga corrisponde alla ricerca.</Vuoto>}
          <FineElenco mostrati={mostrate} totale={trovate.length} onMore={() => mostra(mostrate + pagina)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const Telefono = ({ numero: n }: { numero: string | null }) => n ? <a href={"tel:" + n.replace(/[^\d+]/g, "")} className={collegamento}>{n}</a> : <>—</>;
export const Contatto = ({ riga }: { riga: Trattativa | Videochiamata }) => riga.contatto
  ? <Link to={"/admin/marketing/contatti/" + riga.contatto} className={"text-primary " + collegamento}>{nomeDi(riga)}</Link> : <>{nomeDi(riga)}</>;

export function ElencoVideochiamate({ titolo, righe, chiudi, salvato }: { titolo: string; righe: Videochiamata[]; chiudi: () => void; salvato: () => void }) {
  const [segnati, segna] = useState<Record<string, Esito | undefined>>({});
  const [scelte, scegli] = useState<ReadonlySet<string>>(new Set());
  const [attesa, aspetta] = useState(false);
  const [ultimo, ricorda] = useState<{ testo: string; errore: string; esito: Esito; annullabili: Videochiamata[] } | null>(null);
  const barra = useRef<HTMLDivElement>(null);
  const daSegnare = (v: Videochiamata) => v.esito === "da_segnare" && !segnati[v.id];
  const insieme = righe.filter((v) => v.esito === "da_segnare").length > 1;

  /** `esito` null rimette le righe com'erano. */
  async function scrivi(elenco: Videochiamata[], esito: Esito | null) {
    aspetta(true);
    const { salvati, blocco } = await scriviStati(elenco.map((v) => ({ id: v.id, da: segnati[v.id] ?? v.stato, a: esito ?? v.stato })));
    aspetta(false);
    const fatte = elenco.filter((v) => salvati.has(v.id));
    segna((prima) => ({ ...prima, ...Object.fromEntries(fatte.map((v) => [v.id, esito ?? undefined])) }));
    scegli(new Set(esito ? elenco.filter((v) => !salvati.has(v.id)).map((v) => v.id) : []));
    const mancate = elenco.filter((v) => !salvati.has(v.id));
    const non = mancate.length ? numero(mancate.length) + " non " : "";
    if (esito) ricorda({
      testo: fatte.length ? numero(fatte.length) + (fatte.length === 1 ? " segnata: " : " segnate: ") + esiti[esito].toLowerCase() : "", esito, annullabili: fatte,
      errore: blocco ?? (non && non + (mancate.length === 1 ? "salvata" : "salvate") + ": riprova, o premi Aggiorna se l’esito c’è già"),
    });
    // Quelle non annullate restano annullabili: il pulsante non sparisce.
    else ricorda((prima) => prima && ({
      ...prima, testo: fatte.length ? numero(fatte.length) + (fatte.length === 1 ? " rimessa" : " rimesse") + " senza esito" : "", annullabili: mancate,
      errore: blocco ?? (non && non + (mancate.length === 1 ? "annullata" : "annullate") + ": riprova"),
    }));
    // I pulsanti premuti spariscono: chi usa la tastiera riparte da qui.
    barra.current?.focus();
    if (fatte.length) salvato();
  }

  const azioni = (trovate: Videochiamata[]) => {
    const libere = trovate.filter(daSegnare);
    const prese = libere.filter((v) => scelte.has(v.id));
    // Si annulla solo chi ha ancora l'esito dato insieme, non chi poi è stato cambiato a mano.
    const annullabili = ultimo?.annullabili.filter((v) => segnati[v.id] === ultimo.esito) ?? [];
    return (
      <div ref={barra} tabIndex={-1} role="group" aria-label="Segna più videochiamate insieme" className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2 pt-2 text-sm focus:outline-none">
        <SceltaTutte prese={prese.length} libere={libere.length} bloccata={attesa} scegli={(tutte) => { ricorda((prima) => prima && { ...prima, errore: "" }); scegli(new Set(tutte ? libere.map((v) => v.id) : [])); }} />
        {prese.length > 0 && <span className="flex items-center gap-1">
          {tuttiEsiti.map((e) => <Button key={e} type="button" size="sm" variant="outline" className="h-8 px-2.5 text-xs" disabled={attesa}
            aria-label={"Segna le scelte come: " + esiti[e]} onClick={() => void scrivi(prese, e)}>{esiti[e]}</Button>)}
        </span>}
        <span className="flex flex-wrap items-center gap-1 text-xs">
          <span role="status" className="text-muted-foreground">{attesa ? "Salvo…" : ultimo?.testo}</span>
          {!attesa && annullabili.length > 0 && <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" aria-label={"Annulla gli esiti appena segnati: " + annullabili.length} onClick={() => void scrivi(annullabili, null)}>Annulla</Button>}
          {!attesa && ultimo?.errore && <span role="alert" className="text-destructive">{ultimo.errore}</span>}
        </span>
      </div>
    );
  };

  return <Finestra<Videochiamata> titolo={titolo} descrizione={righe.length === 1 ? "1 appuntamento." : numero(righe.length) + " appuntamenti."} righe={righe} testi={testiDi} nome={nomeDi} chiudi={chiudi}
    azioni={insieme ? azioni : undefined} cercato={() => scegli(new Set())}
    colonne={[{ titolo: "Persona" }, { titolo: "Azienda", largo: 160, da: 900 }, { titolo: "Telefono", largo: 145, da: 680 }, { titolo: "Quando", largo: 150, da: insieme ? 340 : 520 },
      { titolo: "Esito", largo: 190, da: insieme ? 540 : 340 }, { titolo: "Calendario", largo: 180, da: 1060 }, { titolo: "Responsabile", largo: 130, da: 1200 }]}
    celle={(v) => [
      insieme ? <NomeConScelta key="n" libera={daSegnare(v)} scelta={scelte.has(v.id)} bloccata={attesa} etichetta={nomeDi(v) + ", " + quandoVideo(v)}
        cambia={(si) => { ricorda((prima) => prima && { ...prima, errore: "" }); scegli((prima) => { const nuove = new Set(prima); if (si) nuove.add(v.id); else nuove.delete(v.id); return nuove; }); }}><Contatto riga={v} /></NomeConScelta> : <Contatto key="n" riga={v} />,
      v.azienda, <Telefono key="t" numero={v.telefono} />, quandoVideo(v),
      v.esito === "da_segnare" ? <SegnaEsito key="e" appuntamento={v.id} stato={v.stato} nome={nomeDi(v)} segnato={segnati[v.id]} salva={(e) => { segna((prima) => ({ ...prima, [v.id]: e ?? undefined })); ricorda((prima) => prima && { ...prima, annullabili: prima.annullabili.filter((x) => x.id !== v.id) }); salvato(); }}
        bloccato={attesa} occupa={aspetta} /> : testoEsito[v.esito],
      v.calendario, v.responsabile]} />;
}

export function ElencoAbbonamenti({ titolo, righe, vendita, chiudi }: { titolo: string; righe: Abbonamento[]; vendita: Vendita; chiudi: () => void }) {
  const conCanone = righe.some((a) => a.canone);
  return <Finestra<Abbonamento> titolo={titolo} descrizione={righe.length === 1 ? "1 azienda." : numero(righe.length) + " aziende, dalla più recente."} righe={righe} testi={(a) => [a.nome, a.piano]} nome={nomeDi} chiudi={chiudi}
    colonne={[{ titolo: "Azienda" }, { titolo: "Registrata", largo: 105, da: 640 }, { titolo: "Situazione", largo: 150, da: 380 }, { titolo: "Piano", largo: 170, da: 860 }, { titolo: "Fine prova", largo: 105, da: 760 },
      { titolo: "Ultimo accesso", largo: 120, da: 520 }, ...(conCanone ? [{ titolo: "Canone", largo: 80, da: 700, numero: true }] : [])]}
    celle={(a) => [<Azienda key="n" id={a.id} evidenza>{nomeDi(a)}</Azienda>, giorno(a.creata), situazioni[a.situazione], a.piano, a.situazione === "prova" || a.situazione === "scaduta" ? giorno(a.scade) : "—",
      a.ultimo_accesso ? giorniFa(a.ultimo_accesso, vendita.al).replace(/^\d.*/, "$& fa") : "Mai", ...(conCanone ? [a.canone ? euro(a.canone) : "—"] : [])]} />;
}
