import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { SupplierSelect } from "@/components/orders/SupplierSelect";
import { useArticoliMagazzinoAuthorization } from "@/hooks/useArticoliMagazzinoAuthorization";
import { useMagazzinoAuthorization } from "@/hooks/useMagazzinoAuthorization";
import { usePermissions } from "@/hooks/usePermissions";
import { useCodiciFornitori } from "@/hooks/warehouse/useCodiciFornitori";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { StockItem } from "@/types/warehouse";

export function CodiciFornitori({ item }: { item: StockItem }) {
  const t = useT();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const permessi = usePermissions();
  const magazzino = useMagazzinoAuthorization();
  const articoli = useArticoliMagazzinoAuthorization();
  const modifica = magazzino.catalogo && articoli.crea && !permessi.solaLettura;
  const [fornitore, setFornitore] = useState(item.supplier_id ?? undefined);
  const [codice, setCodice] = useState("");
  const codici = useCodiciFornitori(item.company_id, modifica || (magazzino.read && articoli.read), item.id);
  const aggiorna = () => Promise.all([
    qc.invalidateQueries({ queryKey: ["warehouse-codici", item.company_id] }),
    qc.invalidateQueries({ queryKey: ["ddt-consegna-articoli"] }),
    qc.invalidateQueries({ queryKey: ["ddt-ricezione", "conferma-in-blocco"] }),
  ]);
  const salva = useMutation({
    mutationFn: async (id: string | null) => {
      if (!modifica) throw new Error();
      const tabella = supabase.from("warehouse_supplier_codes");
      if (id) {
        const { error } = await tabella.delete().eq("company_id", item.company_id)
          .eq("stock_id", item.id).eq("id", id).select("id").single();
        if (error) throw error;
      } else {
        if (!fornitore || !codice.trim()) throw new Error();
        const { error } = await tabella.insert({
          company_id: item.company_id, stock_id: item.id, supplier_id: fornitore, code: codice.trim(),
        });
        if (error) throw error;
      }
    },
    onSuccess: async (_, id) => {
      if (!id) setCodice("");
      await aggiorna();
      toast.success(id ? t("Collegamento rimosso") : t("Codice collegato"));
    },
    onError: (e) => toast.error("code" in e && e.code === "23505"
      ? t("Codice già collegato per questo fornitore. Cercalo nelle giacenze.")
      : t("Impossibile aggiornare il codice fornitore")),
  });
  const stato = useMutation({
    mutationFn: async (r: { id: string; attivo: boolean }) => {
      if (!modifica) throw new Error();
      const { error } = await supabase.from("warehouse_supplier_codes").update({ attivo: r.attivo })
        .eq("company_id", item.company_id).eq("stock_id", item.id).eq("id", r.id).select("id").single();
      if (error) throw error;
    },
    onSuccess: async (_, r) => {
      await aggiorna();
      toast.success(r.attivo ? t("Codice riattivato") : t("Codice sospeso"));
    },
    onError: () => toast.error(t("Impossibile aggiornare il codice fornitore")),
  });
  if (!modifica && !codici.data?.length) return null;
  const occupato = salva.isPending || stato.isPending;
  return <section className="space-y-2 rounded-xl border p-3 text-sm">
    <h3 className="font-medium">{t("Codici dei fornitori")}</h3>
    <p className="text-xs text-muted-foreground">{t("Usa questi codici per cercare l’articolo nelle giacenze e riconoscerlo nelle ricezioni da fatture e DDT.")}</p>
    {codici.isError && <p role="alert">{t("Codici fornitore non disponibili")}</p>}
    {codici.data?.map(r => <div key={r.id} className="flex flex-wrap items-center gap-2">
      <span>{r.suppliers?.name ?? t("Fornitore")}</span>
      <code className={r.attivo ? "break-all" : "break-all text-muted-foreground line-through"}>{r.code}</code>
      {!r.attivo ? <span className="text-xs text-muted-foreground">{t("Sospeso")}</span>
        : r.origine === "bolla" && <span className="text-xs text-muted-foreground">{t("Imparato da una bolla")}</span>}
      {modifica && <Button type="button" className="ml-auto" variant="ghost" size="sm" disabled={occupato}
        onClick={() => stato.mutate({ id: r.id, attivo: !r.attivo })}>{r.attivo ? t("Sospendi") : t("Riattiva")}</Button>}
      {modifica && <Button type="button" variant="ghost" size="sm" disabled={occupato}
        onClick={async () => {
          if (await confirm({ title: t("Scollegare il codice {codice}?", { codice: r.code }),
            description: t("Giacenze e movimenti resteranno invariati."), confirmLabel: t("Scollega") })) salva.mutate(r.id);
        }}>{t("Scollega")}</Button>}
    </div>)}
    {modifica && codici.isSuccess && <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <SupplierSelect searchable allowCreate={false} value={fornitore} onValueChange={id => setFornitore(id)} />
      <Input value={codice} maxLength={100} disabled={salva.isPending} onChange={e => setCodice(e.target.value)}
        placeholder={t("Codice fornitore")} aria-label={t("Codice fornitore")} />
      <Button type="button" disabled={!fornitore || !codice.trim() || salva.isPending}
        onClick={() => salva.mutate(null)}>{t("Collega")}</Button>
    </div>}
  </section>;
}
