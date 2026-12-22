import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { operazioniRpc, type ControlloPagamento } from "@/lib/operazioni/operazioni";
import { DettagliVerificaPagamento } from "./DettagliVerificaPagamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function VerificaPrimaDelPagamento({ companyId, fatturaId }: { companyId: string; fatturaId: string }) {
  const t = useT();
  const client = useQueryClient();
  const [aperta, setAperta] = useState(false);
  const [nota, setNota] = useState("");
  const chiave = ["verifica-prima-pagamento", companyId, fatturaId];
  const verifica = useQuery({
    queryKey: chiave,
    queryFn: () => operazioniRpc<ControlloPagamento>("operazioni_fattura_controllo", { p_company: companyId, p_fattura: fatturaId }),
  });
  const conferma = useMutation({
    mutationFn: (impronta: string) => operazioniRpc<void>("operazioni_fattura_conferma", {
      p_company: companyId, p_fattura: fatturaId, p_impronta: impronta, p_nota: nota.trim(),
    }),
    onSuccess: () => {
      setAperta(false);
      setNota("");
      toast.success(t("Verifica per il pagamento confermata"));
      void client.invalidateQueries({ queryKey: chiave });
      void client.invalidateQueries({ queryKey: ["operazioni-eccezioni", companyId] });
      void client.invalidateQueries({ queryKey: ["distinte-pagamenti", companyId] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
      void verifica.refetch();
    },
  });
  if (verifica.isError) return <p role="status" className="text-xs text-muted-foreground">
    {t("Verifica prima del pagamento non disponibile.")}{" "}
    <button type="button" className="underline" onClick={() => void verifica.refetch()}>{t("Riprova")}</button>
  </p>;
  const e = verifica.data;
  if (!e || e.stato === "non_applicabile" || e.stato === "chiusa" || e.stato === "pronta") return null;
  return (
    // 18/12/2026: un riquadro solo, con la barra a sinistra; «Conferma verifica» sta accanto al titolo,
    // così resta in vista anche quando l'elenco dei motivi è lungo (era una fascia grigia in fondo).
    <section className={`space-y-1.5 rounded-md border-l-4 px-3 py-2 text-sm ${e.bloccata ? "border-amber-400 bg-amber-50/70 dark:bg-amber-950/20" : "border-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/20"}`} aria-label={t("Verifica prima del pagamento")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={e.bloccata ? "font-medium text-amber-900 dark:text-amber-200" : "font-medium text-emerald-900 dark:text-emerald-200"} role={e.bloccata ? "alert" : "status"}>
          {e.bloccata ? t("Da verificare prima del pagamento") : t("Verifica per il pagamento confermata")}
        </p>
        {e.bloccata && e.puo_approvare && e.puo_confermare !== false && !aperta && (
          <Button type="button" size="sm" variant="outline" className="h-7 bg-background px-2.5 text-xs" onClick={() => setAperta(true)}>{t("Conferma verifica")}</Button>
        )}
      </div>
      {e.bloccata ? <div className="text-amber-950/90 dark:text-amber-100"><DettagliVerificaPagamento esito={e} /></div> : e.nota && <p>{e.nota}</p>}
      {e.bloccata && e.puo_approvare && e.puo_confermare !== false && aperta && (
        <form className="space-y-2 border-t border-amber-200 pt-2" onSubmit={ev => { ev.preventDefault(); conferma.mutate(e.impronta); }}>
          <label className="block" htmlFor="motivo-verifica-pagamento">{t("Motivo della verifica")}</label>
          <Textarea id="motivo-verifica-pagamento" className="bg-background" value={nota} onChange={ev => setNota(ev.target.value)} rows={2} maxLength={1000} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={nota.trim().length < 3 || conferma.isPending}>{t("Salva verifica")}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAperta(false)}>{t("Annulla")}</Button>
          </div>
        </form>
      )}
    </section>
  );
}

