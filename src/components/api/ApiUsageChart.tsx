import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useUtilizzoChiavi } from "@/hooks/useApiKeys";
import { chiamataRiuscita, nomeStrumento, riepilogoUtilizzo } from "@/lib/apiKeyStato";
import type { ApiKey } from "@/types/apiKeys";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const ULTIME = 20;

/** Le chiamate vere fatte con le chiavi (`api_usage_log`). Il vecchio riepilogo giornaliero non lo compilava nessuno. */
export function ApiUsageChart({ companyId, keys }: { companyId: string; keys: ApiKey[] }) {
  const t = useT();
  const [chiave, setChiave] = useState("all");
  const [giorni, setGiorni] = useState(30);
  const { data, isLoading, isError, refetch } = useUtilizzoChiavi(companyId, chiave === "all" ? null : chiave, giorni);
  const chiamate = useMemo(() => data?.chiamate ?? [], [data]);
  const r = useMemo(() => riepilogoUtilizzo(chiamate, giorni), [chiamate, giorni]);
  const nomi = useMemo(() => new Map(keys.map((k) => [k.id, k.name])), [keys]);
  const numero = (n: number) => n.toLocaleString(intlCampo());
  const giorno = (d: string | number) => new Date(`${d}T12:00:00`).toLocaleDateString(intlCampo(), { day: "2-digit", month: "short" });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select value={chiave} onValueChange={setChiave}>
          <SelectTrigger className="w-full sm:w-64" aria-label={t("Chiave")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tutte le chiavi")}</SelectItem>
            {keys.map((k) => (
              <SelectItem key={k.id} value={k.id}>{k.name}{!k.is_active || k.revoked_at ? ` · ${t("Revocata")}` : ""}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={String(giorni)} onValueChange={(v) => setGiorni(Number(v))}>
          <SelectTrigger className="w-full sm:w-44" aria-label={t("Periodo")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="7">{t("Ultimi 7 giorni")}</SelectItem>
            <SelectItem value="30">{t("Ultimi 30 giorni")}</SelectItem>
            <SelectItem value="90">{t("Ultimi 90 giorni")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : isError ? (
        <div role="alert" className="rounded-lg border p-6 text-center text-sm">
          <p>{t("Non riesco a leggere l'utilizzo.")}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>{t("Riprova")}</Button>
        </div>
      ) : r.totale === 0 ? (
        <div className="rounded-lg border p-8 text-center">
          <p className="font-medium">{t("Nessuna chiamata in questo periodo")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("Qui compare ogni richiesta fatta con una chiave: quando, cosa ha chiesto e se è riuscita.")}</p>
        </div>
      ) : (
        <>
          <div className="rounded-lg border bg-card p-4">
            <p className="text-sm">
              <span className="text-xl font-semibold tabular-nums">{numero(r.totale)}</span>{" "}
              {r.totale === 1 ? t("chiamata") : t("chiamate")}
              <span className="text-muted-foreground"> · {t("{n} riuscite", { n: numero(r.riuscite) })}</span>
              {r.fallite > 0 && <span className="text-destructive"> · {t("{n} non riuscite", { n: numero(r.fallite) })}</span>}
            </p>
            {data?.parziale && (
              <p className="mt-1 text-xs text-muted-foreground">{t("Sono contate solo le {n} chiamate più recenti: scegli un periodo più corto per vederle tutte.", { n: numero(r.totale) })}</p>
            )}
            <div className="mt-3 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={r.giorni} margin={{ left: -16, right: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                  <XAxis dataKey="date" tickFormatter={giorno} tick={{ fontSize: 12 }} minTickGap={24} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
                    labelFormatter={giorno}
                  />
                  <Bar dataKey="riuscite" name={t("Riuscite")} stackId="c" fill="hsl(var(--primary))" />
                  <Bar dataKey="fallite" name={t("Non riuscite")} stackId="c" fill="hsl(var(--destructive))" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-lg border bg-card p-4">
              <h3 className="mb-2 text-sm font-medium">{t("Cosa hanno chiesto")}</h3>
              <ul className="divide-y text-sm">
                {r.strumenti.slice(0, 10).map((s) => (
                  <li key={s.strumento} className="flex items-baseline justify-between gap-3 py-1.5">
                    <span className="min-w-0 break-words">{s.strumento}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {numero(s.totale)}
                      {s.fallite > 0 && <span className="text-destructive"> · {t("{n} non riuscite", { n: numero(s.fallite) })}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="rounded-lg border bg-card p-4">
              <h3 className="mb-2 text-sm font-medium">{t("Ultime chiamate")}</h3>
              <ul className="max-h-80 divide-y overflow-y-auto text-sm">
                {chiamate.slice(0, ULTIME).map((c) => {
                  const ok = chiamataRiuscita(c.status_code);
                  return (
                    <li key={c.id} className="py-1.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 break-words">{nomeStrumento(c.endpoint)}</span>
                        <span className={cn("shrink-0 text-xs", ok ? "text-muted-foreground" : "text-destructive")}>
                          {ok ? t("Riuscita") : c.status_code === 403 ? t("Permesso mancante") : t("Non riuscita")}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {new Date(c.created_at).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" })}
                        {chiave === "all" && c.api_key_id && nomi.has(c.api_key_id) ? ` · ${nomi.get(c.api_key_id)}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
