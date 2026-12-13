import { useNavigate } from "react-router-dom";
import { Plus, Building, CreditCard, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function AdminQuickActions() {
  const navigate = useNavigate();
  const { permissions } = useSuperAdminPermissions();
  if (!permissions.super_admin && !permissions.billing_read && !permissions.can_view_platform_stats) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
          <Plus className="h-3.5 w-3.5" />
          Azioni
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {permissions.super_admin && <DropdownMenuItem onClick={() => navigate("/admin/aziende/nuova")} className="gap-2">
          <Building className="h-4 w-4" /> Nuova Azienda
        </DropdownMenuItem>}
        {permissions.billing_read && <DropdownMenuItem onClick={() => navigate("/admin/fatturato?tab=piani")} className="gap-2">
          <CreditCard className="h-4 w-4" /> Gestisci Piani
        </DropdownMenuItem>}
        {permissions.can_view_platform_stats && <DropdownMenuItem onClick={() => navigate("/admin/annunci")} className="gap-2">
          <Megaphone className="h-4 w-4" /> Nuovo Annuncio
        </DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
