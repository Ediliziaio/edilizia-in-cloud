import { useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { bankRpc } from "@/lib/finance/bankWorkspace";
import { integra, leggiFlusso } from "@/lib/chiusura/flussi";
import { type Fascicolo, fascicolo, type Quadro, verifica } from "@/lib/chiusura/mese";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/formatters";
import { ClipboardCheck } from "lucide-react";

const euro = (valore: number) => formatCurrency(valore / 100);
function controlla(q: Quadro, d: Fascicolo) {
  try {
    return { esito: verifica(q, d), errore: "" };
  } catch (e) {
    return { esito: null, errore: e instanceof Error ? e.message : "Fascicolo non valido" };
  }
}
function scarica(q: Quadro) {
  const json: Record<string, unknown> = {
    azienda: q.azienda,
    periodo: q.periodo,
    versione: "1",
    fonte: "",
    conti: q.banca.conti.map<Record<string, unknown>>((c) => ({
      id: c.id,
      valuta: c.valuta,
      estratto: null,
      mastri: [],
      fonte: "",
    })),
    regole: [],
    paghe: q.buste.map<Record<string, unknown>>((b) => ({
      persona: b.persona,
      rapporto: "",
      tipo: b.tipo,
      busta: b.id,
      documento: b.documento,
      sostituiti: [],
      regola: "",
      netto: b.netto,
      lordo: b.lordo,
      precedente: null,
      contributi: b.contributi,
      irpef: b.irpef,
      dipendente: b.dipendente,
      ore: b.ore,
      extra: b.extra,
      assenze: b.assenze,
      ratei: null,
      tfr: null,
      indiretti: null,
      altriCosti: null,
      quote: [],
    })),
    eventi: [],
    tributi: q.f24.filter((t) => t.stato !== "annullato").map((t) => ({
      id: t.id,
      modello: "",
      versione: "",
      debito: t.importo,
      credito: 0,
    })),
    ricevute: [],
    cantieri: [],
    ore: q.ore.map<Record<string, unknown>>((r) => ({
      persona: r.persona,
      ordine: r.ordine,
      dichiarate: null,
    })),
    debiti: [],
    denunce: [],
    cassa: null,
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(q.dati ?? json, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "controllo-" + q.periodo + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function ControlloMese({ company, anno, scrive }: { company: string; anno: number; scrive: boolean }) {
  const { user } = useAuth();
  const [aperto, apri] = useState(false);
  const [mese, cambia] = useState(String(new Date().getMonth() + 1).padStart(2, "0"));
  if (!user?.id) return null;
  return (
    <section className="mb-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <ClipboardCheck className="size-5" />Controllo economico mensile
        </h2>
        <Button variant="outline" aria-expanded={aperto} onClick={() => apri(!aperto)}>
          {aperto ? "Chiudi controllo" : "Apri controllo"}
        </Button>
      </div>
      {aperto && (
        <>
          <label className="my-3 flex items-center gap-2 text-sm">
            Periodo di controllo
            <select
              className="rounded border bg-background p-2"
              value={mese}
              onChange={(e) => cambia(e.target.value)}
            >
              {Array.from(
                { length: 12 },
                (_, i) => (
                  <option key={i} value={String(i + 1).padStart(2, "0")}>
                    {new Date(anno, i, 1).toLocaleDateString("it-IT", { month: "long", year: "numeric" })}
                  </option>
                ),
              )}
            </select>
          </label>
          <Pannello
            key={[company, user.id, anno, mese].join("/")}
            azienda={company}
            periodo={anno + "-" + mese}
            scrive={scrive}
          />
        </>
      )}
    </section>
  );
}

export function Pannello({ azienda, periodo, scrive }: { azienda: string; periodo: string; scrive: boolean }) {
  const [q, setQ] = useState<Quadro>();
  const [file, setFile] = useState<Fascicolo>();
  const [nota, setNota] = useState("");
  const [messaggio, info] = useState("");
  const [attesa, aspetta] = useState(false);
  const [ok, conferma] = useState(false);
  const [filtro, filtra] = useState("");
  const [bozza, scrivi] = useState("");
  const dati = file ?? q?.dati;
  const { esito, errore } = useMemo(() => q && dati ? controlla(q, dati) : { esito: null, errore: "" }, [
    q,
    dati,
  ]);
  async function carica(salva = false) {
    if (attesa) return;
    if (salva && (!scrive || !file || !ok || !esito || !q || q.chiuso || nota.trim().length < 8)) return;
    aspetta(true);
    info("");
    scrivi("");
    try {
      const r = await bankRpc<Quadro>("eic_controllo_mese", {
        p_company: azienda,
        p_mese: periodo + "-01",
        p_dati: salva ? file : null,
        p_versione: salva ? q?.versione : null,
        p_motivo: salva ? nota.trim() : null,
      });
      if (r.azienda !== azienda || r.periodo !== periodo) throw Error();
      if (r.dati) r.dati = fascicolo.parse(r.dati);
      setQ(r);
      setFile(undefined);
      conferma(false);
      setNota("");
      filtra("");
      info(salva ? "Versione registrata. Pagamenti, scritture e denunce invariati." : "Dati aggiornati.");
    } catch {
      setQ(undefined);
      setFile(undefined);
      info("Controllo non disponibile. Verifica i permessi del titolare e ricarica la versione corrente.");
    } finally {
      aspetta(false);
    }
  }
  async function importa(input: File) {
    if (!q || attesa) return;
    aspetta(true);
    conferma(false);
    scrivi("");
    setFile(undefined);
    info("");
    filtra("");
    try {
      if (input.size > 3000000) throw Error();
      const testo = await input.text();
      let doc: Fascicolo;
      if (input.name.toLowerCase().endsWith(".xml")) {
        if (!dati) throw Error();
        doc = fascicolo.parse({ ...dati, eventi: integra(dati.eventi, leggiFlusso(testo)) });
      } else {
        const result = fascicolo.safeParse(JSON.parse(testo));
        if (!result.success) {
          info("Controlla il campo " + result.error.issues[0].path.join(".") + " del fascicolo.");
          return;
        }
        doc = result.data;
      }
      verifica(q, doc);
      setFile(doc);
      info("Anteprima locale. Confronta gli importi con gli originali prima di salvare.");
    } catch {
      info(
        "File rifiutato. Verifica formato, azienda, mese e riferimenti univoci. Le modifiche locali sono state scartate.",
      );
    } finally {
      aspetta(false);
    }
  }
  const problemi = esito?.problemi ?? [];
  const visibili = problemi.filter((p) => !filtro || p.area === filtro);
  return (
    <fieldset disabled={attesa} className="min-w-0 space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void carica()}>
          {attesa ? "Verifica in corso…" : q ? "Ricarica e scarta anteprima" : "Leggi i dati del mese"}
        </Button>
        <span role="status">{messaggio || "Accesso riservato al titolare autorizzato."}</span>
      </div>
      {q && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [
                "Banca al " + q.banca.al,
                q.banca.banca === null ? "Da verificare" : formatCurrency(q.banca.banca),
              ],
              ["Scritture da verificare", q.libri.errate + " / " + q.libri.numero],
              ["Cedolini caricati", q.buste.length + " · " + q.attesi.length + " persone attive"],
              ["Righe F24", q.f24.length],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border p-3">
                <p className="text-muted-foreground">{k}</p>
                <strong className="text-base tabular-nums">{v}</strong>
              </div>
            ))}
          </div>
          <p>
            Versione {q.versione} ·{" "}
            {q.chiuso ? "Periodo protetto" : "Controllo consultivo"}. Il conteggio delle persone attive va
            confrontato con i rapporti del periodo.
          </p>
          <details>
            <summary>Confronta fonti e movimenti</summary>
            <p>Dare {formatCurrency(q.libri.dare)} · Avere {formatCurrency(q.libri.avere)}</p>
            {q.banca.conti.map((c) => (
              <p key={c.id}>{c.nome} · {c.valuta} · {c.fonte} · {c.saldo ?? "dato assente"}</p>
            ))}
            {q.buste.map((b) => (
              <p key={b.id} className="break-all">
                {b.tipo} · {b.id} · {b.stato} · {b.netto === null ? "Netto mancante" : euro(b.netto)}
              </p>
            ))}
            {q.f24.map((r) => <p key={r.id}>{r.codice} · {r.stato} · {euro(r.importo)}</p>)}
          </details>
          <div className="space-y-2 rounded-lg bg-muted/40 p-3">
            <p>
              Fascicolo del consulente · JSON in centesimi e centesimi di ora. I file CAMT.053, CAMT.054 e
              PAIN.002 aggiungono esiti al fascicolo. Importa solo dati autorizzati.
            </p>
            <Button
              variant="outline"
              onClick={() => {
                if (
                  window.confirm("Il file contiene dati retributivi riservati. Salvarlo sul dispositivo?")
                ) scarica(q);
              }}
            >
              {q.dati ? "Scarica versione registrata" : "Scarica modello da completare"}
            </Button>
            <Input
              type="file"
              aria-label="Carica fascicolo o esiti bancari"
              accept=".json,.xml"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void importa(f);
              }}
            />
          </div>
          {dati && (
            <details className="rounded-lg border p-3 break-words">
              <summary>Prove del mese · {dati.fonte} · versione {dati.versione}</summary>
              <div className="max-h-80 overflow-auto space-y-2 pt-2">
                {dati.conti.map((c) => (
                  <p key={c.id}>
                    {c.fonte} · {q.banca.conti.find((x) => x.id === c.id)?.nome ?? c.id} · saldo dichiarato{" "}
                    {euro(c.estratto)}
                  </p>
                ))}
                {dati.regole.map((r) => (
                  <p key={r.versione}>
                    CCNL {r.ccnl} · {r.livello} · {r.territorio} · {r.cassa} · {r.dal} – {r.al} · {r.validatore}
                  </p>
                ))}
                {dati.ricevute.map((r) => (
                  <p key={r.ente + r.protocollo}>
                    {r.ente} · {r.id} · versione {r.versione} · {r.esito} · {r.protocollo} · {r.data}
                  </p>
                ))}
                {dati.eventi.map((r) => (
                  <p key={r.conto + r.id}>{r.data} · {r.riferimento} · {r.esito} · {euro(r.importo)}</p>
                ))}
                {dati.debiti.map((r) => (
                  <p key={r.conto}>
                    {r.voce} · {r.fonte} · iniziale {euro(r.iniziale)} · competenza {euro(r.competenza)}{" "}
                    · regolato {euro(r.regolato)} · finale {euro(r.finale)}
                  </p>
                ))}
              </div>
            </details>
          )}
          {errore && <p role="alert">{errore}</p>}
          {esito && (
            <>
              <h3 className="font-semibold">
                {problemi.length
                  ? problemi.length + " verifiche aperte"
                  : "Nessuna differenza rilevata nei dati forniti"}
              </h3>
              <p>
                Quote stipendio coperte per {esito.regolate} cedolini · Costi nel prospetto {euro(esito.totale)}
                {" "}
                · Indiretti {euro(esito.indiretti)} · Sospesi {euro(esito.sospeso)}
              </p>
              {problemi.length > 0 && (
                <select
                  aria-label="Filtra verifiche"
                  className="rounded border bg-background p-2"
                  value={filtro}
                  onChange={(e) => filtra(e.target.value)}
                >
                  <option value="">Tutte le aree</option>
                  {[...new Set(problemi.map((p) => p.area))].map((a) => <option key={a}>{a}</option>)}
                </select>
              )}
              <ul className="max-h-72 divide-y overflow-auto">
                {visibili.map((p) => (
                  <li className="py-2" key={JSON.stringify(p)}>
                    <strong>{p.area} · {p.azione}</strong>
                    <p className="break-all text-xs">{p.responsabile} · {p.fonte}</p>
                  </li>
                ))}
              </ul>
              {esito.margini.map((m) => (
                <p key={m.id} className="break-words">
                  Commessa {m.id} · Costo {euro(m.costo)} · Scarto dal budget {euro(m.scarto)} ·{" "}
                  {esito.sospeso ? "Margine sospeso" : "Margine indicativo " + euro(m.margine)}
                </p>
              ))}
              {file && scrive && !q.chiuso && (
                <>
                  <Input
                    aria-label="Motivo della versione"
                    maxLength={240}
                    placeholder="Motivo della versione"
                    value={nota}
                    onChange={(e) => setNota(e.target.value)}
                  />
                  <label className="flex items-start gap-2">
                    <input type="checkbox" checked={ok} onChange={(e) => conferma(e.target.checked)} />Ho
                    confrontato i saldi con gli estratti originali. Questa versione sostituisce le prove del
                    mese e aggiorna la quadratura.
                  </label>
                  <Button disabled={!ok || nota.trim().length < 8} onClick={() => void carica(true)}>
                    Registra versione di controllo
                  </Button>
                </>
              )}
              <div>
                <Button
                  variant="outline"
                  onClick={() =>
                    scrivi(
                      "Per il mese " + periodo + " ho " + problemi.length +
                        " controlli da approfondire nelle aree " + ([
                          ...new Set(problemi.map((p) => p.area)),
                        ].join(", ") || "di chiusura") +
                        ". Prepara una lista di verifiche senza eseguire operazioni né dedurre dati mancanti.",
                    )}
                >
                  Prepara domanda per Silvio
                </Button>
                {bozza && (
                  <>
                    <p>{bozza}</p>
                    <Button
                      variant="outline"
                      onClick={() =>
                        window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft: bozza } }))}
                    >
                      Apri bozza in Silvio
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
          <details>
            <summary>Storico delle versioni</summary>
            {q.storico.map((s) => (
              <p key={s.versione}>{s.versione} · {new Date(s.quando).toLocaleString("it-IT")} · {s.motivo}</p>
            ))}
          </details>
        </>
      )}
    </fieldset>
  );
}
