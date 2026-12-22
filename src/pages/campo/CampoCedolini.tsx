/**
 * Cedolini dell'operaio — visualizza le buste paga emesse.
 * Solo lettura — i cedolini vengono creati dall'ufficio.
 */
import { useQuery } from "@tanstack/react-query";
import { Receipt, Download, Loader2, FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { etichettaMensilita } from "@/lib/paghe/mensilita";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { apriDocumentoPaghe } from "@/lib/paghe/apriDocumentoPaghe";
import { useMieiDocumentiPaghe } from "@/hooks/useMyCedolini";
import { euroCampo, oreBrevi } from "@/lib/campo/numeriItaliani";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DocumentFileLink } from "@/components/shared/DocumentFileLink";

const MESI = [
  "Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
  "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre",
];

const STATO_BADGE: Record<string, { label: string; className: string }> = {
  bozza: { label: "Bozza", className: "bg-muted text-muted-foreground" },
  emesso: { label: "Emesso", className: "bg-blue-100 text-blue-700" },
  pagato: { label: "Pagato", className: "bg-green-100 text-green-700" },
};

export default function CampoCedolini() {
  const { user, profile } = useAuth();
  const t = useT();
  const companyId = profile?.company_id ?? null;

  // Cerca employee_id. Con l'azienda: chi lavora per due aziende ha due schede, e `maybeSingle` su due righe
  // dava errore — letto come «nessun cedolino».
  const { data: employeeId, isError: erroreScheda, refetch: rileggiScheda } = useQuery({
    queryKey: ["campo-emp-cedolini", user?.id, companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("employees")
        .select("id")
        .eq("user_id", user!.id)
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return data?.id ?? null;
    },
    enabled: !!user?.id && !!companyId,
  });

  // I miei cedolini
  const { data: cedolini = [], isLoading, isError: erroreCedolini, refetch: rileggiCedolini } = useQuery({
    queryKey: ["campo-miei-cedolini", employeeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hr_cedolini")
        .select("*")
        .eq("employee_id", employeeId!)
        // Le bozze sono lavorazioni interne dell'ufficio: mostrarle (e contarle
        // nei KPI) faceva vedere all'operaio importi non ancora validati.
        .neq("stato", "bozza")
        .order("anno", { ascending: false })
        .order("mese", { ascending: false })
        .limit(24);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!employeeId,
  });
  const { data: altriDocumenti = [] } = useMieiDocumentiPaghe();
  // Un errore di lettura NON è «nessun cedolino»: con la rete debole l'operaio leggeva che l'ufficio non ne aveva caricati.
  const nonRiesco = erroreScheda || erroreCedolini;

  // KPI
  const cedoliniPagati = cedolini.filter((c: any) => c.stato === "pagato");
  const ultimoCedolino = cedolini[0] as any;
  // Il netto è quello SCRITTO sul cedolino (colonna `netto`): il ricalcolo
  // lordo-contributi-irpef ignorava indennità e straordinari 25/50/100 e
  // mostrava all'operaio un importo diverso dalla busta paga reale.
  const nettoDi = (c: any) =>
    c.netto ?? Math.max(0, (c.lordo ?? 0) - (c.contributi_dipendente ?? 0) - (c.ritenute_irpef ?? 0));
  const totaleNetto = cedoliniPagati.reduce((sum: number, c: any) => sum + nettoDi(c), 0);

  return (
    <div className="space-y-4 md:space-y-6 max-w-3xl mx-auto">
      <div>
        <h1 className="text-lg md:text-xl font-semibold tracking-tight">{t("I miei cedolini")}</h1>
        <p className="text-xs md:text-sm text-muted-foreground mt-0.5">{t("Le tue buste paga")}</p>
      </div>

      {nonRiesco && (
        <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">{t("Non riesco a leggere i cedolini")}</p>
          <p className="mt-0.5">{t("Non vuol dire che non ce ne siano: riprova tra poco.")}</p>
          <button type="button" onClick={() => { void rileggiScheda(); void rileggiCedolini(); }}
            className="mt-3 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
            {t("Riprova")}
          </button>
        </div>
      )}

      {/* KPI */}
      {!nonRiesco && <div className="grid grid-cols-2 gap-2 md:gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">{t("Cedolini disponibili")}</p>
            <p className="text-2xl font-bold mt-1 text-foreground">{cedolini.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">{t("Ultimo cedolino")}</p>
            <p className="text-2xl font-bold mt-1 text-primary">
              {ultimoCedolino ? `${t(MESI[(ultimoCedolino.mese ?? 1) - 1] ?? "").slice(0, 3)} ${ultimoCedolino.anno}` : "—"}
            </p>
          </CardContent>
        </Card>
      </div>}

      {/* Lista cedolini */}
      {!nonRiesco && <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("Storico cedolini")}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : cedolini.length === 0 ? (
            <div className="text-center py-12">
              <Receipt className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
              <p className="text-muted-foreground text-sm">{t("Nessun cedolino disponibile")}</p>
              <p className="text-xs text-muted-foreground mt-1">{t("I cedolini verranno aggiunti dall'ufficio")}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {cedolini.map((c: any) => {
                const netto = nettoDi(c);
                const statoConf = STATO_BADGE[c.stato] || STATO_BADGE.bozza;
                const meseLabel = t(MESI[(c.mese ?? 1) - 1] ?? "");

                return (
                  <div
                    key={c.id}
                    className="flex items-center gap-3 p-4 bg-muted/50 border border-border rounded-xl"
                  >
                    <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-sm font-semibold text-foreground">
                          {meseLabel} {c.anno}{etichettaMensilita(c.mensilita) && ` · ${t(etichettaMensilita(c.mensilita)!)}`}
                        </span>
                        <Badge className={cn("text-[10px]", statoConf.className)}>
                          {t(statoConf.label)}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted-foreground">
                        {c.lordo != null && <span>{t("Lordo: {importo}", { importo: euroCampo(Number(c.lordo)) })}</span>}
                        {c.ore_lavorate != null && <span>{t("{ore} lavorate", { ore: oreBrevi(Number(c.ore_lavorate)) })}</span>}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold text-foreground">
                        {netto > 0 ? euroCampo(netto) : "—"}
                      </p>
                      <p className="text-[10px] text-muted-foreground">{t("Netto")}</p>
                    </div>
                    {c.documento_id ? (
                      // Il PDF vero del consulente: aprirlo vale come consegna.
                      <button
                        type="button"
                        aria-label={t("Apri la busta paga")}
                        onClick={() => apriDocumentoPaghe(c.documento_id).catch(() => toast.error(t("Non riesco ad aprire la busta paga. Riprova tra poco.")))}
                        className="w-11 h-11 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 hover:bg-primary/20 transition-colors"
                      >
                        <Download className="w-4 h-4 text-primary" />
                      </button>
                    ) : c.pdf_url && (
                      <DocumentFileLink
                        href={c.pdf_url}
                        aria-label={t("Apri la busta paga")}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-11 h-11 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 hover:bg-primary/20 transition-colors"
                      >
                        <Download className="w-4 h-4 text-primary" />
                      </DocumentFileLink>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>}

      {/* CU, foglio presenze e gli altri documenti del consulente intestati a me. */}
      {!nonRiesco && altriDocumenti.length > 0 && (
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
                className="flex w-full items-center gap-3 rounded-xl border p-3 text-left text-sm hover:bg-muted/50"
              >
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{d.titolo}</span>
                <Download className="h-4 w-4 shrink-0 text-primary" />
              </button>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
