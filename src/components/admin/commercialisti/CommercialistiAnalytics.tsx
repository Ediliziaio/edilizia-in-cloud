import { Building2, Calculator, CheckCircle2, Mail, Users } from "lucide-react";
import { NumeriPagina } from "@/components/admin/NumeriPagina";

interface StudioLite {
  status: string | null;
  members_count: number;
  companies: { company_id: string; status: string | null }[];
}

export function CommercialistiAnalytics({ studi, filtri, onAttivi, onInviti }: {
  studi: StudioLite[];
  filtri: { attivi: boolean; inviti: boolean };
  onAttivi: () => void;
  onInviti: () => void;
}) {
  const deleghe = studi.flatMap(s => s.companies);
  const aziende = new Set(deleghe.filter(c => c.status === "active").map(c => c.company_id)).size;
  const inviti = deleghe.filter(c => c.status === "invited").length;
  return (
    <NumeriPagina numeri={[
      { nome: "Studi registrati", valore: studi.length, icona: Calculator },
      {
        nome: "Studi attivi", valore: studi.filter(s => s.status === "active").length,
        icona: CheckCircle2, tono: "buono", attivo: filtri.attivi, onClick: onAttivi,
      },
      { nome: "Aziende delegate", valore: aziende, dettaglio: "Con delega attiva", icona: Building2 },
      {
        nome: "Inviti in attesa", valore: inviti, icona: Mail,
        tono: inviti ? "attenzione" : "neutro", attivo: filtri.inviti, onClick: onInviti,
      },
      { nome: "Membri attivi", valore: studi.reduce((somma, s) => somma + s.members_count, 0), icona: Users },
    ]} />
  );
}
