/**
 * Percorso 1 (l'impresa invita lo studio): appena accettato l'invito, lo studio sceglie chi segue il cliente.
 * Proposto su chi ha accettato; titolare e amministratori possono cambiarlo, gli altri lo vedono e basta.
 * Senza scelta il cliente resta «senza responsabile» nell'elenco, come prima.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAzioneStudio, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { riquadro } from "@/components/accountant/area/comuni";
import { cn } from "@/lib/utils";

export interface ClienteAccettato { company_id: string; nome: string }

export function ReferenteNuoviClienti({ clienti, onFatto }: { clienti: ClienteAccettato[]; onFatto: (companyId: string) => void }) {
  const colleghi = useStudioColleghi();
  const assegna = useAzioneStudio("studio_assegna_clienti");
  const [scelte, setScelte] = useState<Record<string, string>>({});
  if (!clienti.length || !colleghi.data || !colleghi.puoAssegnare) return null;
  const scelto = (id: string) => scelte[id] ?? colleghi.io?.user_id ?? "";

  return (
    <section aria-labelledby="referente-nuovi" className={cn(riquadro, "p-3 sm:p-4")}>
      <h2 id="referente-nuovi" className="text-sm font-semibold">Chi segue i clienti appena accettati</h2>
      <p className="mb-2 text-xs text-muted-foreground">Lo vede anche l’impresa, nelle sue impostazioni.</p>
      <ul className="divide-y">
        {clienti.map((c) => (
          <li key={c.company_id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1 font-medium">{c.nome}</span>
            <select aria-label={`Chi segue ${c.nome}`} className="h-8 rounded-md border bg-background px-2 text-sm"
              value={scelto(c.company_id)} onChange={(e) => setScelte({ ...scelte, [c.company_id]: e.target.value })}>
              {colleghi.incaricabili.map((p) => <option key={p.user_id} value={p.user_id}>{p.sono_io ? `${p.nome} (tu)` : p.nome}</option>)}
            </select>
            <Button size="sm" disabled={!scelto(c.company_id) || assegna.isPending}
              onClick={() => assegna.mutate({ p_aziende: [c.company_id], p_responsabile: scelto(c.company_id) }, {
                onSuccess: () => { toast.success(`${c.nome}: referente assegnato`); onFatto(c.company_id); },
              })}>
              Assegna
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onFatto(c.company_id)}>Dopo</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
