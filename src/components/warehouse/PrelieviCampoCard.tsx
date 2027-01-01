/**
 * Prelievi da cantiere in attesa di conferma (ufficio).
 * Quando l'azienda è in modalità "a conferma", i prelievi degli operai arrivano
 * qui: l'ufficio li approva (scarica la giacenza) o li rifiuta. In modalità
 * "libero" questa lista resta vuota perché lo scarico è già avvenuto.
 */
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Loader2, PackageCheck, Check, X, User, Calendar, Building2, FileText, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formattaQuantitaMovimento } from "@/lib/magazzino/quantitaMovimento";
import { queryKeys } from "@/lib/queryKeys";
import { ResoDaSistemare } from "@/components/warehouse/ResoDaSistemare";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Senza `stock_item_id`: un avanzo che in magazzino non era mai passato. */
interface Riga { stock_item_id: string | null; name: string; quantita: number; unita?: string | null }
interface PrelievoRow {
  id: string; tipo: "prelievo" | "reso"; data: string; righe: Riga[]; note: string | null;
  order_id: string | null; operaio_id: string | null;
  stato: string; ddt_richiesto: boolean; documento_id: string | null; documento_numero: string | null;
}

export function PrelieviCampoCard() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const qc = useQueryClient();
  const companyId = effectiveCompany?.id ?? null;
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data: prelievi = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["prelievi-campo-attesa", companyId],
    enabled: !!companyId,
    staleTime: 15_000,
    queryFn: async (): Promise<PrelievoRow[]> => {
      // Da confermare (richiesto) + DDT da generare (consegnato, richiesto, non ancora fatto).
      const { data, error } = await supabase
        // Tabella nuova, non ancora nei tipi generati.
        .from("prelievi_campo" as never)
        .select("id, tipo, data, righe, note, order_id, operaio_id, stato, ddt_richiesto, documento_id, documento_numero")
        .eq("company_id" as never, companyId as never)
        .or("stato.eq.richiesto,and(stato.eq.consegnato,ddt_richiesto.eq.true,documento_id.is.null)")
        .order("data" as never, { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as PrelievoRow[];
    },
  });
  const daConfermare = prelievi.filter((p) => p.stato === "richiesto");
  const ddtDaGenerare = prelievi.filter((p) => p.stato === "consegnato" && p.ddt_richiesto && !p.documento_id);

  // Risolvi nomi operai e commesse (la tabella non ha FK per l'embed).
  const operaioIds = useMemo(() => [...new Set(prelievi.map((p) => p.operaio_id).filter(Boolean))] as string[], [prelievi]);
  const orderIds = useMemo(() => [...new Set(prelievi.map((p) => p.order_id).filter(Boolean))] as string[], [prelievi]);

  const { data: operai = {} } = useQuery({
    queryKey: ["prelievi-operai", operaioIds],
    enabled: operaioIds.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id, first_name, last_name").in("id", operaioIds);
      const m: Record<string, string> = {};
      (data ?? []).forEach((p) => { m[p.id] = [p.first_name, p.last_name].filter(Boolean).join(" ") || "Operaio"; });
      return m;
    },
  });
  const { data: commesse = {} } = useQuery({
    queryKey: ["prelievi-commesse", orderIds],
    enabled: orderIds.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("orders").select("id, order_code, description").in("id", orderIds);
      const m: Record<string, string> = {};
      (data ?? []).forEach((o) => { m[o.id] = o.order_code || (o.description ?? "").slice(0, 30) || "Commessa"; });
      return m;
    },
  });

  const azione = useMutation({
    mutationFn: async ({ id, tipo, motivo, destinazioni }: { id: string; tipo: "approva" | "rifiuta" | "genera_ddt"; motivo?: string; destinazioni?: Record<string, unknown> }) => {
      const fn = destinazioni ? "reso_campo_conferma" : tipo === "approva" ? "prelievo_campo_approva" : tipo === "rifiuta" ? "prelievo_campo_rifiuta" : "prelievo_campo_genera_ddt";
      const args = destinazioni ? { p_prelievo_id: id, p_destinazioni: destinazioni } : tipo === "rifiuta" ? { p_prelievo_id: id, p_motivo: motivo ?? null } : { p_prelievo_id: id };
      const { data, error } = await supabase.rpc(fn as never, args as never);
      if (error) throw error;
      return (data as { costo?: string } | null)?.costo;
    },
    onSuccess: (costo, v) => {
      qc.invalidateQueries({ queryKey: ["prelievi-campo-attesa"] });
      qc.invalidateQueries({ queryKey: ["warehouse-stock"] });
      qc.invalidateQueries({ queryKey: ["reso-articoli"] });
      if (v.tipo === "approva" && companyId) {
        const orderId = prelievi.find(p => p.id === v.id)?.order_id;
        void qc.invalidateQueries({ queryKey: queryKeys.warehouse.movementsRegistry(companyId) });
        if (orderId) void qc.invalidateQueries({ queryKey: ["order-material-usage", orderId, companyId] });
      }
      if (costo === "spostato") void qc.invalidateQueries({ queryKey: queryKeys.companyCosts.all });
      const reso = prelievi.find(p => p.id === v.id)?.tipo === "reso";
      toast.success(v.tipo === "genera_ddt" ? t("Bolla generata (bozza)")
        : v.tipo === "approva" ? reso ? t("Reso confermato: materiale di nuovo in giacenza") : t("Prelievo approvato: giacenza scaricata")
        : reso ? t("Reso rifiutato") : t("Prelievo rifiutato"),
        // La merce arrivata dal fornitore in cantiere pesa sulla commessa con la fattura: si dice che fine fa il costo.
        { description: costo === "spostato" ? t("Il costo è passato dalla commessa al magazzino.")
          : costo === "in_attesa" ? t("Il costo passerà dalla commessa al magazzino quando arrivano la fattura e il prezzo.")
          : costo === "da_controllare" ? t("Il costo non si è spostato da solo: controlla la fattura del fornitore.") : undefined });
    },
    onError: (e: unknown) => toast.error(t("Operazione non riuscita"), { description: e instanceof Error ? e.message : t("Riprova.") }),
    onSettled: () => setBusyId(null),
  });

  // Un elenco non letto non è un elenco vuoto.
  if (isError && prelievi.length === 0) return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      {t("Impossibile caricare i prelievi.")}
      <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
    </p>
  );
  // Nessun prelievo in attesa, o elenco ancora in arrivo: il riquadro non compare. Aprirsi vuoto e poi sparire
  // faceva saltare la pagina a ogni ingresso.
  if (isLoading || prelievi.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <PackageCheck className="h-5 w-5 text-orange-600" />
          {t(prelievi.some(p => p.tipo === "reso") ? "Prelievi e resi da cantiere" : "Prelievi da cantiere")}
          <Badge className="bg-orange-50 text-orange-800">{prelievi.length}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {daConfermare.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Da confermare")}</p>
            {daConfermare.map((p) => {
              const busy = busyId === p.id && azione.isPending;
              const daSistemare = p.tipo === "reso" && (p.righe ?? []).some(r => !r.stock_item_id);
              if (daSistemare) return (
                <div key={p.id} className="rounded-xl border p-3">
                  <RigaTesta p={{ ...p, righe: p.righe.filter(r => r.stock_item_id) }} operai={operai} commesse={commesse} />
                  <ResoDaSistemare companyId={companyId!} righe={p.righe} busy={busy}
                    onRifiuta={() => { setBusyId(p.id); azione.mutate({ id: p.id, tipo: "rifiuta" }); }}
                    onConferma={destinazioni => { setBusyId(p.id); azione.mutate({ id: p.id, tipo: "approva", destinazioni }); }} />
                </div>
              );
              return (
                <div key={p.id} className="rounded-xl border p-3">
                  <RigaTesta p={p} operai={operai} commesse={commesse} />
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="outline" className="flex-1 gap-1.5 text-destructive" disabled={busy}
                            onClick={() => { setBusyId(p.id); azione.mutate({ id: p.id, tipo: "rifiuta" }); }}>
                      <X className="h-4 w-4" /> {t("Rifiuta")}
                    </Button>
                    <Button size="sm" className="flex-1 gap-1.5" disabled={busy}
                            onClick={() => { setBusyId(p.id); azione.mutate({ id: p.id, tipo: "approva" }); }}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {t(p.tipo === "reso" ? "Conferma il rientro" : "Approva")}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {ddtDaGenerare.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Bolle richieste dal cantiere")}</p>
            {ddtDaGenerare.map((p) => {
              const busy = busyId === p.id && azione.isPending;
              return (
                <div key={p.id} className="rounded-xl border p-3">
                  <RigaTesta p={p} operai={operai} commesse={commesse} />
                  <div className="mt-3">
                    <Button size="sm" className="w-full gap-1.5" disabled={busy}
                            onClick={() => { setBusyId(p.id); azione.mutate({ id: p.id, tipo: "genera_ddt" }); }}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} {t("Genera bolla")}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function RigaTesta({ p, operai, commesse }: {
  p: PrelievoRow; operai: Record<string, string>; commesse: Record<string, string>;
}) {
  const t = useT();
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {p.tipo === "reso" && <span className="inline-flex items-center gap-1 font-semibold text-primary"><Undo2 className="h-3 w-3" />{t("Torna in magazzino")}</span>}
        <span className="inline-flex items-center gap-1"><User className="h-3 w-3" />{p.operaio_id ? (operai[p.operaio_id] ?? t("Operaio")) : "—"}</span>
        <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />{format(new Date(p.data), "d MMM HH:mm", { locale: dateFnsCampo() })}</span>
        {p.order_id && <span className="inline-flex items-center gap-1"><Building2 className="h-3 w-3" />{commesse[p.order_id] ?? t("Commessa")}</span>}
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {(p.righe ?? []).map((r, i) => (
          <li key={i} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">{r.name}</span>
            <span className="shrink-0 font-semibold tabular-nums">× {formattaQuantitaMovimento(Number(r.quantita))}{r.unita ? ` ${r.unita}` : ""}</span>
          </li>
        ))}
      </ul>
      {p.note && <p className="mt-1 text-xs text-muted-foreground">{p.note}</p>}
    </>
  );
}
