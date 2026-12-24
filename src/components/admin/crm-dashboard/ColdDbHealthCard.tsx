/**
 * ColdDbHealthCard — "Salute del database" del CRM freddo (super_admin).
 * Copertura contatti, qualità, distribuzione punteggio ICP, top categorie/regioni.
 * Legge l'RPC aggregata crm_cold_db_health (server-side, un solo scan).
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Activity, ChevronDown, Loader2, Mail, Phone, MapPin, Euro, Building2, ShieldAlert, Copy } from "lucide-react";

interface Health {
  total: number; con_email: number; con_tel: number; contattabili: number;
  con_fatturato: number; con_dipendenti: number; geo_esatti: number; geo_totali: number;
  con_piva: number; optout: number; dup_email: number;
  email_verificate?: number; email_no_mx?: number;
  tiers: Record<string, number>;
  categorie: Array<{ k: string; n: number }>;
  regioni: Array<{ k: string; n: number }>;
}

const CAT_LABEL: Record<string, string> = {
  costruzioni: "Costruzioni", impianti_ristrutturazione: "Impianti & Ristrutt.",
  serramenti: "Serramenti", materiali_edili: "Materiali edili",
  carpenteria_metallica: "Carpenteria", schermature: "Schermature",
};
const TIER = [
  { k: "A", label: "A · top" },
  { k: "B", label: "B · buoni" },
  { k: "C", label: "C · medi" },
  { k: "D", label: "D · bassi" },
];
const fmt = (n: number) => Number(n ?? 0).toLocaleString("it-IT", { useGrouping: "always" });
const CHIAVE_APERTO = "admin.contatti.salute-aperta";

const TITOLO = "text-xs font-semibold text-muted-foreground";

function Bar({ label, value, total, icon }: { label: string; value: number; total: number; icon?: ReactNode }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 text-muted-foreground">{icon}{label}</span>
        <span className="font-semibold tabular-nums">{fmt(value)} <span className="font-normal text-muted-foreground">· {pct}%</span></span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function ColdDbHealthCard({ companyId }: { companyId: string }) {
  // Chiuso finché non lo si apre: aperto spingeva l'elenco a metà schermo, e il calcolo legge
  // tutti i contatti (oltre un secondo) a ogni ingresso. La scelta resta ricordata.
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(CHIAVE_APERTO) === "1"; } catch { return false; }
  });
  const apriChiudi = () => {
    const nuovo = !open;
    setOpen(nuovo);
    try { localStorage.setItem(CHIAVE_APERTO, nuovo ? "1" : "0"); } catch { /* navigazione privata */ }
  };
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["crm-cold-db-health", companyId],
    enabled: !!companyId && open,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("crm_cold_db_health", { p_company: companyId });
      if (error) throw error;
      return data as unknown as Health;
    },
  });

  return (
    <Card className="overflow-hidden">
      <button type="button" onClick={apriChiudi} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left">
        <span className="flex min-w-0 items-center gap-2">
          <Activity className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="text-sm font-semibold">Salute del database</span>
          <span className="hidden truncate text-xs text-muted-foreground sm:inline">copertura, punteggio ICP, categorie e regioni</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <CardContent className="p-3 pt-0">
          {isError ? (
            <div role="alert" className="py-4 text-center text-xs text-muted-foreground">
              Calcolo non riuscito. <button type="button" className="text-primary underline" onClick={() => void refetch()}>Riprova</button>
            </div>
          ) : isLoading || !data ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Calcolo…</div>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {/* Copertura */}
              <div className="space-y-2.5">
                <div className={TITOLO}>Copertura</div>
                <Bar label="Email" value={data.con_email} total={data.total} icon={<Mail className="h-3 w-3" />} />
                <Bar label="Telefono" value={data.con_tel} total={data.total} icon={<Phone className="h-3 w-3" />} />
                <Bar label="Indirizzo esatto" value={data.geo_esatti} total={data.total} icon={<MapPin className="h-3 w-3" />} />
                <Bar label="Fatturato" value={data.con_fatturato} total={data.total} icon={<Euro className="h-3 w-3" />} />
                <Bar label="P.IVA" value={data.con_piva} total={data.total} icon={<Building2 className="h-3 w-3" />} />
              </div>

              {/* Qualità ICP */}
              <div className="space-y-2.5">
                <div className={TITOLO}>Punteggio ICP</div>
                {TIER.map((t) => {
                  const n = data.tiers?.[t.k] ?? 0;
                  return <Bar key={t.k} label={t.label} value={n} total={data.total} />;
                })}
                {/* Contatti che non riceveranno niente: qui l'arancio serve. */}
                <ul className="space-y-1 pt-1 text-xs text-orange-700 dark:text-orange-300">
                  {data.dup_email > 0 && <li className="flex items-center gap-1.5"><Copy className="h-3 w-3" aria-hidden="true" /> {fmt(data.dup_email)} email duplicate</li>}
                  {data.optout > 0 && <li className="flex items-center gap-1.5"><ShieldAlert className="h-3 w-3" aria-hidden="true" /> {fmt(data.optout)} opt-out</li>}
                  {(data.email_no_mx ?? 0) > 0 && (
                    <li className="flex items-center gap-1.5" title="Dominio email senza record MX: non consegnabili, escluse dagli invii"><ShieldAlert className="h-3 w-3" aria-hidden="true" /> {fmt(data.email_no_mx ?? 0)} email non valide</li>
                  )}
                </ul>
              </div>

              {/* Top categorie + regioni */}
              <div className="space-y-3">
                <div>
                  <div className={`mb-1.5 ${TITOLO}`}>Per categoria</div>
                  <div className="space-y-1">
                    {(data.categorie ?? []).slice(0, 6).map((c) => (
                      <div key={c.k} className="flex items-center justify-between text-xs">
                        <span className="truncate text-muted-foreground">{CAT_LABEL[c.k] ?? c.k}</span>
                        <span className="font-semibold tabular-nums">{fmt(c.n)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className={`mb-1.5 ${TITOLO}`}>Top regioni</div>
                  <div className="space-y-1">
                    {(data.regioni ?? []).slice(0, 5).map((r) => (
                      <div key={r.k} className="flex items-center justify-between text-xs">
                        <span className="truncate text-muted-foreground">{r.k}</span>
                        <span className="font-semibold tabular-nums">{fmt(r.n)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
