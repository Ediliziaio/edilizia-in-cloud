import { useAuth } from "@/contexts/AuthContext";
import { withAbortableClientTimeout } from "@/lib/query-timeout";
import { RiferimentiPaFatturaEditor } from "@/components/fatturazione/RiferimentiPaFatturaEditor";
import { normalizzaRiferimenti } from "../../../../../supabase/functions/_shared/riferimentiPaFattura";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useDebounce } from "@/hooks/useDebounce";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Action, EditorState } from "./useEditorState";

interface FatturaScelta { fonte: "native" | "importate"; id: string; numero: string; data: string; cliente: string | null }
export function EditorFatturaRiferimento({ state, dispatch, disabled }: {
  state: EditorState; dispatch: React.Dispatch<Action>; disabled?: boolean;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const auth = useAuth();
  const identity = [auth.user?.id, auth.role, auth.userRoles?.join(","), auth.viewAsRole, auth.viewAsUserId];
  const [testo, setTesto] = useState("");
  const cerca = useDebounce(testo, 300);
  const [sistema, setSistema] = useState(state.fattura_riferimento?.fonte !== "manuale");
  const rif = state.fattura_riferimento;
  const legacy = useQuery({
    queryKey: ["nota-credito-originale", companyId, ...identity, state.documento_correlato_id],
    enabled: !!companyId && !!state.documento_correlato_id && !rif?.numero,
    gcTime: 0, staleTime: 0, meta: { persist: false },
    queryFn: async () => {
      const { data, error } = await supabase.from("documenti_fiscali").select("id, numero, data_emissione")
        .eq("company_id", companyId!).eq("id", state.documento_correlato_id!).is("deleted_at", null).single();
      if (error) throw error;
      return data;
    },
  });
  useEffect(() => {
    if (!disabled && legacy.data && !rif?.numero) dispatch({ type: "SET_FATTURA_RIFERIMENTO", riferimento: {
      fonte: "native", id: legacy.data.id, numero: legacy.data.numero ?? "", data: legacy.data.data_emissione,
    } });
  }, [legacy.data, rif?.numero, disabled, dispatch]);
  const fatture = useQuery({
    queryKey: ["fatture-riferimento-nota-credito", companyId, ...identity, state.anagrafica_id, cerca],
    enabled: !disabled && sistema && !!companyId && !!state.anagrafica_id && testo === cerca,
    gcTime: 0, staleTime: 0, retry: false, meta: { persist: false },
    queryFn: async ({ signal }) => {
      const { data, error } = await withAbortableClientTimeout(requestSignal => supabase.rpc("cerca_fatture_nota_credito" as never, {
        p_company_id: companyId, p_anagrafica_id: state.anagrafica_id, p_testo: cerca,
      } as never).abortSignal(requestSignal), "Ricerca fattura originaria", 12_000, signal);
      if (error) throw error;
      return data as unknown as FatturaScelta[];
    },
  });
  const manuale = (patch: { numero?: string; data?: string } = {}) => dispatch({ type: "SET_FATTURA_RIFERIMENTO", riferimento: {
    fonte: "manuale", numero: rif?.numero ?? "", data: rif?.data ?? "", ...patch,
  } });
  return <><Card id="ed-fattura-riferimento">
    <CardHeader className="pb-3"><CardTitle className="text-sm">{t("Fattura di riferimento")}</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      {!disabled && <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant={sistema ? "secondary" : "outline"} onClick={() => setSistema(true)}>{t("Seleziona dal sistema")}</Button>
        <Button type="button" size="sm" variant={!sistema ? "secondary" : "outline"} onClick={() => { setSistema(false); manuale(); }}>{t("Inserisci manualmente")}</Button>
      </div>}
      {sistema && !disabled && <div className="space-y-2">
        {!state.anagrafica_id ? <p className="text-sm text-muted-foreground">{t("Seleziona prima il cliente per cercare le sue fatture emesse.")}</p> : <>
          <Label htmlFor="cerca-fattura-originaria">{t("Cerca fattura emessa")}</Label>
          <Input id="cerca-fattura-originaria" value={testo} onChange={e => setTesto(e.target.value)} placeholder={t("Numero o parte del numero della fattura")} />
          {fatture.isFetching && <p role="status">{t("Caricamento…")}</p>}
          {fatture.isError && <p role="alert">{t("Impossibile caricare le fatture.")} <Button type="button" variant="link" onClick={() => void fatture.refetch()}>{t("Riprova")}</Button></p>}
          {testo === cerca && <div className="max-h-48 space-y-1 overflow-y-auto">
            {fatture.data?.map(f => <Button type="button" variant="ghost" className="h-auto w-full justify-start whitespace-normal text-left" key={`${f.fonte}:${f.id}`}
              onClick={() => dispatch({ type: "SET_FATTURA_RIFERIMENTO", riferimento: { fonte: f.fonte, id: f.id, numero: f.numero, data: f.data } })}>
              {f.numero} · {f.data?.split("-").reverse().join("/")} · {f.cliente}
            </Button>)}
            {fatture.data?.length === 0 && <p className="text-sm text-muted-foreground">{t("Nessuna fattura trovata. Puoi inserire numero e data manualmente.")}</p>}
          </div>}
        </>}
      </div>}
      {legacy.isError && <p role="alert">{t("Impossibile caricare la fattura originaria.")}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="numero-fattura-originaria">{t("Numero fattura originaria")}</Label>
          <Input id="numero-fattura-originaria" maxLength={20} value={rif?.numero ?? legacy.data?.numero ?? ""} readOnly={disabled || sistema}
            onChange={e => manuale({ numero: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor="data-fattura-originaria">{t("Data fattura originaria")}</Label>
          <Input id="data-fattura-originaria" type="date" value={rif?.data ?? legacy.data?.data_emissione ?? ""} readOnly={disabled || sistema}
            onChange={e => manuale({ data: e.target.value })} /></div>
      </div>
    </CardContent>
  </Card>
    {(state.cliente_snapshot?.tipo_cliente === "PA" || normalizzaRiferimenti(state.riferimenti_pa).length > 0) && <Card id="ed-riferimenti-pa">
      <CardHeader className="pb-3"><CardTitle className="text-sm">{t("Riferimenti PA")}</CardTitle></CardHeader>
      <CardContent><RiferimentiPaFatturaEditor value={normalizzaRiferimenti(state.riferimenti_pa)}
        onChange={riferimenti => dispatch({ type: "SET_RIFERIMENTI_PA", riferimenti })} righe={state.righe ?? []} disabled={disabled} /></CardContent>
    </Card>}
  </>;
}
