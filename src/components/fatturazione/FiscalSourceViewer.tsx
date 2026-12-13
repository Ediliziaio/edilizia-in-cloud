import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { FiscalQueryState } from "./FiscalQueryState";
import { Button } from "@/components/ui/button";
import { fiscalBucket, fiscalNumber } from "@/lib/fatturazione/fiscalWorkspace";
import { formatCurrency } from "@/lib/formatters";
import { Link } from "react-router-dom";
import { fiscalDate } from "@/lib/fatturazione/fiscalInsights";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiDocumentiIva } from "@/lib/fatturazione/leggiDocumentiIva";
export function FiscalSourceViewer({
  id,
  label,
  type,
  date,
  origin,
}: {
  id: string;
  label: string;
  type: "vendite" | "acquisti";
  date?: string;
  origin?: "nativa" | "importata" | null;
}) {
  const t = useT();
  const company = useEffectiveCompanyId(),
    [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["fiscal-original", company, type, origin, id, date],
    enabled: open && !!company,
    queryFn: async ({ signal }) => {
      if (type === "vendite") {
        if (!date || !origin) {
          const { data, error } = await supabase.rpc("fattura_fonte_vendita_protetta" as never, {
            p_company: company, p_id: id, p_origine: origin ?? null,
          } as never).abortSignal(signal);
          if (error) throw error;
          const fonte = data as Record<string, unknown> | null;
          if (fonte?.id !== id || (fonte.origine !== "nativa" && fonte.origine !== "importata") || (origin && fonte.origine !== origin)) {
            throw new Error("Documento sorgente da verificare");
          }
          return fonte;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Data del documento da verificare");
        const righe = await leggiDocumentiIva<Record<string, unknown>>(company!, date, date, signal);
        const corrispondenti = righe.filter(r => r.id === id && r.origine === origin);
        if (corrispondenti.length !== 1) throw new Error("Documento sorgente da verificare");
        return corrispondenti[0];
      }
      const { data, error } = await supabase
        .from("fatture_ricevute")
        .select(
          "id,numero_fattura,data_fattura,data_ricezione_sdi,cedente_ragione_sociale,imponibile_totale,iva_totale,totale_documento,riepilogo_iva,stato,xml_raw",
        )
        .eq("company_id", company!)
        .eq("id", id)
        .single();
      if (error) throw error;
      return data as unknown as Record<string, unknown>;
    },
  });
  const xml = q.data?.xml_raw;
  const source = q.data || {};
  const sourceMoney = (value: unknown) => {
    const n = fiscalNumber(value);
    return n === null ? t("Da verificare") : formatCurrency(n);
  };
  return (
    <>
      <button
        className="text-left font-medium text-blue-700 underline-offset-4 hover:underline"
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("Documento sorgente · {label}", { label })}</DialogTitle>
            <DialogDescription>
              {t("Dati letti dal gestionale per l’azienda corrente. Non sono una ricevuta fiscale o una verifica di conservazione.")}
            </DialogDescription>
          </DialogHeader>
          {q.isPending || q.isError ? (
            <FiscalQueryState
              loading={q.isPending}
              error={q.isError}
              onRetry={() => void q.refetch()}
            />
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[
                  [
                    t("Data documento"),
                    fiscalDate(source.data_fattura || source.data_emissione, t("Da verificare")),
                  ],
                  [t("Stato gestionale"), source.stato || t("Non disponibile")],
                  [t("Imponibile"), sourceMoney(source.imponibile_totale)],
                  [t("IVA"), sourceMoney(source.iva_totale)],
                  [t("Totale documento"), sourceMoney(source.totale_documento)],
                  [
                    t("Ricezione SDI"),
                    fiscalDate(source.data_ricezione_sdi, t("Non documentata")),
                  ],
                ].map(([label, value]) => (
                  <div className="rounded-lg border p-3" key={String(label)}>
                    <dt className="text-xs text-muted-foreground">
                      {String(label)}
                    </dt>
                    <dd className="mt-1 break-words font-medium">
                      {String(value)}
                    </dd>
                  </div>
                ))}
              </dl>
              {Array.isArray(source.riepilogo_iva) && (
                <div className="space-y-2">
                  {source.riepilogo_iva.map((raw, i) => {
                    const b = fiscalBucket(raw);
                    return (
                      <p key={i} className="rounded-lg bg-slate-50 p-3 text-sm">
                        {t("Aliquota {aliquota}", { aliquota: b.rate === null ? t("da verificare") : b.rate + "%" })} ·{" "}
                        {b.nature ||
                          t("operazione imponibile / natura non indicata")}{" "}
                        · {t("IVA")}{" "}
                        {b.tax === null
                          ? t("da verificare")
                          : formatCurrency(b.tax / 100)}
                      </p>
                    );
                  })}
                </div>
              )}
              <details>
                <summary className="cursor-pointer text-xs text-muted-foreground">
                  {t("Dati sorgente e identificatore documento")}
                </summary>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-4 text-xs">
                  {JSON.stringify(
                    Object.fromEntries(
                      Object.entries(q.data || {}).filter(
                        ([key]) => key !== "xml_raw",
                      ),
                    ),
                    null,
                    2,
                  )}
                </pre>
              </details>
              {type === "vendite" && (
                <Button asChild variant="outline">
                  <Link to={source.origine === "importata" ? `/azienda/documenti/importata/${id}` : `/azienda/documenti/${id}/dettaglio`}>
                    {t("Apri documento completo")}
                  </Link>
                </Button>
              )}
              {typeof xml === "string" && xml.trim() ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    const url = URL.createObjectURL(
                      new Blob([xml], { type: "application/xml" }),
                    );
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `originale-${id}.xml`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }}
                >
                  {t("Scarica XML presente nel gestionale")}
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t("XML non disponibile in questa scheda. I dati a video non lo sostituiscono.")}
                </p>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
