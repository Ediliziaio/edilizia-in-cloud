import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDebounce } from "@/hooks/useDebounce";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { disponibilePerCommessa, leggiPrenotatoCommessa } from "@/lib/magazzino/prenotatoCommessa";
import { unitaConsumoConfrontabile } from "@/lib/distinta/consumiMateriali";
import type { RigaRendiconto } from "@/lib/rendiconti/rendicontiGiornalieri";

type Props = {
  riga: RigaRendiconto;
  azienda: string;
  /** La merce già da parte per questa commessa è sua: si conta nel disponibile. */
  commessa: string;
  confermato: boolean;
  abilitato: boolean;
  aggiorna: (patch: Partial<RigaRendiconto>) => void;
};

export function PrelievoRendiconto({ riga, azienda, commessa, confermato, abilitato, aggiorna }: Props) {
  const tr = useT();
  const [aperto, apri] = useState(false);
  const [testo, cerca] = useState("");
  const id = riga.prelievo_stock_id;
  const ricerca = testo.trim().replace(/[%_*]/g, " ");
  const filtro = useDebounce(ricerca);
  const scorte = useQuery({
    queryKey: ["prelievi-rendiconto", azienda, commessa, id, filtro],
    enabled: !!abilitato && !riga.da_rapportino_id && (!!id || aperto),
    queryFn: async () => {
      const q = supabase.from("warehouse_stock")
        .select("id, internal_code, name, quantity_available, unita_misura, warehouses(name)")
        .eq("company_id", azienda).eq("tracking_mode", "fungible");
      const [{ data, error }, prenotato] = await Promise.all([
        (id ? q.eq("id", id) : q.ilike("name", "%"+filtro+"%")).order("name").limit(15), leggiPrenotatoCommessa(commessa)]);
      if (error) throw error;
      return data.map(s => ({ ...s, quantity_available: s.quantity_available == null ? null : disponibilePerCommessa(s, prenotato) }));
    },
  });
  const azione = "text-xs font-medium text-primary underline underline-offset-2";
  if (riga.da_rapportino_id) return <small>{tr("Da rapportino · nessun ulteriore scarico")}</small>;
  if (!abilitato) return id ? <small>{tr("Collegato al magazzino")}</small> : null;
  const scelto = scorte.data?.find(s => s.id === id);
  if (id) return (
    <div className="my-1 space-y-1 rounded-md bg-muted p-2 text-xs">
      <strong>{scelto ? [scelto.name, scelto.internal_code, scelto.warehouses?.name].filter(Boolean).join(" · ") : tr("Materiale collegato")}</strong>
      {scorte.isError || (!scorte.isLoading && scelto?.quantity_available == null)
        ? <p role="alert">{tr("Disponibilità da verificare")}</p>
        : scelto && <p>{tr("Disponibile")} {scelto.quantity_available} {scelto.unita_misura}</p>}
      {!confermato && !scorte.isError && scelto?.quantity_available != null && riga.quantita > scelto.quantity_available &&
        <p role="alert" className="font-medium text-amber-800">{tr("Disponibilità da verificare")} · {riga.quantita} {riga.unita} &gt; {scelto.quantity_available} {scelto.unita_misura}</p>}
      <p>{confermato ? tr("Il salvataggio aggiorna lo scarico. Tornando in bozza il materiale rientra.") : tr("Scarico alla conferma. La bozza non riserva il materiale.")}</p>
      <button type="button" className={azione} onClick={() => aggiorna({ consumo_id: undefined, prelievo_stock_id: undefined })}>
        {tr("Rimuovi collegamento")}
      </button>
    </div>
  );
  return (
    <div className="my-1">
      <button type="button" className={azione} aria-expanded={aperto} onClick={() => apri(!aperto)}>
        {aperto ? tr("Chiudi ricerca") : tr("Scarica dal magazzino")}
      </button>
      {aperto && <div className="mt-1 space-y-1 rounded-md border p-2 text-xs">
        <Input aria-label={tr("Cerca materiale")} placeholder={tr("Cerca materiale")} value={testo} onChange={e => cerca(e.target.value)} />
        {scorte.isLoading || ricerca !== filtro ? tr("Caricamento…") : scorte.isError ? tr("Scorte non disponibili") :
          !scorte.data?.length ? tr("Nessun risultato. Puoi salvare senza prelievo.") :
          scorte.data.map(s => {
            const compatibile = !!s.unita_misura && unitaConsumoConfrontabile(s.unita_misura) === unitaConsumoConfrontabile(riga.unita);
            return <button key={s.id} type="button" disabled={!compatibile} className="block w-full rounded p-2 text-left hover:bg-muted disabled:opacity-60"
              onClick={() => {
                aggiorna({ consumo_id: crypto.randomUUID(), prelievo_stock_id: s.id });
                apri(false);
              }}>
              <strong>{s.name}</strong>{s.internal_code && <span> · {s.internal_code}</span>} · {s.warehouses?.name} · {s.quantity_available ?? "—"} {s.unita_misura}
              {!compatibile && <span> · {tr("Unità diversa")}</span>}
            </button>;
          })}
      </div>}
    </div>
  );
}
