import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { confrontaRicevute } from "@/lib/contabilita/confrontaRicevute";
import { useState } from "react";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useFiscalPeriod } from "@/hooks/useFiscalPeriod";
import { useArchivioSostitutivo } from "@/hooks/useArchivioSostitutivo";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import {
  FiscalLegacyRedirect,
  FiscalStandaloneWorkspace,
} from "@/components/fatturazione/FiscalWorkspace";
import { FiscalSourceViewer } from "@/components/fatturazione/FiscalSourceViewer";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";
import {
  FiscalSectionHeader,
  FiscalMetric,
  FiscalSelectFilter,
} from "@/components/fatturazione/FiscalSectionLayout";
import { ArchivioUploader } from "@/components/archivio/ArchivioUploader";
import { ArchivioTable } from "@/components/archivio/ArchivioTable";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { fiscalDate, fiscalMatch } from "@/lib/fatturazione/fiscalInsights";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
interface Source {
  id: string;
  numero?: string;
  numero_fattura?: string;
  data_emissione?: string;
  data_fattura?: string;
  stato: string;
  cliente_snapshot?: { ragione_sociale?: string };
  cedente_ragione_sociale?: string;
  sdi_file_xml_url?: string | null;
  xml_url?: string | null;
  xml_sha256?: string | null;
  tipo?: string;
}
export default function ArchivioSostitutivo({
  embedded = false,
}: { embedded?: boolean } = {}) {
  return embedded ? (
    <ArchiveContent />
  ) : (
    <FiscalLegacyRedirect
      section="archivio"
      fallback={<FiscalStandaloneWorkspace section="archivio" />}
    />
  );
}
function ArchiveContent() {
  const t = useT();
  const company = useEffectiveCompanyId(),
    p = useFiscalPeriod(),
    manual = useArchivioSostitutivo(p.anno);
  const permissions = usePermissions();
  const documents = useFeatureAccess("documenti");
  const sourceGateLoading =
    permissions.isLoading ||
    (permissions.canViewBilling && documents.isLoading);
  const sourceGateError = permissions.canViewBilling && documents.isError;
  const canReadSources =
    permissions.canViewBilling &&
    !sourceGateLoading &&
    !sourceGateError &&
    (documents.isEnabled || documents.isPreview);
  const search = p.params.get("q_archivio") ?? "";
  const rawOrigin = p.params.get("origine_archivio") ?? "tutti";
  const origin = ["tutti", "vendite", "acquisti", "manuali"].includes(rawOrigin)
    ? rawOrigin
    : "tutti";
  const rawXml = p.params.get("xml_archivio") ?? "tutti";
  const xml = ["tutti", "presente", "mancante"].includes(rawXml)
    ? rawXml
    : "tutti";
  const [page, setPage] = useState(0),
    [showUpload, setShowUpload] = useState(false);
  const sources = useQuery({
    queryKey: ["fiscal-archive-sources", company, p.anno],
    enabled: !!company && canReadSources,
    queryFn: async ({ signal }) => {
      const [sales, purchases] = await Promise.all([
        readAllPages((from, to) =>
          supabase
            .from("documenti_fiscali")
            .select(
              "id,numero,data_emissione,stato,cliente_snapshot,sdi_file_xml_url,tipo",
            )
            .eq("company_id", company!)
            .is("deleted_at", null)
            .gte("data_emissione", `${p.anno}-01-01`)
            .lte("data_emissione", `${p.anno}-12-31`)
            .not("stato", "in", '("bozza","annullata")')
            .order("data_emissione", { ascending: false })
            .order("id")
            .range(from, to)
            .abortSignal(signal),
        ),
        readAllPages((from, to) =>
          supabase
            .from("fatture_ricevute" as never)
            .select(
              "id,numero_fattura,data_fattura,stato,cedente_ragione_sociale,xml_url,xml_sha256",
            )
            .eq("company_id", company!)
            .gte("data_fattura", `${p.anno}-01-01`)
            .lte("data_fattura", `${p.anno}-12-31`)
            .order("data_fattura", { ascending: false })
            .order("id")
            .range(from, to)
            .abortSignal(signal),
        ),
      ]);
      return [
        ...(sales as unknown as Source[]).map((r) => ({
          ...r,
          origin: "vendite" as const,
        })),
        ...(purchases as unknown as Source[]).map((r) => ({
          ...r,
          origin: "acquisti" as const,
        })),
      ].sort(
        (a, b) =>
          (b.data_emissione || b.data_fattura || "").localeCompare(
            a.data_emissione || a.data_fattura || "",
          ) || a.id.localeCompare(b.id),
      );
    },
  });
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  const colonneArchivio = useTabellaAScelta<Source & { origin: "vendite" | "acquisti" }>("archivio_fiscale", [
    { chiave: "documento", titolo: t("Documento"), prima: true, classe: "p-3 font-medium",
      valore: (r) => r.numero || r.numero_fattura || null },
    { chiave: "data", titolo: t("Data"), classe: "p-3 font-medium", valore: (r) => r.data_emissione || r.data_fattura || null },
    { chiave: "origine", titolo: t("Origine / stato"), classe: "p-3 font-medium", valore: (r) => r.origin },
    { chiave: "originale", titolo: t("Originale / conservazione"), classe: "p-3 font-medium",
      valore: (r) => (r.sdi_file_xml_url?.trim() || r.xml_url?.trim() ? 1 : 0) },
  ]);
  if (!company) return <p>{t("Seleziona un’azienda.")}</p>;
  if (
    sourceGateLoading ||
    sourceGateError ||
    (canReadSources && sources.isPending) ||
    (canReadSources && sources.isError) ||
    manual.isLoading ||
    manual.isError
  )
    return (
      <FiscalQueryState
        loading={
          sourceGateLoading ||
          (canReadSources && sources.isPending) ||
          manual.isLoading
        }
        error={
          sourceGateError ||
          (canReadSources && sources.isError) ||
          manual.isError
        }
        onRetry={() => {
          if (canReadSources) void sources.refetch();
          if (sourceGateError) void documents.refetch();
          void manual.refetch();
        }}
      />
    );
  const available = canReadSources ? sources.data || [] : [];
  const hasXml = (r: Source) =>
    !!(r.sdi_file_xml_url?.trim() || r.xml_url?.trim());
  const missingXml = available.filter((r) => !hasXml(r)).length;
  const filter = (changes: Record<string, string>) => {
    p.set(changes);
    setPage(0);
  };
  const rows = available.filter(
      (r) =>
        (origin === "tutti" || r.origin === origin) &&
        (xml === "tutti" || (xml === "presente" ? hasXml(r) : !hasXml(r))) &&
        fiscalMatch(
          search,
          r.numero,
          r.numero_fattura,
          r.cedente_ragione_sociale,
          r.cliente_snapshot?.ragione_sociale,
        ),
    ),
    pages = Math.max(1, Math.ceil(rows.length / 50)),
    current = Math.min(page, pages - 1);
  return (
    <div className="space-y-4">
      <FiscalSectionHeader
        title={t("Archivio fiscale · {anno}", { anno: String(p.anno ?? "") })}
        description={t("Documenti già presenti nel gestionale e allegati aggiuntivi, senza duplicare i file.")}
        actions={
          <Button
            disabled={!manual.canUpload}
            variant="outline"
            onClick={() => setShowUpload((v) => !v)}
          >
            {showUpload ? t("Chiudi caricamento") : t("Aggiungi allegato")}
          </Button>
        }
      />
      {!canReadSources && (
        <p className="rounded-xl border p-4 text-sm">
          {t("Per consultare anche gli originali delle fatture servono il modulo e il permesso Fatturazione. Qui rimangono disponibili solo gli allegati autorizzati.")}
        </p>
      )}
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
        <strong>{t("Conservazione a norma non verificata.")}</strong>
        <p className="mt-1">
          {t("La presenza di una fattura, un XML o un hash non prova l’avvenuta conservazione. Servono le ricevute del servizio effettivo; nessun documento viene marcato automaticamente «conservato».")}
        </p>
      </div>
      <FasciaNumeri>
        <FiscalMetric
          label={t("Documenti presenti")}
          value={canReadSources ? available.length : "Accesso non disponibile"}
          description={t("Documenti gestionali del {anno}, non prova di conservazione", { anno: String(p.anno ?? "") })}
          onClick={
            canReadSources
              ? () =>
                  filter({
                    origine_archivio: "tutti",
                    xml_archivio: "tutti",
                    q_archivio: "",
                  })
              : undefined
          }
          active={origin === "tutti" && xml === "tutti"}
        />
        <FiscalMetric
          label={t("Allegati manuali")}
          value={manual.documenti.length}
          description={t("File caricati nell’archivio separato")}
          onClick={() =>
            filter({
              origine_archivio: "manuali",
              xml_archivio: "tutti",
              q_archivio: "",
            })
          }
          active={origin === "manuali"}
        />
        <FiscalMetric
          label={t("Riferimento XML da verificare")}
          value={canReadSources ? missingXml : "Accesso non disponibile"}
          description={t("Riferimento non presente: non significa che l’originale non esista")}
          onClick={
            canReadSources
              ? () =>
                  filter({
                    origine_archivio: "tutti",
                    xml_archivio: "mancante",
                    q_archivio: "",
                  })
              : undefined
          }
          active={xml === "mancante"}
          warning={canReadSources && missingXml > 0}
        />
      </FasciaNumeri>
      {showUpload && manual.canUpload && (
        <ArchivioUploader
          key={p.anno}
          anno={p.anno}
          onUpload={manual.upload}
          isUploading={manual.isUploading}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t("Cerca nell’archivio fiscale")}
          placeholder={
            origin === "manuali"
              ? t("Cerca tipo, note o riferimento file…")
              : t("Cerca numero o controparte…")
          }
          className="min-w-48 flex-1"
          value={search}
          onChange={(e) => {
            p.set({ q_archivio: e.target.value }, true);
            setPage(0);
          }}
        />
        <FiscalSelectFilter
          label={t("Origine dei documenti")}
          value={origin}
          onChange={(value) =>
            filter({ origine_archivio: value, xml_archivio: "tutti" })
          }
          options={[
            { value: "tutti", label: t("Tutte le fatture") },
            { value: "vendite", label: t("Documenti attivi") },
            { value: "acquisti", label: t("Fatture ricevute") },
            { value: "manuali", label: t("Allegati manuali") },
          ]}
        />
        {origin !== "manuali" && (
          <FiscalSelectFilter
            label={t("Riferimento XML")}
            value={xml}
            onChange={(value) => filter({ xml_archivio: value })}
            options={[
              { value: "tutti", label: t("Tutti i riferimenti XML") },
              { value: "presente", label: t("Riferimento presente") },
              { value: "mancante", label: t("Riferimento da verificare") },
            ]}
          />
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("I KPI riguardano l’intero anno; i filtri si applicano all’elenco. Un riferimento XML non attesta accessibilità del file o conservazione.")}
      </p>
      {origin === "manuali" ? (
        <ArchivioTable
          documenti={manual.documenti.filter((d) =>
            fiscalMatch(search, d.tipo_documento, d.note, d.storage_path),
          )}
          isLoading={false}
          inScadenzaProssimi365gg={manual.inScadenzaProssimi365gg}
          getSignedUrl={manual.getSignedUrl}
        />
      ) : (
        <>
          <div className="flex justify-end">
            <SceltaColonne colonne={colonneArchivio.scelta} compatto />
          </div>
          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50">
                <tr>{colonneArchivio.teste("p-3 font-medium")}</tr>
              </thead>
              <tbody>
                {colonneArchivio.ordina(rows).slice(current * 50, (current + 1) * 50).map((r) => (
                  <tr key={`${r.origin}:${r.id}`} className="border-t">
                    {colonneArchivio.celle({
                      documento: (
                    <td className="p-3">
                      <FiscalSourceViewer
                        type={r.origin}
                        id={r.id}
                        date={r.data_emissione}
                        origin={r.origin === "vendite" ? "nativa" : null}
                        label={
                          r.numero ||
                          r.numero_fattura ||
                          t("Documento senza numero")
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        {r.cedente_ragione_sociale ||
                          r.cliente_snapshot?.ragione_sociale ||
                          t("Controparte da verificare")}
                      </p>
                    </td>
                      ),
                      data: (
                    <td className="p-3">
                      {fiscalDate(r.data_emissione || r.data_fattura)}
                    </td>
                      ),
                      origine: (
                    <td className="p-3">
                      {r.origin === "vendite"
                        ? t("Documenti attivi")
                        : t("Fatture ricevute")}
                      <p className="text-xs text-muted-foreground">{t("Stato gestionale: {stato}", { stato: String(r.stato ?? "") })}</p>
                    </td>
                      ),
                      originale: (
                    <td className="p-3 text-xs text-muted-foreground">
                      {r.sdi_file_xml_url || r.xml_url
                        ? t("Riferimento XML presente")
                        : t("File originale da verificare nella scheda")}
                      <p>{t("Conservazione non verificata")}</p>
                    </td>
                      ),
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="p-8 text-center text-sm text-muted-foreground">
                {t("Nessun documento corrisponde all’anno e alla ricerca. Non significa che non esistano documenti di altri periodi.")}
              </p>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span>{t("{n} documenti · pagina {current} / {pages}", { n: rows.length, current: current + 1, pages: String(pages ?? "") })}</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={current === 0}
                onClick={() => setPage(current - 1)}
              >
                {t("Precedenti")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={current >= pages - 1}
                onClick={() => setPage(current + 1)}
              >
                {t("Successivi")}
              </Button>
            </div>
          </div>
        </>
      )}
      {origin !== "manuali" && (
        <details className="rounded-xl border bg-white p-4">
          <summary className="cursor-pointer text-sm font-medium">{t("Allegati caricati manualmente ({n})", { n: manual.documenti.length })}</summary>
          <p className="my-3 text-xs text-muted-foreground">
            {t("Archivio separato dai documenti già presenti. Un hash non è una prova di conservazione.")}
          </p>
          <ArchivioTable
            documenti={manual.documenti}
            isLoading={false}
            inScadenzaProssimi365gg={manual.inScadenzaProssimi365gg}
            getSignedUrl={manual.getSignedUrl}
          />
        </details>
      )}
      <details className="rounded-xl border bg-white p-4 text-sm">
        <summary className="cursor-pointer font-medium">
          {t("Verifica delle prove di conservazione")}
        </summary>
        <p className="mt-3 text-muted-foreground">
          {t("Questa vista non riceve ancora gli esiti del conservatore. Per attestare una conservazione servono ricevuta del servizio, identificativo del pacchetto, data/esito e corrispondenza con i documenti originali. Gli allegati manuali non vengono promossi automaticamente a prove verificate.")}
        </p>
        {canReadSources && sources.data && <ConfrontoLocale key={company + "-" + p.anno} documenti={sources.data} />}
      </details>
    </div>
  );
}

function ConfrontoLocale({documenti}:{documenti:(Source & {origin:string})[]}) {
  const [righe,setRighe]=useState<ReturnType<typeof confrontaRicevute>>([]);
  const [errore,setErrore]=useState("");
  const [lettura,setLettura]=useState(false);
  return <section className="mt-4 space-y-2">
    <label className="block font-medium">Confronta elenco ricevute JSON sul dispositivo
      <input className="block mt-2" type="file" accept=".json" disabled={lettura} onChange={async e=>{
        const file=e.currentTarget.files?.[0];
        e.currentTarget.value="";
        setRighe([]); setErrore("");
        if(!file) return;
        if(file.size>5*1024*1024){setErrore("Dimensione massima 5 MB.");return;}
        setLettura(true);
        try {setRighe(confrontaRicevute(JSON.parse(await file.text()),documenti));}
        catch(err){setErrore(err instanceof Error && !(err instanceof SyntaxError) ? err.message : "JSON non valido.");}
        finally{setLettura(false);}
      }}/>
    </label>
    <p>Il confronto usa gli ID dell’anno selezionato. Nessun caricamento o cambio di stato. Per le vendite senza impronta serve la verifica manuale.</p>
    <p>Usa un elenco di oggetti con documento (ID), origine (acquisti o vendite), pacchetto, ricevuta, data (AAAA-MM-GG), esito (accettato o rifiutato) e sha256.</p>
    {errore && <p role="alert">{errore}</p>}
    {!!righe.length && <><p role="status">{righe.length} ricevute lette</p>
      <ul className="max-h-72 overflow-auto divide-y">{righe.map(r=><li className="py-2 break-all" key={r.chiave}>{r.numero} · {r.data} · {r.pacchetto} · {r.ricevuta} · <strong>{r.stato}</strong></li>)}</ul></>}
  </section>;
}
