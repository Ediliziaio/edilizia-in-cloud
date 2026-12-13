import { moduleSourceTag } from "@/lib/moduli/quoteBridge";
import { parseQuoteVersionSnapshot } from "@/lib/quotes/versionSnapshot";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency as eur } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { Sheet, SheetHeader, SheetTitle, SheetContent, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import type { UnifiedRow } from "./UnifiedPreventiviList";

function Pdf({ path }: { path: string }) {
  const [url, set] = useState<string>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let active = true,
      href = "";
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from("quote-pdfs").download(path);
        if (error || !data || (await data.slice(0, 5).text()) !== "%PDF-") throw Error();
        if (active) {
          href = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
          set(href);
        }
      } catch {
        if (active) fail(true);
      }
    })();
    return () => {
      active = false;
      if (href) URL.revokeObjectURL(href);
    };
  }, [path]);
  const t = useT();
  if (!url) return <p role="status">{failed ? t("PDF non disponibile") : t("Caricamento…")}</p>;
  return (
    <>
      <a href={url} target="_blank" rel="noopener noreferrer" className="underline">
        {t("Apri PDF")}
      </a>
      <iframe title={t("Anteprima PDF")} className="mt-2 h-[50vh] w-full rounded-lg border" src={url} />
    </>
  );
}
const moduli: Record<string, string> = {
  serramenti: "sr",
  ristrutturazione: "rst",
  bagni: "bagni",
  tetti: "tetti",
  climatizzazione: "clm",
  elettrico: "ele",
  termoidraulico: "idr",
  pavimenti: "pav",
  piscine: "pis",
  computo: "computo",
};
function Confronto({ company, id, total }: { company: string; id: string; total: number | null }) {
  const t = useT();
  const [open, show] = useState(false);
  const versions = useQuery({
    queryKey: ["hub-versioni", company, id],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("quote_versions")
        .select("id,version_num,snapshot,created_at")
        .eq("company_id", company)
        .eq("quote_id", id)
        .order("version_num", { ascending: false });
      if (error) throw error;
      return data.map((r) => ({
        id: r.id,
        n: r.version_num,
        date: r.created_at,
        total: parseQuoteVersionSnapshot(r.snapshot).quote.total,
      }));
    },
  });
  return (
    <div>
      <Button variant="outline" aria-expanded={open} onClick={() => show(!open)}>
        {t("Confronta versioni")}
      </Button>
      {open && (
        <div className="mt-2 space-y-2 rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">
            {t("Totale precedente")} → {t("Totale")}
          </p>
          {versions.isError
            ? t("Errore nel caricamento dei dati")
            : versions.isLoading
              ? t("Caricamento…")
              : !versions.data?.length
                ? "—"
                : versions.data.map((v) => (
                    <div
                      key={v.id}
                      className="flex flex-wrap justify-between gap-1 border-t pt-2 tabular-nums"
                    >
                      <span>
                        v{v.n} · {new Date(v.date).toLocaleDateString("it-IT")}
                      </span>
                      <b>
                        {v.total != null ? eur(v.total) : "—"} → {total != null ? eur(total) : "—"}
                      </b>
                      {total != null && v.total != null && <span>Δ {eur(total - v.total)}</span>}
                    </div>
                  ))}
        </div>
      )}
    </div>
  );
}
export function AnteprimaHub({
  r,
  company,
  chiudi,
  duplica,
  correlati,
}: {
  r: UnifiedRow;
  company: string;
  chiudi: () => void;
  duplica?: () => void;
  correlati?: () => void;
}) {
  const t = useT(),
    perm = usePermissions();
  const [pdf, mostra] = useState(false);
  const { data: q, isError } = useQuery({
    queryKey: ["hub-documento", company, r.tipo, r.id],
    enabled: !!company && !!(r.tipo === "classico" || moduli[r.tipo]),
    queryFn: async () => {
      const base = supabase
        .from("quotes")
        .select(
          "id,total,pdf_storage_path,internal_notes,sent_at,viewed_at,signed_at,revision_number,totale_costo_interno,margine_totale_percentuale",
        )
        .eq("company_id", company)
        .is("deleted_at", null);
      const { data, error } = await (
        r.tipo === "classico" ? base.eq("id", r.id) : base.eq("source", moduleSourceTag(moduli[r.tipo], r.id))
      ).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  return (
    <Sheet
      open
      onOpenChange={(v) => {
        if (!v) chiudi();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>
            {r.cliente} · {r.numero}
          </SheetTitle>
          <SheetDescription>{r.titolo || r.stato_raw}</SheetDescription>
        </SheetHeader>
        <div className="mt-5 space-y-4 break-words text-sm">
          <div className="rounded-xl border bg-muted/40 p-4">
            <p>{t("Totale")}</p>
            <b className="text-xl tabular-nums">{r.totale == null ? "—" : eur(r.totale)}</b>
            {r.scadenza && (
              <p>
                {t("Scadenza")} · {new Date(r.scadenza).toLocaleDateString("it-IT")}
              </p>
            )}
            {perm.canViewCosts && q?.totale_costo_interno != null && (
              <p>
                {t("Costo")} · {eur(q.totale_costo_interno)}
              </p>
            )}
            {perm.canViewMargins && q?.margine_totale_percentuale != null && (
              <p>
                {t("Margine")} ·{" "}
                {q.totale_costo_interno ? q.margine_totale_percentuale.toLocaleString("it-IT") + "%" : "—"}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link to={r.href}>{t("Apri")}</Link>
            </Button>
            {duplica && (
              <Button variant="outline" onClick={duplica}>
                {t("Duplica")}
              </Button>
            )}
            {correlati && (
              <Button variant="outline" onClick={correlati}>
                {t("Confronta")}
              </Button>
            )}
          </div>
          <p>{[r.referente, r.telefono, r.email, r.commerciale_nome].filter(Boolean).join(" · ")}</p>
          {isError && <p role="alert">{t("Errore nel caricamento dei dati")}</p>}
          {q?.pdf_storage_path && (
            <Button variant="outline" aria-expanded={pdf} onClick={() => mostra(!pdf)}>
              {t("Anteprima PDF")}
            </Button>
          )}
          {pdf && q?.pdf_storage_path && <Pdf key={q.pdf_storage_path} path={q.pdf_storage_path} />}
          {q && <Confronto company={company} id={q.id} total={q.total} />}
          {q && !q.pdf_storage_path && <p className="text-muted-foreground">{t("Nessun PDF salvato")}</p>}
          {q?.internal_notes && <p className="whitespace-pre-line">{q.internal_notes}</p>}
          {q?.revision_number != null && (
            <p>
              {t("Versione")} · {q.revision_number}
            </p>
          )}
          {[
            [t("Aggiornato"), r.data],
            [t("Inviato"), q?.sent_at],
            [t("Visualizzato"), q?.viewed_at],
            [t("Firmato"), q?.signed_at],
          ].map(([k, v]) =>
            v ? (
              <p key={k} className="flex justify-between border-t pt-2">
                {k}
                <span>{new Date(v).toLocaleString("it-IT")}</span>
              </p>
            ) : null,
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
