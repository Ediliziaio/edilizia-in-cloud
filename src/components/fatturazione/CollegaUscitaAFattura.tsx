/**
 * «Collega a una fattura arrivata dopo» (12/12/2026). L'uscita senza fattura è già pagata: collegandola,
 * diventa il costo della fattura e il pagamento resta dov'è (nessun movimento si sposta, la spesa non si
 * conta due volte). Se la fattura aveva già un costo non pagato, quello si annulla (non si cancella).
 * Si toglie con «Annulla collegamento». La regola sta nel database: `uscita_collega_fattura`.
 */
import { useDebounce } from "@/hooks/useDebounce";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { totaleConIva } from "@/lib/costi/dettaglioUscita";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface FatturaCandidata {
  fattura_id: string; numero_fattura: string | null; data_fattura: string | null; fornitore: string | null; totale: number;
  stesso_fornitore: boolean; differenza: number; importo_coincide: boolean; costo_fattura_id: string | null; costo_fattura_importo: number | null;
}

export function CollegaUscitaAFattura({ costo, aperto, onChiudi, collegata }: {
  costo: { id: string; name: string; amount: number; vat_rate: number | null };
  aperto: boolean; onChiudi: () => void;
  /** A collegamento fatto (o annullato): l'elenco delle uscite si ricarica. */
  collegata: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [cerca, setCerca] = useState("");
  const [scelta, setScelta] = useState<string | null>(null);
  const [forza, setForza] = useState(false);
  const { totale } = totaleConIva(costo.amount, costo.vat_rate);

  const termine = useDebounce(cerca.trim(), 350);
  const inAttesa = termine !== cerca.trim();
  const candidate = useQuery({
    queryKey: ["uscita-fatture-candidate", costo.id, termine],
    retry: false,
    enabled: aperto,
    queryFn: async () => {
      const { data, error } = await db.rpc("uscita_fatture_candidate", { p_costo: costo.id, p_cerca: termine || null });
      if (error) throw error;
      return (data ?? []) as FatturaCandidata[];
    },
  });
  const righe = inAttesa || candidate.isError ? [] : candidate.data ?? [];
  const f = righe.find((r) => r.fattura_id === scelta) ?? null;
  const diversa = !!f && !f.importo_coincide;

  const scollega = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("uscita_scollega_fattura", { p_costo: costo.id });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Collegamento annullato")); collegata(); void qc.invalidateQueries({ queryKey: ["uscita-fatture-candidate"] }); },
    onError: (e) => toast.error(t("Collegamento non annullato"), { description: userErrorMessage(e, t("Non sono riuscito ad annullarlo. Riprova.")) }),
  });

  const collega = useMutation({
    mutationFn: async () => {
      if (!f) throw new Error(t("Scegli una fattura."));
      const { error } = await db.rpc("uscita_collega_fattura", { p_costo: costo.id, p_fattura: f.fattura_id, p_forza: forza });
      if (error) throw error;
      return f;
    },
    onSuccess: (fatt) => {
      toast.success(t("Collegata alla fattura {n}", { n: fatt.numero_fattura ?? "—" }), {
        duration: 12000, action: { label: t("Annulla collegamento"), onClick: () => scollega.mutate() },
      });
      onChiudi(); collegata();
    },
    onError: (e) => toast.error(t("Collegamento non riuscito"), { description: userErrorMessage(e, t("Non sono riuscito a collegarla. Riprova.")) }),
  });

  return (
    <Dialog open={aperto} onOpenChange={(o) => { if (!o) onChiudi(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Link2 className="h-4 w-4" />{t("Collega a una fattura arrivata dopo")}</DialogTitle>
          <DialogDescription>{costo.name} · {formatCurrency(totale)}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Input aria-label={t("Cerca per numero o fornitore")} placeholder={t("Cerca per numero o fornitore")} value={cerca} onChange={(e) => { setCerca(e.target.value); setScelta(null); setForza(false); }} />

          <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border p-1" role="radiogroup" aria-label={t("Fatture")}>
            {(candidate.isLoading || inAttesa) && <p className="px-2 py-3 text-sm text-muted-foreground">{t("Caricamento…")}</p>}
            {!inAttesa && candidate.isError && (
              <div role="alert" className="p-2 text-sm text-destructive">
                {t("Impossibile caricare le fatture")}
                <Button variant="link" disabled={candidate.isFetching} onClick={() => void candidate.refetch()}>{t("Riprova")}</Button>
              </div>
            )}
            {!inAttesa && candidate.isSuccess && righe.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t("Nessuna fattura da collegare: cerca per numero o fornitore.")}</p>}
            {righe.map((r) => {
              const attiva = r.fattura_id === scelta;
              return (
                <button key={r.fattura_id} type="button" role="radio" aria-checked={attiva}
                  onClick={() => { setScelta(r.fattura_id); setForza(false); }}
                  className={`flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted/60 ${attiva ? "bg-primary/10 ring-1 ring-primary" : ""}`}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.numero_fattura || "—"} · {r.fornitore || "—"}</span>
                    <span className="block text-xs text-muted-foreground">{r.data_fattura ? formatDateShort(r.data_fattura) : "—"}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tabular-nums font-semibold">{formatCurrency(r.totale)}</span>
                    <span className="flex gap-1">
                      {r.stesso_fornitore && <Badge variant="secondary">{t("Stesso fornitore")}</Badge>}
                      {r.importo_coincide
                        ? <Badge variant="secondary" className="bg-emerald-100 text-emerald-900">{t("Importo uguale")}</Badge>
                        : <Badge variant="secondary" className="bg-amber-100 text-amber-900">{t("Differenza di {x}", { x: formatCurrency(r.differenza) })}</Badge>}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {f && (
            <div className="space-y-1.5 rounded-lg bg-muted/40 p-3 text-sm" aria-live="polite">
              <p>{t("Il pagamento già registrato resta com'è: nessun movimento si sposta.")}</p>
              <p>{t("L'uscita diventa il costo della fattura {n}: la spesa si conta una volta sola.", { n: f.numero_fattura ?? "—" })}</p>
              {f.costo_fattura_id && <p>{t("Il costo che la fattura aveva già ({x}) si annulla, non si cancella.", { x: formatCurrency(f.costo_fattura_importo ?? 0) })}</p>}
              {diversa && (
                <label className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-amber-900">
                  <input type="checkbox" className="mt-0.5" checked={forza} onChange={(e) => setForza(e.target.checked)} />
                  <span>{t("Gli importi sono diversi. È la stessa spesa: collega comunque")}</span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onChiudi}>{t("Annulla")}</Button>
          <Button disabled={!f || (diversa && !forza) || collega.isPending} onClick={() => collega.mutate()}>{t("Collega alla fattura")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
