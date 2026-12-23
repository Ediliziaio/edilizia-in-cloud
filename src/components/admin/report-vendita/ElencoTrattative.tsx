import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { giorno, numero } from "@/components/admin/report-lead/dati";
import { collegamento } from "@/components/admin/report-lead/ElencoPersone";
import { queryKeys } from "@/lib/queryKeys";
import { aperta, giorniFa, nomeDi, testiDi, type Trattativa, type Vendita } from "./dati";
import { Contatto, Finestra, Telefono } from "./elenchi";
import { NomeConScelta, SceltaTutte } from "./Scelta";
import { annulla, applica, innescoPasso, innescoPersa, leggiRegole, type Mossa, type Regole } from "./sposta";

const conta = (n: number, una: string, tante: string) => numero(n) + " " + (n === 1 ? una : tante);

export function ElencoTrattative({ titolo, righe, vendita, chiudi, salvato }: { titolo: string; righe: Trattativa[]; vendita: Vendita; chiudi: () => void; salvato: () => void }) {
  const cache = useQueryClient();
  const nomi = new Map(vendita.passi.map((p) => [p.id, p.nome]));
  const insieme = righe.filter(aperta).length > 1;
  const regole = useQuery({ queryKey: ["admin-report-vendita", "regole-trattative"], queryFn: leggiRegole, enabled: insieme, staleTime: 0 });
  const [mosse, muovi] = useState<Record<string, Mossa | undefined>>({});
  const [scelte, scegli] = useState<ReadonlySet<string>>(new Set());
  const [azione, preparaAzione] = useState("");
  const [attesa, aspetta] = useState(false);
  const [ultimo, ricorda] = useState<{ testo: string; errore: string; mossa: Mossa; annullabili: Trattativa[] } | null>(null);
  const barra = useRef<HTMLDivElement>(null);
  const libera = (t: Trattativa) => aperta(t) && !!t.passo && !mosse[t.id];
  const motivo = (valore: string) => regole.data?.motivi.find((m) => m.value === valore)?.label ?? valore;
  const cambiaScelta = (nuove: ReadonlySet<string>) => { ricorda((prima) => prima && { ...prima, errore: "" }); scegli(nuove); if (!nuove.size) preparaAzione(""); };

  function finito(salvate: number) {
    aspetta(false);
    // I pulsanti premuti spariscono: chi usa la tastiera riparte da qui.
    barra.current?.focus();
    if (!salvate) return;
    void cache.invalidateQueries({ queryKey: queryKeys.opportunities.all });
    salvato();
  }

  /** Le regole si rileggono al momento di salvare: un'automazione può essere stata accesa nel frattempo. */
  async function ricontrolla(parte: (r: Regole) => string | undefined): Promise<Regole | null> {
    const { data, isError } = await regole.refetch();
    const flusso = data && !isError ? parte(data) : undefined;
    if (data && !isError && !flusso) return data;
    ricorda((prima) => ({ testo: "", mossa: { tipo: "persa", motivo: "" }, annullabili: [], ...prima, errore: flusso ? "Fermato: farebbe partire l’automazione «" + flusso + "»" : "Non riesco a controllare le automazioni: riprova" }));
    finito(0);
    return null;
  }
  function incerto() {
    ricorda({ testo: "", errore: "Connessione caduta: non so cosa è stato salvato. Chiudi l’elenco e premi Aggiorna.", mossa: { tipo: "persa", motivo: "" }, annullabili: [] });
    scegli(new Set());
    finito(0);
  }

  async function conferma(elenco: Trattativa[], mossa: Mossa) {
    aspetta(true);
    const r = await ricontrolla((x) => mossa.tipo === "passo" ? innescoPasso(x, mossa.passo) : innescoPersa(x, elenco));
    if (!r) return;
    let salvate: Set<string>;
    try { salvate = await applica(elenco, mossa); } catch { return incerto(); }
    const fatte = elenco.filter((t) => salvate.has(t.id)), mancate = elenco.filter((t) => !salvate.has(t.id));
    // Tornare in un passo con un'automazione la farebbe ripartire: quelle non si annullano da qui.
    const annullabili = mossa.tipo === "persa" ? fatte : fatte.filter((t) => t.passo && !innescoPasso(r, t.passo));
    const fuori = fatte.length - annullabili.length;
    muovi((prima) => ({ ...prima, ...Object.fromEntries(fatte.map((t) => [t.id, mossa])) }));
    scegli(new Set(mancate.map((t) => t.id)));
    if (!mancate.length) preparaAzione("");
    ricorda({
      mossa, annullabili,
      testo: !fatte.length ? "" : (mossa.tipo === "passo" ? conta(fatte.length, "spostata", "spostate") + " in " + nomi.get(mossa.passo) : conta(fatte.length, "chiusa", "chiuse") + " come " + (fatte.length === 1 ? "persa" : "perse"))
        + (fuori ? " · " + numero(fuori) + " non annullabili: il passo di prima fa partire un’automazione" : ""),
      errore: mancate.length ? conta(mancate.length, "non salvata", "non salvate") + ": riprova, o premi Aggiorna se un collega le ha già mosse" : "",
    });
    finito(fatte.length);
  }

  async function rimetti(elenco: Trattativa[], mossa: Mossa) {
    aspetta(true);
    const r = await ricontrolla((x) => mossa.tipo === "passo" ? elenco.map((t) => innescoPasso(x, t.passo!)).find(Boolean) : undefined);
    if (!r) return;
    let salvate: Set<string>;
    try { salvate = await annulla(elenco, mossa, r.motivi); } catch { return incerto(); }
    const mancate = elenco.filter((t) => !salvate.has(t.id));
    muovi((prima) => ({ ...prima, ...Object.fromEntries([...salvate].map((id): [string, undefined] => [id, undefined])) }));
    ricorda({
      mossa, annullabili: mancate, testo: salvate.size ? conta(salvate.size, "rimessa", "rimesse") + " com’" + (salvate.size === 1 ? "era" : "erano") : "",
      errore: mancate.length ? conta(mancate.length, "non annullata", "non annullate") + ": forse un collega le ha già mosse" : "",
    });
    finito(salvate.size);
  }

  const azioni = (trovate: Trattativa[]) => {
    const libere = trovate.filter(libera), prese = libere.filter((t) => scelte.has(t.id));
    const percorsi = new Set(prese.map((t) => t.percorso));
    const r = regole.data;
    const passi = r && percorsi.size === 1 ? vendita.passi.filter((p) => percorsi.has(p.percorso) && r.passi.has(p.id) && !r.passi.get(p.id)!.chiude) : [];
    const bloccoPersa = r && innescoPersa(r, prese);
    const [tipo, valore] = [azione.slice(0, 1), azione.slice(2)];
    const mossa: Mossa | null = !r ? null : tipo === "s" && passi.some((p) => p.id === valore) && !innescoPasso(r, valore) ? { tipo: "passo", passo: valore } : tipo === "p" && !bloccoPersa ? { tipo: "persa", motivo: valore } : null;
    // Chi è già in quel passo non si muove.
    const daMuovere = !mossa ? [] : mossa.tipo === "passo" ? prese.filter((t) => t.passo !== mossa.passo) : prese;
    return (
      <div ref={barra} tabIndex={-1} role="group" aria-label="Sposta o chiudi più trattative insieme" className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2 pt-2 text-sm focus:outline-none">
        <SceltaTutte prese={prese.length} libere={libere.length} bloccata={attesa} scegli={(tutte) => cambiaScelta(new Set(tutte ? libere.map((t) => t.id) : []))} />
        {prese.length > 0 && r && <span className="flex min-w-0 max-w-full items-center gap-1.5">
          <select aria-label="Cosa fare con le scelte" value={mossa ? azione : ""} disabled={attesa} onChange={(e) => preparaAzione(e.target.value)}
            className="h-8 min-w-0 max-w-64 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="">Sposta o chiudi…</option>
            {passi.length > 0 && <optgroup label="Sposta in">{passi.map((p) => { const flusso = innescoPasso(r, p.id); return <option key={p.id} value={"s:" + p.id} disabled={!!flusso}>{p.nome + (flusso ? " (fa partire un’automazione)" : "")}</option>; })}</optgroup>}
            <optgroup label={"Chiudi come persa" + (bloccoPersa ? " (fa partire un’automazione)" : "")}>{r.motivi.map((m) => <option key={m.value} value={"p:" + m.value} disabled={!!bloccoPersa}>{m.label}</option>)}</optgroup>
          </select>
          {mossa && <Button type="button" size="sm" className="h-8 shrink-0 px-2.5 text-xs" disabled={attesa || !daMuovere.length} onClick={() => void conferma(daMuovere, mossa)}>
            {!daMuovere.length ? "Già in questo passo" : (mossa.tipo === "passo" ? "Sposta " : "Chiudi ") + numero(daMuovere.length)}</Button>}
        </span>}
        {prese.length > 0 && !r && (regole.isError
          ? <span role="alert" className="text-xs text-destructive">Non riesco a controllare le automazioni. <button type="button" className="underline" onClick={() => void regole.refetch()}>Riprova</button></span>
          : <span className="text-xs text-muted-foreground">Controllo le automazioni…</span>)}
        <span className="flex flex-wrap items-center gap-1 text-xs">
          <span role="status" className="text-muted-foreground">{attesa ? "Salvo…" : ultimo?.testo}</span>
          {!attesa && !!ultimo?.annullabili.length && <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" aria-label={"Annulla l’ultima modifica: " + ultimo.annullabili.length} onClick={() => void rimetti(ultimo.annullabili, ultimo.mossa)}>Annulla</Button>}
          {!attesa && ultimo?.errore && <span role="alert" className="text-destructive">{ultimo.errore}</span>}
        </span>
      </div>
    );
  };

  const passo = (t: Trattativa) => {
    const m = mosse[t.id];
    if (m?.tipo === "passo") return nomi.get(m.passo);
    const causa = m ? motivo(m.motivo) : t.motivo;
    return (t.passo && nomi.get(t.passo)) + (causa ? ": " + (m ? "persa, " : "") + causa : "");
  };
  return <Finestra<Trattativa> titolo={titolo} descrizione={righe.length === 1 ? "1 trattativa." : numero(righe.length) + " trattative, dalla più ferma."} righe={righe} testi={testiDi} nome={nomeDi} chiudi={chiudi}
    azioni={insieme ? azioni : undefined} cercato={() => cambiaScelta(new Set())}
    colonne={[{ titolo: "Persona" }, { titolo: "Azienda", largo: 170, da: 820 }, { titolo: "Telefono", largo: 145, da: 620 }, { titolo: "Passo", largo: 160, da: 480 }, { titolo: "Fermo da", largo: 95, da: 330 },
      { titolo: "Aperta il", largo: 105, da: 940 }, { titolo: "Trattativa", largo: 90, da: 720 }]}
    celle={(t) => [
      insieme ? <NomeConScelta key="n" libera={libera(t)} scelta={scelte.has(t.id)} bloccata={attesa} etichetta={nomeDi(t) + ", " + ((t.passo && nomi.get(t.passo)) ?? "senza passo")}
        cambia={(si) => { const nuove = new Set(scelte); if (si) nuove.add(t.id); else nuove.delete(t.id); cambiaScelta(nuove); }}><Contatto riga={t} /></NomeConScelta> : <Contatto key="n" riga={t} />,
      t.azienda, <Telefono key="t" numero={t.telefono} />, passo(t), mosse[t.id]?.tipo === "passo" ? "oggi" : giorniFa(t.nel_passo_dal, vendita.al), giorno(t.creata),
      <Link key="a" to={"/admin/marketing/opportunita?apri=" + t.id} aria-label={"Apri la trattativa di " + nomeDi(t)} className={"text-primary " + collegamento}>Apri</Link>]} />;
}
