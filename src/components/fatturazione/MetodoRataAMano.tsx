/**
 * Il metodo di pagamento di una rata di una fattura ricevuta, messo a mano (11/12/2026).
 *
 * Gemello di `ScadenzaAMano`: quando il documento non lo dice (o lo dice sbagliato),
 * si corregge da qui. Scrive nel piano di pagamento e, se la fattura è registrata a
 * costo, sulla rata corrispondente (`fattura_ricevuta_imposta_metodo`).
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// `fattura_ricevuta_imposta_metodo` è dell'11/12/2026 e in `types.ts` non c'è.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const METODI = [
  { value: "bonifico", label: "Bonifico" },
  { value: "contanti", label: "Contanti" },
  { value: "carta", label: "Carta" },
  { value: "riba", label: "Ri.Ba." },
  { value: "rid", label: "RID" },
  { value: "assegno", label: "Assegno" },
  { value: "altro", label: "Altro" },
] as const;

export function MetodoRataAMano({ fatturaId, rata, metodo, etichetta }: {
  fatturaId: string;
  /** Il numero della rata da cambiare; assente per una fattura a rata unica. */
  rata?: number;
  /** Il metodo che c'è adesso, se c'è. */
  metodo?: string | null;
  /** Il testo del pulsante che apre il campo. */
  etichetta?: string;
}) {
  const t = useT();
  const cliente = useQueryClient();
  const [aperto, setAperto] = useState(false);
  const [scelta, setScelta] = useState(metodo ?? "");
  const salva = useMutation({
    mutationFn: async (v: string) => {
      const { error } = await db.rpc("fattura_ricevuta_imposta_metodo", {
        p_fattura_id: fatturaId,
        p_metodo: v,
        p_rata: rata ?? null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("Metodo aggiornato"));
      setAperto(false);
      void cliente.invalidateQueries({ queryKey: ["fattura-ricevuta"] });
      void cliente.invalidateQueries({ queryKey: ["fatture-ricevute"] });
      void cliente.invalidateQueries({ queryKey: ["scadenzario"] });
      void cliente.invalidateQueries({ queryKey: ["scadenze"] });
    },
    onError: (e: Error) => toast.error(t("Metodo non salvato"), { description: e.message }),
  });

  if (!aperto) {
    return (
      <Button type="button" size="sm" variant="link" className="h-auto min-h-0 p-0 text-xs"
        onClick={() => setAperto(true)}
        aria-label={rata ? t("Cambia il metodo della rata {numero}", { numero: String(rata) }) : t("Cambia il metodo")}>
        {etichetta ?? (metodo ? t("Cambia metodo") : t("Metti il metodo"))}
      </Button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Select value={scelta} onValueChange={setScelta} disabled={salva.isPending}>
        <SelectTrigger className="h-7 w-auto min-w-28 text-xs" aria-label={t("Metodo")}>
          <SelectValue placeholder={t("Scegli…")} />
        </SelectTrigger>
        <SelectContent>
          {METODI.map((m) => (
            <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="button" size="sm" className="h-7 px-2 text-xs" disabled={!scelta || salva.isPending}
        onClick={() => salva.mutate(scelta)}>{t("Salva")}</Button>
      <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={salva.isPending}
        onClick={() => { setScelta(metodo ?? ""); setAperto(false); }}>{t("Annulla")}</Button>
    </span>
  );
}
