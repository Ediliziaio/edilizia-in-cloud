import { UniformSelect } from "@/components/ui/uniform-select";
import { Fragment, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Banknote,
  ChevronRight,
  HandCoins,
  Percent,
  Plus,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { campo, euro, type Dati } from "./modello";
import { saldo, centesimi, tipiMovimento, type Movimento } from "./calcoloMargini";

type Registro = { oggi: string; righe: Movimento[] };
async function registro(esempi: boolean, azione: object | null = null) {
  const { data, error } = await supabase.rpc(
    "servizi_margini" as never,
    { esempi, azione } as never,
  );
  if (error || !data) throw Error(error?.message || "Registro non disponibile");
  return data as Registro;
}
const codice = (s: string) => "#" + s.slice(0, 8).toUpperCase();
const quota = (n: number | null) =>
  n === null
    ? "—"
    : n.toLocaleString("it-IT", { style: "percent", maximumFractionDigits: 1 });
const colore = (n: number) =>
  n < 0
    ? "text-red-600"
    : n > 0
      ? "text-emerald-700 dark:text-emerald-400"
      : "text-muted-foreground";
const dataIt = (s: string) => s.split("-").reverse().join("/");
export function Margini({ dati }: { dati: Dati }) {
  const [demo, cambia] = useState(false);
  const [periodo, filtra] = useState("Tutto");
  const [aperto, espandi] = useState("");
  const [scelta, scegli] = useState("");
  const [dialog, mostra] = useState(false);
  const [busy, attendi] = useState(false);
  const [errore, avvisa] = useState("");
  const [chiave, nuova] = useState(() => crypto.randomUUID());
  const client = useQueryClient();
  const queryKey = ["servizi-margini", demo];
  const q = useQuery({
    queryKey,
    queryFn: () => registro(demo),
    refetchInterval: 30000,
    retry: 1,
    gcTime: 0,
  });
  const oggi = q.data?.oggi || "";
  const righe = (q.data?.righe || []).filter(
    (m) =>
      periodo === "Tutto" ||
      m.giorno.startsWith(oggi.slice(0, periodo === "Mese" ? 7 : 4)),
  );
  const tot = saldo(righe);
  const lista = new Map(
    dati.schede.filter((s) => s.attivo).map((s) => [s.id, s.titolo]),
  );
  for (const m of righe)
    if (!lista.has(m.servizio)) lista.set(m.servizio, m.titolo);
  const gruppi = [...lista]
    .map(([id, titolo]) => {
      const mov = righe.filter((m) => m.servizio === id);
      return { id, titolo, mov, ...saldo(mov) };
    })
    .sort(
      (a, b) =>
        Number(!!b.mov.length) - Number(!!a.mov.length) ||
        b.ricavi - a.ricavi ||
        a.titolo.localeCompare(b.titolo),
    );
  const pratica = dati.richieste.find((r) => r.id === scelta);
  const riepilogo = saldo(
    (q.data?.righe || []).filter((m) => m.pratica === scelta),
  );
  function apri(id: string) {
    scegli(id);
    avvisa("");
    nuova(crypto.randomUUID());
    mostra(true);
  }
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <div>
          <h2 className="font-bold text-xl">Ricavi e margini</h2>
          <p className="text-sm text-muted-foreground">
            Importi IVA esclusa · Per data del movimento
          </p>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <UniformSelect
            aria-label="Registro"
            className={campo.replace("w-full", "w-auto")}
            value={demo ? "demo" : "manuale"}
            onChange={(e) => {
              cambia(e.target.value === "demo");
              espandi("");
            }}
          >
            <option value="manuale">Registro manuale</option>
            {import.meta.env.DEV && <option value="demo">Dati di esempio</option>}
          </UniformSelect>
          <UniformSelect
            aria-label="Periodo contabile"
            className={campo.replace("w-full", "w-auto")}
            value={periodo}
            onChange={(e) => filtra(e.target.value)}
          >
            <option value="Tutto">Tutto il periodo</option>
            <option value="Mese">Mese corrente</option>
            <option value="Anno">Anno corrente</option>
          </UniformSelect>
          <Button
            variant="brand"
            disabled={!q.data || !dati.richieste.length}
            onClick={() => apri("")}
          >
            <Plus />
            Nuovo movimento
          </Button>
        </div>
      </div>
      {demo && (
        <p className="bg-orange-50 dark:bg-orange-950/30 rounded-xl border border-orange-200 px-4 py-2 text-sm">
          Simulazione locale · Questi importi di esempio sono separati dal
          registro manuale.
        </p>
      )}
      {q.isError ? (
        <Button onClick={() => void q.refetch()}>
          Registro non disponibile · Riprova
        </Button>
      ) : q.isLoading ? (
        <p role="status">Caricamento movimenti…</p>
      ) : (
        <>
          <NumeriPagina
            titolo="Riepilogo economico"
            icona={Wallet}
            numeri={[
              {
                nome: "Incassi netti",
                valore: euro(tot.ricavi),
                icona: Banknote,
                dettaglio: "Rimborsi " + euro(tot.rimborsi),
              },
              {
                nome: "Costi partner",
                valore: euro(tot.costi),
                icona: HandCoins,
              },
              {
                nome: tot.mancanti ? "Margine provvisorio" : "Margine lordo",
                valore: euro(tot.margine),
                icona: TrendingUp,
                tono: tot.mancanti
                  ? "attenzione"
                  : tot.margine < 0
                    ? "critico"
                    : "buono",
              },
              {
                nome: "Margine %",
                valore: quota(tot.percentuale),
                icona: Percent,
              },
            ]}
          />
          {tot.mancanti > 0 && (
            <p role="status" className="text-sm font-medium text-orange-700">
              Pratiche con incasso senza costo nel periodo: {tot.mancanti}.
              Registra anche i costi pari a zero per confermare il margine.
            </p>
          )}
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap gap-2 justify-between items-baseline mb-3">
              <h3 className="font-bold">Redditività per servizio</h3>
              <span className="text-sm text-muted-foreground">
                {righe.length} movimenti · Seleziona un servizio per il
                dettaglio
              </span>
            </div>
            {!righe.length && (
              <p className="mb-4 text-sm text-muted-foreground">
                Nessun movimento nel periodo. Registra gli importi confermati
                oppure seleziona “Dati di esempio”.
              </p>
            )}
            <div className="overflow-auto">
              <table className="w-full text-right text-sm whitespace-nowrap [&_th]:p-3 [&_td]:p-3">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="text-left">Servizio</th>
                    <th>Incassi</th>
                    <th>Rimborsi</th>
                    <th>Ricavi netti</th>
                    <th>Costi partner</th>
                    <th>Margine</th>
                    <th>Margine %</th>
                  </tr>
                </thead>
                <tbody>
                  {gruppi.map((g) => (
                    <Fragment key={g.id}>
                      <tr className="border-t hover:bg-muted/30">
                        <td className="text-left">
                          <button
                            className="flex items-center gap-2 font-semibold"
                            aria-expanded={aperto === g.id}
                            onClick={() => espandi(aperto === g.id ? "" : g.id)}
                          >
                            <ChevronRight
                              className={
                                "size-4 text-orange-600 " +
                                (aperto === g.id ? "rotate-90" : "")
                              }
                            />
                            {g.titolo}
                          </button>
                        </td>
                        {g.mov.length ? (
                          <>
                            <td>{euro(g.incassi)}</td>
                            <td>{euro(g.rimborsi)}</td>
                            <td>{euro(g.ricavi)}</td>
                            <td>
                              {g.mancanti ? "Da verificare" : euro(g.costi)}
                            </td>
                            <td
                              className={"font-semibold " + colore(g.margine)}
                            >
                              {g.mancanti ? "Provvisorio" : euro(g.margine)}
                            </td>
                            <td className="font-semibold">
                              {quota(g.percentuale)}
                            </td>
                          </>
                        ) : (
                          <td colSpan={6} className="text-muted-foreground">
                            Nessun movimento
                          </td>
                        )}
                      </tr>
                      {aperto === g.id && (
                        <tr>
                          <td colSpan={7} className="bg-muted/40 text-left">
                            {g.mov.length
                              ? g.mov.map((m) => (
                                  <div
                                    key={m.id}
                                    className="grid grid-cols-[90px_1fr_1.7fr_1fr_1fr_100px] items-center gap-3 py-1.5 border-b last:border-b-0"
                                  >
                                    <span>{dataIt(m.giorno)}</span>
                                    <button
                                      className="font-semibold text-left underline underline-offset-4"
                                      onClick={() => apri(m.pratica)}
                                    >
                                      {codice(m.pratica)}
                                    </button>
                                    <span>{m.voce}</span>
                                    <span>{m.partner}</span>
                                    <span>{m.tipo}</span>
                                    <strong className="text-right">
                                      {euro(m.importo)}
                                    </strong>
                                  </div>
                                ))
                              : "Nessuna registrazione nel periodo selezionato."}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground mt-4">
              Margine lordo = incassi meno rimborsi e costi partner al netto
              degli storni. La percentuale è calcolata sui ricavi netti
              positivi.
            </p>
          </Card>
        </>
      )}
      <Dialog
        open={dialog}
        onOpenChange={(v) => {
          if (!busy) mostra(v);
        }}
      >
        <DialogContent>
          <DialogTitle>Nuovo movimento</DialogTitle>
          <DialogDescription>
            {demo ? "Dati di esempio" : "Registro manuale"} · La registrazione
            non esegue pagamenti.
          </DialogDescription>
          <form
            className="space-y-4 [&_label]:grid [&_label]:gap-1.5 text-sm"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const f = new FormData(e.currentTarget),
                tipo = String(f.get("tipo")),
                importo = centesimi(String(f.get("importo")));
              if (importo === null || (!importo && tipo !== "Costo"))
                return avvisa(
                  "Verifica l’importo. Sono ammessi al massimo due decimali.",
                );
              attendi(true);
              avvisa("");
              try {
                await client.cancelQueries({ queryKey });
                const result = await registro(demo, {
                  id: chiave,
                  pratica: scelta,
                  giorno: f.get("giorno"),
                  tipo,
                  importo,
                });
                client.setQueryData(queryKey, result);
                filtra("Tutto");
                espandi(pratica?.servizio || "");
                mostra(false);
              } catch (e) {
                avvisa(
                  e instanceof Error && e.message.includes("superiore")
                    ? "Il rimborso o lo storno supera il saldo della pratica."
                    : "Registrazione non confermata. Controlla data e movimenti prima di riprovare.",
                );
              } finally {
                attendi(false);
              }
            }}
          >
            <label>
              Pratica
              <UniformSelect
                required
                className={campo + " min-w-0"}
                value={scelta}
                onChange={(e) => scegli(e.target.value)}
              >
                <option value="">Seleziona una pratica</option>
                {dati.richieste.map((r) => (
                  <option key={r.id} value={r.id}>
                    {codice(r.id)} · {r.voce} · {r.nome}
                  </option>
                ))}
              </UniformSelect>
            </label>
            {pratica && (
              <div className="p-3 rounded-xl bg-muted space-y-1">
                <strong>
                  {pratica.titolo} ·{" "}
                  {dati.partner.find((p) => p.id === pratica.gestione.partnerId)
                    ?.nome ||
                    pratica.partner ||
                    "Servizio digitale"}
                </strong>
                <p>
                  Incassi netti {euro(riepilogo.ricavi)} · Costi{" "}
                  {euro(riepilogo.costi)}
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label>
                Movimento
                <UniformSelect className={campo} name="tipo">
                  {tipiMovimento.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </UniformSelect>
              </label>
              <label>
                Data
                <Input
                  type="date"
                  name="giorno"
                  required
                  defaultValue={oggi}
                  max={oggi}
                  min={pratica?.data.slice(0, 10)}
                />
              </label>
            </div>
            <label>
              Importo IVA esclusa (€)
              <Input
                name="importo"
                required
                inputMode="decimal"
                placeholder="0,00"
              />
            </label>
            {errore && (
              <p role="alert" className="text-destructive">
                {errore}
              </p>
            )}
            <Button disabled={busy} className="w-full" variant="brand">
              {busy ? "Registrazione…" : "Registra movimento"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
