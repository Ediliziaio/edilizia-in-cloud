import { MaterialeRicevutoListino } from "@/components/listino/MaterialeRicevutoListino";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { completaRichiestaRicezione, leggiRichiestaRicezione, preparaRichiestaRicezione } from "@/lib/orders/richiestaRicezioneOda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelezionaNotaRicezione, type NotaRicezione } from "@/components/fatturazione/SelezionaNotaRicezione";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";

type RigaInput = Record<string, unknown>;
type Quota = { quota_id: string; quantita: number; residuo: number; prezzo_unitario: number; created_at?: string; rettifiche?: Array<{ quantita: number; motivo: string; created_at: string; nota_credito_id: string | null; nota_credito_riga: string | null; nota_numero?: string | null }> };
type Candidato = { unita_da_verificare?: boolean; quote?: Quota[]; puo_collegare?: boolean; ricezione_id: string; receipt_date: string | null; description: string | null; sku: string | null; unit_of_measure: string | null; oda_number: string | null; residuo_ricezione: number; compatibile: boolean };
type Pagina = { servizio_pronto: boolean; documento_compatibile?: boolean; riga?: { numero: string; descrizione: string | null; codice: string | null; unita: string; residuo: number; prezzo_unitario: number }; candidati: Candidato[]; altra_pagina?: boolean; dopo?: string | null };
type RettificaPayload = { p_quota: string; p_quantita: number; p_motivo: string; p_nota: string | null; p_nota_riga: string | null; p_conferma_identita: boolean };
type Payload = { p_fattura: string; p_riga: string; p_ricezione: string; p_quantita: number; p_conferma_identita: true };

/** Apre solo servizi già installati; una risposta incerta conserva lo stesso ID. */
type Props = {
  companyId: string; fatturaId: string; righe: unknown; abilitato: boolean;
  /** Aperto da un pulsante altrove (la testata del riepilogo): qui niente pulsante, solo il pannello e «Chiudi». */
  apertoDaFuori?: boolean;
};
export function CollegaRicezioneAutonomaFattura(props: Props) {
  const { user } = useAuth();
  if (!props.abilitato || !user?.id) return null;
  return <CollegamentoFattura key={`${props.companyId}:${props.fatturaId}:${user.id}`} {...props} userId={user.id} />;
}
function CollegamentoFattura({ companyId, fatturaId, righe, abilitato, userId, apertoDaFuori }: Props & { userId: string }) {
  const t = useT();
  const client = useQueryClient();
  const [apertoQui, setAperto] = useState(false);
  const daFuori = apertoDaFuori !== undefined;
  const aperto = daFuori ? apertoDaFuori : apertoQui;
  const [riga, setRiga] = useState("");
  const [cursori, setCursori] = useState<Array<string | null>>([null]);
  const [quantita, setQuantita] = useState<Record<string, string>>({});
  const [modalitaRettifica, setModalitaRettifica] = useState<Record<string, "manuale" | "nota">>({});
  const [noteScelte, setNoteScelte] = useState<Record<string, NotaRicezione | null>>({});
  const [quantitaRettifica, setQuantitaRettifica] = useState<Record<string, string>>({});
  const [motivi, setMotivi] = useState<Record<string, string>>({});
  const [confermaRettifica, setConfermaRettifica] = useState<Record<string, boolean>>({});
  const [confermata, setConfermata] = useState<Record<string, boolean>>({});
  const [occupato, setOccupato] = useState(false);
  const [errore, setErrore] = useState("");
  const [successo, setSuccesso] = useState("");
  const [conflittoDefinitivo, setConflittoDefinitivo] = useState(false);
  const chiave = `eic:fattura-ricezione-autonoma:${companyId}:${fatturaId}:${userId}`;
  const chiaveRettifica = `eic:rettifica-fattura-ricezione:${companyId}:${fatturaId}:${userId}`;
  const [pendenteRettifica, setPendenteRettifica] = useState(() => { try { return !!sessionStorage.getItem(chiaveRettifica); } catch { return true; } });
  const [conflittoRettifica, setConflittoRettifica] = useState(false);
  const [pendente, setPendente] = useState(() => { try { return !!sessionStorage.getItem(chiave); } catch { return true; } });
  const elenco = Array.isArray(righe) ? righe.map((x, i) => ({ linea: x, posizione: i + 1 })).filter((x): x is { linea: RigaInput; posizione: number } => typeof x.linea === "object" && x.linea !== null) : [];
  const cursore = cursori[cursori.length - 1];
  const query = useQuery({
    queryKey: ["fattura-ricezioni-autonome", companyId, userId, fatturaId, riga, cursore],
    enabled: aperto && abilitato && !!userId && !!riga,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fattura_ricezioni_autonome_candidati" as never, { p_fattura: fatturaId, p_riga: riga, p_dopo: cursore } as never);
      if (error) throw error;
      if (!data || !Array.isArray((data as unknown as Pagina).candidati) || typeof (data as unknown as Pagina).servizio_pronto !== "boolean") throw new Error("Risposta non valida");
      return data as unknown as Pagina;
    },
  });
  async function invia(payload: Payload, id: string) {
    setOccupato(true); setErrore(""); setSuccesso(""); setConflittoDefinitivo(false);
    try {
      const { error } = await supabase.rpc("fattura_collega_ricezione_autonoma" as never, { ...payload, p_request_id: id } as never);
      if (error) {
        if (["22023", "42501", "PGRST202"].includes(error.code ?? "")) { completaRichiestaRicezione(sessionStorage, chiave, id); setPendente(false); }
        throw error;
      }
      completaRichiestaRicezione(sessionStorage, chiave, id); setPendente(false); setConfermata({}); setQuantita({});
      setSuccesso(t("Collegamento registrato senza creare un nuovo carico."));
      refreshFinancialQueries(client);
      await client.invalidateQueries({ queryKey: ["fattura-ricezioni-autonome", companyId, userId, fatturaId] });
    } catch (e) {
      const codice = typeof e === "object" && e !== null && "code" in e ? String(e.code) : "";
      if (codice === "PT409") setConflittoDefinitivo(true);
      setErrore(codice === "PGRST202" ? t("Servizio non disponibile: aggiorna il servizio dati e riprova.") : codice === "PT409" ? t("Dati occupati o cambiati. Riprova la stessa richiesta oppure aggiorna dopo averla verificata.") : ["22023", "42501"].includes(codice) ? t("Collegamento non completato: controlla dati e permessi.") : t("Esito non confermato. Riprendi la richiesta precedente senza crearne un'altra."));
    } finally { setOccupato(false); }
  }
  function collega(c: Candidato) {
    const q = Number((quantita[c.ricezione_id] ?? "").replace(",", "."));
    const max = Math.min(Number(c.residuo_ricezione), Number(query.data?.riga?.residuo ?? 0));
    if (!confermata[c.ricezione_id] || !Number.isFinite(q) || q <= 0 || q > max) { setErrore(t("Conferma l'articolo e inserisci una quantità entro entrambi i residui.")); return; }
    const payload: Payload = { p_fattura: fatturaId, p_riga: riga, p_ricezione: c.ricezione_id, p_quantita: q, p_conferma_identita: true };
    try { const id = preparaRichiestaRicezione(sessionStorage, chiave, JSON.stringify(payload), () => crypto.randomUUID()); setPendente(true); void invia(payload, id); }
    catch { setErrore(t("Impossibile salvare la richiesta in questa sessione.")); }
  }
  function riprendi() {
    try { const precedente = leggiRichiestaRicezione(sessionStorage, chiave); if (!precedente) throw new Error(); void invia(JSON.parse(precedente.contenuto) as Payload, precedente.id); }
    catch { setErrore(t("Richiesta precedente non verificabile: controlla i collegamenti.")); }
  }
  async function inviaRettifica(payload: RettificaPayload, id: string) {
    setOccupato(true); setErrore(""); setSuccesso(""); setConflittoRettifica(false);
    try {
      const { error } = await supabase.rpc("fattura_rettifica_ricezione_autonoma" as never, { ...payload, p_request_id: id } as never);
      if (error) {
        if (["22023", "42501", "PGRST202"].includes(error.code ?? "")) { completaRichiestaRicezione(sessionStorage, chiaveRettifica, id); setPendenteRettifica(false); }
        throw error;
      }
      completaRichiestaRicezione(sessionStorage, chiaveRettifica, id); setPendenteRettifica(false); setQuantitaRettifica({}); setMotivi({}); setConfermaRettifica({}); setNoteScelte({});
      setSuccesso(t("Rettifica registrata senza modificare il carico originario."));
      refreshFinancialQueries(client);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["fattura-ricezioni-autonome", companyId, userId, fatturaId] }),
        client.invalidateQueries({ queryKey: ["fattura-ricezione-note", companyId, userId] }),
      ]);
    } catch (e) {
      const codice = typeof e === "object" && e !== null && "code" in e ? String(e.code) : "";
      if (codice === "PT409") setConflittoRettifica(true);
      setErrore(codice === "PGRST202" ? t("Servizio non disponibile: aggiorna il servizio dati e riprova.") : codice === "PT409" ? t("Dati occupati o cambiati. Riprova la stessa richiesta oppure aggiorna dopo averla verificata.") : ["22023", "42501"].includes(codice) ? t("Rettifica non completata: controlla dati e permessi.") : t("Esito non confermato. Riprendi la richiesta precedente senza crearne un'altra."));
    } finally { setOccupato(false); }
  }
  function rettifica(q: Quota) {
    const quant = Number((quantitaRettifica[q.quota_id] ?? "").replace(",", "."));
    const motivo = (motivi[q.quota_id] ?? "").trim();
    const nota = modalitaRettifica[q.quota_id] === "nota" ? noteScelte[q.quota_id] : null;
    if (!confermaRettifica[q.quota_id] || !Number.isFinite(quant) || quant <= 0 || quant > Number(q.residuo) || motivo.length < 3 || (modalitaRettifica[q.quota_id] === "nota" && (!nota || quant > Number(nota.residuo)))) { setErrore(t("Conferma la rettifica, indica il motivo e una quantità valida.")); return; }
    const payload: RettificaPayload = { p_quota: q.quota_id, p_quantita: quant, p_motivo: motivo, p_nota: nota?.nota_id ?? null, p_nota_riga: nota?.riga ?? null, p_conferma_identita: !!nota };
    try { const id = preparaRichiestaRicezione(sessionStorage, chiaveRettifica, JSON.stringify(payload), () => crypto.randomUUID()); setPendenteRettifica(true); void inviaRettifica(payload, id); }
    catch { setErrore(t("Impossibile salvare la richiesta in questa sessione.")); }
  }
  function riprendiRettifica() {
    try { const precedente = leggiRichiestaRicezione(sessionStorage, chiaveRettifica); if (!precedente) throw new Error(); void inviaRettifica(JSON.parse(precedente.contenuto) as RettificaPayload, precedente.id); }
    catch { setErrore(t("Richiesta precedente non verificabile: controlla i collegamenti.")); }
  }
  if (!abilitato || !userId) return null;
  if (daFuori && !aperto) return null;
  // Aperto dalla testata: è il contenuto di una finestra, che ha già titolo, spiegazione e chiusura.
  return <section className={daFuori ? "space-y-3 text-sm" : "space-y-3 rounded-lg border p-3 text-sm"} aria-label={t("Ricezioni senza DDT")}>
    {!daFuori && <Button type="button" variant="outline" onClick={() => setAperto(v => !v)}>{aperto ? t("Nascondi ricezioni senza DDT") : t("Collega ricezione senza DDT")}</Button>}
    {aperto && <div className="space-y-3">
      {!daFuori && <p>{t("Collega una riga della fattura a merce già ricevuta. Non viene creato un altro carico.")}</p>}
      {pendenteRettifica && <div role="alert" className="rounded border p-2"><p>{t("Una rettifica precedente ha esito incerto.")}</p><Button type="button" variant="outline" disabled={occupato} onClick={riprendiRettifica}>{t("Verifica rettifica precedente")}</Button>{conflittoRettifica && <Button type="button" variant="outline" disabled={occupato} onClick={() => { try { const p = leggiRichiestaRicezione(sessionStorage, chiaveRettifica); if (!p) throw new Error(); completaRichiestaRicezione(sessionStorage, chiaveRettifica, p.id); setPendenteRettifica(false); setConflittoRettifica(false); setErrore(""); void query.refetch(); } catch { setErrore(t("Richiesta precedente non verificabile: controlla i collegamenti.")); } }}>{t("Aggiorna e modifica rettifica")}</Button>}</div>}
      {pendente && <div role="alert" className="rounded border p-2"><p>{t("Una richiesta precedente ha esito incerto.")}</p><Button type="button" variant="outline" disabled={occupato} onClick={riprendi}>{t("Verifica richiesta precedente")}</Button>{conflittoDefinitivo && <Button type="button" variant="outline" disabled={occupato} onClick={() => { try { const p = leggiRichiestaRicezione(sessionStorage, chiave); if (!p) throw new Error(); completaRichiestaRicezione(sessionStorage, chiave, p.id); setPendente(false); setConflittoDefinitivo(false); setErrore(""); void query.refetch(); } catch { setErrore(t("Richiesta precedente non verificabile: controlla i collegamenti.")); } }}>{t("Aggiorna e modifica richiesta")}</Button>}</div>}
      {/* 18/12/2026: le righe della fattura in un elenco da cliccare, non in una tendina di sistema. */}
      <fieldset aria-label={t("Riga fattura")} disabled={occupato || pendente || pendenteRettifica} className="space-y-1">
        <legend className="mb-1 text-xs font-medium text-muted-foreground">{t("Riga fattura")}</legend>
        <div className="max-h-56 overflow-y-auto rounded-md border">
          {elenco.map(({ linea, posizione }) => {
            const valore = String(linea.numero_linea ?? posizione);
            const scelta = riga === valore;
            return <button key={`${posizione}:${valore}`} type="button" aria-pressed={scelta} aria-label={`${valore} · ${String(linea.descrizione ?? t("Articolo"))}`}
              className={`flex w-full items-baseline gap-2 border-b px-3 py-2 text-left last:border-b-0 disabled:opacity-50 ${scelta ? "bg-primary/10 font-medium text-primary" : "hover:bg-muted/50"}`}
              onClick={() => { setRiga(scelta ? "" : valore); setCursori([null]); setErrore(""); setSuccesso(""); }}>
              <span className="w-6 shrink-0 tabular-nums text-muted-foreground">{valore}</span>
              <span className="min-w-0 flex-1 truncate" title={String(linea.descrizione ?? "")}>{String(linea.descrizione ?? t("Articolo"))}</span>
            </button>;
          })}
          {elenco.length === 0 && <p className="px-3 py-2 text-muted-foreground">{t("Nessuna riga nella fattura.")}</p>}
        </div>
      </fieldset>
      {query.isLoading && <p role="status">{t("Caricamento ricezioni…")}</p>}
      {query.isError && <div role="alert"><p>{t("Lettura non disponibile. Verifica che il servizio dati sia aggiornato e riprova.")}</p><Button type="button" variant="outline" onClick={() => void query.refetch()}>{t("Riprova")}</Button></div>}
      {query.data && !query.data.servizio_pronto && <p role="alert">{t("Servizio non disponibile: aggiorna il servizio dati e riprova.")}</p>}
      {query.data?.servizio_pronto && !query.data.documento_compatibile && <p role="alert">{t("Questa fattura richiede una verifica separata prima del collegamento.")}</p>}
      {query.data?.servizio_pronto && query.data.documento_compatibile && <>
        <div className="rounded bg-muted/50 p-2"><p className="font-medium">{query.data.riga?.descrizione} {query.data.riga?.codice ? `· ${query.data.riga.codice}` : ""}</p><p>{t("Residuo fattura")}: {Number(query.data.riga?.residuo ?? 0)} {query.data.riga?.unita} · {t("Prezzo netto unitario")}: {Number(query.data.riga?.prezzo_unitario ?? 0).toLocaleString("it-IT", { maximumFractionDigits: 4 })} €</p></div>
        {query.data.candidati.length === 0 && <p>{t("Nessuna ricezione disponibile in questa pagina.")}</p>}
        {query.data.candidati.map(c => <div key={c.ricezione_id} className="space-y-2 rounded border p-3">
          <p className="font-medium">{c.description || t("Articolo")} {c.sku ? `· ${c.sku}` : ""} · {c.oda_number || t("Ordine")}</p>
          <p>{t("Ricezione")}: {c.receipt_date || "—"} · {t("Riferimento")}: <span title={c.ricezione_id}>{c.ricezione_id.slice(0, 8)}</span> · {t("Residuo ricezione")}: {Number(c.residuo_ricezione)} {c.unit_of_measure || ""}</p>
          {(c.quote ?? []).map(q => <details key={q.quota_id} className="rounded border p-2"><summary className="cursor-pointer font-medium">{t("Collegato alla fattura")}: {Number(q.residuo)} {c.unit_of_measure || ""}</summary>
            <div className="mt-2 space-y-2"><p>{t("Quantità originaria")}: {Number(q.quantita)} {c.unit_of_measure || ""} · {t("Prezzo netto unitario")}: {Number(q.prezzo_unitario).toLocaleString("it-IT", { maximumFractionDigits: 4 })} €</p>
              {Number(q.residuo) > 0 && <MaterialeRicevutoListino companyId={companyId} tipo="fattura"
                documento={fatturaId} fonte={q.quota_id} riga={riga} dopo={cursore} />}
              {(q.rettifiche ?? []).map((r, i) => <p key={`${r.created_at}:${i}`} className="text-muted-foreground">{t("Rettifica")}: {Number(r.quantita)} {c.unit_of_measure || ""} · {r.motivo} {r.created_at ? `· ${r.created_at.slice(0, 10)}` : ""}{r.nota_credito_id ? ` · ${t("Nota di credito")} · ${t("Riga")} ${r.nota_credito_riga || "—"}` : ""}</p>)}
              {Number(q.residuo) <= 0 ? <p>{t("Collegamento interamente rettificato.")}</p> : <><p>{t("Scegli se correggere un abbinamento errato o collegare una nota di credito.")}</p>
              <label className="block space-y-1">{t("Tipo di rettifica")}<select className="flex h-10 w-full rounded-md border bg-background px-3" value={modalitaRettifica[q.quota_id] ?? "manuale"} disabled={pendente || pendenteRettifica || occupato} onChange={e => { setModalitaRettifica(v => ({ ...v, [q.quota_id]: e.target.value === "nota" ? "nota" : "manuale" })); setNoteScelte(v => ({ ...v, [q.quota_id]: null })); setConfermaRettifica(v => ({ ...v, [q.quota_id]: false })); }}><option value="manuale">{t("Abbinamento errato")}</option><option value="nota">{t("Nota di credito")}</option></select></label>
              {modalitaRettifica[q.quota_id] === "nota" && <SelezionaNotaRicezione key={q.quota_id} quotaId={q.quota_id} companyId={companyId} userId={userId} valore={noteScelte[q.quota_id] ?? null} onChange={nota => { setNoteScelte(v => ({ ...v, [q.quota_id]: nota })); setConfermaRettifica(v => ({ ...v, [q.quota_id]: false })); }} disabilitato={pendente || pendenteRettifica || occupato} />}
              <label className="block">{t("Quantità da rettificare")}<Input type="number" min="0" step="any" max={Number(q.residuo)} value={quantitaRettifica[q.quota_id] ?? ""} disabled={pendente || pendenteRettifica || occupato} onChange={e => setQuantitaRettifica(v => ({ ...v, [q.quota_id]: e.target.value }))} /></label>
              <label className="block">{t("Motivo della rettifica")}<Input maxLength={1000} value={motivi[q.quota_id] ?? ""} disabled={pendente || pendenteRettifica || occupato} onChange={e => setMotivi(v => ({ ...v, [q.quota_id]: e.target.value }))} /></label>
              <label className="flex items-start gap-2"><input type="checkbox" checked={!!confermaRettifica[q.quota_id]} disabled={pendente || pendenteRettifica || occupato} onChange={e => setConfermaRettifica(v => ({ ...v, [q.quota_id]: e.target.checked }))} />{modalitaRettifica[q.quota_id] === "nota" ? t("Ho verificato che la nota di credito riguarda lo stesso articolo della quota.") : t("Confermo che questo collegamento era errato.")}</label>
              <Button type="button" variant="outline" disabled={pendente || pendenteRettifica || occupato || !confermaRettifica[q.quota_id] || (modalitaRettifica[q.quota_id] === "nota" && !noteScelte[q.quota_id])} onClick={() => rettifica(q)}>{t("Registra rettifica")}</Button></>}
            </div>
          </details>)}
          {typeof c.unita_da_verificare !== "boolean" ? <p role="alert">{t("Lettura non disponibile. Verifica che il servizio dati sia aggiornato e riprova.")}</p> : c.unita_da_verificare ? <p>{t("Unità storica non verificata: serve una verifica separata.")}</p> : c.puo_collegare === false ? <p>{t("Questa ricezione è collegata a un DDT: puoi rettificare i collegamenti esistenti.")}</p> : !c.compatibile ? <p>{t("Unità diverse: verifica la conversione prima di collegare.")}</p> : Number(c.residuo_ricezione) <= 0 ? <p>{t("Ricezione già interamente collegata.")}</p> : <>
            <label className="flex items-start gap-2"><input type="checkbox" checked={!!confermata[c.ricezione_id]} disabled={pendente || pendenteRettifica || occupato} onChange={e => setConfermata(v => ({ ...v, [c.ricezione_id]: e.target.checked }))} />{t("Ho verificato che la riga fattura e la ricezione riguardano lo stesso articolo.")}</label>
            <div className="flex flex-wrap gap-2"><Input aria-label={t("Quantità da collegare")} type="number" min="0" step="any" max={Math.min(Number(c.residuo_ricezione), Number(query.data?.riga?.residuo ?? 0))} value={quantita[c.ricezione_id] ?? ""} disabled={pendente || pendenteRettifica || occupato} onChange={e => setQuantita(v => ({ ...v, [c.ricezione_id]: e.target.value }))} /><Button type="button" disabled={pendente || pendenteRettifica || occupato || !confermata[c.ricezione_id]} onClick={() => collega(c)}>{t("Collega")}</Button></div>
          </>}
        </div>)}
        <div className="flex flex-wrap gap-2">{cursori.length > 1 && <Button type="button" variant="outline" disabled={pendente || pendenteRettifica || occupato} onClick={() => setCursori(v => v.slice(0, -1))}>{t("Pagina precedente")}</Button>}{query.data.altra_pagina && query.data.dopo && <Button type="button" variant="outline" disabled={pendente || pendenteRettifica || occupato} onClick={() => setCursori(v => [...v, query.data!.dopo!])}>{t("Altri risultati")}</Button>}</div>
      </>}
      {errore && <p role="alert">{errore}</p>}{successo && <p role="status">{successo}</p>}
    </div>}
  </section>;
}
