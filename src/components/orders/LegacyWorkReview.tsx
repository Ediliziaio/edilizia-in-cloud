import { toast } from "sonner";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/formatters";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { OfficeSelect } from "./OfficeSelect";
import { RigaApribile } from "@/components/ui/riga-apribile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export interface LegacyWorkRow {
  id: string;
  name: string;
  quantity: number;
  unit_price: number | null;
  discount_percent?: number | null;
  natura_riga?: string;
  supplier_id?: string | null;
  stock_item_id?: string | null;
  purchase_price?: number | null;
  status: string;
  gruppo_id?: string | null;
  origine_materiale?: string | null;
}
export function LegacyWorkReviewForm({
  items,
  onSave,
  showAmounts = true,
}: {
  items: LegacyWorkRow[];
  showAmounts?: boolean;
  onSave: (ids: string[], kind: string) => Promise<void>;
}) {
  const t = useT();
  const [selected, setSelected] = useState<string[]>([]),
    [kind, setKind] = useState("lavorazione"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const rows = items.filter(
    (i) =>
      (i.natura_riga && i.natura_riga !== "materiale") ||
      // Un bene su misura nasce senza fornitore né costo: non è una riga storica da classificare.
      // E nemmeno l'articolo appena preparato col prezzo da definire: chi l'ha creato ha già detto che è un materiale.
      (!i.gruppo_id &&
        !i.origine_materiale &&
        !i.supplier_id &&
        !i.stock_item_id &&
        !Number(i.purchase_price) &&
        i.status === "da_ordinare"),
  );
  if (!rows.length) return null;
  return (
    <details className="rounded-xl border bg-card px-4 py-3">
      <RigaApribile className="text-sm font-medium">
        <span>{t("Rivedi le righe storiche: lavorazioni o materiali")}</span>
        <span className="ml-2 inline-block rounded-full bg-orange-50 px-2 py-0.5 text-xs tabular-nums text-orange-800">{rows.length}</span>
      </RigaApribile>
      <p className="my-3 text-sm text-muted-foreground">
        {t("Le vecchie righe possono contenere una lavorazione completa, anche con fornitura e posa. Seleziona solo quelle da riclassificare. Descrizioni, quantità e prezzi restano originali: il testo non viene usato per ricalcolare gli importi.")}
      </p>
      <Button
        variant="outline"
        className="mb-3 min-h-11"
        disabled={busy}
        onClick={() =>
          setSelected(
            selected.length === rows.length ? [] : rows.map((i) => i.id),
          )
        }
      >
        {selected.length === rows.length
          ? t("Deseleziona tutte")
          : t("Seleziona tutte le righe da verificare")}
      </Button>
      <div className="space-y-2">
        {rows.map((i, n) => (
          <div key={i.id} className="rounded-lg border p-3">
            <label className="flex items-start gap-3">
              <input
                className="mt-1"
                type="checkbox"
                aria-label={t("Seleziona riga {n}", { n: n + 1 })}
                checked={selected.includes(i.id)}
                disabled={busy}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, i.id]
                      : selected.filter((id) => id !== i.id),
                  )
                }
              />
              <span className="min-w-0 break-words text-sm font-medium">
                {i.name.split(/\s{2,}/)[0]}
                <span className="block font-normal text-muted-foreground">
                  {t(i.natura_riga ?? "materiale")}
                  {showAmounts && (
                    <>
                      {" "}
                      ·{" "}
                      {formatCurrency(
                        i.quantity *
                          Number(i.unit_price ?? 0) *
                          (1 - Number(i.discount_percent ?? 0) / 100),
                      )}{" "}
                      · {t("valore originale")}
                    </>
                  )}
                </span>
              </span>
            </label>
            <details className="mt-2 text-sm">
              <RigaApribile className="justify-start text-muted-foreground">{t("Descrizione originale")}</RigaApribile>
              <p className="mt-2 whitespace-pre-wrap break-words">{i.name}</p>
            </details>
          </div>
        ))}
      </div>
      <label className="mt-3 block text-sm">
        {t("Classifica le righe selezionate")}
        <OfficeSelect
          className="mt-1 min-h-11"
          label={t("Natura delle righe")}
          value={kind}
          disabled={busy}
          onValueChange={setKind}
          options={[
            { value: "lavorazione", label: t("Lavorazioni → fasi del cantiere") },
            { value: "descrizione", label: t("Descrizioni → nessun acquisto") },
            { value: "materiale", label: t("Materiali → acquisti") },
          ]}
        />
      </label>
      <p className="my-3 text-sm">
        {t("Le righe diventate lavorazioni compaiono nelle fasi, non tra gli articoli da ordinare. Righe con acquisti, pagamenti o magazzino collegati richiedono una verifica e vengono protette.")}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        className="min-h-11"
        disabled={busy || !selected.length}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await onSave(selected, kind);
            setSelected([]);
          } catch (e) {
            setError(
              e instanceof Error ? e.message : t("Operazione non riuscita."),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy
          ? t("Aggiornamento…")
          : t("Conferma classificazione ({n})", { n: selected.length })}
      </Button>
    </details>
  );
}
export function LegacyWorkReview({
  items,
  orderId,
  companyId,
  showAmounts,
}: {
  items: LegacyWorkRow[];
  orderId: string;
  companyId: string;
  showAmounts: boolean;
}) {
  const qc = useQueryClient();
  const t = useT();
  if (items.length && items.every((item) => item.natura_riga === undefined)) {
    return (
      <section className="rounded-xl border bg-background p-4" role="status">
        <h3 className="font-semibold">{t("Righe storiche di commessa")}</h3>
        <p className="text-sm text-muted-foreground">
          {t("La riclassificazione in lavorazioni richiede l’aggiornamento del database. Le righe originali restano visibili e non sono state modificate.")}
        </p>
      </section>
    );
  }
  return (
    <LegacyWorkReviewForm
      items={items}
      showAmounts={showAmounts}
      onSave={async (ids, kind) => {
        const { data, error } = await (supabase as any).rpc(
          "riclassifica_righe_storiche",
          {
            p_company_id: companyId,
            p_order_id: orderId,
            p_item_ids: ids,
            p_natura: kind,
            p_expected: items.filter((i) => ids.includes(i.id)),
          },
        );
        if (error) throw new Error(error.message);
        for (const key of [
          "order-items",
          "order-items-materials",
          "orders",
          "order-phases-economics",
          "order-work-phases",
          "order_work_phases",
          "order-overview-counts",
          "order-conteggi-viste",
        ])
          void qc.invalidateQueries({ queryKey: [key] });
        refreshWorkQueries(qc, orderId, companyId);
        toast.success(
          Number(data) > 0
            ? t("{n} righe riclassificate. Importi originali conservati.", { n: data })
            : t("La classificazione era già aggiornata."),
        );
      }}
    />
  );
}
