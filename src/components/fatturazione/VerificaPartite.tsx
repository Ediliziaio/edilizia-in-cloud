import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { formatCurrency } from "@/lib/formatters";
import {
  controllaRate,
  confrontaFornitori,
  type Debito,
  type Fonte,
} from "@/lib/finance/riscontriFornitori";
import type { leggiArchivio } from "@/lib/finance/distinteArchivio";

async function carica(company: string, anno: string) {
  const dal = /^\d{4}$/.test(anno) ? Number(anno) - 1 + "-10-01" : "1900-01-01";
  const [banca, prima, rate, usati] = await Promise.all([
    tutteLePagine((a, b) =>
      supabase
        .from("bank_transactions")
        .select(
          "id,description,counterparty_name,creditor_name,booking_date,amount,reconciliation_status,linked_cost_id,reconciled_at",
        )
        .eq("company_id", company)
        .eq("transaction_type", "debit")
        .eq("currency", "EUR")
        .gte("booking_date", dal)
        .order("id")
        .range(a, b),
    ),
    tutteLePagine((a, b) =>
      supabase
        .from("prima_nota_entries")
        .select(
          "id,description,entry_date,amount,supplier_id,auto_source,bank_transaction_id,scadenza_id",
        )
        .eq("company_id", company)
        .eq("direction", "uscita")
        .is("cost_id", null)
        .gte("entry_date", dal)
        .order("id")
        .range(a, b),
    ),
    tutteLePagine((a, b) =>
      supabase
        .from("rate_fornitori")
        .select("fattura_ricevuta_id,importo,scadenza,pagata_il,stato")
        .eq("company_id", company)
        .neq("stato", "stornata")
        .order("id")
        .range(a, b),
    ),
    tutteLePagine((a, b) =>
      supabase
        .from("bank_reconciliations")
        .select("transaction_id,prima_nota_id")
        .eq("company_id", company)
        .is("unmatched_at", null)
        .order("id")
        .range(a, b),
    ),
  ]);
  const ids = new Set(
    usati.flatMap((x) => [x.transaction_id, x.prima_nota_id]),
  );
  const fonti: Fonte[] = [];
  for (const b of banca)
    fonti.push({
      tipo: "Banca",
      id: b.id,
      nome: b.counterparty_name || b.creditor_name || "",
      testo: b.description ?? "",
      data: b.booking_date ?? undefined,
      importo: Math.abs(b.amount),
      vincolata: !!(
        ids.has(b.id) ||
        b.linked_cost_id ||
        b.reconciled_at ||
        !["pending", "suggestion", "unreconciled"].includes(
          b.reconciliation_status,
        )
      ),
    });
  for (const p of prima)
    fonti.push({
      tipo: "Prima nota",
      id: p.id,
      nome: "",
      fornitore: p.supplier_id,
      testo: [p.auto_source, p.description].filter(Boolean).join(" · "),
      data: p.entry_date,
      importo: Math.abs(p.amount),
      vincolata: !!(ids.has(p.id) || p.bank_transaction_id || p.scadenza_id),
    });
  const quote = new Map<string, number[]>();
  for (const r of rate) {
    const id = r.fattura_ricevuta_id;
    if (id && r.importo && r.stato === "da_pagare")
      quote.set(id, [...(quote.get(id) ?? []), r.importo]);
  }
  return { fonti, quote, avvisi: controllaRate(rate) };
}

interface Props {
  company: string;
  anno: string;
  debiti: Omit<Debito, "rate">[];
  note: Fonte[];
  apri: (id: string) => void;
}
export function VerificaPartite({ company, anno, debiti, note, apri }: Props) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [tipo, setTipo] = useState("");
  const [limite, setLimite] = useState(40);
  const [file, setFile] = useState<Awaited<ReturnType<typeof leggiArchivio>>>();
  const [errore, setErrore] = useState("");
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["riscontri-fornitori", company, anno],
    enabled: open,
    queryFn: () => carica(company, anno),
    gcTime: 0,
    refetchOnWindowFocus: true,
  });
  const righe = useMemo(
    () =>
      !open || !q.data
        ? []
        : confrontaFornitori(
            debiti.map((d) => ({ ...d, rate: q.data?.quote.get(d.id) ?? [] })),
            [...q.data.fonti, ...note, ...(file?.fonti ?? [])],
          ),
    [open, q.data, debiti, note, file],
  );
  const visibili = righe.filter(
    ({ debito: d, prove }) =>
      (!tipo ||
        (tipo === "Rate"
          ? q.data?.avvisi.has(d.id)
          : tipo === "Nessuno"
            ? !prove.length
            : prove.some((p) => p.fonte.tipo === tipo))) &&
      [d.nome, d.numero, ...prove.map((p) => p.fonte.testo)]
        .join(" ")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  function mostra(id: string) {
    setOpen(false);
    apri(id);
  }
  return (
    <>
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setOpen(true)}>
        Verifica pagamenti
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              Pagamenti da verificare ·{" "}
              {anno === "all" ? "Tutti gli anni" : anno}
            </DialogTitle>
            <DialogDescription>
              Confronto delle fatture aperte dell’anno, anche a scadenza futura.
              Controlla la causale e le quote già utilizzate. Nessun pagamento
              viene registrato qui.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {note.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer">
                  Note di credito da collegare ({note.length}) · anche storni
                  parziali
                </summary>
                {note
                  .filter((n) =>
                    [n.nome, n.testo]
                      .join(" ")
                      .toLowerCase()
                      .includes(term.trim().toLowerCase()),
                  )
                  .map((n) => (
                    <button
                      type="button"
                      className="block py-1 text-primary text-left"
                      key={n.id}
                      onClick={() => mostra(n.id)}
                    >
                      {n.nome} · {n.testo} · {formatCurrency(n.importo)} ·
                      Controlla riferimenti XML
                    </button>
                  ))}
              </details>
            )}
            <label className="block text-sm">
              Distinte Ri.Ba. · Excel, CSV o ZIP di tabelle
              <Input
                type="file"
                multiple
                accept=".xlsx,.xlsm,.csv,.zip"
                disabled={busy}
                onChange={async (ev) => {
                  const files = Array.from(ev.target.files ?? []);
                  ev.target.value = "";
                  if (!files.length) return;
                  setBusy(true);
                  setErrore("");
                  setFile(undefined);
                  try {
                    const { leggiArchivio } =
                      await import("@/lib/finance/distinteArchivio");
                    setFile(await leggiArchivio(files, company));
                    setTipo("Ri.Ba.");
                  } catch (e) {
                    setErrore(
                      e instanceof Error
                        ? e.message
                        : "Errore durante la lettura",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
            {file && (
              <div className="text-xs">
                {file.letti} tabelle · {file.fonti.length} righe positive
                <Button
                  size="sm"
                  variant="link"
                  onClick={() => {
                    setFile(undefined);
                    setTipo("");
                  }}
                >
                  Rimuovi file
                </Button>
                {file.avvisi.map((a, i) => (
                  <p key={i}>{a}</p>
                ))}
              </div>
            )}
            {errore && <p role="alert">{errore}</p>}
            <div className="flex flex-wrap gap-2">
              <Input
                className="flex-1 min-w-40"
                aria-label="Cerca riscontri"
                placeholder="Fornitore, numero o causale"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
              <select
                className="rounded border bg-background text-sm"
                aria-label="Fonte"
                value={tipo}
                onChange={(e) => setTipo(e.target.value)}
              >
                <option value="">Tutte le fonti</option>
                {["Ri.Ba.", "Banca", "Prima nota", "Nota di credito"].map(
                  (x) => (
                    <option key={x}>{x}</option>
                  ),
                )}
                <option value="Rate">Rate da ricontrollare</option>
                <option value="Nessuno">Senza riscontro</option>
              </select>
              <Button
                variant="outline"
                disabled={q.isFetching}
                onClick={() => void q.refetch()}
              >
                Aggiorna
              </Button>
            </div>
            {q.isError ? (
              <p role="alert">
                Dati incompleti. Riprova a caricare banca, rate e prima nota.
              </p>
            ) : q.isFetching || busy ? (
              <p>Lettura in corso…</p>
            ) : (
              <>
                <p className="text-sm">
                  {visibili.length} fatture · residuo{" "}
                  {formatCurrency(
                    visibili.reduce(
                      (s, r) => s + Math.round(r.debito.residuo * 100),
                      0,
                    ) / 100,
                  )}
                </p>
                {visibili.slice(0, limite).map(({ debito: d, prove }) => (
                  <section key={d.id} className="rounded-lg border p-3 text-sm">
                    <button
                      type="button"
                      className="text-left font-semibold text-primary"
                      onClick={() => mostra(d.id)}
                    >
                      {d.nome} · {d.numero} · {d.data} ·{" "}
                      {formatCurrency(d.residuo)}
                    </button>
                    {q.data?.avvisi.has(d.id) && (
                      <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                        {q.data.avvisi.get(d.id)}
                      </p>
                    )}
                    {d.pagata && (
                      <p>Data di pagamento presente con residuo aperto</p>
                    )}
                    {!prove.length && (
                      <p className="text-muted-foreground">
                        Nessun riscontro trovato nelle fonti caricate.
                      </p>
                    )}
                    {prove.map(({ fonte: f, motivi, key }) => (
                      <div key={key} className="mt-2 border-t pt-2 break-words">
                        <strong>
                          {f.tipo} · {f.nome} · {f.data}{" "}
                          {formatCurrency(f.importo)}
                        </strong>{" "}
                        {f.testo}
                        <p className="text-xs text-amber-800 dark:text-amber-300">
                          {motivi.join(" · ")}
                        </p>
                        {f.tipo === "Banca" && (
                          <Link
                            className="text-primary"
                            to={
                              "/azienda/tesoreria?tab=transazioni&movimento=" +
                              f.id
                            }
                          >
                            Controlla movimento
                          </Link>
                        )}
                        {f.tipo === "Nota di credito" && (
                          <button
                            className="text-primary"
                            onClick={() => mostra(f.id)}
                          >
                            Verifica storno
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                ))}
                {visibili.length > limite && (
                  <Button
                    variant="outline"
                    onClick={() => setLimite(limite + 40)}
                  >
                    Mostra altre
                  </Button>
                )}
              </>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}
