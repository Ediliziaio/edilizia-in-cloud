/**
 * «Nuova richiesta d'offerta» in una schermata sola (25/12/2026): cosa serve, per quale commessa, le voci da far
 * quotare e i fornitori a cui chiederla. La stessa finestra dall'elenco delle richieste (`sceglieCommessa`) e dalla
 * commessa. Prima dall'elenco nasceva una richiesta vuota, e voci e fornitori si aggiungevano dopo in un'altra pagina.
 * L'invio resta un gesto della pagina della richiesta.
 */
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileQuestion, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ArticleCombobox, type ArticleTemplateData } from "@/components/orders/ArticleCombobox";
import { CommessaCombobox } from "@/components/orders/CommessaCombobox";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { Button } from "@/components/ui/button";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { useAzioniMateriali, useMaterialiPerFase } from "@/hooks/useMaterialiPerFase";
import { useOperationalSuppliers } from "@/hooks/useOperationalSuppliers";
import { rfqKeys, useSupplierRfqs } from "@/hooks/useSupplierRfqs";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { acquistabile } from "@/lib/distinta/statiFase";
import { quantitaConUnita } from "@/lib/distinta/statoMateriale";
import { valoriArticoloAcquisto } from "@/lib/orders/articoloAcquisto";
import { useNavigaDocumento } from "@/lib/orders/documentoPopup";
import { opzioniUnita, unitaNormalizzata } from "@/lib/orders/rigaAcquisto";
import { cn } from "@/lib/utils";

interface VoceLibera { chiave: number; descrizione: string; quantita: number; unita: string }
const voceVuota = (chiave: number): VoceLibera => ({ chiave, descrizione: "", quantita: 1, unita: "pz" });
const inverti = (set: Set<string>, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; };

export function NuovaRichiestaDialog({ orderId: orderIdFisso, orderCode: codiceFisso, sceglieCommessa = false, onChiudi }: {
  orderId?: string | null;
  orderCode?: string | null;
  /** Dall'elenco delle richieste: la commessa si sceglie qui, ed è facoltativa. */
  sceglieCommessa?: boolean;
  onChiudi: () => void;
}) {
  const t = useT();
  const navigate = useNavigaDocumento();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const [commessa, setCommessa] = useState<{ id: string; codice: string | null } | null>(null);
  const orderId = sceglieCommessa ? commessa?.id ?? null : orderIdFisso ?? null;
  const orderCode = sceglieCommessa ? commessa?.codice ?? null : codiceFisso ?? null;
  const { create } = useSupplierRfqs(orderId ? [orderId] : []);
  const { suppliers } = useOperationalSuppliers();
  const { fasi, isLoading } = useMaterialiPerFase(orderId ?? undefined);
  const azioni = useAzioniMateriali(orderId ?? "", orderCode);
  const [titolo, setTitolo] = useState(sceglieCommessa ? "" : `Richiesta d'offerta${orderCode ? ` — ${orderCode}` : ""}`);
  const [dettagli, setDettagli] = useState("");
  const [fabbisogno, setFabbisogno] = useState("");
  const [scadenza, setScadenza] = useState("");
  const [articoli, setArticoli] = useState<Set<string>>(new Set());
  const [voci, setVoci] = useState<VoceLibera[]>(() => sceglieCommessa ? [voceVuota(0)] : []);
  const [prossima, setProssima] = useState(1);
  const [fornitori, setFornitori] = useState<Set<string>>(new Set());
  const [occupato, setOccupato] = useState(false);
  const [cercaFornitore, setCercaFornitore] = useState("");
  const attivi = suppliers.filter((s: { is_active?: boolean | null }) => s.is_active !== false) as Array<{ id: string; name: string }>;
  const cercato = cercaFornitore.trim().toLowerCase();
  const elencoFornitori = attivi.filter((s) => s.name.toLowerCase().includes(cercato) || fornitori.has(s.id));

  // Solo ciò che si può davvero chiedere: materiali ancora da comprare, di fasi validate.
  // Una riga già chiesta a un fornitore si può chiedere a un altro: il doppione sullo stesso fornitore lo ferma il database.
  const daChiedere = useMemo(() => fasi.flatMap(f => acquistabile(f.validazione?.stato ?? null)
    ? f.materiali.filter(m => m.ordinabile) : []), [fasi]);

  const scritte = voci.filter((v) => v.descrizione.trim());
  const cambiaVoce = (chiave: number, patch: Partial<VoceLibera>) => setVoci((vv) => vv.map((v) => (v.chiave === chiave ? { ...v, ...patch } : v)));
  const scegliVoce = (chiave: number, nome: string, articolo?: ArticleTemplateData) =>
    cambiaVoce(chiave, { descrizione: nome, ...(articolo ? { unita: unitaNormalizzata(valoriArticoloAcquisto(articolo).unit_of_measure) || "pz" } : {}) });
  const quante = articoli.size + scritte.length;
  const motivo = !titolo.trim() ? t("Scrivi cosa ti serve per creare la richiesta.")
    : scritte.some((v) => !(v.quantita > 0)) ? t("Indica una quantità maggiore di zero.") : null;

  const crea = async () => {
    if (motivo || !effectiveCompany?.id || occupato) return;
    setOccupato(true);
    try {
      let id: string;
      if (articoli.size > 0) {
        id = await azioni.richiediOfferta.mutateAsync({ ids: [...articoli], titolo: titolo.trim(), fornitori: [...fornitori], scadenza: scadenza || null });
        if (fabbisogno || dettagli.trim()) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { error } = await (supabase as any).from("supplier_rfqs").update({
            ...(fabbisogno ? { data_fabbisogno: fabbisogno } : {}), ...(dettagli.trim() ? { descrizione: dettagli.trim() } : {}),
          }).eq("id", id);
          if (error) toast.error(t("Richiesta creata, ma data in cantiere o dettagli non sono stati salvati"));
        }
      } else {
        const rfq = await create.mutateAsync({ titolo: titolo.trim(), descrizione: dettagli.trim() || undefined, order_id: orderId, data_fabbisogno: fabbisogno || null, scadenza_offerte: scadenza || null });
        id = rfq.id;
        if (fornitori.size > 0) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { error } = await (supabase as any).from("supplier_rfq_suppliers").insert(
            [...fornitori].map(supplier_id => ({ rfq_id: id, company_id: effectiveCompany.id, supplier_id })));
          if (error) toast.error(t("Richiesta creata, ma i fornitori non sono stati aggiunti"));
        }
      }
      if (scritte.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any).from("supplier_rfq_items").insert(scritte.map((v, i) => ({
          rfq_id: id, company_id: effectiveCompany.id, descrizione: v.descrizione.trim(), quantita: v.quantita, unita_misura: v.unita, posizione: articoli.size + i })));
        if (error) toast.error(t("Richiesta creata, ma le voci scritte a mano non sono state aggiunte"));
      }
      void qc.invalidateQueries({ queryKey: rfqKeys.all });
      onChiudi();
      navigate(`/azienda/richieste-offerta/${id}`);
    } catch {
      // L'errore l'ha già detto la mutazione: la finestra resta aperta con quello che si è scritto.
    } finally {
      setOccupato(false);
    }
  };

  const campo = "block min-w-0 space-y-1 text-sm";
  return (
    <Dialog open onOpenChange={aperto => { if (!aperto && !occupato) onChiudi(); }}>
      <DialogContent struttura="scorrevole" ampiezza="spazio" className="max-h-[92dvh] gap-3">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileQuestion className="h-4 w-4 text-primary" />{t("Nuova richiesta d’offerta")}</DialogTitle>
          <DialogDescription>{!sceglieCommessa && orderCode && `${t("Commessa {codice}.", { codice: orderCode })} `}{t("Nasce in bozza: dalla sua pagina la mandi ai fornitori o segni che l'hai chiesta a voce, e poi confronti i prezzi.")}</DialogDescription>
        </DialogHeader>
        <div className={cn("grid gap-3 sm:grid-cols-2", sceglieCommessa ? "lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.4fr)_10rem_10rem]" : "lg:grid-cols-[minmax(0,1fr)_10rem_10rem]")}>
          <label className={cn(campo, !sceglieCommessa && "sm:max-lg:col-span-2")}>
            <span className="font-medium">{t("Cosa ti serve")}</span>
            <Input value={titolo} onChange={e => setTitolo(e.target.value)} placeholder={t("Es. Ferro d'armatura per fondazioni lotto B")} />
          </label>
          {sceglieCommessa && <div className={campo}>
            <span className="font-medium">{t("Commessa")}</span>
            <CommessaCombobox value={orderId} nessunaLabel={t("Nessuna commessa")}
              onChange={(id) => { setCommessa(id ? { id, codice: null } : null); setArticoli(new Set()); }}
              onSelection={(c) => setCommessa(c ? { id: c.id, codice: c.order_code } : null)} />
          </div>}
          <label className={campo}><span className="font-medium">{t("In cantiere entro")}</span>
            <Input type="date" value={fabbisogno} onChange={e => setFabbisogno(e.target.value)} /></label>
          <label className={campo}><span className="font-medium">{t("Risposta entro")}</span>
            <Input type="date" value={scadenza} onChange={e => setScadenza(e.target.value)} /></label>
        </div>

        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="min-w-0 space-y-2" aria-label={t("Articoli da chiedere")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">{t("Articoli da chiedere")}{quante > 0 && <span className="ml-2 text-xs font-normal text-muted-foreground">{t(quante === 1 ? "{n} voce" : "{n} voci", { n: quante })}</span>}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => { setVoci((vv) => [...vv, voceVuota(prossima)]); setProssima((n) => n + 1); }}>
                <Plus className="h-3.5 w-3.5" />{t("Aggiungi voce")}
              </Button>
            </div>
            <div className="overflow-hidden rounded-lg border">
              <div className="divide-y">
                {isLoading && <p role="status" className="px-3 py-2 text-xs text-muted-foreground">{t("Caricamento…")}</p>}
                {daChiedere.map(m => (
                  <label key={m.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/50">
                    <Checkbox checked={articoli.has(m.id)} onCheckedChange={() => setArticoli(inverti(articoli, m.id))} />
                    <span className="min-w-0 flex-1">{m.name}</span>
                    {m.supplier_rfq_item_id ? <span className="shrink-0 text-xs text-orange-800">{t("già chiesto")}</span> : null}
                    <span className="shrink-0 tabular-nums text-muted-foreground">{quantitaConUnita(m.quantity, m.unita_misura)}</span>
                  </label>
                ))}
                {voci.map((v) => {
                  const nome = v.descrizione || t("voce");
                  return (
                    <div key={v.chiave} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <div className="min-w-0 flex-1 max-sm:basis-full">
                        <ArticleCombobox value={v.descrizione} modalita="acquisto" includeListino salvaNuoviNelCatalogo={false}
                          onValueChange={(n, a) => scegliVoce(v.chiave, n, a)} placeholder={t("Cerca nel listino prodotti o scrivi cosa ti serve…")} />
                      </div>
                      <CampoDecimale aria-label={t("Quantità di {voce}", { voce: nome })} className="h-9 w-24 px-2 text-right tabular-nums" value={Number.isFinite(v.quantita) ? v.quantita : null} onCommit={(n) => cambiaVoce(v.chiave, { quantita: n ?? NaN })} />
                      <OfficeSelect label={t("Unità di {voce}", { voce: nome })} value={v.unita} className="h-9 w-24 px-2 [&_.spiega]:hidden"
                        options={opzioniUnita(v.unita).map((o) => ({ value: o.value, label: <>{o.breve}{o.nota && <span className="spiega"> — {o.nota}</span>}</> }))}
                        onValueChange={(u) => cambiaVoce(v.chiave, { unita: u })} />
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground max-sm:ml-auto" aria-label={t("Togli la voce")} onClick={() => setVoci((vv) => vv.filter((x) => x.chiave !== v.chiave))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  );
                })}
                {!isLoading && daChiedere.length + voci.length === 0 && (
                  <p className="px-3 py-4 text-center text-sm text-muted-foreground">{t("Nessun articolo della commessa da comprare: scrivi le voci con «Aggiungi voce».")}</p>
                )}
              </div>
            </div>
            <label className={campo}>
              <span className="font-medium">{t("Dettagli per il fornitore (facoltativo)")}</span>
              <Textarea rows={2} className="!min-h-14" value={dettagli} onChange={(e) => setDettagli(e.target.value)} placeholder={t("Condizioni, luogo di consegna, requisiti particolari.")} />
            </label>
          </section>

          <section className="min-w-0 space-y-2" aria-label={t("Fornitori a cui chiederla")}>
            <p className="flex min-h-9 items-center text-sm font-semibold">{t("Fornitori a cui chiederla")}{fornitori.size > 0 ? ` (${fornitori.size})` : ""}</p>
            <div className="overflow-hidden rounded-lg border">
              <Input aria-label={t("Cerca il fornitore")} placeholder={t("Cerca il fornitore…")} className="rounded-none border-0 border-b shadow-none focus-visible:ring-0" value={cercaFornitore} onChange={(e) => setCercaFornitore(e.target.value)} />
              <div className="max-h-64 divide-y overflow-auto">
                {elencoFornitori.map((s) => (
                  <label key={s.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/50">
                    <Checkbox checked={fornitori.has(s.id)} onCheckedChange={() => setFornitori(inverti(fornitori, s.id))} />
                    <span className="min-w-0 flex-1">{s.name}</span>
                  </label>
                ))}
                {elencoFornitori.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">{t("Nessun fornitore trovato.")}</p>}
              </div>
            </div>
          </section>
        </div>
        <DialogFooter className="items-center max-sm:flex-col max-sm:items-stretch max-sm:gap-2 sm:justify-between">
          <p role="status" className="min-w-0 flex-1 text-xs text-muted-foreground max-sm:w-full">
            {motivo ?? [t(quante === 1 ? "{n} voce" : "{n} voci", { n: quante }), t(fornitori.size === 1 ? "{n} fornitore" : "{n} fornitori", { n: fornitori.size })].join(" · ")}
          </p>
          <div className="flex gap-2 max-sm:w-full max-sm:[&>button]:flex-1 [&>button]:whitespace-nowrap">
            <Button variant="outline" onClick={onChiudi} disabled={occupato}>{t("Annulla")}</Button>
            <Button onClick={() => void crea()} disabled={!!motivo || occupato}>
              {occupato && <Loader2 className="h-4 w-4 animate-spin" />}{t("Crea richiesta")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
