/**
 * La scadenza di una fattura ricevuta, messa a mano (30/11/2026).
 *
 * Quando il documento non la dice — l'XML non compila `DataScadenzaPagamento` e
 * nemmeno la causale la scrive — la rata nasce senza data. Si vede nello
 * scadenzario sotto «Senza data», e da qui si corregge: la data finisce nel
 * piano di pagamento della fattura e, se la fattura è registrata a costo, sulla
 * rata che le corrisponde (`fattura_ricevuta_imposta_scadenza`).
 *
 * Con `rata` si cambia quella rata; senza, la fattura deve avere una rata sola
 * (o nessuna): il database rifiuta il resto, perché cambiare tutte le scadenze
 * insieme non è mai quello che si vuole.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// `fattura_ricevuta_imposta_scadenza` è del 30/11/2026 e in `types.ts` non c'è: su
// questo progetto i tipi generati non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function ScadenzaAMano({ fatturaId, rata, scadenza, etichetta }: {
  fatturaId: string;
  /** Il numero della rata da cambiare; assente per una fattura a rata unica. */
  rata?: number;
  /** La data che c'è adesso, se c'è: il campo si apre già su quella. */
  scadenza?: string | null;
  /** Il testo del pulsante che apre il campo. */
  etichetta?: string;
}) {
  const t = useT();
  const cliente = useQueryClient();
  const [aperto, setAperto] = useState(false);
  const [data, setData] = useState(scadenza ?? "");
  const salva = useMutation({
    mutationFn: async (iso: string) => {
      const { error } = await db.rpc("fattura_ricevuta_imposta_scadenza", {
        p_fattura_id: fatturaId,
        p_scadenza: iso,
        p_rata: rata ?? null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("Scadenza aggiornata"));
      setAperto(false);
      // Fattura, rate e scadenzario leggono tutti da qui.
      void cliente.invalidateQueries({ queryKey: ["fattura-ricevuta"] });
      void cliente.invalidateQueries({ queryKey: ["fatture-ricevute"] });
      void cliente.invalidateQueries({ queryKey: ["scadenzario"] });
      void cliente.invalidateQueries({ queryKey: ["scadenze"] });
    },
    onError: (e: Error) => toast.error(t("Scadenza non salvata"), { description: e.message }),
  });

  if (!aperto) {
    return (
      <Button type="button" size="sm" variant="link" className="h-auto min-h-0 p-0 text-xs"
        onClick={() => setAperto(true)}
        aria-label={rata ? t("Cambia la scadenza della rata {numero}", { numero: String(rata) }) : t("Cambia la scadenza")}>
        {etichetta ?? (scadenza ? t("Cambia data") : t("Metti la data"))}
      </Button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="h-7 w-auto text-xs"
        aria-label={t("Scadenza")} disabled={salva.isPending} />
      <Button type="button" size="sm" className="h-7 px-2 text-xs" disabled={!data || salva.isPending}
        onClick={() => salva.mutate(data)}>{t("Salva")}</Button>
      <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={salva.isPending}
        onClick={() => { setData(scadenza ?? ""); setAperto(false); }}>{t("Annulla")}</Button>
    </span>
  );
}
