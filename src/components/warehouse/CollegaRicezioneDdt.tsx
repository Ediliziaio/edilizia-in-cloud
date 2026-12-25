import { useState } from "react";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { quantitaScritta } from "@/lib/magazzino/quantitaMovimento";
import { completaRichiestaRicezione, leggiRichiestaRicezione, preparaRichiestaRicezione } from "@/lib/orders/richiestaRicezioneOda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Candidato = { unita_da_verificare?: boolean; ricezione_id: string; receipt_date: string; description: string | null; unit_of_measure: string | null; ddt_id: string; numero_ddt: string | null; data_ricezione: string | null; riga_id: string; residuo_ddt: number; residuo_ricezione: number; collegata: number; descrizione_bolla: string | null; unita_bolla: string | null; compatibile: boolean; esclusa: boolean };
type Cursore = { ricezione: string; riga: string } | null;
type Pagina = { candidati: Candidato[]; altra_pagina: boolean; dopo_ricezione: string | null; dopo_riga: string | null };
type Payload = { p_ddt: string; p_ddt_riga: string; p_ricezione: string; p_quantita: number; p_residuo_ddt: number; p_residuo_ricezione: number };

function VerificaDiversa({ c, companyId, userId, aggiorna }: { c: Candidato; companyId: string; userId: string; aggiorna: () => void }) {
  const t = useT();
  const [motivo, setMotivo] = useState("");
  const [confermato, setConfermato] = useState(false);
  const [errore, setErrore] = useState("");
  const [occupato, setOccupato] = useState(false);
  const chiave = `eic:verifica-ddt:${companyId}:${userId}:${c.ddt_id}:${c.riga_id}:${c.ricezione_id}`;
  const [pendente, setPendente] = useState(() => { try { return !!sessionStorage.getItem(chiave); } catch { return true; } });
  async function invia(contenuto: string, id: string) {
    setOccupato(true); setErrore("");
    try {
      const { error } = await supabase.rpc("ricezione_autonoma_escludi_ddt" as never, { ...JSON.parse(contenuto), p_request_id: id } as never);
      if (error) {
        if (["22023", "42501", "PT409", "PGRST202"].includes(error.code ?? "")) { completaRichiestaRicezione(sessionStorage, chiave, id); setPendente(false); }
        throw error;
      }
      completaRichiestaRicezione(sessionStorage, chiave, id); setPendente(false); aggiorna();
    } catch (e) {
      const testo = typeof e === "object" && e !== null && "code" in e && e.code === "PT409" ? t("I dati sono cambiati. Aggiorna e verifica di nuovo.") : t("Verifica non completata. Riprova o controlla i dati.");
      setErrore(testo);
    } finally { setOccupato(false); }
  }
  function registra() {
    if (!confermato || motivo.trim().length < 10) { setErrore(t("Conferma la verifica e descrivi il motivo con almeno 10 caratteri.")); return; }
    const contenuto = JSON.stringify({ p_ddt: c.ddt_id, p_riga: c.riga_id, p_ricezione: c.ricezione_id, p_motivazione: motivo.trim() });
    try { const id = preparaRichiestaRicezione(sessionStorage, chiave, contenuto, () => crypto.randomUUID()); setPendente(true); void invia(contenuto, id); }
    catch { setErrore(t("Impossibile salvare la richiesta in questa sessione.")); }
  }
  function riprendi() {
    try { const precedente=leggiRichiestaRicezione(sessionStorage,chiave); if (!precedente) throw new Error(); void invia(precedente.contenuto,precedente.id); }
    catch { setErrore(t("Richiesta non verificabile: controlla prima la bolla.")); }
  }
  if (c.esclusa) return <p>{t("Verificato: questa ricezione riguarda una consegna diversa.")}</p>;
  return <details><summary className="cursor-pointer text-primary">{t("La bolla riguarda una consegna diversa")}</summary><div className="mt-2 space-y-2">
    <p>{t("Confronta documenti e date: la conferma consente un nuovo carico. La decisione riguarda solo questa ricezione e questa riga e viene registrata con il tuo nome.")}</p>
    <label className="block">{t("Motivo della verifica")}<Input value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={1000} /></label>
    <label className="flex gap-2"><input type="checkbox" checked={confermato} onChange={e => setConfermato(e.target.checked)} />{t("Ho verificato che si tratta di due consegne diverse.")}</label>
    {pendente ? <Button type="button" variant="outline" disabled={occupato} onClick={riprendi}>{t("Verifica richiesta precedente")}</Button> : <Button type="button" variant="outline" disabled={occupato} onClick={registra}>{t("Registra verifica")}</Button>}
    {errore && <p role="alert">{errore}</p>}
  </div></details>;
}

export function CollegaRicezioneDdt({ odaId, companyId, userId, abilitato }: { odaId: string; companyId: string; userId: string | undefined; abilitato: boolean }) {
  const t = useT();
  const client = useQueryClient();
  const chiave = `eic:collega-ricezione-ddt:${companyId}:${odaId}:${userId ?? "senza-utente"}`;
  const [aperto, setAperto] = useState(() => { try { return !!sessionStorage.getItem(chiave); } catch { return true; } });
  const [quantita, setQuantita] = useState<Record<string, string>>({});
  const [occupato, setOccupato] = useState(false);
  const [messaggio, setMessaggio] = useState("");
  const [cursori, setCursori] = useState<Cursore[]>([null]);
  const cursore = cursori[cursori.length - 1];
  const [pendente, setPendente] = useState(() => { try { return !!sessionStorage.getItem(chiave); } catch { return true; } });
  const query = useQuery({
    queryKey: ["ricezione-autonoma-candidati-ddt", companyId, odaId, userId, cursore], enabled: aperto && abilitato && !!userId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("ricezione_autonoma_candidati_ddt" as never, { p_oda: odaId, p_dopo_ricezione: cursore?.ricezione ?? null, p_dopo_riga: cursore?.riga ?? null } as never);
      if (error) throw error;
      if (!data || !Array.isArray((data as unknown as Pagina).candidati)) throw new Error("Risposta non valida");
      return data as unknown as Pagina;
    },
  });
  async function invia(payload: Payload, id: string) {
    setOccupato(true); setMessaggio("");
    try {
      const { error } = await supabase.rpc("ricezione_autonoma_collega_ddt" as never, { ...payload, p_request_id: id } as never);
      if (error) {
        if (["22023", "42501", "PT409", "PGRST202"].includes(error.code ?? "")) { completaRichiestaRicezione(sessionStorage, chiave, id); setPendente(false); }
        throw error;
      }
      completaRichiestaRicezione(sessionStorage, chiave, id); setPendente(false);
      setMessaggio(t("Collegamento registrato senza un nuovo carico di magazzino."));
      refreshFinancialQueries(client);
      await client.invalidateQueries({ queryKey: ["ricezione-autonoma-candidati-ddt", companyId, odaId, userId] });
      await client.invalidateQueries({ queryKey: ["ddt"] });
      await client.invalidateQueries({ queryKey: ["ddt-quote-ricezioni", companyId] });
    } catch (e) {
      const codice = typeof e === "object" && e !== null && "code" in e ? String(e.code) : "";
      setMessaggio(codice === "PT409" ? t("I dati sono cambiati. Aggiorna e verifica di nuovo.") : ["22023", "42501", "PGRST202"].includes(codice) ? t("Verifica non completata. Riprova o controlla i dati.") : t("Esito non confermato. Verifica la richiesta precedente prima di riprovare."));
    } finally { setOccupato(false); }
  }
  function collega(c: Candidato) {
    const q = quantitaScritta(quantita[`${c.ricezione_id}:${c.riga_id}`] ?? "");
    if (q === null || q > Math.min(Number(c.residuo_ddt), Number(c.residuo_ricezione))) { setMessaggio(t("Inserisci una quantità positiva entro entrambi i residui.")); return; }
    const payload: Payload = { p_ddt: c.ddt_id, p_ddt_riga: c.riga_id, p_ricezione: c.ricezione_id, p_quantita: q, p_residuo_ddt: Number(c.residuo_ddt), p_residuo_ricezione: Number(c.residuo_ricezione) };
    try { const id = preparaRichiestaRicezione(sessionStorage, chiave, JSON.stringify(payload), () => crypto.randomUUID()); setPendente(true); void invia(payload, id); }
    catch { setMessaggio(t("Impossibile salvare la richiesta in questa sessione. Controlla prima i collegamenti esistenti.")); }
  }
  function riprendi() {
    try { const precedente = leggiRichiestaRicezione(sessionStorage, chiave); if (!precedente) throw new Error(); void invia(JSON.parse(precedente.contenuto) as Payload, precedente.id); }
    catch { setMessaggio(t("Richiesta precedente non verificabile: controlla i collegamenti prima di continuare.")); }
  }
  if (!abilitato || !userId) return null;
  return <section className={aperto ? "mt-4 rounded-lg border p-3 text-sm" : "mt-3 text-sm"} aria-label={t("Collega ricezioni alle bolle")}>
    <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setAperto(!aperto)}>{aperto ? t("Nascondi collegamenti alle bolle") : t("Collega ricezioni alle bolle")}</Button>
    {aperto && <div className="mt-3 space-y-3">
      <p>{t("Collega una ricezione già registrata alla riga della bolla abbinata allo stesso ordine. Il collegamento non genera un altro carico.")}</p>
      <p>{t("Se ricezioni o bolle cambiano, aggiorna dalla prima pagina per vedere tutti i risultati disponibili.")}</p>
      <Button type="button" variant="outline" disabled={occupato} onClick={() => { setCursori([null]); void client.invalidateQueries({queryKey:["ricezione-autonoma-candidati-ddt",companyId,odaId,userId]}); }}>{t("Aggiorna dalla prima pagina")}</Button>
      {pendente && <div role="alert"><p>{t("Una richiesta precedente ha esito incerto.")}</p><Button type="button" variant="outline" disabled={occupato} onClick={riprendi}>{t("Verifica richiesta precedente")}</Button></div>}
      {query.isLoading && <p>{t("Caricamento collegamenti…")}</p>}
      {query.isError && <div role="alert"><p>{t("Lettura non disponibile. Verifica che il servizio dati sia aggiornato e riprova.")}</p><Button type="button" variant="outline" onClick={() => void query.refetch()}>{t("Riprova")}</Button></div>}
      {query.data?.candidati.length === 0 && <p>{t("Nessuna riga in questa pagina. Abbina prima le righe della bolla all’ordine e verifica fornitore e unità.")}</p>}
      {query.data && <p>{t("Pagina {n} · fino a 25 risultati per pagina",{n:cursori.length})}{query.data.altra_pagina ? ` · ${t("sono disponibili altri risultati")}` : ""}.</p>}
      {query.data?.candidati.map(c => { const key = `${c.ricezione_id}:${c.riga_id}`; const max = Math.min(Number(c.residuo_ddt), Number(c.residuo_ricezione)); return <div key={key} className="space-y-2 rounded border p-3">
        <p className="font-medium">{c.description || t("Articolo")} · Bolla {c.numero_ddt || t("senza numero")}</p>
        <p>{t("Riga bolla")}: {c.descrizione_bolla || t("Descrizione non disponibile")} {c.unita_bolla || ""}</p>
        <p>{t("Ricezione")} {c.receipt_date} · {t("Riferimento")}: <span title={c.ricezione_id}>{c.ricezione_id.slice(0, 8)}</span> · {t("Bolla")} {c.data_ricezione || t("senza data")}</p>
        <p>{t("Residuo ricezione")}: {c.residuo_ricezione} {c.unit_of_measure} · {t("Residuo bolla")}: {c.residuo_ddt} {c.unit_of_measure} · {t("Già collegati")}: {c.collegata}</p>
        {typeof c.unita_da_verificare !== "boolean" ? <p role="alert">{t("Lettura non disponibile. Verifica che il servizio dati sia aggiornato e riprova.")}</p> : (c.unita_da_verificare || !c.compatibile) && <p>{c.unita_da_verificare ? t("Unità storica non verificata: serve una verifica separata.") : t("Per collegare, abbina la riga della bolla allo stesso articolo dell’ordine e verifica fornitore e unità.")}</p>}
        {c.unita_da_verificare === false && !c.compatibile && <Button asChild type="button" variant="outline" size="sm"><Link to={`/azienda/ddt/${c.ddt_id}`}>{t("Apri bolla")}</Link></Button>}
        {c.compatibile && c.unita_da_verificare === false && !c.esclusa && max > 0 && <div className="flex gap-2"><Input aria-label={t("Quantità da collegare {articolo} bolla {numero}",{articolo:c.description || t("articolo"),numero:c.numero_ddt || t("senza numero")})} type="text" inputMode="decimal" value={quantita[key] ?? ""} onChange={e => setQuantita(v => ({ ...v, [key]: e.target.value }))} /><Button type="button" disabled={occupato || pendente} onClick={() => collega(c)}>{t("Collega")}</Button></div>}
        {c.unita_da_verificare === false && Number(c.residuo_ricezione)>0 && Number(c.collegata)===0 && <VerificaDiversa c={c} companyId={companyId} userId={userId} aggiorna={() => void query.refetch()} />}
      </div>; })}
      <div className="flex gap-2">{cursori.length > 1 && <Button type="button" variant="outline" disabled={occupato} onClick={() => setCursori(v => v.slice(0,-1))}>{t("Pagina precedente")}</Button>}{query.data?.altra_pagina && query.data.dopo_ricezione && query.data.dopo_riga && <Button type="button" variant="outline" disabled={occupato} onClick={() => setCursori(v => [...v,{ricezione:query.data!.dopo_ricezione!,riga:query.data!.dopo_riga!}])}>{t("Altri risultati")}</Button>}</div>
      {messaggio && <p role="status">{messaggio}</p>}
    </div>}
  </section>;
}
