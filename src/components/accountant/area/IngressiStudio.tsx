/**
 * Elenco clienti, in fondo: come entrano i clienti nuovi (proposta 20291218110000).
 * - «Collega un'impresa già cliente»: per partita IVA. La risposta è sempre la stessa: lo studio non scopre da qui
 *   chi usa il gestionale. La richiesta resta «in attesa» finché l'impresa non accetta, poi «collegata» o «scaduta».
 * - Le aziende create dallo studio, con le quattro fasi separate e «Rifai l'invito» quando l'invito non è arrivato.
 * Finché le funzioni non ci sono, la sezione non compare.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAccountantFirm } from "@/hooks/accountant/useAccountantPortalData";
import { useAzioneStudio, usePreseInCarico, useRichiesteCollegamento, useStudioColleghi, type PresaInCarico } from "@/hooks/accountant/useAreaStudio";
import { collegamento, riquadro } from "@/components/accountant/area/comuni";
import { dataBreve } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const STATO_RICHIESTA: Record<string, { testo: string; tono: string }> = {
  in_attesa: { testo: "In attesa dell’impresa", tono: "text-amber-800 dark:text-amber-300" },
  collegata: { testo: "Collegata", tono: "text-emerald-700 dark:text-emerald-300" },
  scaduta: { testo: "Scaduta senza risposta", tono: "text-muted-foreground" },
  annullata: { testo: "Annullata", tono: "text-muted-foreground" },
};
const INVITO: Record<PresaInCarico["invito_esito"], string> = {
  inviato: "Invito consegnato", utente_esistente: "Titolare già registrato, collegato",
  senza_email: "Nessun invito: manca l’email", errore: "Invito non partito", utente_altra_azienda: "Email di un’altra azienda",
};
const LIVELLO: Record<string, string> = { operational: "Operativo", approval_required: "Con approvazione", read_only: "Solo lettura" };

/** Le quattro fasi, in ordine: la prima che manca è quella da guardare. */
function fasiPresa(p: PresaInCarico) {
  const invitoOk = p.invito_esito === "inviato" || p.invito_esito === "utente_esistente";
  return [
    { nome: "Azienda creata", fatto: true, nota: dataBreve(p.creata_il.slice(0, 10)) },
    { nome: "Invito", fatto: invitoOk, nota: INVITO[p.invito_esito] + (p.tentativi > 1 ? ` · ${p.tentativi} tentativi` : "") },
    { nome: "Titolare attivo", fatto: p.titolare_attivo, nota: p.titolare_attivo ? "Ha fatto il primo accesso" : "Non ancora entrato" },
    { nome: "Delega confermata", fatto: !!p.delega_confermata_il, nota: p.delega_confermata_il ? `${LIVELLO[p.livello] ?? p.livello}, dal ${dataBreve(p.delega_confermata_il.slice(0, 10))}` : "La conferma il titolare al primo accesso" },
  ];
}

function RifaiInvito({ presa }: { presa: PresaInCarico }) {
  const qc = useQueryClient();
  const { data: firm } = useAccountantFirm();
  const [email, setEmail] = useState(presa.email_titolare ?? "");
  const [inCorso, setInCorso] = useState(false);
  const manda = async () => {
    setInCorso(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-accountant-company", { body: { modo: "invito", company_id: presa.company_id, admin_email: email.trim().toLowerCase() } });
      const r = (error ? await (error as { context?: Response }).context?.json?.().catch((): null => null) : data) as { error?: string; invito?: string } | null;
      if (error || !r || r.error) throw new Error(r?.error ?? "Invito non partito");
      toast[r.invito === "inviato" || r.invito === "utente_esistente" ? "success" : "warning"](`${presa.azienda}: ${INVITO[r.invito as PresaInCarico["invito_esito"]] ?? r.invito}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setInCorso(false);
      void qc.invalidateQueries({ queryKey: ["accountant", "area", firm?.id] });
    }
  };
  return (
    <form className="mt-1 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (/^\S+@\S+\.\S+$/.test(email.trim())) void manda(); }}>
      <Input type="email" aria-label={`Email del titolare di ${presa.azienda}`} className="h-8 w-56" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="titolare@azienda.it" />
      <Button size="sm" variant="outline" disabled={inCorso || !/^\S+@\S+\.\S+$/.test(email.trim())}>Rifai l’invito</Button>
    </form>
  );
}

export function IngressiStudio() {
  const richieste = useRichiesteCollegamento(), prese = usePreseInCarico(), colleghi = useStudioColleghi();
  const chiedi = useAzioneStudio("studio_chiedi_collegamento"), annulla = useAzioneStudio("studio_annulla_collegamento");
  const [piva, setPiva] = useState(""), [messaggio, setMessaggio] = useState(""), [risposta, setRisposta] = useState<string | null>(null);
  if (richieste.assente && prese.assente) return null;
  const titolare = colleghi.puoAssegnare;
  const daSeguire = (prese.data ?? []).filter((p) => fasiPresa(p).some((f) => !f.fatto));
  const elenco = (richieste.data ?? []).filter((r) => r.stato !== "annullata").slice(0, 30);
  const pivaPulita = piva.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^IT/, "");

  return (
    <section aria-labelledby="ingressi" className={cn(riquadro, "space-y-4 p-3 sm:p-4")}>
      <div>
        <h2 id="ingressi" className="text-sm font-semibold">Clienti in arrivo</h2>
        <p className="text-xs text-muted-foreground">Le imprese a cui hai chiesto il collegamento e quelle che hai creato, finché non sono a posto.</p>
      </div>

      {!richieste.assente && titolare && (
        <form className="grid gap-2 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end" onSubmit={(e) => {
          e.preventDefault();
          chiedi.mutate({ p_partita_iva: piva, p_messaggio: messaggio || null }, { onSuccess: (r) => { setRisposta(String(r)); setPiva(""); setMessaggio(""); } });
        }}>
          <label className="space-y-1 text-xs font-medium">Partita IVA dell’impresa
            <Input value={piva} onChange={(e) => { setPiva(e.target.value); setRisposta(null); }} inputMode="numeric" placeholder="01234567890" className="h-8" />
          </label>
          <label className="space-y-1 text-xs font-medium">Messaggio per l’amministratore (facoltativo)
            <Input value={messaggio} onChange={(e) => setMessaggio(e.target.value)} maxLength={1000} placeholder="Siamo lo studio che segue la vostra contabilità" className="h-8" />
          </label>
          <Button size="sm" disabled={!/^\d{11}$/.test(pivaPulita) || chiedi.isPending}>Chiedi il collegamento</Button>
          {risposta && <p role="status" className="text-xs text-muted-foreground sm:col-span-3">{risposta}</p>}
        </form>
      )}

      {elenco.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Richieste di collegamento</h3>
          <ul className="divide-y text-sm">
            {elenco.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="tabular-nums">P.IVA {r.partita_iva}</span>
                {r.stato === "collegata" && r.company_id
                  ? <Link className={collegamento} to={`/commercialista/clienti/${encodeURIComponent(r.company_id)}`}>{r.azienda ?? "Apri il cliente"}</Link> : null}
                <span className={cn("text-xs font-medium", STATO_RICHIESTA[r.stato]?.tono)}>{STATO_RICHIESTA[r.stato]?.testo ?? r.stato}</span>
                <span className="text-xs text-muted-foreground">{r.chiesta_da}, {dataBreve(r.creata_il.slice(0, 10))}{r.stato === "in_attesa" ? ` · scade il ${dataBreve(r.scade_il.slice(0, 10))}` : ""}</span>
                {r.stato === "in_attesa" && titolare && <Button size="sm" variant="ghost" className="ml-auto h-7 print:hidden" disabled={annulla.isPending} onClick={() => annulla.mutate({ p_richiesta: r.id })}>Annulla</Button>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {daSeguire.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Aziende create dallo studio, non ancora a posto</h3>
          <ul className="divide-y text-sm">
            {daSeguire.map((p) => (
              <li key={p.company_id} className="py-2">
                <Link className={cn(collegamento, "font-medium")} to={`/commercialista/clienti/${encodeURIComponent(p.company_id)}`}>{p.azienda}</Link>
                <ol aria-label={`Fasi di ${p.azienda}`} className="mt-1 grid gap-1 sm:grid-cols-4">
                  {fasiPresa(p).map((f) => (
                    <li key={f.nome} className={cn("rounded-md px-2 py-1 text-xs", f.fatto ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" : "bg-muted")}>
                      <span className="font-medium">{f.fatto ? "✓ " : ""}{f.nome}</span><br /><span className="text-muted-foreground">{f.nota}</span>
                    </li>
                  ))}
                </ol>
                {titolare && !p.titolare_attivo && p.invito_esito !== "inviato" && p.invito_esito !== "utente_esistente" && <RifaiInvito presa={p} />}
                {p.invito_errore && <p className="mt-1 text-xs text-muted-foreground">Motivo: {p.invito_errore}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!elenco.length && !daSeguire.length && (richieste.assente || !titolare) && <p className="text-sm text-muted-foreground">Nessun cliente in arrivo.</p>}
    </section>
  );
}
