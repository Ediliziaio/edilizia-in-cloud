import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { invalidaStatisticheFatturazione } from "@/lib/fatturazione/invalidaStatistiche";

type Candidato = { numero: string; numero_a?: string; numero_b?: string; archivio_a: string; id_a: string; anno_a: number | null; tipo_a: string | null; serie_a: string | null; versione_a: number; archivio_b: string; id_b: string; anno_b: number | null; tipo_b: string | null; serie_b: string | null; versione_b: number };
const urlDocumento = (archivio: string, id: string) => archivio === "documenti_fiscali" ? `/azienda/documenti/${encodeURIComponent(id)}/dettaglio` : archivio === "invoices" ? `/azienda/documenti/importata/${encodeURIComponent(id)}` : null;

function Coppia({ item, companyId }: { item: Candidato; companyId: string }) {
  const t = useT();
  const qc = useQueryClient();
  const [visti, setVisti] = useState<string[]>([]);
  const [confermato, setConfermato] = useState(false);
  const [principale, setPrincipale] = useState<"a" | "b" | "">("");
  const [motivazione, setMotivazione] = useState("");
  const urlA = urlDocumento(item.archivio_a, item.id_a), urlB = urlDocumento(item.archivio_b, item.id_b);
  const numeroA = item.numero_a ?? item.numero, numeroB = item.numero_b ?? item.numero;
  const conferma = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("fattura_collisioni_conferma_distinti" as never, { p_company: companyId, p_archivio_a: item.archivio_a, p_id_a: item.id_a, p_archivio_b: item.archivio_b, p_id_b: item.id_b, p_versione_a: item.versione_a, p_versione_b: item.versione_b } as never);
      if (error) throw error;
    },
    onSettled: async () => {
      invalidaStatisticheFatturazione(qc, companyId);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["fattura-collisioni", companyId] }),
        qc.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === "ordine-fatture" && queryKey[2] === companyId }),
        qc.invalidateQueries({ queryKey: ["fiscal-sales", companyId] }),
        qc.invalidateQueries({ queryKey: ["fiscal-original", companyId, "vendite"] }),
        qc.invalidateQueries({ queryKey: ["contabilita-generale", companyId] }),
      ]);
    },
  });
  const proposta = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("fattura_collisioni_proponi_stesso" as never, {
        p_company: companyId, p_archivio_a: item.archivio_a, p_id_a: item.id_a, p_archivio_b: item.archivio_b, p_id_b: item.id_b,
        p_versione_a: item.versione_a, p_versione_b: item.versione_b,
        p_archivio_canonico: principale === "a" ? item.archivio_a : item.archivio_b,
        p_id_canonico: principale === "a" ? item.id_a : item.id_b, p_motivazione: motivazione.trim(),
      } as never);
      if (error) throw error;
    },
    onError: () => { void qc.invalidateQueries({ queryKey: ["fattura-collisioni", companyId] }); },
  });
  return <section className="space-y-3 rounded border p-4">
    <h3 className="font-medium">{numeroA && numeroA === numeroB ? t("Documenti con numero {numero}", { numero: numeroA }) : t("Documenti da verificare")}</h3>
    <div className="flex flex-wrap gap-4">{([["a", urlA, numeroA, item.anno_a, item.tipo_a, item.serie_a], ["b", urlB, numeroB, item.anno_b, item.tipo_b, item.serie_b]] as const).map(([lato, url, numero, anno, tipo, serie]) => <div key={lato}>
      <p>{t("Documento {lato}", { lato: lato.toUpperCase() })} · {numero || t("numero non disponibile")} · {anno ?? t("anno non disponibile")} · {tipo ?? t("tipo non disponibile")}{serie ? ` · ${t("serie {serie}", { serie })}` : ""}</p>
      {url ? <Link className="text-primary underline" to={url} target="_blank" rel="noopener noreferrer" onClick={() => setVisti((v) => v.includes(lato) ? v : [...v, lato])}>{t("Apri documento {lato}", { lato: lato.toUpperCase() })}</Link> : <span>{t("Documento non consultabile")}</span>}
    </div>)}</div>
    <p className="text-sm text-muted-foreground">{t("Confronta cliente, data, importi e originali. Se è lo stesso documento, serve una verifica: non confermare come distinti.")}</p>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confermato} onChange={(e) => setConfermato(e.target.checked)} disabled={!urlA || !urlB || visti.length !== 2} /> {t("Ho verificato entrambi i documenti: sono fatture distinte.")}</label>
    <Button disabled={!confermato || conferma.isPending || !urlA || !urlB || visti.length !== 2} onClick={() => conferma.mutate()}>{t("Conferma documenti distinti")}</Button>
    {conferma.isError && <p role="alert">{t("Conferma non riuscita: controlla i permessi e ricarica i documenti. Se sono cambiati, confrontali di nuovo.")}</p>}
    <details className="space-y-3 rounded border p-3">
      <summary className="cursor-pointer font-medium">{t("Pensi che siano lo stesso documento?")}</summary>
      <p className="mt-2 text-sm text-muted-foreground">{t("Puoi proporre quale documento mantenere e descrivere cosa hai confrontato. La proposta non trasferisce dati: incassi, rate e collegamenti richiedono ancora verifica e i totali restano sospesi.")}</p>
      <fieldset className="mt-3 space-y-1" disabled={!urlA || !urlB || visti.length !== 2 || proposta.isPending}>
        <legend className="text-sm font-medium">{t("Documento principale proposto")}</legend>
        <label className="mr-4"><input type="radio" name={`principale-${item.id_a}-${item.id_b}`} value="a" checked={principale === "a"} onChange={() => setPrincipale("a")} /> {t("Documento A")}</label>
        <label><input type="radio" name={`principale-${item.id_a}-${item.id_b}`} value="b" checked={principale === "b"} onChange={() => setPrincipale("b")} /> {t("Documento B")}</label>
      </fieldset>
      <label className="mt-3 block text-sm">{t("Cosa hai verificato?")} <textarea className="mt-1 block w-full rounded border p-2" value={motivazione} maxLength={1000} onChange={(e) => setMotivazione(e.target.value)} placeholder={t("Confronta originali, importi, commesse, incassi e rate")} /></label>
      <Button className="mt-2" variant="outline" disabled={!urlA || !urlB || visti.length !== 2 || !principale || motivazione.trim().length < 10 || proposta.isPending} onClick={() => proposta.mutate()}>{t("Proponi riconciliazione")}</Button>
      {proposta.isSuccess && <p role="status">{t("Proposta registrata. I totali restano sospesi fino alla riconciliazione.")}</p>}
      {proposta.isError && <p role="alert">{t("Proposta non registrata: controlla i permessi e ricarica i documenti.")}</p>}
    </details>
  </section>;
}

export function VerificaCollisioniFatture() {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const lista = useQuery({ queryKey: ["fattura-collisioni", companyId], enabled: !!companyId, refetchOnWindowFocus: true, queryFn: async () => {
    const { data, error } = await supabase.rpc("fattura_collisioni_da_verificare" as never, { p_company: companyId } as never);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Lista non disponibile");
    return data as Candidato[];
  } });
  if (!companyId || lista.isPending) return <p>{t("Caricamento verifiche…")}</p>;
  if (lista.isError) return <p role="alert">{t("Non riesco a caricare i documenti da verificare.")}</p>;
  if (!lista.data.length) return null;
  return <div className="space-y-3"><h2 className="font-semibold">{t("Documenti da verificare")}</h2><p>{t("Alcuni documenti potrebbero sovrapporsi. I totali restano sospesi fino alla verifica.")}</p>{lista.data.map((item) => <Coppia key={`${item.archivio_a}:${item.id_a}:${item.versione_a}:${item.archivio_b}:${item.id_b}:${item.versione_b}`} item={item} companyId={companyId} />)}</div>;
}
