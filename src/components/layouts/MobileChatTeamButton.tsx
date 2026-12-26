/**
 * MobileChatTeamButton — Pulsante Chat Team nell'header mobile.
 * Sostituisce SilvioBellPopover su mobile (v8.6.71):
 *   - Icona MessagesSquare con badge numerico per messaggi non letti
 *   - Tap → /azienda/chat
 *   - Solo md:hidden (su desktop la chat è raggiungibile dalla sidebar)
 *
 * Il badge è calcolato sommando i `unread_count` di tutti i canali tramite
 * la RPC `get_internal_chat_sidebar_state`. Realtime sub aggiorna al volo.
 */
import { useNavigate } from "react-router-dom";
import { MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInternalChatUnreadTotal } from "@/hooks/useInternalChatUnreadTotal";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function MobileChatTeamButton({ badgePronti = true }: { badgePronti?: boolean }) {
  const navigate = useNavigate();
  const t = useT();
  const unread = useInternalChatUnreadTotal(badgePronti);

  return (
    <Button
      variant="ghost"
      size="icon"
      className="relative size-11 shrink-0 md:hidden"
      onClick={() => navigate("/azienda/chat")}
      aria-label={unread > 0 ? t("Chat team — {n} messaggi non letti", { n: unread }) : t("Chat team")}
      title={t("Chat Team")}
    >
      <MessagesSquare className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span
          className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-destructive-foreground ring-2 ring-background"
          aria-hidden="true"
        >
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Button>
  );
}
