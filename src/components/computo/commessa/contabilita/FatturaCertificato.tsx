import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Dal certificato di pagamento alla fattura.
 *   «Prepara la fattura»: crea la bozza già compilata (stazione appaltante,
 *   riga «lavori del SAL n. X» al netto, split payment, CIG e CUP), la lega al
 *   certificato e alla commessa e apre l'editor per controllarla ed emetterla.
 *   «Collega una fattura»: per la fattura già fatta (o con la fatturazione
 *   esterna), si sceglie fra quelle della commessa.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Link2, Loader2, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { useCreateDocumento } from "@/hooks/useDocumentiFiscali";
import { useLinkFatturaOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import {
  useCollegaFatturaCertificato, useFattureCommessa, type CertificatoDb, type SalDb,
} from "@/hooks/useContabilitaLavori";
import { bozzaFatturaCertificato, type AnagraficaFatturazione } from "@/lib/computo/fatturaCertificato";
import { leggiSchedeFiscali, risolviSchedaFiscale } from "../../../../../supabase/functions/_shared/schedaFiscale";
import type { ComputoCommessa } from "@/hooks/useComputoCommessa";
import { dataIt, euro } from "./comune";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Props {
  certificato: CertificatoDb;
  sal: SalDb;
  computo: ComputoCommessa;
  orderId: string;
  companyId: string;
  canEdit: boolean;
}

export default function FatturaCertificato({ certificato, sal, computo, orderId, companyId, canEdit }: Props) {
  const t = useT();
  const navigate = useNavigate();
  const { canViewBilling } = usePermissions();
  const billing = useBillingMode({ facoltativo: true });
  const crea = useCreateDocumento();
  const collegaOrdine = useLinkFatturaOrdine();
  const collega = useCollegaFatturaCertificato(orderId);
  const [scegli, setScegli] = useState(false);
  const fatture = useFattureCommessa(orderId, companyId, scegli || !!certificato.documento_fiscale_id);
  const [lavoro, setLavoro] = useState(false);
  const collegata = certificato.documento_fiscale_id
    ? fatture.data?.find((f) => f.id === certificato.documento_fiscale_id) ?? null
    : null;
  // La bozza nasce nel modulo fatturazione dell'app: con la fatturazione esterna si collega soltanto.
  const puoPreparare = canEdit && canViewBilling && (billing?.isNative ?? true);

  const prepara = async () => {
    setLavoro(true);
    try {
      const { data: ordine } = await supabase.from("orders").select("customer_id, order_code").eq("id", orderId).maybeSingle();
      let anagrafica: AnagraficaFatturazione | null = null;
      let daScegliere = false;
      if (ordine?.customer_id) {
        try {
          const esito = risolviSchedaFiscale(await leggiSchedeFiscali(supabase, companyId, ordine.customer_id));
          daScegliere = esito.daScegliere;
          anagrafica = esito.scheda as AnagraficaFatturazione | null;
        } catch (e) {
          toast.error(t("Impossibile verificare l’anagrafica."), { description: messaggioErrore(e) });
          return;
        }
      }
      const bozza = bozzaFatturaCertificato({ certificato, sal, computo, orderId, orderCode: ordine?.order_code, anagrafica });
      let doc: { id: string; totale_documento?: number };
      try {
        doc = await crea.mutateAsync({ ...bozza });
      } catch {
        return; // l'errore lo mostra già la creazione del documento
      }
      try {
        await collega.mutateAsync({ certificatoId: certificato.id, documentoId: doc.id });
      } catch (e) {
        toast.warning(t("Fattura creata, ma non collegata al certificato"), { description: messaggioErrore(e) });
      }
      try {
        await collegaOrdine.mutateAsync({ fatturaId: doc.id, ordineId: orderId, importoAssociato: certificato.totale, companyId });
      } catch (e) {
        toast.warning(t("Fattura creata, ma non collegata alla commessa"), { description: messaggioErrore(e) });
      }
      if (!anagrafica) {
        toast.info(t("Completa i dati della stazione appaltante nella fattura"), {
          description: daScegliere
            ? t("Il cliente ha più schede fiscali con dati diversi: scegli quella giusta nella fattura.")
            : t("La commessa non ha un cliente in anagrafica: ho scritto solo il nome dal computo."),
        });
      }
      navigate(`/azienda/documenti/${doc.id}?ordine_link=${orderId}`);
    } finally {
      setLavoro(false);
    }
  };

  if (certificato.documento_fiscale_id) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <Button type="button" size="sm" variant="outline" className="h-7" disabled={!canViewBilling}
          title={canViewBilling ? undefined : t("Serve il permesso «Fatturazione» per aprirla")}
          onClick={() => navigate(`/azienda/documenti/${certificato.documento_fiscale_id}`)}>
          <Receipt className="mr-1 h-3.5 w-3.5" />{t("Fattura")}{collegata?.numero ? ` ${collegata.numero}` : ""}
        </Button>
        {canEdit && (
          <Button type="button" size="sm" variant="ghost" className="h-7 text-slate-600" disabled={collega.isPending}
            onClick={() => collega.mutate({ certificatoId: certificato.id, documentoId: null }, {
              onSuccess: () => toast.success(t("Fattura scollegata dal certificato")), onError: (e) => toast.error(e.message),
            })}>{t("Scollega")}</Button>
        )}
      </span>
    );
  }
  if (!canEdit) return null;

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {puoPreparare && (
        <Button type="button" size="sm" className="h-7" disabled={lavoro} onClick={prepara}
          title={certificato.split_payment ? t("Bozza di fattura per {importo} + IVA {iva}% in split payment", { importo: euro(certificato.imponibile), iva: certificato.aliquota_iva }) : t("Bozza di fattura per {importo} + IVA {iva}%", { importo: euro(certificato.imponibile), iva: certificato.aliquota_iva })}>
          {lavoro ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Receipt className="mr-1 h-3.5 w-3.5" />}{t("Prepara la fattura")}
        </Button>
      )}
      {!scegli ? (
        <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => setScegli(true)}>
          <Link2 className="mr-1 h-3.5 w-3.5" />{t("Collega una fattura")}
        </Button>
      ) : fatture.isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-slate-500" aria-label={t("Carico le fatture")} />
      ) : fatture.isError ? (
        <span role="alert" className="text-xs text-red-700">{t("Fatture non disponibili. Riprova.")} <Button type="button" size="sm" variant="outline" onClick={() => void fatture.refetch()}>{t("Riprova")}</Button></span>
      ) : (fatture.data ?? []).length === 0 ? (
        <span className="text-xs text-slate-600">{t("Nessuna fattura intera della commessa da collegare. Verifica le ripartizioni delle fatture condivise.")}</span>
      ) : (
        <UniformSelect aria-label={t("Fattura del certificato n. {numero}", { numero: certificato.numero })} className="h-7 rounded-md border bg-background px-1 text-xs"
          defaultValue="" disabled={collega.isPending}
          onChange={(e) => e.target.value && collega.mutate({ certificatoId: certificato.id, documentoId: e.target.value }, {
            onSuccess: () => { toast.success(t("Fattura collegata al certificato")); setScegli(false); },
            onError: (err) => toast.error(err.message),
          })}>
          <option value="" disabled>{t("Scegli la fattura…")}</option>
          {(fatture.data ?? []).map((f) => (
            <option key={f.id} value={f.id}>
              {f.numero || t("Bozza")}{f.data_emissione ? t(" del {data_emissione}", { data_emissione: dataIt(f.data_emissione) }) : ""} · {euro(f.totale_documento)} · {f.stato}
            </option>
          ))}
        </UniformSelect>
      )}
    </span>
  );
}
