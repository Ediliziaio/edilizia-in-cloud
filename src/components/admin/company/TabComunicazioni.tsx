import { stamp } from "./companyLedgerTime";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CompanyLedger } from "./CompanyLedger";
import { statusLabels, useDeliveryHistory } from "./CompanyDeliveryHistory";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { NuovaComunicazioneModal } from "./NuovaComunicazioneModal";
import {
  useComunicazioniAzienda,
  type NuovaComunicazione,
} from "@/hooks/useComunicazioniAzienda";
import { useAuth } from "@/contexts/AuthContext";

const channels = { email: "Email", sms: "SMS", notifica_inapp: "Notifica" };
const states = {
  inviato: "Inviata",
  consegnato: "Consegnata",
  fallito: "Fallita",
  in_coda: "In coda",
};
export function TabComunicazioni({ companyId }: { companyId: string }) {
  const history = useDeliveryHistory(companyId);
  const [detail, setDetail] = useState<string | null>(null);
  const { user, profile } = useAuth();
  // FIX: usa il nome non-typo. Vecchio alias `inviaComuinicazione` ancora
  // disponibile per retrocompat ma il code-path corrente è quello pulito.
  const { comunicazioni, isLoading, isError, inviaComunicazione } =
    useComunicazioniAzienda(companyId);
  const [modalOpen, setModalOpen] = useState(false);
  const operatorName = (() => {
    if (profile?.first_name || profile?.last_name) {
      return `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim();
    }
    return user?.email ?? null;
  })();

  // FIX: nuovo signature onSubmit con callbacks separati → reset solo on success
  const handleInvia = (
    data: NuovaComunicazione,
    callbacks: { onSuccess: () => void },
  ) => {
    inviaComunicazione.mutate(
      {
        ...data,
        company_id: companyId,
        inviato_da_nome: data.inviato_da_nome ?? operatorName ?? undefined,
      },
      { onSuccess: callbacks.onSuccess },
    );
  };
  const columns = [
    "Oggetto",
    "Canale",
    "Origine",
    "Stato",
    "Destinatario",
    "Operatore",
    "Modello",
    "Data e ora",
  ];
  const records = [
    ...comunicazioni.map((c) => ({
      id: "contact-" + c.id,
      date: c.created_at,
      extra: c.corpo,
      values: [
        c.oggetto || c.corpo || "Senza oggetto",
        channels[c.tipo],
        c.is_automatica ? "Automatica" : "Manuale",
        states[c.stato] || c.stato,
        "—",
        c.inviato_da_nome || "—",
        "—",
        stamp(c.created_at),
      ],
    })),
    ...(history.data ?? []).map((c) => ({
      id: "delivery-" + c.id,
      date: c.sent_at,
      extra: "",
      values: [
        c.subject || "Senza oggetto",
        "Email",
        "Piattaforma",
        statusLabels[c.status] || c.status,
        c.recipient || "—",
        "Sistema",
        c.template_type || "—",
        stamp(c.sent_at),
      ],
    })),
  ];
  const active = records.find((r) => r.id === detail);
  return (
    <div>
      <CompanyLedger
        title="Comunicazioni"
        columns={columns}
        filters={[1, 2, 3]}
        hint="Ultime 100 registrazioni e ultime 100 email della piattaforma. Lo stato dei contatti manuali è dichiarato dall’operatore."
        action={
          <Button size="sm" onClick={() => setModalOpen(true)}>
            Registra comunicazione
          </Button>
        }
        loading={isLoading || history.isLoading}
        error={[
          isError && "Registro contatti non disponibile.",
          history.isError && "Storico email non disponibile.",
        ]
          .filter(Boolean)
          .join(" ")}
        rows={records.map((r) => ({ ...r, open: () => setDetail(r.id) }))}
      />
      <Dialog
        open={!!active}
        onOpenChange={(v) => {
          if (!v) setDetail(null);
        }}
      >
        {active && (
          <DialogContent className="max-h-[80dvh] overflow-auto break-words">
            <DialogTitle className="pr-6">
              {active.extra &&
              !comunicazioni.find((c) => "contact-" + c.id === detail)?.oggetto
                ? "Dettaglio contatto"
                : active.values[0]}
            </DialogTitle>
            <DialogDescription>
              {active.values[2]} · {active.values[7]}
            </DialogDescription>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {[1, 3, 4, 5, 6]
                .filter((i) => active.values[i] !== "—")
                .map((i) => (
                  <div key={i} className="min-w-0">
                    <dt className="text-muted-foreground">{columns[i]}</dt>
                    <dd>{active.values[i]}</dd>
                  </div>
                ))}
            </dl>
            <p className="whitespace-pre-wrap border-t pt-4 text-sm">
              {active.extra ||
                "Il registro di consegna non contiene il testo dell’email."}
            </p>
          </DialogContent>
        )}
      </Dialog>
      <NuovaComunicazioneModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        onSubmit={handleInvia}
        isLoading={inviaComunicazione.isPending}
      />
    </div>
  );
}
