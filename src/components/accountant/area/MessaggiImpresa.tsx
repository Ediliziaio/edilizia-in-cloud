/**
 * Messaggi con l'impresa, nella scheda cliente. Non sono la nota interna: questi li leggono il titolare e gli
 * amministratori dell'azienda, e ciò che scrivono loro arriva qui. Aprire la scheda segna letti i loro messaggi.
 * Proposta 20300119102000: finché le funzioni non ci sono, la sezione lo dice e non mostra il modulo.
 */
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { StatoLettura } from "@/components/accountant/area/comuni";
import { useAzioneStudio, useMessaggiCliente } from "@/hooks/accountant/useAreaStudio";
import { cn } from "@/lib/utils";

const quando = (iso: string) => new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function MessaggiImpresa({ azienda, nomeAzienda, puoScrivere }: { azienda: string; nomeAzienda: string; puoScrivere: boolean }) {
  const messaggi = useMessaggiCliente(azienda);
  const scrivi = useAzioneStudio("studio_scrivi_messaggio"), letti = useAzioneStudio("studio_messaggi_letti");
  const [testo, setTesto] = useState("");
  const elenco = messaggi.data ?? [];
  const daLeggere = elenco.filter((m) => !m.da_studio && !m.letto_il).length;
  const segnati = useRef("");
  const segnaLetti = letti.mutate;
  // Una volta per azienda e per gruppo di messaggi nuovi: la scheda aperta vale come lettura.
  useEffect(() => {
    const chiave = `${azienda}:${daLeggere}`;
    if (daLeggere > 0 && segnati.current !== chiave) { segnati.current = chiave; segnaLetti({ p_azienda: azienda }); }
  }, [azienda, daLeggere, segnaLetti]);

  if (messaggi.assente) return <p className="text-sm text-muted-foreground">I messaggi con l’impresa non sono ancora attivi su questo server.</p>;
  const manda = () => scrivi.mutate({ p_azienda: azienda, p_testo: testo }, { onSuccess: () => { setTesto(""); toast.success(`Messaggio mandato a ${nomeAzienda}`); } });
  return (
    <StatoLettura q={messaggi}>
      {elenco.length === 0 ? <p className="text-sm text-muted-foreground">Nessun messaggio. Quello che scrivi qui lo leggono il titolare e gli amministratori di {nomeAzienda}.</p> : (
        <ol aria-label={`Messaggi con ${nomeAzienda}`} className="max-h-80 space-y-2 overflow-y-auto pr-1 print:max-h-none print:overflow-visible">
          {elenco.map((m) => (
            <li key={m.id} className={cn("rounded-lg px-3 py-2 text-sm", m.da_studio ? "ml-6 bg-primary/5" : "mr-6 bg-muted")}>
              <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-muted-foreground">
                <span><b className="font-medium text-foreground">{m.mio ? "Tu" : m.autore}</b> · {m.da_studio ? "studio" : nomeAzienda}</span>
                <span className="tabular-nums">{quando(m.creato_il)}{m.da_studio && (m.letto_il ? " · letto" : " · non ancora letto")}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap break-words">{m.testo}</p>
            </li>
          ))}
        </ol>
      )}
      {puoScrivere && (
        <form className="mt-2 space-y-2 print:hidden" onSubmit={(e) => { e.preventDefault(); if (testo.trim()) manda(); }}>
          <TestoCheCresce aria-label={`Messaggio per ${nomeAzienda}`} minRighe={2} maxAltezza={280} maxLength={2000} value={testo} onChange={(e) => setTesto(e.target.value)}
            placeholder={`Lo leggono il titolare e gli amministratori di ${nomeAzienda}`} />
          <Button size="sm" disabled={!testo.trim() || scrivi.isPending}>Manda all’impresa</Button>
        </form>
      )}
    </StatoLettura>
  );
}
