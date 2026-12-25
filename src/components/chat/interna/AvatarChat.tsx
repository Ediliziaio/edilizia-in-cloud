import { HardHat, UsersRound } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SilvioAvatar } from "@/components/silvio/SilvioAvatar";
import { cn } from "@/lib/utils";
import { initials, profileName, userColor, type GenereConversazione, type Profile } from "./tipi";

const MISURE = { sm: "h-7 w-7 text-[10px]", md: "h-8 w-8 text-[11px]", lg: "h-10 w-10 text-sm" } as const;

export function AvatarPersona({ profilo, id, misura = "md", className }: { profilo?: Profile; id?: string; misura?: keyof typeof MISURE; className?: string }) {
  return (
    <Avatar className={cn("shrink-0", MISURE[misura], className)}>
      {profilo?.avatar_url && <AvatarImage src={profilo.avatar_url} alt="" />}
      <AvatarFallback className={cn("font-semibold text-white", userColor(profilo?.id ?? id ?? ""))} title={profileName(profilo)}>{initials(profilo)}</AvatarFallback>
    </Avatar>
  );
}

/** Persona = tondo con foto o iniziali; gruppo e commessa = quadrato con il loro segno, di due colori diversi. */
export function AvatarConversazione({ genere, profilo, id }: { genere: GenereConversazione; profilo?: Profile; id: string }) {
  if (genere === "silvio") return <SilvioAvatar size={40} bg="white" className="shrink-0" />;
  if (genere === "persona") return <AvatarPersona profilo={profilo} id={id} misura="lg" />;
  const Segno = genere === "commessa" ? HardHat : UsersRound;
  return (
    <span aria-hidden="true" className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
      genere === "commessa" ? "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300" : "bg-blue-100 text-blue-800 dark:bg-blue-400/20 dark:text-blue-200")}>
      <Segno className="h-5 w-5" />
    </span>
  );
}
