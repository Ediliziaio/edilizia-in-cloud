import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { outreachRpc } from "@/components/admin/outreach/outreachRpc";
import { Riquadro } from "./Riquadro";

interface Gruppo {
  sorgente: string; campagna: string | null; sequenza: string | null;
  lead: number; contattati: number; risposte: number; demo: number; vinti: number;
}
interface Risultati {
  totale: number; contattati: number; mediana_secondi: number | null;
  entro_5: number; entro_ora: number; entro_giorno: number; oltre: number;
  manuali: number; automatici: number; non_tracciati: number;
  risposte: number; demo: number; vinti: number; gruppi: Gruppo[];
}

const numero = (n: number) => n.toLocaleString("it-IT");
const decimale = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });
const RIGHE = 8;

function durata(secondi: number) {
  if (secondi < 60) return `${Math.round(secondi)} s`;
  if (secondi < 3600) return `${Math.round(secondi / 60)} min`;
  if (secondi < 86400) return `${decimale.format(secondi / 3600)} h`;
  return `${decimale.format(secondi / 86400)} g`;
}

/** Oltre, outreach_risultati_coorte non finisce in tempo e risponde 500 (provato a 90 e 365 giorni). */
const GIORNI_MASSIMI = 30;

export function CrmSpeedToLead({ companyId, days: richiesti }: { companyId: string; days: number }) {
  const days = Math.min(richiesti, GIORNI_MASSIMI);
  const [pagina, setPagina] = useState(0);
  const q = useQuery({
    queryKey: ["crm-dash", "speed-to-lead", companyId, days],
    staleTime: 60_000,
    retry: false,
    queryFn: () => outreachRpc<Risultati>("outreach_risultati_coorte", { p_company: companyId, p_days: days }),
  });
  const m = q.data;
  const buckets = m ? [
    { label: "0–5 min", n: m.entro_5, color: "bg-emerald-600" },
    { label: "5–60 min", n: m.entro_ora, color: "bg-emerald-400" },
    { label: "1–24 h", n: m.entro_giorno, color: "bg-orange-300" },
    { label: "Oltre 24 h", n: m.oltre, color: "bg-orange-500" },
    { label: "Da contattare", n: m.totale - m.contattati, color: "bg-muted-foreground/50" },
  ] : [];
  const entro24 = m?.totale ? Math.round(100 * (m.entro_5 + m.entro_ora + m.entro_giorno) / m.totale) : 0;
  const paginaVisibile = Math.min(pagina, Math.max(0, Math.ceil((m?.gruppi.length ?? 0) / RIGHE) - 1));

  return (
    <Riquadro titolo="Tempo al primo contatto riuscito" icona={Timer} nota={`Lead degli ultimi ${days} giorni${richiesti > days ? " (il massimo)" : ""}`}
      inAttesa={q.isPending} vuoto={m && !m.totale && "Nessun nuovo lead nel periodo."}
      errore={q.isError && <>Risultati momentaneamente indisponibili. <Button variant="outline" size="sm" className="ml-2" onClick={() => void q.refetch()}>Riprova</Button></>}>
      {m && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <dl className="flex flex-wrap gap-x-6 gap-y-2">
                <div><dt className="text-xs text-muted-foreground">Tempo mediano</dt>
                  <dd className="text-lg font-semibold leading-tight tabular-nums">{m.mediana_secondi == null ? "—" : durata(m.mediana_secondi)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Contattati entro 24 h</dt>
                  <dd className="text-lg font-semibold leading-tight tabular-nums">{entro24}%</dd></div>
              </dl>
              <p className="text-xs text-muted-foreground">
                {numero(m.manuali)} manuali · {numero(m.automatici)} automatici
                {m.non_tracciati > 0 && ` · ${numero(m.non_tracciati)} di origine operativa non registrata`}
              </p>
            </div>
            <div className="space-y-1.5">
              {buckets.map((b) => (
                <div key={b.label} className="flex items-center gap-2 text-xs">
                  <span className="w-24 shrink-0 text-muted-foreground">{b.label}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded bg-muted" aria-hidden="true">
                    <div className={`h-full rounded ${b.color}`} style={{ width: `${100 * b.n / m.totale}%` }} />
                  </div>
                  <span className="w-9 text-right tabular-nums">{numero(b.n)}</span>
                </div>
              ))}
            </div>
          </div>
          <details className="mt-3 rounded-md border">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
              Per sorgente e campagna · {numero(m.risposte)} risposte · {numero(m.demo)} demo · {numero(m.vinti)} vinti
            </summary>
            <p className="px-3 pb-2 text-xs text-muted-foreground">
              Lead distinti, con risposte email, demo e vittorie registrate dopo il primo contatto riuscito.
              La sequenza indica il primo invio tracciato.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Sorgente</TableHead><TableHead>Campagna</TableHead><TableHead>Sequenza</TableHead>
                  {["Lead", "Contattati", "Risposte", "Demo", "Vinti"].map((nome) => <TableHead key={nome} className="text-right">{nome}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {m.gruppi.slice(paginaVisibile * RIGHE, (paginaVisibile + 1) * RIGHE).map((g) => (
                  <TableRow key={JSON.stringify([g.sorgente, g.campagna, g.sequenza])}>
                    <TableCell className="font-medium">{g.sorgente}</TableCell>
                    <TableCell className="max-w-64 truncate" title={g.campagna ?? undefined}>{g.campagna || "—"}</TableCell>
                    <TableCell className="max-w-64 truncate" title={g.sequenza ?? undefined}>{g.sequenza ?? "—"}</TableCell>
                    {[g.lead, g.contattati, g.risposte, g.demo, g.vinti].map((n, i) => (
                      <TableCell key={i} className="text-right tabular-nums">{numero(n)}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {m.gruppi.length > RIGHE && <div className="flex justify-end gap-2 border-t p-2">
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={!paginaVisibile} onClick={() => setPagina(paginaVisibile - 1)}>Indietro</Button>
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={(paginaVisibile + 1) * RIGHE >= m.gruppi.length} onClick={() => setPagina(paginaVisibile + 1)}>Avanti</Button>
            </div>}
          </details>
        </>
      )}
    </Riquadro>
  );
}
