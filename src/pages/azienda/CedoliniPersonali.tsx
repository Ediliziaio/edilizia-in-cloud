/**
 * CedoliniPersonali — cedolini paga in sola lettura per dipendente ufficio
 * Legge dalla tabella cedolini via employee_id del profilo HR
 * Download PDF via edge function generate-cedolino-pdf
 */
import { useState } from "react";
import {
  Receipt, Download, Loader2, UserX, ChevronDown, ChevronUp, ShieldAlert,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useMyHrProfilo } from "@/hooks/useTimbratura";
import { useMieiDocumentiPaghe, useMyCedolini, type Cedolino } from "@/hooks/useMyCedolini";
import { apriDocumentoPaghe } from "@/lib/paghe/apriDocumentoPaghe";
import { useAuth } from "@/contexts/AuthContext";
import { apreDatiPersonali } from "@/lib/personale/ruoliPersonali";
import { etichettaMensilita } from "@/lib/paghe/mensilita";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// ── Mese in italiano ───────────────────────────────────────────────────────
const MESI = [
  "", "Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
  "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre",
];

// ── Configurazione badge stato ─────────────────────────────────────────────
const STATO_CONFIG: Record<string, { label: string; className: string }> = {
  bozza:  { label: "Bozza",  className: "bg-muted text-muted-foreground" },
  emesso: { label: "Emesso", className: "bg-blue-50 text-blue-700 border-blue-200" },
  pagato: { label: "Pagato", className: "bg-green-50 text-green-700 border-green-200" },
};

// ─────────────────────────────────────────────────────────────────────────────
export default function CedoliniPersonali() {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const { role } = useAuth();
  const { data: profilo, isLoading: loadingProfilo } = useMyHrProfilo();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // employee_id e cedolini: hook condiviso con il riepilogo di «Il mio stato»
  const { employeeId, cedolini, loadingEmployee, loadingCedolini } = useMyCedolini();
  const { data: altriDocumenti = [] } = useMieiDocumentiPaghe();

  // ── Download PDF cedolino ─────────────────────────────────────────────
  const handleDownload = async (cedolino: Cedolino) => {
    if (!companyId) return;
    setDownloadingId(cedolino.id);
    try {
      // Il PDF vero del consulente, se c'è: aprirlo vale come consegna della busta.
      if (cedolino.documento_id) {
        await apriDocumentoPaghe(cedolino.documento_id).catch(() => {
          toast.error(t("Non riesco ad aprire la busta paga. Riprova tra poco."));
        });
        return;
      }
      const { data, error } = await supabase.functions.invoke("generate-cedolino-pdf", {
        body: { cedolino_id: cedolino.id, company_id: companyId },
      });
      if (error) {
        let errBody: any = null;
        try { const ctx = (error as any).context; if (ctx instanceof Response) errBody = await ctx.json(); } catch { /* intentionally ignored */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? t("Errore PDF"));
      }
      if (!data?.html) throw new Error(t("Nessun contenuto PDF"));
      const blob = new Blob([data.html], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const w = window.open(url, "_blank");
      if (w) w.onload = () => w.print();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("Errore nel download"));
    } finally {
      setDownloadingId(null);
    }
  };

  // ── Guard ruolo: chi lavora in ufficio, venditori e call center ───────────────────
  if (role && !apreDatiPersonali(role)) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center px-4">
        <ShieldAlert className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-semibold">{t("Accesso non autorizzato")}</h3>
        <p className="text-muted-foreground mt-2">
          {t("Questa sezione non è disponibile per il tuo ruolo.")}
        </p>
      </div>
    );
  }

  // ── Loading ────────────────────────────────────────────────────────────
  if (loadingProfilo) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="space-y-2">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      </div>
    );
  }

  // ── Nessun profilo HR ──────────────────────────────────────────────────
  if (!profilo) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center px-4">
        <UserX className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-semibold">{t("Profilo HR non configurato")}</h3>
        <p className="text-muted-foreground mt-2 max-w-sm">
          {t("Il tuo profilo HR non è ancora stato configurato.")}{" "}
          {t("Contatta l'amministratore per completare la configurazione.")}
        </p>
      </div>
    );
  }

  const isLoading = loadingEmployee || loadingCedolini;

  return (
    <div className="space-y-4">
      {/* Header compatto */}
      <div className="flex items-center gap-2.5">
        <div className="h-9 w-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          <Receipt className="h-[18px] w-[18px] text-primary" />
        </div>
        <div className="min-w-0">
          <h1 className="text-base font-bold leading-tight">{t("I miei Cedolini")}</h1>
          <p className="text-xs text-muted-foreground">
            {t("Visualizza e scarica le tue buste paga")}
          </p>
        </div>
      </div>

      {/* Lista cedolini */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("Cedolini disponibili")}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map(i => <Skeleton key={i} className="h-16 w-full" />)}
            </div>
          ) : !employeeId ? (
            <div className="text-center py-8 text-muted-foreground">
              <Receipt className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm">{t("Il tuo profilo non è ancora collegato a un record dipendente.")}</p>
              <p className="text-xs mt-1">{t("Contatta l'amministratore.")}</p>
            </div>
          ) : cedolini.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Receipt className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-medium">{t("Nessun cedolino disponibile")}</p>
              <p className="text-xs mt-1">
                {t("I cedolini vengono caricati dall'amministratore.")}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {cedolini.map(c => {
                const cfg = STATO_CONFIG[c.stato] ?? STATO_CONFIG.bozza;
                const isExpanded = expandedId === c.id;
                const canDownload = c.stato === "emesso" || c.stato === "pagato";
                const isDownloading = downloadingId === c.id;

                return (
                  <div key={c.id} className="rounded-lg border overflow-hidden">
                    {/* Riga principale */}
                    <div className="flex items-center justify-between px-4 py-3 gap-3">
                      <button
                        className="flex items-center gap-3 flex-1 min-w-0 text-left"
                        onClick={() => setExpandedId(isExpanded ? null : c.id)}
                      >
                        <Receipt className="h-4 w-4 text-muted-foreground shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-sm">
                              {t(MESI[c.mese])} {c.anno}{etichettaMensilita(c.mensilita) && ` · ${t(etichettaMensilita(c.mensilita)!)}`}
                            </span>
                            <Badge variant="outline" className={cn("text-xs", cfg.className)}>
                              {t(cfg.label)}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {t("Netto:")} <span className="font-semibold text-foreground">
                              €{c.netto.toLocaleString(intlCampo(), { minimumFractionDigits: 2 })}
                            </span>
                          </p>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0 ml-auto" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0 ml-auto" />
                        )}
                      </button>

                      <Button
                        size="sm"
                        variant={canDownload ? "default" : "ghost"}
                        disabled={!canDownload || isDownloading}
                        onClick={() => canDownload && handleDownload(c)}
                        className="shrink-0"
                        title={canDownload ? t("Scarica cedolino") : t("Cedolino non ancora emesso")}
                      >
                        {isDownloading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                        <span className="hidden sm:inline ml-1.5">
                          {isDownloading ? "..." : t("Scarica")}
                        </span>
                      </Button>
                    </div>

                    {/* Dettaglio espanso */}
                    {isExpanded && (
                      <div className="border-t bg-muted/30 px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                        <div>
                          <p className="text-xs text-muted-foreground">{t("Lordo")}</p>
                          <p className="font-medium">
                            €{c.lordo.toLocaleString(intlCampo(), { minimumFractionDigits: 2 })}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">{t("Contributi dip.")}</p>
                          <p className="font-medium">
                            {c.contributi_dipendente != null
                              ? `${c.contributi_dipendente.toLocaleString(intlCampo(), { minimumFractionDigits: 2 })} €`
                              : "—"}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">IRPEF</p>
                          <p className="font-medium">
                            {c.ritenute_irpef != null
                              ? `${c.ritenute_irpef.toLocaleString(intlCampo(), { minimumFractionDigits: 2 })} €`
                              : "—"}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">{t("Netto")}</p>
                          <p className="font-semibold text-green-700">
                            €{c.netto.toLocaleString(intlCampo(), { minimumFractionDigits: 2 })}
                          </p>
                        </div>
                        {c.note && (
                          <div className="col-span-full">
                            <p className="text-xs text-muted-foreground">{t("Note")}</p>
                            <p className="text-sm italic">{c.note}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* CU, foglio presenze e gli altri documenti del consulente intestati a me. */}
      {altriDocumenti.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t("Altri documenti")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {altriDocumenti.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => apriDocumentoPaghe(d.id).catch(() => toast.error(t("Non riesco ad aprire il documento. Riprova tra poco.")))}
                className="flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm hover:bg-muted/50"
              >
                <Receipt className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate" dir="auto">{d.titolo}</span>
                <Download className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
