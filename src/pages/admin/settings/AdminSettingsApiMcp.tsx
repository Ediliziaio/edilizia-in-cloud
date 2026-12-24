import { KeyRound } from "lucide-react";
import AdminApiMcpPanel from "@/components/admin/settings/AdminApiMcpPanel";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";

export default function AdminSettingsApiMcpPage() {
  return (
    <PaginaAzienda titolo="API & MCP" icona={KeyRound}>
      <AdminApiMcpPanel />
    </PaginaAzienda>
  );
}
