import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Fonte {
  companyId: string;
  tipo: "ddt" | "fattura";
  documento: string;
  fonte: string;
  riga?: string;
  dopo?: string | null;
}

type Proposta = {
  nome: string; codice: string | null; unita: string; fornitore: string;
  prezzo: number | null; precedente: number | null; impronta: string;
  origine: { fatturato: boolean }; azione: "crea" | "aggiorna";
};

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 4 });

export function MaterialeRicevutoListino(props: Fonte) {
  const permessi = usePermissions();
  if (permessi.solaLettura || !permessi.canViewCosts || !permessi.canEditSettingsPricing) return null;
  return <PropostaListino key={[props.companyId, props.documento, props.fonte, props.riga].join("/")} {...props} />;
}

function PropostaListino({ companyId, tipo, documento, fonte, riga, dopo }: Fonte) {
  const t = useT();
  const client = useQueryClient();
  const [proposta, setProposta] = useState<Proposta>();
  const [standard, setStandard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [esito, setEsito] = useState("");
  const [errore, setErrore] = useState("");

  async function verifica(impronta?: string) {
    if (busy) return;
    setBusy(true);
    setEsito("");
    setErrore("");
    try {
      const { data, error } = await supabase.rpc("listino_da_ricezione", {
        p_company: companyId, p_tipo: tipo, p_documento: documento, p_fonte: fonte,
        p_riga: riga ?? null, p_dopo: dopo ?? null, p_impronta: impronta ?? null,
      });
      if (error) throw new Error(error.code === "PGRST202" ? t("Aggiornamento listino non ancora disponibile.") : error.message);
      const risultato = data as unknown as Proposta | { azione: "presente" | "salvato" };
      if (risultato?.azione === "crea" || risultato?.azione === "aggiorna") {
        if (!risultato.impronta || !risultato.origine) throw new Error(t("Proposta incompleta."));
        setProposta(risultato);
      } else {
        if (risultato?.azione !== "presente" && risultato?.azione !== "salvato") throw new Error(t("Esito non verificabile."));
        setProposta(undefined);
        setEsito(t(risultato.azione === "presente" ? "Prodotto già a listino." : "Listino aggiornato."));
        void client.invalidateQueries({ predicate: q => /article-families|listino|catalogo/i.test(String(q.queryKey[0])) });
      }
    } catch (e) {
      setProposta(undefined);
      setErrore(e instanceof Error ? e.message : t("Riapri la proposta per controllare l’esito."));
    } finally {
      setStandard(false);
      setBusy(false);
    }
  }

  return <div className={cn("space-y-1 text-xs", (proposta || esito || errore) && "w-full")}>
    {!proposta && <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busy} onClick={() => void verifica()}>
      {t("Verifica nel listino")}
    </Button>}
    {esito && <p role="status">{esito}</p>}
    {errore && <p role="alert">{errore}</p>}
    {proposta && <div className="space-y-2 rounded-md border bg-background p-3">
      <strong>{proposta.nome} {proposta.codice} · {proposta.fornitore}</strong>
      <p>{t(proposta.origine.fatturato ? "Costo da fattura" : "Costo provvisorio da bolla")} · {proposta.precedente != null && euro.format(proposta.precedente) + " → "}
        {proposta.prezzo == null ? t("Da definire") : euro.format(proposta.prezzo) + " / " + proposta.unita}</p>
      <p>{t("La conferma riguarda solo il listino acquisti. Giacenze e prezzi di vendita restano invariati.")}</p>
      <label className="flex items-start gap-2"><input type="checkbox" checked={standard} disabled={busy}
        onChange={e => setStandard(e.target.checked)} />{t("Confermo che è un materiale standard. Ho verificato unità e fornitore. Per gli infissi su misura uso il configuratore.")}</label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={!standard || busy} onClick={() => void verifica(proposta.impronta)}>
          {t(proposta.azione === "crea" ? "Aggiungi al listino" : "Aggiorna costo di acquisto")}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setProposta(undefined); setStandard(false); }}>{t("Annulla")}</Button>
      </div>
    </div>}
  </div>;
}
