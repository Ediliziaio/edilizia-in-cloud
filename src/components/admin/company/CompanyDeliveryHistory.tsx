import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AvvisoScheda } from "./AvvisoScheda";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { STATI_EMAIL, emailNonArrivata } from "./etichette";

export function CompanyDeliveryHistory({ companyId }: { companyId: string }) {
  const query = useQuery({
    queryKey: ["company-email-delivery-history", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_delivery_log")
        .select("id, recipient, subject, status, template_type, sent_at")
        .eq("company_id", companyId)
        .order("sent_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data ?? [];
    },
  });
  const righe = query.data ?? [];
  type Riga = (typeof righe)[number];
  const stato = (r: Riga) => <span className={emailNonArrivata(r.status) ? "font-medium text-destructive" : undefined}>{STATI_EMAIL[r.status] ?? r.status}</span>;
  const quando = (r: Riga) => (r.sent_at ? new Date(r.sent_at).toLocaleString("it-IT") : "Data non disponibile");
  if (query.isError) {
    return (
      <AvvisoScheda tono="errore" azione={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void query.refetch()}>Riprova</Button>}>
        Impossibile caricare gli invii email.
      </AvvisoScheda>
    );
  }
  return (
    <Riquadro titolo="Email inviate dalla piattaforma" nota="Ultimi 20 invii, comprese email automatiche, inviti e messaggi di servizio.">
      {query.isLoading ? <SchedaInAttesa /> : righe.length ? (
        <TabellaScheda righe={righe} chiave={(r) => r.id}
          colonne={[
            { nome: "Data", cella: quando },
            { nome: "Oggetto", cella: (r) => r.subject || "Senza oggetto", classe: "max-w-md truncate font-medium max-lg:max-w-48", title: (r) => r.subject ?? undefined },
            { nome: "Destinatario", cella: (r) => r.recipient, classe: "max-w-64 truncate max-lg:max-w-40", title: (r) => r.recipient },
            { nome: "Stato", cella: stato },
          ]}
          telefono={(r) => <>
            <p className="flex justify-between gap-2"><span className="truncate font-medium">{r.subject || "Senza oggetto"}</span><span className="shrink-0 text-xs">{stato(r)}</span></p>
            <p className="break-all text-xs text-muted-foreground">{r.recipient} · {quando(r)}</p>
          </>} />
      ) : <p className="py-6 text-center text-sm text-muted-foreground">Nessun invio email registrato.</p>}
    </Riquadro>
  );
}
