import { ElencoTelefono, RigaElenco, StatoRiga, note } from "@/components/shared/ElencoTelefono";
import { useMemo, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, FileText, Inbox, Search, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { getScadenzaInfo } from "@/lib/fatturazione/filtriDocumenti";
import { cn } from "@/lib/utils";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import type { DocumentoFiscale } from "@/types/fatturazione";
import { PROVIDER_LABELS, SegnaPagataImportataDialog, residuoImportata, useIntegrazioneFatture } from "./GestionaleEsterno";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Le schede dell'hub fatture per chi fattura con un altro programma, quando il dato
 * nativo non c'è: i clienti e gli incassi vengono dalle fatture importate, il cassetto
 * SDI lo tiene il gestionale. Stessa struttura delle schede native, niente creazione.
 */

interface ClienteImportato {
  chiave: string;
  ragione_sociale: string | null;
  partita_iva: string | null;
  codice_fiscale: string | null;
  comune: string | null;
  fatture: number;
  note_credito: number;
  fatturato: number;
  residuo_lordo: number;
  ultima_fattura: string | null;
}

const PER_PAGINA = 30;

/** Clienti fiscali di chi importa: uno per P.IVA (poi CF, poi nome), con fatturato e residuo. */
export function ClientiFiscaliImportatiTable() {
  const t = useT();
  const telefono = useIsMobile();
  const companyId = useEffectiveCompanyId();
  const navigate = useNavigate();
  const [cerca, setCerca] = useState("");
  const [pagina, setPagina] = useState(0);

  const { data = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["clienti-fiscali-importati", companyId],
    enabled: !!companyId,
    queryFn: async () => (await tutteLePagine((from, to) => supabase
      .from("clienti_fiscali_importati" as never)
      .select("chiave, ragione_sociale, partita_iva, codice_fiscale, comune, fatture, note_credito, fatturato, residuo_lordo, ultima_fattura")
      .eq("company_id", companyId!)
      .order("fatturato", { ascending: false })
      .order("chiave", { ascending: true })
      .range(from, to))) as unknown as ClienteImportato[],
  });

  const filtrati = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    if (!q) return data;
    return data.filter((c) => [c.ragione_sociale, c.partita_iva, c.codice_fiscale, c.comune].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [data, cerca]);
  const pagine = Math.max(1, Math.ceil(filtrati.length / PER_PAGINA));
  const visibili = filtrati.slice(pagina * PER_PAGINA, pagina * PER_PAGINA + PER_PAGINA);

  const pagineSotto = pagine > 1 && (
    <div className="flex items-center justify-between border-t p-3 text-xs text-muted-foreground">
      <span>{t("{n} clienti · pagina {pagina} di {pagine}", { n: filtrati.length, pagina: pagina + 1, pagine: String(pagine ?? "") })}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>{t("Indietro")}</Button>
        <Button variant="outline" size="sm" disabled={pagina >= pagine - 1} onClick={() => setPagina(pagina + 1)}>{t("Avanti")}</Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <BarraElenco label={t("Clienti fiscali")}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => { setCerca(e.target.value); setPagina(0); }} placeholder={t("Cerca nome, P.IVA, CF…")} aria-label={t("Cerca clienti fiscali")} className="h-8 pl-8 text-xs" />
        </div>
        <OperationalHelp>{t("Dalle fatture importate dal tuo gestionale: si aggiornano a ogni sincronizzazione.")}</OperationalHelp>
      </BarraElenco>
      {isLoading ? (
        <div className="space-y-2"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
      ) : isError ? (
        <div role="alert" className="flex items-center gap-3 rounded-xl border p-4 text-sm">
          {t("Clienti non disponibili adesso.")}
          <Button variant="outline" size="sm" onClick={() => void refetch()}>{t("Riprova")}</Button>
        </div>
      ) : filtrati.length === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground">
          {cerca ? t("Nessun cliente con questa ricerca.") : t("Nessun cliente: compariranno con le prime fatture importate.")}
        </div>
      ) : telefono ? (
        <ElencoTelefono etichetta={t("Clienti fiscali")}>
          {visibili.map((c) => (
            <RigaElenco key={c.chiave} titolo={c.ragione_sociale ?? "—"}
              onApri={() => navigate(`/azienda/documenti?cerca=${encodeURIComponent(c.partita_iva ?? c.codice_fiscale ?? c.ragione_sociale ?? "")}`)}
              nota={note(c.partita_iva ?? c.codice_fiscale, c.comune)}
              altraNota={note(t(c.fatture === 1 ? "{n} fattura" : "{n} fatture", { n: c.fatture }), c.note_credito > 0 && `${c.note_credito} NC`, c.ultima_fattura && `${t("Ultima fattura")} ${formatDateShort(c.ultima_fattura)}`)}
              valore={formatCurrency(Number(c.fatturato))}
              stato={Number(c.residuo_lordo) > 0 ? <StatoRiga tono="arancio">{t("Da incassare")} {formatCurrency(Number(c.residuo_lordo))}</StatoRiga> : null} />
          ))}
          {pagine > 1 && <li>{pagineSotto}</li>}
        </ElencoTelefono>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="p-3 text-left font-medium">{t("Cliente")}</th>
                <th className="p-3 text-left font-medium">{t("P.IVA / CF")}</th>
                <th className="p-3 text-right font-medium">{t("Fatturato")}</th>
                <th className="p-3 text-right font-medium">{t("Da incassare")}</th>
                <th className="p-3 text-right font-medium">{t("N. fatture")}</th>
                <th className="p-3 text-left font-medium">{t("Ultima fattura")}</th>
              </tr>
            </thead>
            <tbody>
              {visibili.map((c) => (
                <tr
                  key={c.chiave}
                  className="cursor-pointer border-b hover:bg-muted/30"
                  title={t("Vedi le sue fatture")}
                  onClick={() => navigate(`/azienda/documenti?cerca=${encodeURIComponent(c.partita_iva ?? c.codice_fiscale ?? c.ragione_sociale ?? "")}`)}
                >
                  <td className="p-3">
                    <div className="font-medium">{c.ragione_sociale ?? "—"}</div>
                    {c.comune && <div className="text-xs text-muted-foreground">{c.comune}</div>}
                  </td>
                  <td className="p-3 font-mono text-xs">{c.partita_iva ?? c.codice_fiscale ?? "—"}</td>
                  <td className="p-3 text-right tabular-nums">{formatCurrency(Number(c.fatturato))}</td>
                  <td className={cn("p-3 text-right tabular-nums", Number(c.residuo_lordo) > 0 && "font-medium text-amber-700")}>{Number(c.residuo_lordo) > 0 ? formatCurrency(Number(c.residuo_lordo)) : "—"}</td>
                  <td className="p-3 text-right tabular-nums">{c.fatture}{c.note_credito > 0 && <span className="text-xs text-muted-foreground"> + {c.note_credito} NC</span>}</td>
                  <td className="p-3 text-xs">{c.ultima_fattura ? formatDateShort(c.ultima_fattura) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {pagineSotto}
        </div>
      )}
    </div>
  );
}

interface IncassoImportato {
  id: string;
  amount: number;
  payment_date: string;
  payment_method: string | null;
  invoices: { invoice_number: string | null; client_company_name: string | null } | null;
}

const METODO_LABEL: Record<string, string> = { bank_transfer: "Bonifico", bonifico: "Bonifico", cash: "Contanti", card: "Carta", check: "Assegno", riba: "RiBa", other: "Altro" };

/**
 * Registro incassi di chi importa: cosa resta da incassare e gli incassi registrati.
 *
 * Con `soloSeCeNe` sta sotto il registro nativo, per chi è passato a fatturare
 * qui: lo storico degli incassi resta nelle importate, e senza questa sezione
 * il registro del giorno del passaggio è vuoto. Se di importate non c'è niente
 * (azienda sempre nativa) non mostra nulla.
 */
export function RegistroIncassiImportate({ soloSeCeNe = false }: { soloSeCeNe?: boolean }) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const [daSegnare, setDaSegnare] = useState<DocumentoFiscale | null>(null);
  const anno = new Date().getFullYear();

  const aperte = useQuery({
    queryKey: ["incassi-importate", "aperte", companyId],
    enabled: !!companyId,
    queryFn: async () => (await tutteLePagine((from, to) => supabase
      .from("documenti_fiscali_elenco_con_importate" as never)
      .select("id, company_id, origine, external_provider, tipo, numero, data_emissione, data_scadenza, cliente_snapshot, elenco_cliente, stato, totale_documento, totale_da_pagare, importo_pagato, deleted_at")
      .eq("company_id", companyId!)
      .eq("origine", "importata")
      .is("deleted_at", null)
      .in("stato", ["emessa", "parzialmente_pagata"])
      .not("tipo", "in", "(nota_credito,proforma)")
      .order("data_scadenza", { ascending: true, nullsFirst: false })
      .order("id", { ascending: true })
      .range(from, to))) as unknown as (DocumentoFiscale & { elenco_cliente: string | null })[],
  });

  const incassi = useQuery({
    queryKey: ["incassi-importate", "registrati", companyId, anno],
    enabled: !!companyId,
    queryFn: async () => (await tutteLePagine((from, to) => supabase
      .from("invoice_payments")
      .select("id, amount, payment_date, payment_method, invoices(invoice_number, client_company_name)")
      .eq("company_id", companyId!)
      .gte("payment_date", `${anno}-01-01`)
      .order("payment_date", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to))) as unknown as IncassoImportato[],
  });

  const daIncassare = useMemo(() => (aperte.data ?? []).filter((d) => residuoImportata(d) > 0), [aperte.data]);
  // Telefono: 30 righe per elenco, poi «Mostra altri» (185 incassi tutti in pagina: 10.000px).
  const telefono = useIsMobile(640);
  const [quanteDa, setQuanteDa] = useState(30);
  const [quanteInc, setQuanteInc] = useState(30);
  const taglia = <T,>(xs: T[], n: number) => (telefono ? xs.slice(0, n) : xs);
  const kpi = useMemo(() => {
    let residuo = 0, scaduto = 0;
    for (const d of daIncassare) {
      const r = residuoImportata(d);
      residuo += r;
      if (getScadenzaInfo(d)?.scaduta) scaduto += r;
    }
    const incassato = (incassi.data ?? []).reduce((s, p) => s + Number(p.amount ?? 0), 0);
    return { residuo, scaduto, incassato };
  }, [daIncassare, incassi.data]);

  // Niente sezione vuota sotto il registro nativo: si attende la risposta e, se
  // di importate non c'è niente, non si mostra nulla.
  if (soloSeCeNe && (aperte.isLoading || incassi.isLoading
      || (daIncassare.length === 0 && (incassi.data ?? []).length === 0))) return null;

  return (
    <div className="space-y-3">
      {soloSeCeNe && (
        <div className="border-t pt-3">
          <h2 className="text-sm font-semibold">{t("Fatture emesse col gestionale precedente")}</h2>
          <p className="text-xs text-muted-foreground">{t("Lo storico degli incassi: resta qui, non si mescola con quello nuovo.")}</p>
        </div>
      )}
      {telefono ? (
        <KpiMobili voci={[
          { label: t("Incassato {anno}", { anno: String(anno ?? "") }), valore: formatCurrency(kpi.incassato), tono: "text-[color:var(--blu)]" },
          { label: t("Da incassare"), valore: formatCurrency(kpi.residuo), tono: "text-[color:var(--blu)]" },
          { label: t("Scaduto"), valore: formatCurrency(kpi.scaduto), tono: kpi.scaduto > 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]" },
        ]} />
      ) : (
        <OperationalSummary compatto fascia label={t("Registro incassi")} title={t("Riepilogo")} icon={Wallet}>
          <OperationalSummaryMetric label={t("Incassato {anno}", { anno: String(anno ?? "") })} value={formatCurrency(kpi.incassato)} tone="blue" />
          <OperationalSummaryMetric label={t("Da incassare")} value={formatCurrency(kpi.residuo)} tone="blue" />
          <OperationalSummaryMetric label={t("Scaduto")} value={formatCurrency(kpi.scaduto)} tone="orange" />
        </OperationalSummary>
      )}

      <section className="rounded-xl border bg-card">
        <header className="flex items-center gap-2 border-b px-4 py-3 max-sm:px-3 max-sm:py-2">
          <Wallet className="h-4 w-4 text-muted-foreground max-sm:hidden" />
          <h2 className="text-sm font-semibold">{t("Da incassare")}</h2>
          <span className="text-xs text-muted-foreground">{daIncassare.length}</span>
        </header>
        {aperte.isLoading ? (
          <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
        ) : aperte.isError ? (
          <p className="p-4 text-sm text-destructive">{t("Non riesco a caricare le fatture aperte. Riprova tra poco.")}</p>
        ) : daIncassare.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">{t("Nessuna fattura da incassare.")}</p>
        ) : (
          <ul className="divide-y">
            {taglia(daIncassare, quanteDa).map((d) => {
              const scad = getScadenzaInfo(d);
              return (
                <li key={d.id} className="flex items-center gap-3 px-4 py-2.5 max-sm:gap-2 max-sm:px-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium max-sm:text-[13px]">{d.elenco_cliente ?? "—"}</div>
                    <div className="break-words text-xs text-muted-foreground max-sm:text-[11px]">
                      {d.numero} · {formatDateShort(d.data_emissione)}
                      {scad?.scaduta && <>{" · "}<span className="whitespace-nowrap font-medium text-destructive">{t("scaduta da {giorni} gg", { giorni: String(scad.giorni ?? "") })}</span></>}
                      {scad && !scad.scaduta && scad.urgente && <span className="text-amber-600">{" · "}{t("scade in {giorni} gg", { giorni: String(scad.giorni ?? "") })}</span>}
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-sm font-semibold tabular-nums max-sm:text-[13px]">{formatCurrency(residuoImportata(d))}</div>
                  <Button variant="outline" size="sm" className="shrink-0 gap-1.5 max-sm:h-8 max-sm:w-8 max-sm:px-0" aria-label={t("Registra incasso fattura {numero}", { numero: String(d.numero ?? "") })} onClick={() => setDaSegnare(d)}>
                    <CreditCard className="h-4 w-4" /><span className="max-sm:hidden">{t("Incassa")}</span>
                  </Button>
                </li>
              );
            })}
            {telefono && daIncassare.length > quanteDa && (
              <li><button type="button" onClick={() => setQuanteDa((n) => n + 30)} className="w-full px-3 py-2.5 text-sm font-medium text-primary">Mostra altre ({daIncassare.length - quanteDa})</button></li>
            )}
          </ul>
        )}
      </section>

      <section className="rounded-xl border bg-card">
        <header className="flex items-center gap-2 border-b px-4 py-3 max-sm:px-3 max-sm:py-2">
          <h2 className="text-sm font-semibold">{t("Incassi registrati nel {anno}", { anno: String(anno ?? "") })}</h2>
          <span className="text-xs text-muted-foreground">{incassi.data?.length ?? 0}</span>
        </header>
        {incassi.isLoading ? (
          <div className="space-y-2 p-4"><Skeleton className="h-10" /></div>
        ) : incassi.isError ? (
          <p className="p-4 text-sm text-destructive">{t("Non riesco a caricare gli incassi. Riprova tra poco.")}</p>
        ) : (incassi.data ?? []).length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">{t("Nessun incasso registrato quest'anno in Edilizia in Cloud. Le fatture segnate pagate nel gestionale risultano già «Pagata» nell'elenco.")}</p>
        ) : (
          <ul className="divide-y">
            {taglia(incassi.data ?? [], quanteInc).map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 max-sm:px-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium max-sm:text-[13px]">{p.invoices?.client_company_name ?? "—"}</div>
                  <div className="truncate text-xs text-muted-foreground max-sm:text-[11px]">
                    {p.invoices?.invoice_number ?? "—"} · {formatDateShort(p.payment_date)} · {METODO_LABEL[p.payment_method ?? ""] ?? p.payment_method ?? "—"}
                  </div>
                </div>
                <div className="shrink-0 text-sm font-semibold tabular-nums text-emerald-700 max-sm:text-[13px]">{formatCurrency(Number(p.amount))}</div>
              </li>
            ))}
            {telefono && (incassi.data?.length ?? 0) > quanteInc && (
              <li><button type="button" onClick={() => setQuanteInc((n) => n + 30)} className="w-full px-3 py-2.5 text-sm font-medium text-primary">Mostra altri ({(incassi.data?.length ?? 0) - quanteInc})</button></li>
            )}
          </ul>
        )}
      </section>

      {companyId && <SegnaPagataImportataDialog fattura={daSegnare} companyId={companyId} onClose={() => setDaSegnare(null)} />}
    </div>
  );
}

/** Il cassetto SDI di chi fattura con un altro programma: gli invii li fa il gestionale. */
export function CassettoSdiEsterno() {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const { data: integration } = useIntegrazioneFatture(companyId);
  const gestionale = integration ? (PROVIDER_LABELS[integration.provider] ?? integration.provider) : t("il tuo gestionale");
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("Le fatture le trasmette allo SDI {gestionale}: invii, ricevute e scarti si controllano lì. Qui arrivano le fatture già emesse e quelle dei fornitori.", { gestionale: String(gestionale ?? "") })}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link to="/azienda/documenti" className="flex items-center gap-3 rounded-xl border bg-card p-4 hover:bg-muted/40">
          <FileText className="h-5 w-5 text-orange-500" />
          <div><p className="text-sm font-semibold">{t("Fatture emesse")}</p><p className="text-xs text-muted-foreground">{t("Importate da {gestionale}", { gestionale: String(gestionale ?? "") })}</p></div>
        </Link>
        <Link to="/azienda/documenti/fatture-ricevute" className="flex items-center gap-3 rounded-xl border bg-card p-4 hover:bg-muted/40">
          <Inbox className="h-5 w-5 text-sky-600" />
          <div><p className="text-sm font-semibold">{t("Fatture ricevute")}</p><p className="text-xs text-muted-foreground">{t("Dai fornitori, con l'XML originale")}</p></div>
        </Link>
      </div>
    </div>
  );
}
