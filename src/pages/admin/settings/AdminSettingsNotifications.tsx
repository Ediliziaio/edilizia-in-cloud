import { Bell } from "lucide-react";
import NotificationsTab from "@/components/admin/settings/NotificationsTab";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";

export default function AdminSettingsNotifications() {
  return (
    <PaginaAzienda titolo="Notifiche" icona={Bell}>
      <NotificationsTab />
    </PaginaAzienda>
  );
}
