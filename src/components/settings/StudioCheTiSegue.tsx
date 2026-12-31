import { MeseImpresa } from "@/components/portali/MeseImpresa";
import { Fascicolo } from "@/components/portali/Condivisione";
/**
 * Lato impresa, scheda «Commercialista»: chi dello studio lavora sull'azienda, chi può operare, e i messaggi con lo studio.
 * Solo l'amministratore (il database lo ricontrolla con e_amministratore_di). Le note interne dello studio qui non arrivano:
 * le funzioni dell'impresa leggono solo studio_messaggi. Proposta 20300119102000: senza le funzioni non si mostra niente.
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import { cn } from "@/lib/utils";

interface PersonaStudio { nome: string; ruolo: string; segue: boolean; puo_operare: boolean }
interface StudioAzienda { firm_id: string; studio: string; livello: string; persone: PersonaStudio[]; da_leggere: number; ultimo_il: string | null }
interface Messaggio { id: string; da_studio: boolean; autore: string; mio: boolean; testo: string; creato_il: string; letto_il: string | null }

const assente = (e: unknown) => ["PGRST202", "42883"].includes(String((e as { code?: string } | null)?.code ?? ""));
async function chiama<T>(nome: string, argomenti: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(nome as never, argomenti as never);
  if (error) throw error;
  return data as T;
}

function Conversazione({ azienda, studio }: { azienda: string; studio: StudioAzienda }) {
  const t = useT();
  const qc = useQueryClient();
  const chiave = ["azienda", "studio-messaggi", azienda, studio.firm_id] as const;
  const messaggi = useQuery({ queryKey: chiave, retry: retryAuthorizedRead, queryFn: () => chiama<Messaggio[]>("azienda_messaggi_studio", { p_azienda: azienda, p_studio: studio.firm_id }) });
  const aggiorna = () => { void qc.invalidateQueries({ queryKey: ["azienda", "studio-messaggi", azienda] }); void qc.invalidateQueries({ queryKey: ["azienda", "studi", azienda] }); };
  const letti = useMutation({ mutationFn: () => chiama<number>("azienda_messaggi_letti", { p_azienda: azienda, p_studio: studio.firm_id }), onSettled: aggiorna });
  const scrivi = useMutation({
    mutationFn: (testo: string) => chiama<string>("azienda_scrivi_allo_studio", { p_azienda: azienda, p_studio: studio.firm_id, p_testo: testo }),
    onSuccess: () => { setTesto(""); toast.success(t("Messaggio mandato")); },
    onError: () => toast.error(t("Non sono riuscito a mandare il messaggio.")),
    onSettled: aggiorna,
  });
  const [testo, setTesto] = useState("");
  const elenco = messaggi.data ?? [];
  const daLeggere = elenco.filter((m) => m.da_studio && !m.letto_il).length;
  const segnati = useRef(""), segna = letti.mutate;
  useEffect(() => {
    const k = `${studio.firm_id}:${daLeggere}`;
    if (daLeggere > 0 && segnati.current !== k) { segnati.current = k; segna(); }
  }, [studio.firm_id, daLeggere, segna]);
  const quando = (iso: string) => new Intl.DateTimeFormat(intlCampo(), { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

  if (messaggi.isError) return <p role="alert" className="text-sm">{t("Non è stato possibile leggere i messaggi.")} <Button size="sm" variant="outline" onClick={() => void messaggi.refetch()}>{t("Riprova")}</Button></p>;
  return (
    <div className="space-y-2">
      <MeseImpresa azienda={azienda} studio={studio.firm_id} />
      <Fascicolo key={azienda+studio.firm_id} studio={studio.firm_id} azienda={azienda} impresa />
      {messaggi.isPending ? <p className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
        : elenco.length === 0 ? <p className="text-sm text-muted-foreground">{t("Nessun messaggio con lo studio.")}</p> : (
          <ol aria-label={t("Messaggi con {studio}", { studio: studio.studio })} className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {elenco.map((m) => (
              <li key={m.id} className={cn("rounded-lg px-3 py-2 text-sm", m.da_studio ? "mr-6 bg-muted" : "ml-6 bg-primary/5")}>
                <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-muted-foreground">
                  <span><b className="font-medium text-foreground">{m.mio ? t("Tu") : m.autore}</b>{m.da_studio && ` · ${studio.studio}`}</span>
                  <span className="tabular-nums">{quando(m.creato_il)}{!m.da_studio && ` · ${m.letto_il ? t("letto") : t("non ancora letto")}`}</span>
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words">{m.testo}</p>
              </li>
            ))}
          </ol>
        )}
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (testo.trim()) scrivi.mutate(testo); }}>
        <Textarea aria-label={t("Messaggio per {studio}", { studio: studio.studio })} rows={2} maxLength={2000} value={testo} onChange={(e) => setTesto(e.target.value)} placeholder={t("Scrivi allo studio")} />
        <Button size="sm" disabled={!testo.trim() || scrivi.isPending}>{t("Manda")}</Button>
      </form>
    </div>
  );
}

export function StudioCheTiSegue() {
  const t = useT();
  const ruolo = (r: string) => r === "owner" ? t("Titolare dello studio") : r === "admin" ? t("Amministratore dello studio") : r === "viewer" ? t("Lettore") : t("Collaboratore");
  const livello = (l: string) => l === "operational" ? t("Operativo") : l === "approval_required" ? t("Con approvazione") : t("Solo lettura");
  const { effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id ?? null;
  const studi = useQuery({
    queryKey: ["azienda", "studi", azienda], enabled: !!azienda, retry: retryAuthorizedRead,
    queryFn: () => chiama<StudioAzienda[]>("azienda_studi", { p_azienda: azienda }),
  });
  // Funzioni non ancora sul database, o nessuno studio con delega attiva: la scheda resta com'era.
  if (!azienda || assente(studi.error) || (studi.isSuccess && !studi.data?.length) || studi.isPending) return null;
  if (studi.isError) return <p role="alert" className="text-sm">{t("Non è stato possibile leggere lo studio.")} <Button size="sm" variant="outline" onClick={() => void studi.refetch()}>{t("Riprova")}</Button></p>;
  return (
    <>
      {studi.data!.map((s) => (
        <Card key={s.firm_id}>
          <CardHeader className="pb-2">
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              {s.studio}
              <Badge variant="outline" className="font-normal">{livello(s.livello)}</Badge>
              {s.da_leggere > 0 && <Badge>{t("{n} da leggere", { n: s.da_leggere })}</Badge>}
            </CardTitle>
            <p className="text-sm text-muted-foreground">{t("Chi dello studio lavora sulla tua azienda, e i messaggi con lo studio.")}</p>
          </CardHeader>
          <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <ul aria-label={t("Persone dello studio")} className="divide-y text-sm">
              {s.persone.map((p, i) => (
                <li key={`${p.nome}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span><span className="font-medium">{p.nome}</span> <span className="text-xs text-muted-foreground">{ruolo(p.ruolo)}</span></span>
                  <span className="flex gap-1">
                    {p.segue && <Badge variant="secondary">{t("Ti segue")}</Badge>}
                    <Badge variant="outline" className="font-normal">{p.puo_operare ? t("Può operare") : t("Consulta e basta")}</Badge>
                  </span>
                </li>
              ))}
            </ul>
            <Conversazione azienda={azienda} studio={s} />
          </CardContent>
        </Card>
      ))}
    </>
  );
}
