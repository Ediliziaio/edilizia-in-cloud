/**
 * «La tua agenzia»: chi ne fa parte e quali clienti l'hanno delegata. L'agenzia è un'identità
 * sua, non l'azienda da cui si è entrati: appunti, attività e report sono suoi, e lo staff
 * dell'azienda di casa non li vede. L'accesso ai numeri resta quello che dà il cliente.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { BENE, CAMPO, Riquadro, Vuoto } from "@/components/agenzia/comuni";
import { funzioneAssente, useIoAgenzia, useScriviAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { cn } from "@/lib/utils";

export function LaMiaAgenzia() {
  const io = useIoAgenzia();
  const { scrivi, inCorso } = useScriviAgenzia();
  const [nome, setNome] = useState(""), [email, setEmail] = useState(""), [daTogliere, setDaTogliere] = useState<string | null>(null);

  if (io.error) {
    return funzioneAssente(io.error)
      ? <Riquadro titolo="La tua agenzia"><Vuoto>Agenzia, membri e deleghe dei clienti non sono ancora attivi su questo ambiente. Fino ad allora appunti e attività stanno sull'azienda da cui sei entrato.</Vuoto></Riquadro>
      : null;
  }
  const d = io.data;
  if (!d) return null;

  if (!d.agenzia) {
    return (
      <Riquadro titolo="La tua agenzia" nota="Appunti, obiettivi, attività e report saranno dell'agenzia: chi lavora nell'azienda da cui sei entrato non li vede.">
        {(d.inviti ?? []).map((i) => (
          <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[13px] sm:px-4">
            <span className="min-w-0 flex-1 break-words"><span className="font-medium">{i.nome}</span> ti invita a farne parte.
              <span className="block text-xs text-muted-foreground">Se poi il titolare ti toglie, si sospendono i tuoi accessi ai clienti che hanno delegato l'agenzia.</span></span>
            <span className="flex gap-1.5">
              <Button size="sm" className="h-8 text-xs" disabled={inCorso} onClick={() => void scrivi("agenzia_invito_rispondi", { p_agenzia: i.id, p_accetto: true })}>Accetta</Button>
              <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={inCorso} onClick={() => void scrivi("agenzia_invito_rispondi", { p_agenzia: i.id, p_accetto: false })}>Rifiuta</Button>
            </span>
          </div>
        ))}
        <form className="flex flex-wrap items-end gap-2 p-3 sm:px-4" onSubmit={(e) => { e.preventDefault(); if (nome.trim()) void scrivi("agenzia_crea", { p_nome: nome.trim() }).then((r) => r.ok && setNome("")); }}>
          <label className="grid min-w-0 flex-1 gap-1 text-xs text-muted-foreground">Nome dell'agenzia
            <input className={cn(CAMPO, "w-full text-foreground")} value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} placeholder="Es. Studio Rossi Marketing" />
          </label>
          <Button type="submit" size="sm" className="h-10" disabled={inCorso || !nome.trim()}>Crea l'agenzia</Button>
          <p className="w-full text-xs text-muted-foreground">Se la tua agenzia esiste già, chiedi al titolare di invitarti con la tua email: l'invito compare qui.</p>
        </form>
      </Riquadro>
    );
  }

  const titolare = d.ruolo === "titolare", membri = d.membri ?? [], clienti = d.clienti ?? [];
  const delegati = clienti.filter((c) => c.delegato).length;
  return (
    <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
      <Riquadro titolo={d.agenzia.nome} conto={`${membri.length} ${membri.length === 1 ? "persona" : "persone"}`}
        nota={titolare ? "Chi togli dall'agenzia perde l'accesso ai clienti delegati: i suoi accessi si sospendono (il cliente li vede e li può riattivare) e le sue attività aperte tornano di nessuno." : "Membri e deleghe li gestisce il titolare."}>
        <ul className="divide-y">
          {membri.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px] sm:px-4">
              <span className="min-w-0 break-words"><span className="font-medium">{m.nome}</span>{m.io && <span className="text-muted-foreground"> (tu)</span>}
                <span className="text-xs text-muted-foreground"> · {m.ruolo}{m.email ? ` · ${m.email}` : ""}</span></span>
              {titolare && !m.io && (daTogliere === m.id
                ? <span className="flex gap-1.5"><Button size="sm" variant="destructive" className="h-8 text-xs" disabled={inCorso} onClick={() => void scrivi("agenzia_membro_togli", { p_utente: m.id }).then(() => setDaTogliere(null))}>Conferma: togli {m.nome.split(" ")[0]}</Button>
                    <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setDaTogliere(null)}>Annulla</Button></span>
                : <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setDaTogliere(m.id)}>Togli</Button>)}
            </li>
          ))}
          {(d.in_attesa ?? []).map((i) => (
            <li key={i.email} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px] sm:px-4">
              <span className="min-w-0 break-words">{i.email}<span className="text-xs text-muted-foreground"> · {i.scaduto ? "invito scaduto" : "invito in attesa"}</span></span>
              <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={inCorso} onClick={() => void scrivi("agenzia_invito_annulla", { p_email: i.email })}>Annulla invito</Button>
            </li>
          ))}
        </ul>
        {titolare && (
          <form className="flex flex-wrap items-end gap-2 border-t p-3 sm:px-4" onSubmit={(e) => { e.preventDefault(); if (email.includes("@")) void scrivi("agenzia_membro_invita", { p_email: email.trim() }).then((r) => r.ok && setEmail("")); }}>
            <label className="grid min-w-0 flex-1 gap-1 text-xs text-muted-foreground">Invita una persona (email con cui entra: l'invito lo trova qui, in Team)
              <input type="email" className={cn(CAMPO, "w-full text-foreground")} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@agenzia.it" />
            </label>
            <Button type="submit" size="sm" variant="outline" className="h-10" disabled={inCorso || !email.includes("@")}>Invita</Button>
          </form>
        )}
      </Riquadro>

      <Riquadro titolo="Clienti delegati" conto={`${delegati} su ${clienti.length}`}
        nota="La delega la concede un amministratore del cliente. Senza delega il cliente non compare nell'area agenzia, anche se hai accesso ai suoi numeri.">
        {clienti.length === 0 ? <Vuoto>Nessun cliente ti ha ancora dato accesso.</Vuoto> : (
          <ul className="divide-y">
            {clienti.map((c) => (
              <li key={c.company_id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px] sm:px-4">
                <span className="min-w-0 break-words">{c.nome}</span>
                {c.delegato
                  ? <span className="flex items-center gap-2"><span className={cn("text-xs font-medium", BENE)}>Delegato</span>
                      {titolare && <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={inCorso} onClick={() => void scrivi("agenzia_delega_revoca", { p_azienda: c.company_id })}>Revoca</Button>}</span>
                  : c.posso_delegare
                    ? <Button size="sm" variant="outline" className="h-8 text-xs" disabled={inCorso} onClick={() => void scrivi("agenzia_delega_concedi", { p_azienda: c.company_id })}>Delega all'agenzia</Button>
                    : <span className="text-xs text-muted-foreground">Da chiedere al cliente</span>}
              </li>
            ))}
          </ul>
        )}
      </Riquadro>
    </div>
  );
}
