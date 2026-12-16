import { stamp, useLedgerTime } from "./companyLedgerTime";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CompanyLedger } from "./CompanyLedger";
import { useTicketAzienda, type TicketRow } from "@/hooks/useTicketAzienda";
import { useAuth } from "@/contexts/AuthContext";
import { TicketDetailDrawer } from "./TicketDetailDrawer";
import { NuovoTicketModal } from "./NuovoTicketModal";

const status = {
  aperto: "Aperto",
  in_lavorazione: "In lavorazione",
  risolto: "Risolto",
};
const priority = {
  urgente: "Urgente",
  alta: "Alta",
  normale: "Normale",
  bassa: "Bassa",
};
export function TabSupporto({ companyId }: { companyId: string }) {
  const { user, profile } = useAuth();
  const { tickets, isLoading, isError, creaTicket, cambiaStato } =
    useTicketAzienda(companyId);
  const [selectedTicket, setSelectedTicket] = useState<TicketRow | null>(null);
  const [nuovoOpen, setNuovoOpen] = useState(false);

  // Nome operatore reale per audit trail (prima passato come undefined → null in DB)
  const operatorName = (() => {
    if (profile?.first_name || profile?.last_name) {
      return `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim();
    }
    return user?.email ?? null;
  })();
  const now = useLedgerTime();
  const open = tickets.filter((t) => t.stato !== "risolto");
  return (
    <div>
      <CompanyLedger
        title="Ticket"
        columns={[
          "Oggetto",
          "Stato",
          "Priorità",
          "Categoria",
          "Assegnato a",
          "Aperto da",
          "Apertura",
          "Aggiornamento",
        ]}
        filters={[1, 2, 3]}
        loading={isLoading}
        error={isError ? "Impossibile caricare i ticket." : ""}
        hint={
          isError || isLoading
            ? undefined
            : open.length +
              " aperti · " +
              open.filter((t) => t.priorita === "urgente").length +
              " urgenti · " +
              open.filter((t) => now - Date.parse(t.created_at) > 7 * 86400000)
                .length +
              " aperti da oltre 7 giorni"
        }
        action={
          <Button size="sm" onClick={() => setNuovoOpen(true)}>
            Nuovo ticket
          </Button>
        }
        rows={tickets.map((t) => ({
          id: t.id,
          opened: t.created_at,
          date: t.updated_at || t.created_at,
          extra: t.descrizione || "",
          open: () => setSelectedTicket(t),
          values: [
            t.titolo || "Senza oggetto",
            status[t.stato],
            priority[t.priorita],
            t.categoria || "Generale",
            t.assegnato_a_nome || "Da assegnare",
            t.aperto_da_nome || "—",
            stamp(t.created_at),
            stamp(t.updated_at || t.created_at),
          ],
        }))}
      />
      <TicketDetailDrawer
        ticket={selectedTicket}
        onClose={() => setSelectedTicket(null)}
        onCambiaStato={(ticketId, stato) => {
          cambiaStato.mutate(
            { ticketId, stato },
            {
              onSuccess: () =>
                setSelectedTicket((prev) =>
                  prev?.id === ticketId ? { ...prev, stato } : prev,
                ),
            },
          );
        }}
        isChangingState={cambiaStato.isPending}
      />

      <NuovoTicketModal
        open={nuovoOpen}
        onOpenChange={setNuovoOpen}
        // FIX schema: passiamo created_by_id (UUID) invece di aperto_da_nome.
        // Il hook fa manual join per mostrare il nome nella UI.
        onSubmit={(data, callbacks) =>
          creaTicket.mutate(
            {
              ...data,
              company_id: companyId,
              created_by_id: user?.id ?? null,
              aperto_da_nome: operatorName ?? undefined,
            },
            { onSuccess: callbacks.onSuccess },
          )
        }
        isLoading={creaTicket.isPending}
      />
    </div>
  );
}
