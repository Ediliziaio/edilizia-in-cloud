import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apriServizio } from "./apriServizio";
import {
  ArrowRight,
  Clock3,
  Lightbulb,
  HousePlug,
  Scale,
  FileSearch,
  MousePointerClick,
  Send,
  CheckCircle2,
  ChartNoAxesCombined,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { supabase } from "@/integrations/supabase/client";
import { collegamentoDa, pagine } from "./posizioni";
import type { Contesto } from "./Contesto";
import type { Scheda } from "./modello";
async function carica<T>(rpc: string, args: object) {
  const { data, error } = await supabase.rpc(rpc as never, args as never);
  if (error) throw error;
  return data as T[];
}
export function PerTe({
  azienda,
  scope,
  schede,
}: {
  azienda: string;
  scope: string;
  schede: Scheda[];
}) {
  const q = useQuery({
    queryKey: ["servizi-per-te", scope],
    queryFn: () =>
      carica<Contesto & { pratica?: string; stato?: string }>(
        "servizi_per_te",
        { azienda },
      ),
    refetchInterval: 60000,
    retry: 1,
  });
  const [rinviati, mostra] = useState(false);
  const key = (x: Contesto) => [scope, x.evento, x.fonte, x.servizio].join(":");
  const [pausa, setPausa] = useState<Set<string>>(() => {
    try {
      return new Set<string>(
        JSON.parse(sessionStorage.getItem("rimandati:" + scope) || "[]"),
      );
    } catch {
      return new Set<string>();
    }
  });
  const lista = (q.data ?? []).filter((x) =>
    schede.some((s) => s.id === x.servizio),
  );
  const quanti = lista.filter((x) => pausa.has(key(x))).length;
  const visibili = lista.filter((x) => pausa.has(key(x)) === rinviati);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <div>
          <h2 className="text-xl font-bold">Suggerimenti per la tua impresa</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Controlla i dati già compilati e decidi se inviare la richiesta.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => mostra(!rinviati)}>
          <Clock3 />
          {rinviati ? "Torna ai suggerimenti" : "Rimandati (" + quanti + ")"}
        </Button>
      </div>
      {q.isError ? (
        <Button variant="outline" onClick={() => void q.refetch()}>
          Caricamento non riuscito · Riprova
        </Button>
      ) : q.isLoading ? (
        <p role="status">Verifica delle attività in corso…</p>
      ) : !visibili.length ? (
        <Card className="p-6 text-muted-foreground">
          {rinviati
            ? "Nessun suggerimento rimandato."
            : "Non ci sono altri suggerimenti al momento."}
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {visibili.map((x) => {
            const s = schede.find((y) => y.id === x.servizio)!;
            const Icon =
              (
                {
                  enea: HousePlug,
                  legale: Scale,
                  visure: FileSearch,
                  incassi: Scale,
                } as Record<string, typeof Scale>
              )[x.servizio] || Lightbulb;
            return (
              <Card key={key(x)} className="flex flex-col p-5 gap-4">
                <div className="flex items-center gap-3">
                  <span className="bg-orange-50 dark:bg-orange-950 text-orange-600 rounded-xl p-2.5">
                    <Icon className="size-5" />
                  </span>
                  <span className="font-semibold text-sm">{s.titolo}</span>
                </div>
                <div className="flex-1">
                  <h3 className="text-lg font-bold">{x.motivo}</h3>
                  <p className="text-muted-foreground text-sm mt-1 break-words">
                    {x.nota}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 items-center border-t pt-4">
                  <Button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() =>
                      apriServizio(
                        x.pratica
                          ? {
                              url:
                                "/azienda/servizi?vista=mie&pratica=" +
                                x.pratica,
                              titolo: x.motivo || s.titolo,
                            }
                          : collegamentoDa(x, x.evento, x.fonte),
                      )
                    }
                    size="sm"
                    variant={x.pratica ? "outline" : "brand"}
                    className="whitespace-normal h-auto min-h-9"
                  >
                    {x.pratica
                      ? "Apri pratica #" + x.pratica.slice(0, 8).toUpperCase()
                      : x.titolo}
                    <ArrowRight />
                  </Button>
                  {x.pratica && !rinviati ? (
                    <span className="text-sm font-medium text-emerald-700">
                      {x.stato}
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const next = new Set(pausa);
                        if (rinviati) next.delete(key(x));
                        else next.add(key(x));
                        setPausa(next);
                        try {
                          sessionStorage.setItem(
                            "rimandati:" + scope,
                            JSON.stringify([...next]),
                          );
                        } catch {
                          /* Sessione privata */
                        }
                      }}
                    >
                      {rinviati ? "Ripristina" : "Non ora"}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
type Riga = {
  origine: string;
  servizio: string;
  aperte: number;
  inviate: number;
  concluse: number;
};
export function Risultati({ schede }: { schede: Scheda[] }) {
  const [giorni, periodo] = useState(30);
  const [tipo, filtra] = useState("Tutti");
  const q = useQuery({
    queryKey: ["servizi-risultati", giorni],
    queryFn: () => carica<Riga>("servizi_risultati", { giorni }),
    refetchInterval: 30000,
    retry: 1,
  });
  const righe = (q.data ?? []).filter(
    (r) =>
      tipo === "Tutti" ||
      r.origine.startsWith("auto_") === (tipo === "Suggerimenti"),
  );
  const somma = (k: "aperte" | "inviate" | "concluse") =>
    righe.reduce((a, r) => a + r[k], 0);
  const tasso = (a: number, b: number) =>
    a
      ? (b / a).toLocaleString("it-IT", {
          style: "percent",
          maximumFractionDigits: 1,
        })
      : "—";
  const max = Math.max(1, ...righe.map((r) => r.aperte));
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-xl font-bold">Risultati dei servizi</h2>
        <select
          aria-label="Periodo"
          className="rounded-lg border bg-card px-3 py-2 text-sm"
          value={giorni}
          onChange={(e) => periodo(Number(e.target.value))}
        >
          {[7, 30, 90].map((n) => (
            <option key={n} value={n}>
              Ultimi {n} giorni
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2 flex-wrap">
        {["Tutti", "Pulsanti", "Suggerimenti"].map((t) => (
          <Button
            key={t}
            size="sm"
            variant={tipo === t ? "brand" : "outline"}
            aria-pressed={tipo === t}
            onClick={() => filtra(t)}
          >
            {t}
          </Button>
        ))}
      </div>
      {q.isError ? (
        <Button onClick={() => void q.refetch()}>
          Dati non disponibili · Riprova
        </Button>
      ) : q.isLoading ? (
        <p role="status">Calcolo dei risultati…</p>
      ) : (
        <>
          <NumeriPagina
            titolo="Dalle aperture alle richieste"
            numeri={[
              {
                nome: "Schede aperte",
                valore: somma("aperte"),
                icona: MousePointerClick,
              },
              {
                nome: "Richieste inviate",
                valore: somma("inviate"),
                icona: Send,
              },
              {
                nome: "Conversione",
                valore: tasso(somma("aperte"), somma("inviate")),
                icona: ChartNoAxesCombined,
              },
              {
                nome: "Pratiche concluse",
                valore: somma("concluse"),
                icona: CheckCircle2,
              },
            ]}
          />
          <Card className="p-5">
            <h3 className="font-bold mb-1">Provenienza delle richieste</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Dati locali · La conversione indica quante aperture hanno portato
              a un invio nella stessa visita.
            </p>
            {!righe.length ? (
              <p>Nessuna apertura nel periodo selezionato.</p>
            ) : (
              <div className="overflow-auto">
                <table className="w-full text-sm text-right whitespace-nowrap">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      {[
                        "Origine",
                        "Servizio",
                        "Aperture",
                        "Inviate",
                        "Conversione",
                        "Concluse",
                      ].map((t) => (
                        <th
                          key={t}
                          className="p-3 first:text-left [&:nth-child(2)]:text-left"
                        >
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {righe.map((r) => (
                      <tr
                        key={r.origine + ":" + r.servizio}
                        className="border-t"
                      >
                        <td className="text-left font-medium p-3">
                          {pagine[r.origine] || r.origine}
                        </td>
                        <td className="text-left p-3">
                          {schede.find((s) => s.id === r.servizio)?.titolo ||
                            r.servizio}
                        </td>
                        <td className="p-3">
                          <div className="flex gap-3 items-center justify-end">
                            <div className="h-1.5 w-16 bg-muted rounded-full">
                              <div
                                className="bg-orange-500 rounded-full h-full"
                                style={{ width: (r.aperte / max) * 100 + "%" }}
                              />
                            </div>
                            {r.aperte}
                          </div>
                        </td>
                        <td className="p-3">{r.inviate}</td>
                        <td className="p-3">{tasso(r.aperte, r.inviate)}</td>
                        <td className="p-3">{r.concluse}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </section>
  );
}
