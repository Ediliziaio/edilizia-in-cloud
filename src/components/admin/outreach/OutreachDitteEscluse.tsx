import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { toast } from "sonner";
import { Building2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Conferma } from "./ConfermaAzione";
import { normalizzaDominio } from "./casellePool";

/**
 * Le ditte che hanno chiesto di non essere più contattate (`outreach_suppression`,
 * scope «company»): quando una persona risponde «no», il blocco vale per tutta la
 * sua impresa e per tutti i brand. Le funzioni di arruolamento le saltano, ma
 * nessuna pagina le mostrava: 23 ditte al 17/12/2026, invisibili.
 *
 * Le ditte che hanno detto «no» restano in sola lettura: toglierle vorrebbe dire
 * ricontattare chi ha chiesto di smettere, e non è una scelta da un clic.
 *
 * Si può invece escludere un DOMINIO a mano (17/12/2026): un concorrente, un
 * cliente già acquisito, un'impresa che ha chiesto per telefono di non scrivere.
 * Lo guardano l'arruolamento e, da quel giorno, anche l'invio: un'iscrizione già
 * in corso si chiude al primo giro. I domini generici (gmail.it, libero.it…) li
 * rifiuta il database, perché fermerebbero migliaia di persone.
 */
interface Esclusione { id: string; scope: string; value: string; motivo: string; brand_origine: string | null; note: string | null; created_at: string }
interface Ditta { company_key: string; ragione_sociale: string; citta: string | null; provincia: string | null }

const MOTIVO: Record<string, string> = { opt_out: "ha risposto «no»", manuale: "escluso a mano" };

export function OutreachDitteEscluse({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const [dominio, setDominio] = useState("");
  const [nota, setNota] = useState("");
  const [daTogliere, setDaTogliere] = useState<Esclusione | null>(null);
  const q = useQuery({
    queryKey: ["outreach-ditte-escluse", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { data, error } = await db.from("outreach_suppression")
        .select("id,scope,value,motivo,brand_origine,note,created_at").order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      const righe = (data ?? []) as Esclusione[];
      const chiavi = [...new Set(righe.filter((r) => r.scope === "company").map((r) => r.value))];
      const [ditte, brand] = await Promise.all([
        chiavi.length
          ? db.from("outreach_prospect_companies").select("company_key,ragione_sociale,citta,provincia").in("company_key", chiavi)
          : Promise.resolve({ data: [], error: null }),
        db.from("outreach_brands").select("id,name").eq("company_id", companyId),
      ]);
      if (ditte.error) throw ditte.error;
      if (brand.error) throw brand.error;
      return {
        righe,
        ditte: new Map(((ditte.data ?? []) as Ditta[]).map((d) => [d.company_key, d])),
        brand: new Map(((brand.data ?? []) as { id: string; name: string }[]).map((b) => [b.id, b.name])),
      };
    },
  });

  const aggiorna = () => {
    qc.invalidateQueries({ queryKey: ["outreach-ditte-escluse", companyId] });
    qc.invalidateQueries({ queryKey: ["outreach-count", "suppressed"] });
  };

  const escludi = useMutation({
    mutationFn: async () => {
      const esistenti = (q.data?.righe ?? []).filter((r) => r.scope === "domain").map((r) => r.value);
      const n = normalizzaDominio(dominio, esistenti);
      if ("errore" in n) throw new Error(n.errore.replace("c'è già", "è già escluso"));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from("outreach_suppression")
        .insert({ scope: "domain", value: n.dominio, motivo: "manuale", note: nota.trim() || null }).select("id");
      // Il rifiuto dei domini generici arriva dal trigger, già scritto in italiano.
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("L'esclusione non è stata salvata: ricarica la pagina e riprova");
      return n.dominio;
    },
    onSuccess: (d) => { toast.success(`@${d} escluso: nessuno di quel dominio riceverà altre email`); setDominio(""); setNota(""); aggiorna(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Esclusione non riuscita"),
  });

  const togli = useMutation({
    mutationFn: async (r: Esclusione) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from("outreach_suppression")
        .delete().eq("id", r.id).eq("scope", "domain").select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("L'esclusione non è stata tolta: ricarica la pagina e riprova");
      return r.value;
    },
    onSuccess: (d) => { toast.success(`@${d} di nuovo contattabile`); aggiorna(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Non riuscito"),
  });

  if (q.isLoading) return <div className="h-16 animate-pulse rounded-xl bg-muted/60" />;
  if (q.error) return <p className="text-xs text-muted-foreground">Non riesco a leggere le ditte escluse.</p>;
  const righe = q.data?.righe ?? [];
  const nDomini = righe.filter((r) => r.scope === "domain").length;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-baseline gap-x-2 border-b border-border bg-muted/30 px-3 py-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Building2 className="h-4 w-4 text-muted-foreground" /> Ditte escluse · {righe.length}</span>
        <span className="text-xs text-muted-foreground">
          Chi ha risposto «no» esclude tutta la sua impresa, da ogni brand{nDomini ? `; ${nDomini} ${nDomini === 1 ? "dominio escluso" : "domini esclusi"} a mano` : ""}.
        </span>
      </div>
      {/* Escludere un dominio intero: una riga, come l'aggiunta di indirizzi. */}
      <form
        className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2"
        onSubmit={(e) => { e.preventDefault(); if (dominio.trim()) escludi.mutate(); }}
      >
        <Input value={dominio} onChange={(e) => setDominio(e.target.value)} placeholder="impresa.it, o un indirizzo o un link"
          className="h-8 min-w-[180px] flex-1 font-mono text-xs" aria-label="Dominio da escludere" />
        <Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="perché (facoltativo)"
          className="h-8 min-w-[140px] flex-1 text-xs" aria-label="Motivo dell'esclusione" />
        <Button type="submit" size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={!dominio.trim() || escludi.isPending}>
          <Plus className="h-3.5 w-3.5" /> Escludi dominio
        </Button>
      </form>
      {righe.length === 0 ? (
        <p className="px-3 py-4 text-xs text-muted-foreground">Nessuna ditta esclusa.</p>
      ) : (
        <div className="max-h-[280px] overflow-auto">
          <table className="w-full table-fixed text-xs sm:table-auto">
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-border text-left text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-1.5">Ditta</th>
                <th className="px-2 py-1.5 max-sm:hidden">Zona</th>
                <th className="px-2 py-1.5 max-sm:hidden">Perché</th>
                <th className="px-2 py-1.5 max-sm:hidden">Brand che scriveva</th>
                <th className="w-20 px-2 py-1.5 text-right">Dal</th>
                <th className="w-9 px-1 py-1.5"><span className="sr-only">Azioni</span></th>
              </tr>
            </thead>
            <tbody>
              {righe.map((r) => {
                const d = r.scope === "company" ? q.data?.ditte.get(r.value) : undefined;
                return (
                  <tr key={r.id} className="border-b border-border/60 last:border-0">
                    <td className="max-w-[260px] truncate px-3 py-1.5 text-foreground" title={d?.ragione_sociale ?? r.value}>
                      {r.scope === "domain" ? <span className="font-mono">@{r.value}</span> : d?.ragione_sociale ?? <span className="text-muted-foreground">ditta non più in archivio</span>}
                    </td>
                    <td className="px-2 py-1.5 text-muted-foreground max-sm:hidden">{[d?.citta, d?.provincia].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="px-2 py-1.5 text-muted-foreground max-sm:hidden" title={r.note ?? undefined}>{r.motivo === "manuale" && r.note ? r.note : MOTIVO[r.motivo] ?? r.motivo}</td>
                    <td className="px-2 py-1.5 text-muted-foreground max-sm:hidden">{r.brand_origine ? q.data?.brand.get(r.brand_origine) ?? "—" : "—"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-muted-foreground">{format(new Date(r.created_at), "dd/MM/yy")}</td>
                    <td className="px-1 py-1 text-right">
                      {r.scope === "domain" && (
                        <Button size="sm" variant="ghost" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                          onClick={() => setDaTogliere(r)} disabled={togli.isPending}
                          title="Togli l'esclusione" aria-label={`Togli l'esclusione di ${r.value}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Conferma
        aperta={!!daTogliere}
        onChiudi={() => setDaTogliere(null)}
        titolo={daTogliere ? `Togliere l'esclusione di @${daTogliere.value}?` : ""}
        testo="Le persone di questo dominio tornano arruolabili nelle prossime liste. Chi ha già risposto «no» resta escluso a parte."
        conferma="Togli l'esclusione"
        onConferma={() => { if (daTogliere) togli.mutate(daTogliere); }}
      />
    </div>
  );
}
