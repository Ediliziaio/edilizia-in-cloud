import { formatCurrency } from "@/lib/formatters";
import { testoDelNumero } from "@/lib/parseDecimalIT";
import { categorieFornitore } from "@/lib/fornitori/categorieFornitore";
import { Fragment, lazy, Suspense, useState } from "react";
import { Mail, Phone, Pencil, Truck, UserRound, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { RigaApribile } from "@/components/ui/riga-apribile";
import { QuoteCard } from "@/components/marketing/preventivi/ui/builderUI";
import { payloadFornitore, etichettaRuoloReferente, type Supplier, type SupplierFormData } from "@/lib/suppliers/anagraficaFornitore";
import { recapitiFornitore } from "@/lib/documentiOperativi/fornitore";
import { invalidaFornitori } from "@/lib/suppliers/cacheFornitori";
import { queryKeys } from "@/lib/queryKeys";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const FornitoreEditor = lazy(() => import("@/components/suppliers/FornitoreEditor").then(m => ({default:m.FornitoreEditor})));

export function OdaFornitoreCard({supplier,canEdit=true}: {supplier?: Supplier | null;canEdit?:boolean}) {
  const t = useT();
  const {effectiveCompany} = useAuth();
  const permissions = usePermissions();
  const client = useQueryClient();
  const [editing,setEditing] = useState(false);
  const [saving,setSaving] = useState(false);
  if (!supplier) return <QuoteCard title={t("Fornitore")} icon={<Truck className="h-4 w-4" />}><p className="text-sm text-slate-500">{t("Fornitore non disponibile.")}</p></QuoteCard>;
  const recapiti = recapitiFornitore(supplier);
  const save = async (form:SupplierFormData) => {
    if (!effectiveCompany || saving) return;
    setSaving(true);
    try {
      const {error} = await supabase.from("suppliers").update(payloadFornitore(form)).eq("id",supplier.id).eq("company_id",effectiveCompany.id).select("id").single();
      if (error) throw error;
      await Promise.all([invalidaFornitori(client),client.invalidateQueries({queryKey:queryKeys.purchaseOrders.all}),client.invalidateQueries({queryKey:["purchase-order-detail"]}),client.invalidateQueries({queryKey:["rdo-fornitori-anagrafica"]})]);
      setEditing(false);
      toast.success(t("Anagrafica fornitore aggiornata"));
    } catch (e) {
      toast.error(t("Fornitore non salvato"),{description:e instanceof Error ? e.message : t("Riprova. Le modifiche restano aperte.")});
    } finally {setSaving(false);}
  };
  const vuoto = (value?:string | number | null) => value == null || value === "";
  const dato = (label:string,value?:string | number | null,classe?:string) => vuoto(value) ? null : <div className={classe}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-0.5 break-words text-sm text-slate-800">{value}</dd></div>;
  const anagrafica:[string,string | null | undefined][] = [
    // Se è la stessa degli ordini è già scritta sopra.
    ...(supplier.email && supplier.email === recapiti.destinatario.email ? [] : [[t("Email generale"),supplier.email] as [string,string | null | undefined]]),
    ["PEC",supplier.pec],[t("Partita IVA"),supplier.vat_number],[t("Codice fiscale"),supplier.fiscal_code],
    [t("Codice SDI"),supplier.codice_sdi],[t("Nostro codice cliente"),supplier.codice_cliente],
  ];
  const sede = recapiti.destinatario.indirizzo;
  // Una riga sola invece di una casella vuota per ogni dato non compilato.
  const mancanti = [
    ...(supplier.phone ? [] : [t("Telefono")]),
    ...anagrafica.filter(([,valore]) => vuoto(valore)).map(([nome]) => nome),
    ...(sede ? [] : [t("Sede")]),
    ...(recapiti.referentiFornitore.length ? [] : [t("Referenti")]),
  ];
  const haAnagrafica = !!sede || anagrafica.some(([,valore]) => !vuoto(valore));
  return <>
    <QuoteCard title={t("Fornitore")} icon={<Truck className="h-4 w-4" />} action={canEdit && (permissions.canEditSettingsSuppliers || permissions.canManageSuppliers) && <Button variant="outline" size="sm" onClick={()=>setEditing(true)}><Pencil className="mr-1.5 h-3.5 w-3.5" />{t("Modifica fornitore")}</Button>}>
      <p className="text-base font-semibold text-slate-900">{supplier.name}</p>
      <div className="mt-3 space-y-2 text-sm">
        <p className="flex items-start gap-2"><Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><span className="min-w-0 break-all"><span className="block text-xs text-slate-500">{t("Email per gli ordini")}</span>{recapiti.destinatario.email ? <a className="text-blue-800 hover:underline" href={`mailto:${recapiti.destinatario.email}`}>{recapiti.destinatario.email}</a> : t("Non indicata")}</span></p>
        {supplier.phone && <p className="flex items-start gap-2"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><span><span className="block text-xs text-slate-500">{t("Telefono")}</span><a href={`tel:${supplier.phone}`}>{supplier.phone}</a></span></p>}
      </div>
      {haAnagrafica && <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {anagrafica.map(([nome,valore]) => <Fragment key={nome}>{dato(nome,valore)}</Fragment>)}
        {dato(t("Sede"),sede,"sm:col-span-2 lg:col-span-1 xl:col-span-2")}
      </dl>}
      {mancanti.length > 0 && <p className="mt-3 text-xs text-slate-500">{t("Dati mancanti")}: {mancanti.join(", ")}</p>}
      {recapiti.referentiFornitore.length > 0 && <div className="mt-4 border-t border-slate-100 pt-4">
        <h4 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-600"><UserRound className="h-3.5 w-3.5" />{t("Referenti")}</h4>
        <div className="space-y-2">{recapiti.referentiFornitore.map((r,i)=><div key={`${r.ruolo}:${i}`} className="rounded-lg bg-slate-50 p-2.5 text-sm"><span className="text-xs text-slate-500">{t(etichettaRuoloReferente(r.ruolo))}</span><p className="font-medium">{r.nome || t("Nome non indicato")}</p>{r.email && <a className="block break-all text-blue-800 hover:underline" href={`mailto:${r.email}`}>{r.email}</a>}{r.telefono && <a className="block" href={`tel:${r.telefono}`}>{r.telefono}</a>}</div>)}</div>
      </div>}
      <details className="mt-4 border-t border-slate-100 pt-3"><RigaApribile className="text-sm font-medium text-slate-700">{t("Pagamento, ritiro e altre informazioni")}</RigaApribile><dl className="mt-3 grid gap-3">
        {dato(t("Condizioni concordate"),recapiti.pagamento)}{dato(t("Banca"),supplier.bank_name)}{dato("IBAN",supplier.iban)}
        {dato(t("Sconto concordato"),supplier.sconto_percentuale != null ? `${testoDelNumero(supplier.sconto_percentuale)}%` : null)}
        {dato(t("Tempi di consegna"),supplier.lead_time_days != null ? t("{n} giorni", { n: supplier.lead_time_days }) : null)}
        {dato(t("Indirizzo di ritiro"),recapiti.ritiroIndirizzo)}{dato(t("Indicazioni di ritiro"),supplier.ritiro_note)}
        {dato(t("IVA predefinita"),supplier.inversione_contabile ? t("Reverse charge") : supplier.vat_rate != null ? `${testoDelNumero(supplier.vat_rate)}%` : null)}
        {dato(t("Ordine minimo"),supplier.min_order_amount != null ? formatCurrency(supplier.min_order_amount) : null)}
        {dato(t("Plafond"),supplier.credit_limit != null ? formatCurrency(supplier.credit_limit) : null)}
        {dato(t("Valutazione"),supplier.rating != null ? `${testoDelNumero(supplier.rating)}/5` : null)}
        {dato(t("Stato"),supplier.is_active === false ? t("Non attivo") : t("Attivo"))}
        {dato(t("Sito web"),supplier.website)}{dato(t("Categorie"),categorieFornitore(supplier).join(" · "))}{dato(t("Note del fornitore"),supplier.notes)}
      </dl></details>
      {canEdit && (permissions.canEditSettingsSuppliers || permissions.canManageSuppliers) && <p className="mt-3 text-xs text-slate-500">{t("La modifica aggiorna l’anagrafica condivisa con Impostazioni → Fornitori.")}</p>}
    </QuoteCard>
    {editing && <Suspense fallback={<p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{t("Apertura anagrafica…")}</p>}><FornitoreEditor aperta fornitore={supplier} esteroIniziale={!!supplier.is_foreign} fornitori={[supplier]} categorieEsistenti={categorieFornitore(supplier)} salvataggio={saving} onChiudi={()=>{if (!saving) setEditing(false);}} onSalva={form=>void save(form)} /></Suspense>}
  </>;
}
