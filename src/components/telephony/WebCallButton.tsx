import { Button, type ButtonProps } from "@/components/ui/button";
import { Phone } from "lucide-react";
import { useSoftphoneOptional } from "./SoftphoneProvider";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface WebCallButtonProps {
  phone?: string | null;
  onDial?: () => void;
  name?: string | null;
  contactId?: string | null;
  label?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
  iconOnly?: boolean;
  /** Nome completo per chi usa un lettore di schermo, quando i pulsanti uguali sono tanti. */
  ariaLabel?: string;
}

/**
 * Chiama dal browser parlando tu (centralina WebRTC). Se il provider softphone
 * non è montato (es. fuori dal CompanyLayout), ripiega su `tel:` (apre il telefono).
 */
export function WebCallButton({
  phone,
  onDial,
  name,
  contactId,
  label = "Chiama",
  variant = "outline",
  size = "sm",
  className,
  iconOnly = false,
  ariaLabel,
}: WebCallButtonProps) {
  const t = useT();
  const softphone = useSoftphoneOptional();
  const disabled = !phone;
  const busy = softphone?.status && softphone.status !== "idle";

  const onClick = () => {
    if (!phone) return;
    onDial?.();
    if (softphone) softphone.startCall(phone, { name: name ?? undefined, contactId: contactId ?? undefined });
    else window.open(`tel:${phone}`, "_self");
  };

  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      disabled={disabled || !!busy}
      onClick={onClick}
      aria-label={ariaLabel}
      title={disabled ? t("Numero mancante") : t(label)}
    >
      <Phone className={iconOnly ? "h-4 w-4" : "h-3.5 w-3.5 mr-2"} />
      {!iconOnly && t(label)}
    </Button>
  );
}
