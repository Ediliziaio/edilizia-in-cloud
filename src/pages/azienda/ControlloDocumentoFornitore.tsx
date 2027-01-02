import { Link,useNavigate,useParams } from "react-router-dom";
import { useControlloDocumento } from "@/hooks/useControlloDocumento";
import { ConfrontoConfermaOrdineDialog } from "@/components/orders/ConfrontoConfermaOrdineDialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
/** I link già inviati riaprono lo stesso confronto usato nella scheda ordine. */
export default function ControlloDocumentoFornitore() {
  const t = useT();
 const {id}=useParams();const navigate=useNavigate();const q=useControlloDocumento(id);
 if(q.caricamento) return <p role="status" className="p-6 text-sm">{t("Caricamento controllo…")}</p>;
 const c=q.controllo;
 if(!c) return (
   <section className="space-y-4 rounded-xl border bg-background p-6 text-sm">
     <p role="alert" data-guida-documento="avviso">{t("Controllo non disponibile per questa azienda.")}</p>
     <div className="flex flex-wrap gap-3">
       <Link data-guida-documento="acquisto" className="inline-flex min-h-11 items-center rounded-lg border px-3 font-medium" to="/azienda/ordini?tab=acquisto">{t("Ordini di acquisto")}</Link>
       <Link data-guida-documento="offerte" className="inline-flex min-h-11 items-center rounded-lg border px-3 font-medium" to="/azienda/ordini?tab=offerte">{t("Richieste di offerta")}</Link>
     </div>
   </section>
 );
 const obiettivo=c.purchase_order_id?{purchaseOrderId:c.purchase_order_id}:{rfqSupplierId:c.rfq_supplier_id!};
 return <ConfrontoConfermaOrdineDialog companyId={c.company_id} obiettivo={obiettivo} inizialeId={c.id} onClose={()=>c.purchase_order_id?navigate(`/azienda/ordini-acquisto/${c.purchase_order_id}`):navigate(-1)}/>;
}
