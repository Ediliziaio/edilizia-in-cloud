/** Le versioni di un preventivo nel popup e il «Modifica» di uno già vinto, che ne crea una nuova (28/12/2026). */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { leggiSerieInCommessa, type VersionePreventivo } from "@/lib/preventivi/versioniPreventivo";
import type { PreventivoTipo, UnifiedRow } from "./UnifiedPreventiviList";

export const useSeriePreventivo = (company: string, tipo: PreventivoTipo, id: string) => useQuery({
  queryKey: ["hub-versioni-serie", company, tipo, id],
  enabled: !!company,
  staleTime: 0,
  queryFn: () => leggiSerieInCommessa(company, tipo, id),
});

export function NuovaVersioneDialog({ company, tipo, id, numero, conCommessa, chiudi }: {
  company: string; tipo: PreventivoTipo; id: string; numero: string; conCommessa: boolean; chiudi: () => void;
}) {
  const t = useT();
  const vai = useNavigate();
  const client = useQueryClient();
  const { user } = useAuth();
  const perm = usePermissions();
  const analisi = useFeatureAccess("preventivi_analisi_costi");
  const [creo, setCreo] = useState(false);
  const crea = async () => {
    if (creo || !user) return;
    setCreo(true);
    try {
      const { nuovaVersionePreventivo } = await import("@/lib/quotes/nuovaVersionePreventivo");
      const nuova = await nuovaVersionePreventivo({
        tipo, id, companyId: company, userId: user.id,
        analisiCosti: analisi.accessLevel === "enabled" && !!perm.canViewCosts && !!perm.canViewMargins,
        modificaFv: !!perm.canEditMarketingOpportunities,
      });
      void client.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("unified-prev") || q.queryKey[0] === "hub-versioni-serie" });
      if (nuova.avviso) toast.warning(t("Nuova versione creata"), { description: t(nuova.avviso), duration: 10000 });
      else toast.success(t("Nuova versione creata"), { description: t("È in bozza: cambia quello che serve e mandala al cliente.") });
      vai(nuova.href);
    } catch (e) {
      toast.error(t("Nuova versione non creata"), { description: messaggioErrore(e) });
      setCreo(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !creo && chiudi()}>
      <DialogContent ampiezza="conferma">
        <DialogHeader>
          <DialogTitle>{t("Modificare il preventivo {numero}?", { numero })}</DialogTitle>
          <DialogDescription>{t("Questo preventivo è già chiuso: resta com'è, con la sua firma e il suo importo.")}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>{t("Si apre una nuova versione in bozza, già compilata: le modifiche si fanno lì.")}</li>
          <li>{t("Le due versioni restano collegate, con chi l'ha creata e com'è cambiato il totale.")}</li>
          {conCommessa && <li>{t("La commessa non cambia da sola: quando la nuova versione è accettata, ci porti la differenza con un clic.")}</li>}
        </ul>
        <DialogFooter>
          <Button variant="outline" disabled={creo} onClick={chiudi}>{t("Annulla")}</Button>
          <Button variant="brand" disabled={creo} onClick={() => void crea()}>
            {creo ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Pencil className="mr-1.5 size-4" />}{creo ? t("Creazione…") : t("Crea la nuova versione")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Le versioni, dalla più recente: chi l'ha fatta, quando, e il totale rispetto a quella prima. */
export function VersioniSerie({ versioni, corrente, trova, apri }: {
  versioni: VersionePreventivo[]; corrente: string;
  /** La riga dell'elenco di quel preventivo: null se è nel cestino o chi guarda non lo vede. */
  trova: (id: string) => UnifiedRow | null;
  apri: (r: UnifiedRow) => void;
}) {
  const t = useT();
  const autori = [...new Set(versioni.map((v) => v.creataDa).filter((x): x is string => !!x))].sort();
  const { data: nomi } = useQuery({
    queryKey: ["hub-versioni-autori", autori],
    enabled: autori.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("id,first_name,last_name").in("id", autori);
      if (error) throw error;
      return new Map(data.map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ")]));
    },
  });
  return (
    <section aria-label={t("Versioni")} className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Versioni")} ({versioni.length})</h3>
      <ol className="divide-y rounded-lg border">
        {[...versioni].reverse().map((v) => {
          const riga = trova(v.id);
          const prima = trova(versioni.find((x) => x.numero === v.numero - 1)?.id ?? "");
          const qui = v.id === corrente;
          return (
            <li key={v.id} className={qui ? "bg-muted/50 px-3 py-2" : "px-3 py-2"} aria-current={qui || undefined}>
              <div className="flex items-baseline justify-between gap-2">
                {riga && !qui ? (
                  <button type="button" className="min-h-6 truncate text-left font-medium text-primary hover:underline" onClick={() => apri(riga)}>{t("Versione {n}", { n: v.numero })} · {riga.numero}</button>
                ) : (
                  <span className="truncate font-medium">{t("Versione {n}", { n: v.numero })}{riga ? ` · ${riga.numero}` : ""}</span>
                )}
                <span className="shrink-0 tabular-nums">{riga?.totale != null ? formatCurrency(riga.totale) : "—"}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {[
                  qui ? t("Questa") : !riga ? t("Non più in elenco") : null,
                  v.numero === 1 ? t("Originale") : v.creataIl ? formatDateShort(v.creataIl) : null,
                  v.creataDa ? nomi?.get(v.creataDa) : null,
                  prima?.totale != null && riga?.totale != null ? t("prima {importo}", { importo: formatCurrency(prima.totale) }) : null,
                ].filter(Boolean).join(" · ")}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
