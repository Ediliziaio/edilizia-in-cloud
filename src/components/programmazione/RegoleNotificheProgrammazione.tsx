import { UniformSelect } from "@/components/ui/uniform-select";
import type { CanaleEventoProgrammazione, ConfigurazioneProgrammazione, EventiProgrammazione, EventoProgrammazione } from "@/hooks/useProgrammazioneImpostazioni";

const EVENTI: { id: EventoProgrammazione; nome: string }[] = [
  { id: "pubblicazione", nome: "Programma pubblicato" },
  { id: "modifica", nome: "Programma modificato" },
  { id: "rimozione", nome: "Rimozione dal programma" },
  { id: "incarichi", nome: "Incarichi aggiornati" },
];
const CANALI: { id: CanaleEventoProgrammazione; nome: string }[] = [
  { id: "push", nome: "Push" }, { id: "email", nome: "Email" }, { id: "whatsapp", nome: "WhatsApp" },
];

export function RegoleNotificheProgrammazione({ config, valore, onChange }: {
  config: ConfigurazioneProgrammazione;
  valore: EventiProgrammazione;
  onChange: (valore: EventiProgrammazione) => void;
}) {
  const cambiaRegola = (evento: EventoProgrammazione, canale: CanaleEventoProgrammazione, selezionato: boolean) => {
    const regole = { ...valore.regole, [evento]: selezionato
      ? [...new Set([...valore.regole[evento], canale])]
      : valore.regole[evento].filter(c => c !== canale) };
    onChange({ ...valore, regole, canali: [...new Set(Object.values(regole).flat())] });
  };
  return <div>
    <h4 className="sr-only">Notifiche per evento</h4>
    {!config.eventi_disponibili ? <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Le regole per evento non sono ancora disponibili. Puoi continuare a usare i promemoria e le notifiche già presenti.</p> : <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Nel gestionale l’avviso arriva sempre. Qui scegli i canali in più per ogni evento; ognuno riceve solo quelli che accetta nelle proprie preferenze.</p>
      <label className="flex flex-wrap items-center gap-2 text-sm">Invio delle modifiche
        <UniformSelect aria-label="Modalità notifiche per evento" className="h-9 rounded-md border bg-background px-2" disabled={!config.modificabile} value={valore.modalita} onChange={e => onChange({ ...valore, modalita: e.target.value as EventiProgrammazione["modalita"] })}>
          <option value="simulazione">Solo simulazione, nessun invio automatico</option>
          <option value="automatico">Invio automatico delle modifiche selezionate</option>
        </UniformSelect>
      </label>
      <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><caption className="sr-only">Canali aggiuntivi per gli eventi della programmazione</caption><thead className="bg-muted/50 text-xs"><tr><th className="p-2 text-left font-medium">Quando</th>{CANALI.map(c => <th key={c.id} className="w-20 p-2 text-center font-medium">{c.nome}</th>)}</tr></thead>
        <tbody>{EVENTI.map(e => <tr key={e.id} className="border-t"><th className="p-2 text-left font-normal" scope="row">{e.nome}</th>{CANALI.map(c => {
          const selezionato = valore.regole[e.id].includes(c.id);
          const connettore = config.connettori.find(x => x.id === c.id);
          return <td key={c.id} className="p-2 text-center"><input type="checkbox" className="h-4 w-4 accent-primary" aria-label={`${e.nome}: ${c.nome}`} checked={selezionato} disabled={!config.modificabile || (!connettore?.disponibile && !selezionato)} onChange={x => cambiaRegola(e.id, c.id, x.target.checked)} /></td>;
        })}</tr>)}</tbody>
      </table></div>
      {CANALI.filter(c => !config.connettori.find(x => x.id === c.id)?.disponibile).map(c => <p key={c.id} className="text-xs text-muted-foreground">{c.nome}: {config.connettori.find(x => x.id === c.id)?.motivo || "collega il servizio per attivare questo canale."}</p>)}
      {(["email", "whatsapp"] as const).filter(c => valore.canali.includes(c)).map(c => {
        const campo = c === "email" ? "email_connessione" : "whatsapp_numero";
        return <label key={c} className="grid max-w-md gap-1 text-sm">{c === "email" ? "Casella per le notifiche evento" : "Numero WhatsApp per le notifiche evento"}<UniformSelect aria-label={`Mittente eventi ${c}`} className="h-9 rounded-md border bg-background px-2" disabled={!config.modificabile} value={valore[campo] ?? ""} onChange={e => onChange({ ...valore, [campo]: e.target.value || null })}><option value="">Scegli il mittente</option>{config.connettori.find(x => x.id === c)?.opzioni.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</UniformSelect></label>;
      })}
      <p className="text-xs text-muted-foreground">Le attività e le relative urgenze mantengono le impostazioni già presenti. Per gli incarichi, scegli anche “Avvisa nel gestionale” nell’operazione di assegnazione. Le nuove regole vengono applicate dopo il salvataggio.</p>
    </div>}
  </div>;
}
