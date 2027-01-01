import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { type BankMovement, bankRpc } from "@/lib/finance/bankWorkspace";
import { supabase } from "@/integrations/supabase/client";
import { casiEdili, suggerimentoSilvio } from "@/lib/finance/controlliTesoreria";
import type { CandidatoRipartizione as Doc } from "./RipartizioneMovimento";
import { RiferimentiVerificati } from "./RiferimentiVerificati";

const motivi: Record<string, string> = {
  oltre_movimento: "Quote superiori al movimento",
  quota_ripetuta: "Più quote sullo stesso documento",
  documento_annullato: "Documento annullato o stornato",
  oltre_fattura: "Pagamento oltre il totale",
  verifica_assente: "Controlla la prova storica",
  prima_nota: "Voce di prima nota mancante",
  scadenza: "Scadenza oltre il dovuto",
  chiuso_senza_quota: "Movimento chiuso senza quota",
  possibile_duplicato: "Possibile movimento duplicato",
  controparte: "Verifica intestatario e IBAN",
  commessa: "Quote di commessa oltre il totale del documento",
};
type Quadro = {
  analisi_in_corso?: boolean;
  totale: number;
  chiusi: number;
  aperti: number;
  controllati: number;
  ultimo: string | null;
  senza_prova: { numero: string; data: string }[];
  correzioni: number;
  verificati: number;
  segnali: { movimento: string; codice: string }[];
  memoria: { documento: string; riferimento: string; alias_nome: string | null; valido_dal: string }[];
};

export function QualitaBanca(
  { company, apri, write }: { company: string; apri: (id: string) => void; write: boolean },
) {
  const t = useT();
  const [mostra, setMostra] = useState(false);
  const [quadro, setQuadro] = useState<Quadro>();
  const [attesa, setAttesa] = useState(false);
  const [errore, setErrore] = useState("");
  async function carica(aggiorna: boolean) {
    setAttesa(true);
    setErrore("");
    try {
      setQuadro(await bankRpc<Quadro>("tes_quadro", { p_company: company, p_aggiorna: aggiorna }));
    } catch {
      setQuadro(undefined);
      setErrore(t("Controlli non disponibili. Verifica i permessi del titolare."));
    } finally {
      setAttesa(false);
    }
  }
  async function revoca(r: Quadro["memoria"][number]) {
    if (!window.confirm(t("Revocare questo riscontro per le prossime riconciliazioni?"))) return;
    setAttesa(true);
    try {
      await bankRpc("tes_registra_riscontro", {
        p_company: company,
        p_documento: r.documento,
        p_riferimento: r.riferimento,
        p_fonte: "Revoca manuale",
        p_dal: r.valido_dal,
        p_revoca: true,
      });
      await carica(false);
    } catch {
      toast.error(t("Revoca non riuscita"));
    } finally {
      setAttesa(false);
    }
  }
  return (
    <div className="text-sm">
      <Button
        size="sm"
        variant="outline"
        aria-expanded={mostra}
        onClick={() => {
          setMostra(!mostra);
          if (!mostra) void carica(false);
        }}
      >
        {t("Qualità e anomalie")}
      </Button>
      {mostra && (
        <div className="mt-2 max-h-56 space-y-3 overflow-auto rounded-lg border p-3 text-left">
          {attesa && <p role="status">{t("Controllo in corso…")}</p>}
          {errore && <p role="alert">{errore}</p>}
          {quadro && (
            <>
              {quadro.analisi_in_corso && (
                <p role="status" className="rounded border p-2">
                  {t("Un altro controllo è in corso. Le segnalazioni aggiornate saranno disponibili al termine.")}
                </p>
              )}
              <p>
                {quadro.ultimo
                  ? t("Ultima analisi") + " · " + new Date(quadro.ultimo).toLocaleString("it-IT")
                  : quadro.analisi_in_corso ? t("Prima analisi in corso.") : t("Nessuna analisi eseguita. Avvia i controlli per vedere le segnalazioni.")}
              </p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[[t("Contabilizzati"), quadro.totale], [t("Riconciliati"), quadro.chiusi], [
                  t("Aperti"),
                  quadro.aperti,
                ], [t("Da verificare"), quadro.controllati]].map(([k, v]) => (
                  <div key={k} className="rounded-md bg-muted p-2">
                    {k}
                    <strong className="block text-lg">{v}</strong>
                  </div>
                ))}
              </div>
              <p>
                {t(
                  "Le segnalazioni richiedono un controllo e non modificano i pagamenti. Sono mostrate le prime 100.",
                )}
              </p>
              {quadro.analisi_in_corso && (
                <Button size="sm" variant="outline" disabled={attesa} onClick={() => void carica(false)}>
                  {t("Rileggi ultimo risultato disponibile")}
                </Button>
              )}
              <Button size="sm" disabled={attesa} onClick={() => void carica(true)}>
                {t("Esegui controlli ora")}
              </Button>
              <p>
                {t("Movimenti con riscontro attivo")} {quadro.verificati} ·{" "}
                {t("Quote scollegate nello storico")} {quadro.correzioni}
              </p>
              {!!quadro.senza_prova.length && (
                <details>
                  <summary>{t("Fatture saldate senza incasso rintracciato (ultime 100)")}</summary>
                  <p>
                    {t("Controlla il gestionale di origine e la prima nota prima di registrare nuovi incassi.")}
                  </p>
                  {quadro.senza_prova.map((d, i) => <p key={i}>{d.numero} · {d.data}</p>)}
                </details>
              )}
              {quadro.segnali.map((s) => (
                <button
                  key={s.movimento + s.codice}
                  className="block text-left underline"
                  onClick={() => apri(s.movimento)}
                >
                  {t(motivi[s.codice] ?? s.codice)} · {s.movimento.slice(-8)}
                </button>
              ))}
              <details>
                <summary>{t("Riscontri attivi più recenti")}</summary>
                {quadro.memoria.map((r) => (
                  <div key={r.riferimento}>
                    {r.alias_nome} · {r.riferimento} · {r.valido_dal}
                    {write && (
                      <Button
                        variant="link"
                        disabled={attesa}
                        onClick={() => void revoca(r)}
                      >
                        {t("Revoca")}
                      </Button>
                    )}
                  </div>
                ))}
              </details>
              <details>
                <summary>{t("IBAN e paganti terzi")}</summary>
                <RiferimentiVerificati companyId={company} puoScrivere={write} />
              </details>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function GuidaEdile({ m, n }: { m: BankMovement; n: number }) {
  const t = useT();
  return (
    <div className="space-y-2 text-sm">
      {casiEdili(m).map((c) => (
        <p key={c.tipo} className="rounded-md border bg-muted/40 p-2">
          <strong>{t(c.tipo)}</strong> · {t(c.guida)}
        </p>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent("silvio:open-chat", { detail: { draft: suggerimentoSilvio(m, n) } }),
          )}
      >
        {t("Prepara una domanda per Silvio")}
      </Button>
    </div>
  );
}

export function MemoriaDocumento({ company, doc, m }: { company: string; doc: Doc; m: BankMovement }) {
  const [fonte, setFonte] = useState("");
  const [alias, setAlias] = useState("");
  const [attesa, setAttesa] = useState(false);
  const t = useT();
  const storico = useQuery({
    queryKey: ["tes_precedenti", company, m.id, doc.id, m.links.revision],
    enabled: false,
    retry: false,
    queryFn: () =>
      bankRpc<{ disponibile: boolean; attive: number; annullate: number }>("tes_precedenti", {
        p_company: company,
        p_tx: m.id,
        p_doc: doc.id,
      }),
  });
  if (!["invoice", "documento", "ricevuta"].includes(doc.tipo)) return null;
  async function salva() {
    setAttesa(true);
    try {
      await bankRpc("tes_registra_riscontro", {
        p_company: company,
        p_documento: doc.id,
        p_riferimento: m.reference,
        p_alias: alias.trim() || null,
        p_fonte: fonte.trim(),
        p_dal: m.booking_date,
      });
      toast.success(t("Riscontro registrato"));
      setFonte("");
      setAlias("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Riscontro non salvato"));
    } finally {
      setAttesa(false);
    }
  }
  return (
    <>
      <Button
        size="sm"
        type="button"
        variant="outline"
        disabled={storico.isFetching}
        onClick={() => void storico.refetch()}
      >
        {t("Consulta precedenti verificati")}
      </Button>
      {(storico.data || storico.isError) && (
        <p role="status">
          {storico.isError
            ? t("Storico non disponibile. Accesso riservato al titolare.")
            : storico.data?.disponibile
            ? t("Stessa identità e IBAN · conferme attive {a}, annullate {b}", {
              a: storico.data.attive,
              b: storico.data.annullate,
            })
            : storico.data
            ? t("Identità o IBAN non verificabili")
            : null}
        </p>
      )}
      {m.reference && m.booking_date && (
        <details className="text-xs">
          <summary>{t("Memorizza un riscontro verificato")}</summary>
          <p>
            {t(
              "Solo il titolare può attestare questo riferimento e l’eventuale alias. Verifica la validità alla data del movimento. Un pagante terzo va registrato separatamente.",
            )}
          </p>
          <p>{m.reference} · {m.booking_date}</p>
          <label>
            {t("Fonte della verifica")}
            <Input value={fonte} maxLength={200} onChange={(e) => setFonte(e.target.value)} />
          </label>
          <label>
            {t("Alias verificato facoltativo")}
            <Input value={alias} maxLength={120} onChange={(e) => setAlias(e.target.value)} />
          </label>
          <Button
            type="button"
            size="sm"
            disabled={attesa || fonte.trim().length < 8}
            onClick={() => void salva()}
          >
            {t("Attesta riferimento")}
          </Button>
        </details>
      )}
    </>
  );
}

const Pdf = lazy(() =>
  import("@/components/fatturazione/AnteprimaPdfDocumento").then((m) => ({ default: m.AnteprimaPdfDocumento }))
);
async function originale(company: string, doc: Doc) {
  if (doc.tipo === "ricevuta") {
    const { data, error } = await supabase.from("fatture_ricevute").select("xml_raw").eq("company_id", company)
      .eq("id", doc.id).single();
    if (error || !data?.xml_raw) throw new Error();
    return data.xml_raw;
  }
  const { data, error } = await supabase.from("invoices").select("invoice_number,issue_date").eq(
    "company_id",
    company,
  ).eq("id", doc.id).is("deleted_at", null).single();
  if (error || !data) throw new Error();
  const { originalePerZip } = await import("@/lib/fatturazione/scaricaXml");
  const file = await originalePerZip({
    id: doc.id,
    origine: "importata",
    numero: data.invoice_number,
    data_emissione: data.issue_date,
  }, company);
  if (!("xml" in file) || typeof file.xml !== "string") throw new Error();
  return file.xml;
}
export function AnteprimaBanca({ company, doc }: { company: string; doc: Doc }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const xml = useQuery({
    queryKey: ["tes-originale", company, doc.tipo, doc.id],
    queryFn: () => originale(company, doc),
    enabled: aperto && doc.tipo !== "documento",
    retry: false,
    gcTime: 0,
  });
  if (!["documento", "invoice", "ricevuta"].includes(doc.tipo)) return null;
  return (
    <details className="w-full min-w-0 text-xs" onToggle={(e) => setAperto(e.currentTarget.open)}>
      <summary>{doc.tipo === "documento" ? t("Anteprima PDF") : t("Apri XML originale")}</summary>
      {aperto && (doc.tipo === "documento"
        ? (
          <Suspense fallback={t("Caricamento…")}>
            <Pdf documentoId={doc.id} />
          </Suspense>
        )
        : xml.isError
        ? <p role="alert">{t("Originale non disponibile per questo documento.")}</p>
        : xml.isPending
        ? t("Caricamento…")
        : <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all">{xml.data}</pre>)}
    </details>
  );
}
