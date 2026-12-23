import { ControlloPaghe } from "@/components/personale/ControlloPaghe";
/**
 * Gli F24 del consulente letti dal PDF: saldo, scadenza, stato del pagamento e le righe
 * (erario, INPS, regione, tributi locali). Il versamento sta nello Scadenzario e si
 * abbina al movimento in banca da Tesoreria: qui si vede cosa c'è dentro e se quadra.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Landmark } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { descrizioneRiga, gruppiF24, verificaRigheF24, type RigaF24 } from "@/lib/paghe/riepilogoF24";
import { IntestazionePaghe } from "@/components/personale/PeriodoPaghe";
import { NOMI_MESI } from "@/lib/paghe/lettoreBustePaga";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { apriDocumentoPaghe } from "@/lib/paghe/apriDocumentoPaghe";
import { Button } from "@/components/ui/button";
import { Download, FileText } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { TogliF24 } from "./TogliF24";

type Riga = RigaF24;
interface Versamento {
  id: string; documento_id: string | null; anno: number; mese: number; data_versamento: string; totale_debiti: number; totale_crediti: number; saldo: number;
  ritenute_cedolini: number | null; erario_ritenute: number | null; quadra_cedolini: boolean | null; quadra_letto: boolean; avvisi: string[];
  scadenza_id: string | null; scadenza_status: string | null; scadenza_pagata: string | null;
}

const STATO: Record<string, { testo: string; classe: string }> = {
  da_pagare: { testo: "Da pagare", classe: "text-amber-700" }, parziale: { testo: "Pagato in parte", classe: "text-amber-700" },
  pagata: { testo: "Pagato", classe: "text-green-700" }, annullata: { testo: "Annullato", classe: "text-muted-foreground" },
};
const data = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });

export function F24Consulente({ companyId, anno, mese, puoTogliere = false }: { companyId: string; anno: string; mese: string; puoTogliere?: boolean }) {
  const tTesto = useT();
  const [aperto, setAperto] = useState<string | null>(null);
  const [riepilogoInCorso, setRiepilogoInCorso] = useState<string | null>(null);
  const { effectiveCompany } = useAuth();

  const { data: tutti = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["f24-versamenti", companyId, anno],
    queryFn: async (): Promise<Versamento[]> => {
      const lista: Omit<Versamento, "scadenza_status" | "scadenza_pagata">[] = [];
      for (;;) {
        const { data, error } = await supabase.from("f24_versamenti" as never).select("*")
          .eq("company_id", companyId).eq("anno", Number(anno))
          .order("mese", { ascending: false }).order("id").range(lista.length, lista.length + 99);
        if (error) throw error;
        if (!data?.length) break;
        lista.push(...(data as unknown as typeof lista));
        if (data.length < 100) break;
      }
      const ids = lista.map((x) => x.scadenza_id).filter((x): x is string => !!x);
      const stati = new Map<string, { status: string; paid_date: string | null }>();
      for (let i = 0; i < ids.length; i += 100) {
        const { data: s, error } = await supabase.from("scadenze").select("id, status, paid_date").eq("company_id", companyId).in("id", ids.slice(i, i + 100));
        if (error) throw error;
        for (const r of s ?? []) stati.set(r.id, { status: r.status, paid_date: r.paid_date });
      }
      return lista.map((x) => ({ ...x, scadenza_status: x.scadenza_id ? stati.get(x.scadenza_id)?.status ?? null : null, scadenza_pagata: x.scadenza_id ? stati.get(x.scadenza_id)?.paid_date ?? null : null }));
    },
    enabled: !!companyId,
  });

  const versamenti = tutti.filter((v) => mese === "tutti" || v.mese === Number(mese));
  const { data: righe = [], isLoading: carica, isError: errore, refetch: riprova } = useQuery({
    queryKey: ["f24-versamenti", companyId, "righe", aperto],
    queryFn: async (): Promise<Riga[]> => {
      const { data: r, error } = await supabase.from("f24_versamenti_righe" as never).select("id, sezione, codice, causale, ente, mese, anno, debito, credito")
        .eq("company_id", companyId).eq("versamento_id", aperto as string).order("sezione").order("codice");
      if (error) throw error;
      return (r ?? []) as unknown as Riga[];
    },
    enabled: !!aperto && versamenti.some(v => v.id === aperto),
  });

  if (isError) return <p role="alert">F24 o scadenze non disponibili. <Button onClick={() => void refetch()}>Riprova</Button></p>;
  if (isLoading) return <p role="status">Caricamento F24…</p>;
  return (
    <div className="space-y-2">
      <IntestazionePaghe icona={<Landmark className="h-5 w-5 text-primary" aria-hidden="true" />} titolo="F24 del consulente" conteggio={versamenti.length} nota="letti dal PDF · il pagamento è nello Scadenzario" />
      {!versamenti.length && <p className="rounded-lg border border-dashed px-3 py-3 text-xs text-muted-foreground">Nessun F24. Carica il PDF del consulente da «Carica dal consulente» nella scheda Cedolini: il gestionale lo legge e lo mette nello Scadenzario.</p>}
      {versamenti.length > 0 && <div className="divide-y rounded-lg border bg-white">
        {versamenti.map((v) => {
          const stato = STATO[v.scadenza_status ?? ""] ?? null;
          const completo = aperto === v.id && !errore && verificaRigheF24(righe, v);
          // Un F24 senza ritenute sulle paghe (la sola IVA, per esempio) non ha niente da confrontare coi cedolini.
          const daConfrontare = v.quadra_cedolini != null || v.erario_ritenute !== 0;
          const dubbi = !v.quadra_letto || (daConfrontare && v.quadra_cedolini !== true) || !stato || (aperto === v.id && !completo);
          return (
            <div key={v.id}>
              <div className="flex items-center hover:bg-muted/50">
                {/* Sul telefono il titolo sta su una riga sua: accanto a importo, stato e cestino si tagliavano mese e anno. */}
                <button type="button" onClick={() => setAperto(aperto === v.id ? null : v.id)} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 px-3 py-2 text-left text-sm sm:flex-nowrap">
                  {aperto === v.id ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate font-medium max-sm:basis-[calc(100%-2rem)]">F24 {NOMI_MESI[v.mese - 1].toLowerCase()} {v.anno}{!daConfrontare && <span className="font-normal text-muted-foreground"> · {tTesto("altri tributi")}</span>}</span>
                  <span className="hidden text-xs text-muted-foreground sm:inline">versamento {data(v.data_versamento)}</span>
                  <span className="shrink-0 tabular-nums max-sm:ml-7">{formatCurrency(v.saldo)}</span>
                  {stato && <span className={`shrink-0 text-xs ${stato.classe}`}>{stato.testo}{v.scadenza_pagata && v.scadenza_status === "pagata" ? ` il ${data(v.scadenza_pagata)}` : ""}</span>}
                  {dubbi ? <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-label="Da controllare" /> : <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" aria-label="Quadra" />}
                </button>
                {puoTogliere && <TogliF24 companyId={companyId} versamento={v} />}
              </div>
              {aperto === v.id && (
                <div className="space-y-3 bg-muted/20 px-4 py-3 text-sm">
                  {!stato && <p>Stato del pagamento non disponibile.</p>}
                  {carica ? <p role="status">Caricamento righe…</p> : !completo && <p role="alert">
                    {errore ? "Righe F24 non disponibili." : "Righe mancanti o importi diversi dai totali del modello."}
                    <Button variant="link" onClick={() => void riprova()}>Riprova</Button>
                  </p>}
                  {completo && daConfrontare && <ControlloPaghe versamentoId={v.id} companyId={companyId} anno={v.anno} mese={v.mese} righe={righe} />}
                  {daConfrontare && <p>Il confronto usa i documenti al caricamento, inclusi eventuali collaboratori. Verifica separatamente le scritture nei mastrini.</p>}
                  <div className="flex flex-wrap gap-2 text-xs">
                    {daConfrontare && v.quadra_cedolini == null && <Badge variant="outline">Ritenute non confrontate</Badge>}
                    <Badge variant="outline">Debiti {formatCurrency(v.totale_debiti)}</Badge>
                    {v.totale_crediti > 0 && <Badge variant="outline">Crediti compensati {formatCurrency(v.totale_crediti)}</Badge>}
                    <Badge variant={completo && v.quadra_letto ? "secondary" : "destructive"}>{completo && v.quadra_letto ? "Righe quadrate con i totali del modello" : "Quadratura righe da verificare"}</Badge>
                    {v.quadra_cedolini != null && (
                      <Badge variant={v.quadra_cedolini ? "secondary" : "destructive"}>
                        {v.quadra_cedolini ? `Ritenute = IRPEF dei cedolini (${formatCurrency(v.ritenute_cedolini ?? 0)})` : `Ritenute F24 ${formatCurrency(v.erario_ritenute ?? 0)} ≠ IRPEF dei cedolini ${formatCurrency(v.ritenute_cedolini ?? 0)}`}
                      </Badge>
                    )}
                  </div>
                  {v.avvisi.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-800">{v.avvisi.map((a) => <li key={a}>{a}</li>)}</ul>}
                  <table className="w-full text-xs">
                    <thead className="text-left text-muted-foreground"><tr><th className="py-1 font-medium">Sezione</th><th className="py-1 font-medium">Codice</th><th className="py-1 font-medium">Dettaglio</th><th className="py-1 text-right font-medium">A debito</th><th className="py-1 text-right font-medium">A credito</th></tr></thead>
                    <tbody>
                      {gruppiF24(righe).flatMap((g) => [
                        ...g.righe.map((r) => (
                          <tr key={r.id} className="border-t">
                            <td className="py-1">{g.nome}</td>
                            <td className="py-1 tabular-nums">{r.codice}{r.causale ? ` ${r.causale}` : ""}</td>
                            <td className="py-1 text-muted-foreground">{descrizioneRiga(r)}</td>
                            <td className="py-1 text-right tabular-nums">{r.debito ? formatCurrency(r.debito) : ""}</td>
                            <td className="py-1 text-right tabular-nums">{r.credito ? formatCurrency(r.credito) : ""}</td>
                          </tr>
                        )),
                        <tr key={`tot-${g.sezione}`} className="border-t bg-muted/40 font-medium">
                          <td className="py-1" colSpan={3}>Totale {g.sezione === "inps" || g.sezione === "inail" ? g.nome : g.nome.toLowerCase()}{g.righe.length > 1 ? ` (${g.righe.length} righe)` : ""}</td>
                          <td className="py-1 text-right tabular-nums">{g.debito ? formatCurrency(g.debito) : ""}</td>
                          <td className="py-1 text-right tabular-nums">{g.credito ? formatCurrency(g.credito) : ""}</td>
                        </tr>,
                      ])}
                      <tr className="border-t-2 font-semibold">
                        <td className="py-1.5" colSpan={3}>Saldo da versare (debiti meno crediti compensati)</td>
                        <td className="py-1.5 text-right tabular-nums" colSpan={2}>{formatCurrency(v.saldo)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="flex flex-wrap items-center gap-3">
                    {v.documento_id && (
                      <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => apriDocumentoPaghe(v.documento_id as string).catch(() => toast.error("Non riesco ad aprire l'F24. Riprova tra poco."))}>
                        <Download className="h-3 w-3" aria-hidden="true" />Scarica l'F24 (PDF)
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" disabled={riepilogoInCorso === v.id || !completo}
                      onClick={async () => {
                        setRiepilogoInCorso(v.id);
                        try {
                          const { scaricaRiepilogoF24 } = await import("@/lib/paghe/scaricaRiepilogoF24");
                          const st = STATO[v.scadenza_status ?? ""];
                          await scaricaRiepilogoF24(companyId, effectiveCompany?.name ?? "", v, righe, { testo: st ? `${st.testo}${v.scadenza_pagata && v.scadenza_status === "pagata" ? ` il ${data(v.scadenza_pagata)}` : ""}` : null, pagato: v.scadenza_status === "pagata" });
                        } catch { toast.error("Non riesco a preparare il riepilogo. Riprova tra poco."); }
                        finally { setRiepilogoInCorso(null); }
                      }}>
                      <FileText className="h-3 w-3" aria-hidden="true" />Scarica il riepilogo (PDF)
                    </Button>
                    {v.scadenza_id && <Link to="/azienda/scadenzario" className="text-xs text-primary underline">Apri lo Scadenzario</Link>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>}
    </div>
  );
}
