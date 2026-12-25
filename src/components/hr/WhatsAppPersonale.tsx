import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useBozzaScheda } from "@/components/hr/scheda/bozze";
import { toast } from "sonner";
import { numeroWhatsAppOperativo as numero } from "../../../supabase/functions/_shared/telefonoE164";

export function WhatsAppPersonale({ azienda, id }: { azienda: string; id: string }) {
  const p = usePermissions();
  const enabled = p.isAdmin && !p.solaLettura && !p.isLoading;
  const query = useQuery({
    queryKey: ["wa-personale", azienda, id], enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from("employees")
        .select("phone_whatsapp,phone,user_id,is_active").eq("company_id", azienda).eq("id", id).single();
      if (error) throw error;
      return data;
    },
  });
  if (!enabled) return null;
  if (query.isError) return <p role="alert">Numero WhatsApp non disponibile. <button type="button" onClick={() => query.refetch()}>Riprova</button></p>;
  if (!query.data) return <p>Caricamento WhatsApp…</p>;
  const e = query.data;
  return <Editor key={JSON.stringify([azienda,id,e.phone_whatsapp])} azienda={azienda} id={id}
    iniziale={e.phone_whatsapp} telefono={e.phone} account={e.user_id} attivo={e.is_active !== false} />;
}

function Editor({ azienda, id, iniziale, telefono, account, attivo }: {
  azienda: string; id: string; iniziale: string | null; telefono: string | null; account: string | null; attivo: boolean;
}) {
  const cache = useQueryClient();
  const [input, cambia] = useState(iniziale ?? "");
  const [busy, attendi] = useState(false);
  const n = numero(input);
  useBozzaScheda(input !== (iniziale ?? ""), "WhatsApp operativo", "accessi");
  const invalido = !!input.trim() && !n;
  async function salva() {
    if (busy || invalido) return;
    attendi(true);
    try {
      if (n) {
        const { dip, utenti } = await cercaNumero(azienda, n);
        if (dip.some(e => e.id !== id) || utenti.some(e => e.id !== account))
          return toast.error("Numero già associato a un’altra persona");
      }
      const q = supabase.from("employees").update({ phone_whatsapp: n ? "+" + n : null })
        .eq("company_id", azienda).eq("id", id);
      if (account) q.eq("user_id", account);
      else q.is("user_id", null);
      const { error, data } = await (iniziale === null ? q.is("phone_whatsapp", null)
        : q.eq("phone_whatsapp", iniziale)).select("id");
      if (error || data?.length !== 1) throw new Error();
      toast.success("Numero WhatsApp salvato");
      await cache.invalidateQueries({ queryKey: ["wa-rubrica", azienda] });
      await cache.invalidateQueries({ queryKey: ["wa-personale", azienda, id] });
    } catch { toast.error("Salvataggio non riuscito. Riapri la scheda e controlla i permessi."); }
    finally { attendi(false); }
  }
  return <section className="mt-3 space-y-2 rounded-lg border p-3 text-sm">
    <h3 className="text-sm font-semibold text-foreground">WhatsApp operativo</h3>
    <p className="text-xs text-muted-foreground">{!attivo ? "Dipendente non attivo" : account ? "Account collegato" : "Può inviare bolle e rapportini anche senza account."}</p>
    <div className="flex flex-wrap gap-2">
      <Input type="tel" className="min-w-36 flex-1" aria-label="Numero WhatsApp operativo" placeholder="+39 333 1234567"
        value={input} disabled={busy} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} onChange={e => cambia(e.target.value)} />
      <Button type="button" disabled={busy || input === (iniziale ?? "") || invalido} onClick={salva}>
        {busy ? "Salvataggio…" : "Salva WhatsApp"}
      </Button>
    </div>
    {invalido && <p role="alert">Controlla il numero, incluso il prefisso internazionale.</p>}
    <p className="text-xs text-muted-foreground">Salvataggio separato. {telefono && "Anche il telefono della scheda operaio (" + telefono + ") resta valido. "}{account && "Vale anche il telefono del profilo utente."}</p>
  </section>;
}


async function cercaNumero(azienda: string, n: string) {
  const dip: { id: string; user_id: string | null; is_active: boolean | null }[] = [];
  const utenti: { id: string; is_blocked: boolean | null }[] = [];
  for (let offset = 0; ; offset += 250) {
    const { data, error } = await supabase.from("employees").select("id,user_id,phone,phone_whatsapp,is_active")
      .eq("company_id", azienda).order("id").range(offset, offset + 249);
    if (error) throw error;
    dip.push(...data.filter(e => [e.phone,e.phone_whatsapp].some(v => numero(v) === n)));
    if (data.length < 250) break;
  }
  for (let offset = 0; ; offset += 250) {
    const { data, error } = await supabase.from("profiles").select("id,phone,is_blocked")
      .eq("company_id", azienda).order("id").range(offset, offset + 249);
    if (error) throw error;
    utenti.push(...data.filter(e => numero(e.phone) === n));
    if (data.length < 250) break;
  }
  return { dip, utenti };
}

export function VerificaWhatsApp({ azienda, profili, apri }: {
  azienda: string;
  profili: import("@/types/hr").HrProfilo[];
  apri: (p: import("@/types/hr").HrProfilo) => void;
}) {
  const [valore, modifica] = useState("");
  const [ricerca, cerca] = useState("");
  const n = numero(ricerca);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["wa-verifica", azienda, n], enabled: !!n, gcTime: 0,
    queryFn: () => cercaNumero(azienda, n!),
  });
  const d = data?.dip[0];
  const u = data?.utenti[0];
  const persona = profili.find(p => d ? p.employee_id === d.id : u && p.user_id === u.id);
  const conflitto = data && (data.dip.length > 1 || data.utenti.length > 1 || (d && u && d.user_id !== u.id));
  return <details className="rounded-lg border bg-background p-3 text-sm">
    <summary className="cursor-pointer font-medium">WhatsApp operativo · Verifica un numero</summary>
    <p className="my-2 text-xs text-muted-foreground">Cerca nelle schede dipendenti e negli account visibili. Nessun messaggio inviato. Silvio verifica anche i permessi alla ricezione.</p>
    <div className="flex flex-wrap gap-2">
      <Input type="tel" className="max-w-xs" aria-label="Numero da verificare" placeholder="+39 333 1234567" value={valore}
        onChange={e => { modifica(e.target.value); cerca(""); }} />
      <Button type="button" disabled={!numero(valore) || isFetching} onClick={() => ricerca === valore ? refetch() : cerca(valore)}>Verifica</Button>
    </div>
    {n && <div role="status" className="mt-2">
      {isFetching ? "Verifica in corso…" : isError ? "Verifica non disponibile" : conflitto ? "Numero ambiguo. Controlla le schede duplicate."
        : d?.is_active === false || u?.is_blocked ? "Dipendente inattivo o account bloccato"
        : !d && !u ? "Nessuna corrispondenza" : <>
          {persona ? <button type="button" className="font-medium text-primary underline" onClick={() => apri(persona)}>{persona.nome} {persona.cognome}</button> : "Nessuna scheda HR collegata"}
          {d ? d.user_id ? " · Dipendente con account" : " · Dipendente senza account" : " · Telefono del profilo utente"}
        </>}
    </div>}
  </details>;
}
