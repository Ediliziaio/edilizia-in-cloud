import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ClipboardCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePermissions } from "@/hooks/usePermissions";
import {
  useCollegaRigaFornitura,
  useControlloFornitureGenerale,
} from "@/hooks/useControlloFornitureGenerale";
import {
  riconciliaDdtDiretto,
  riconciliaRiga,
  valoreRigaFattura,
  type RigaOrdinata,
} from "@/lib/orders/generali/controlloForniture";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

type RigaRiconciliata = { r: RigaOrdinata; c: ReturnType<typeof riconciliaRiga> };
import { DdtSenzaOrdine } from "./DdtSenzaOrdine";
import { totaliQuadro } from "@/lib/orders/quadroPagamenti";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { formatCurrency } from "@/lib/formatters";
import { ExpensePaymentDialog } from "@/components/orders/ExpensePaymentDialog";
import { RiepilogoFatturaRicevuta } from "@/components/fatturazione/RiepilogoFatturaRicevuta";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export function RiconciliazioneGenerale({ riepilogo, commessaId, onApriPagamenti, onApriFase }: {
  riepilogo: RiepilogoGenerale;
  commessaId?: string;
  onApriPagamenti?: () => void;
  onApriFase?: (commessaId: string, faseId: string) => void;
}) {
  const t = useT();
  const euro = (n: number | null) => (n === null ? t("Da completare") : formatCurrency(n));
  const q = useControlloFornitureGenerale(riepilogo, commessaId);
  const collega = useCollegaRigaFornitura(riepilogo.generale.id);
  const p = usePermissions();
  const [soloProblemi, setSoloProblemi] = useState(false);
  const [costo, setCosto] = useState<string | null>(null);
  const [fatturaAperta, setFatturaAperta] = useState<string | null>(null);
  const companyId = useEffectiveCompanyId();
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  const tab = useTabellaAScelta<RigaRiconciliata>("cantiere_righe_ordine", [
    { chiave: "materiale", titolo: t("Commessa / ordine / materiale"), prima: true, classe: "p-3", valore: (x) => x.r.description },
    { chiave: "ordinato", titolo: t("Ordinato"), classe: "p-3", valore: (x) => x.c.ordinata },
    { chiave: "ricevuto", titolo: t("Ricevuto"), classe: "p-3", valore: (x) => x.c.ricevuta },
    { chiave: "da_ricevere", titolo: t("Da ricevere"), classe: "p-3", valore: (x) => (x.c.ricevutaCompleta ? Math.max(0, x.c.ordinata - x.c.ricevuta) : null) },
    { chiave: "fatturato", titolo: t("Fatturato netto"), classe: "p-3", valore: (x) => x.c.fatturato },
    { chiave: "documenti", titolo: t("Documenti e controlli"), classe: "p-3", valore: (x) => x.c.avvisi.length },
  ]);
  if (q.isError)
    return (
      <p role="alert">
        {t("Non riesco a leggere tutti i documenti.")}{" "}
        <Button variant="link" onClick={() => void q.refetch()}>
          {t("Riprova")}
        </Button>
      </p>
    );
  if (!q.data) return <Skeleton className="h-64 w-full" />;
  const d = q.data;
  const nomi = new Map([
    [riepilogo.generale.id, [t("Generale"), riepilogo.generale.codice].filter(Boolean).join(" · ")],
    ...riepilogo.figlie.map((f) => [f.id, f.codice ?? f.nome] as [string, string]),
  ]);
  const righe = d.righe.map((r) => ({ r, c: riconciliaRiga(r, d.consegne, d.fatture) }));
  const righeInAmbito = new Set(d.righe.map(r => r.id));
  const ddtsConOrdine = new Set(d.bolleConOrdine ?? []);
  for (const bolla of d.bolle) if (bolla.purchase_order_id) ddtsConOrdine.add(bolla.id);
  const visibili = soloProblemi ? righe.filter((x) => x.c.avvisi.length > 0) : righe;
  const pagamenti = d.quadri.map((x) => ({ ...x, totali: totaliQuadro(x.quadro) }))
    .filter(({ totali }) => totali.pagato !== 0 || totali.daPagare !== 0 || totali.impegnato !== 0);
  const diretti = d.bolle
    .filter((b) => !ddtsConOrdine.has(b.id))
    .map((bolla) => ({
      bolla,
      controllo: riconciliaDdtDiretto(bolla, d.consegne, d.fatture, d.legamiDdt),
    }));
  const nonAbbinate = d.consegne.filter(
    (c) =>
      !c.purchase_order_item_id && ddtsConOrdine.has(c.ddt_ricezione_id),
  ).length;
  const problemi =
    righe.filter((x) => x.c.avvisi.length).length + diretti.filter((x) => x.controllo.avvisi.length).length;
  const haDocumenti = righe.length > 0 || diretti.length > 0 || nonAbbinate > 0;
  const ambito = commessaId ? nomi.get(commessaId) : t("Tutta l’operazione");
  return (
    <section id="cantiere-controllo" className="space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="controllo-forniture">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="controllo-forniture" className="flex items-center gap-2 text-base font-semibold">
            <ClipboardCheck className="size-4 text-primary" aria-hidden="true" /> {t("Controllo forniture")}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">{t("{ambito} · Ordini, bolle e fatture collegate", { ambito: String(ambito ?? "") })}</p>
        </div>
        {onApriPagamenti && <Button size="sm" variant="ghost" onClick={onApriPagamenti}>
          {t("Costi e pagamenti")} <ArrowRight className="size-4" aria-hidden="true" />
        </Button>}
      </header>
      {!haDocumenti && <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        {t("Nessun ordine emesso né bolla da confrontare in questo ambito.")}
      </p>}
      {righe.length > 0 && <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["Ordinato", "impegnato"],
            ["Ricevuto al prezzo d’ordine", "maturato"],
            ["Fatturato abbinato", "fatturato"],
            ["Residuo ordini stimato", "residuoOrdine"],
          ] as const
        ).map(([titolo, campo]) => (
          <div key={campo} className="rounded-lg border bg-muted/25 p-3">
            <p className="text-xs text-muted-foreground">{t(titolo)}</p>
            <p className="text-xl font-semibold">
              {euro(
                righe.some((x) => x.c[campo] === null)
                  ? null
                  : righe.reduce((s, x) => s + (x.c[campo] ?? 0), 0),
              )}
            </p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t("Importi al netto IVA. Il ricevuto è valorizzato al prezzo d’ordine. Il residuo sottrae il fatturato netto abbinato a ogni riga, senza compensare le eccedenze tra righe. Verifica gli abbinamenti prima di usarlo.")}</p>
      </>}
      {haDocumenti && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={soloProblemi} onChange={(e) => setSoloProblemi(e.target.checked)} />
        {t("Solo righe da controllare ({n})", { n: problemi })}
      </label>}
      {nonAbbinate > 0 && (
        <p role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-950">
          {t("{n} righe di bolle non sono abbinate a una riga d'ordine. Apri la bolla per completare il collegamento; non sono considerate consegne a valore zero.", { n: nonAbbinate })}
        </p>
      )}
      {righe.length > 0 && <div className="flex justify-end max-sm:hidden"><SceltaColonne colonne={tab.scelta} /></div>}
      {righe.length > 0 && <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm" aria-label={t("Righe d’ordine e consegne")}>
          <thead className="bg-muted text-left">
<tr>{tab.teste()}</tr>
          </thead>
          <tbody className="divide-y">
            {tab.ordina(visibili).map(({ r, c }) => {
              const o = d.ordini.find((o) => o.id === r.purchase_order_id);
              const fase = r.order_item_id ? d.fasiPerMateriale?.[r.order_item_id] : undefined;
              return (
                <tr key={r.id}>
                  {tab.celle({
                    materiale: (
                      <td className="p-3">
                        <span className="block text-xs text-muted-foreground">{nomi.get(o?.order_id ?? "")}</span>
                        <Link
                          className="text-primary underline"
                          to={`/azienda/ordini-acquisto/${r.purchase_order_id}`}
                        >
                          {o?.oda_number ?? t("Ordine")}
                        </Link>
                        <p>{r.description}</p>
                        {fase && onApriFase && <button type="button" className="mt-1 block text-left text-xs text-primary hover:underline"
                          onClick={() => onApriFase(fase.order_id, fase.id)}>{fase.name}</button>}
                      </td>
                    ),
                    ordinato: (
                      <td className="p-3 tabular-nums">{c.ordinata}</td>
                    ),
                    ricevuto: (
                      <td className="p-3 tabular-nums">{c.ricevuta}</td>
                    ),
                    da_ricevere: (
                      <td className="p-3 tabular-nums">{c.ricevutaCompleta ? Math.max(0, c.ordinata - c.ricevuta).toLocaleString(intlCampo()) : t("Da verificare")}</td>
                    ),
                    fatturato: (
                      <td className="p-3 tabular-nums">{euro(c.fatturato)}</td>
                    ),
                    documenti: (
                      <td className="space-y-1 p-3">
                        {c.bolle.map((id) => (
                          <Link
                            key={id}
                            className="mr-2 inline-block text-primary underline"
                            to={`/azienda/ddt/${id}`}
                          >
                            Bolla {d.bolle.find((b) => b.id === id)?.numero_ddt}
                          </Link>
                        ))}
                        {c.fatture.map((id) => (
                          <button
                            key={id}
                            className="mr-2 inline-block text-primary underline"
                            onClick={() => setFatturaAperta(id)}
                          >
                            {t("Fattura {numero}", { numero: d.fatture.find((f) => f.id === id)?.numero_fattura ?? "" })}
                          </button>
                        ))}
                        {c.avvisi.map((a) => (
                          <p key={a} className="text-xs text-amber-800">
                            {a}
                          </p>
                        ))}
                      </td>
                    ),
                  })}
                </tr>
              );
            })}
            {!visibili.length && (
              <tr>
                <td colSpan={tab.quante} className="p-4 text-muted-foreground">
                  {t("Nessuna anomalia nelle righe d’ordine lette.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>}
      <DdtSenzaOrdine
        righe={diretti}
        nomi={nomi}
        soloProblemi={soloProblemi}
        onApriFattura={setFatturaAperta}
      />
      {d.fattureConOrdine.length > 0 && <details className="generale-freccia-apribile rounded-lg border p-4">
        <summary className="cursor-pointer font-medium">
          {t(d.fattureConOrdine.length === 1 ? "Collega le righe delle fatture agli ordini (1 documento)" : "Collega le righe delle fatture agli ordini ({n} documenti)", { n: d.fattureConOrdine.length })}
        </summary>
        <p className="my-3 text-xs text-muted-foreground">
          {t("L'abbinamento è esplicito: descrizioni simili non spostano automaticamente i costi. Il pagamento resta sul documento, senza ripartizioni per riga inventate.")}
        </p>
        {d.fattureConOrdine.map((f) => (
          <div key={f.id} className="mb-4 space-y-2 border-t pt-3">
            <button className="font-medium text-primary underline" onClick={() => setFatturaAperta(f.id)}>
              {t("Fattura {numero}", { numero: f.numero_fattura })}
            </button>
            {(Array.isArray(f.righe) ? f.righe : []).map((r, i) => (
              <label key={i} className="grid items-center gap-2 text-sm sm:grid-cols-2">
                <span>
                  {r.descrizione || t("Riga {n}", { n: i + 1 })} · {euro(valoreRigaFattura(r))}
                </span>
                {r.purchase_order_item_id && !righeInAmbito.has(r.purchase_order_item_id) ? (
                  <span className="text-xs text-muted-foreground">{t("Collegata fuori dall’ambito selezionato")}</span>
                ) : <UniformSelect
                  aria-label={t("Riga ordine per fattura {numero} riga {n}", { numero: f.numero_fattura, n: i + 1 })}
                  className="h-10 rounded border bg-background px-2"
                  disabled={!(p.canEditOrders && p.canViewBilling) || collega.isPending}
                  value={r.purchase_order_item_id ?? ""}
                  onChange={(e) =>
                    collega.mutate(
                      { fattura: f, indice: i, rigaId: e.target.value || null },
                      { onError: (e) => toast.error(e.message) },
                    )
                  }
                >
                  <option value="">{t("Da abbinare")}</option>
                  {d.righe
                    .filter(
                      (x) =>
                        (!f.purchase_order_id || x.purchase_order_id === f.purchase_order_id) &&
                        (!f.fornitore_id ||
                          d.ordini.find((o) => o.id === x.purchase_order_id)?.supplier_id === f.fornitore_id),
                    )
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {d.ordini.find((o) => o.id === x.purchase_order_id)?.oda_number} · {x.description}
                      </option>
                    ))}
                </UniformSelect>}
              </label>
            ))}
          </div>
        ))}
      </details>}
      {(pagamenti.length > 0 || d.fatture.some(f => f.company_cost_id)) && <div className="rounded-lg border p-4">
        <h3 className="font-medium">{t("Pagamenti · IVA inclusa")}</h3>
        <div className="mt-3 space-y-2">
          {pagamenti.map((x) => (
            <div key={x.orderId} className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm">
              <span>{nomi.get(x.orderId)}{x.totali.pagamentoScaduto > 0 && <strong className="ml-2 text-destructive">
                {t("Di cui scaduto {importo}", { importo: euro(x.totali.pagamentoScaduto) })}
              </strong>}</span>
              <span>
                {t("Pagato {pagato} · da pagare {daPagare} · ordinato senza fattura {impegnato}", { pagato: euro(x.totali.pagato), daPagare: euro(x.totali.daPagare), impegnato: euro(x.totali.impegnato) })}
              </span>
            </div>
          ))}
        </div>
        {d.fatture
          .filter((f) => f.company_cost_id)
          .map((f) => (
            <Button key={f.id} variant="link" onClick={() => setCosto(f.company_cost_id)}>
              {t("Pagamenti fattura {numero}", { numero: f.numero_fattura })}
            </Button>
          ))}
      </div>}
      {costo && (
        <ExpensePaymentDialog
          costId={costo}
          onClose={() => {
            setCosto(null);
            void q.refetch();
          }}
        />
      )}
      <RiepilogoFatturaRicevuta
        fatturaId={fatturaAperta}
        companyId={companyId}
        onClose={() => {
          setFatturaAperta(null);
          void q.refetch();
        }}
      />
    </section>
  );
}
