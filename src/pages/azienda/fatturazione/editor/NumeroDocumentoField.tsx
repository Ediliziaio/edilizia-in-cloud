/**
 * Il numero della fattura si assegna all'EMISSIONE (02/10/2026, Renova): una bozza
 * non ha numero e non ne consuma, mostra «Bozza». Se l'ultima emessa è la 73, la
 * prossima emessa è la 74, qualunque cosa sia successa alle bozze. Il numero lo dà
 * documento_emetti.
 *
 * Una bozza che il numero lo ha già (nata dal 01/10 al 02/10/2026, quando si
 * numerava alla creazione) lo tiene, e finché è bozza si cambia a mano con
 * documento_assegna_numero, che rifiuta un numero già usato nella serie. Il
 * salvataggio dell'editor non scrive mai il numero: qui lo si aggiorna solo nello
 * stato.
 */
import { useState } from "react";
import {useBillingAuthorization} from "@/hooks/useBillingAuthorization";
import {useEffectiveCompanyId} from "@/hooks/useEffectiveCompanyId";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import type { EditorState, Action } from "./useEditorState";

import { TIPI_BOZZA_SENZA_NUMERO as TIPI_NUMERO_SULLA_BOZZA, haSegnapostoBozza } from "@/lib/fatturazione/emissioneBozza";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  state: EditorState;
  dispatch: React.Dispatch<Action>;
  disabled?: boolean;
}

type NumeroAssegnato = { numero?: string; numero_progressivo?: number; anno?: number; version?: number };

export function NumeroDocumentoField({ state, dispatch, disabled }: Props) {
  const t = useT();
  const billing=useBillingAuthorization();
  const companyId=useEffectiveCompanyId();
  const scoped=billing.scoped&&state.tipo!=="ddt";
  const queryClient = useQueryClient();
  const [inModifica, setInModifica] = useState(false);
  const [valore, setValore] = useState("");
  const [salvando, setSalvando] = useState(false);

  const numerataSullaBozza = state.stato === "bozza" && TIPI_NUMERO_SULLA_BOZZA.includes(state.tipo);
  const modificabile = !disabled && (!scoped||billing.edit) && numerataSullaBozza && !!state.id && !haSegnapostoBozza(state.numero);

  const applica = (r: NumeroAssegnato) => {
    if (r.numero) dispatch({ type: "SET_FIELD", field: "numero", value: r.numero });
    if (r.numero_progressivo != null) dispatch({ type: "SET_FIELD", field: "numero_progressivo", value: r.numero_progressivo });
    if (r.anno != null) dispatch({ type: "SET_FIELD", field: "anno", value: r.anno });
    if (r.version != null) dispatch({type:"VERSIONE_SALVATA",version:r.version});
    queryClient.invalidateQueries({ queryKey: queryKeys.documentiFiscali.all });
  };

  const assegna = async (progressivo: number | null) => {
    if(scoped&&(!billing.edit||!companyId))throw new Error(t("Non hai il permesso di consultare questa sezione."));
    const { data, error } = scoped ? await supabase.rpc("authorization_billing_assign_number" as never,{c:companyId,d:state.id,progressive:progressivo} as never) : await supabase.rpc("documento_assegna_numero" as never, {
      p_documento_id: state.id,
      ...(progressivo != null && { p_numero_progressivo: progressivo }),
    } as never);
    if (error) throw new Error(error.message);
    return (data ?? {}) as NumeroAssegnato;
  };

  const apri = () => {
    setValore(state.numero_progressivo ? String(state.numero_progressivo) : "");
    setInModifica(true);
  };

  const salva = async () => {
    const n = Number(valore);
    if (!Number.isInteger(n) || n < 1) {
      toast.error(t("Scrivi il numero progressivo (es. 73)"));
      return;
    }
    setSalvando(true);
    try {
      const r = await assegna(n);
      applica(r);
      setInModifica(false);
      toast.success(t("Numero cambiato: {numero}", { numero: String((r.numero ?? n) ?? "") }));
    } catch (e) {
      toast.error(t("Numero non cambiato"), { description: (e as Error).message });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div>
      <Label className="text-[10px] text-muted-foreground">{t("Numero")}</Label>
      {inModifica ? (
        <div className="flex gap-1">
          <Input
            type="number"
            min={1}
            inputMode="numeric"
            value={valore}
            onChange={(e) => setValore(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void salva();
              if (e.key === "Escape") setInModifica(false);
            }}
            className="h-7 text-xs font-mono"
            aria-label={t("Numero progressivo della fattura")}
            autoFocus
          />
          <Button size="sm" className="h-7 px-2 text-[11px]" onClick={() => void salva()} disabled={salvando}>
            {salvando ? <Loader2 className="h-3 w-3 animate-spin" /> : "OK"}
          </Button>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setInModifica(false)} disabled={salvando}>
            {t("Annulla")}
          </Button>
        </div>
      ) : (
        <div className="flex gap-1">
          <Input
            value={haSegnapostoBozza(state.numero) && numerataSullaBozza ? "All'emissione" : state.numero ?? ""}
            readOnly
            className="h-7 text-xs font-mono bg-muted/50"
          />
          {modificabile && (
            <Button
              size="icon"
              variant="outline"
              className="h-7 w-7 shrink-0"
              onClick={apri}
              aria-label={t("Cambia il numero della fattura")}
              title={t("Cambia il numero della fattura")}
            >
              <Pencil className="h-3 w-3" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
