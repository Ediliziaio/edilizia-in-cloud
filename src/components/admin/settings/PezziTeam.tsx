/** I pezzi comuni alle due schede di «Gestione Team»: iniziali e ultimo accesso. */
import { differenceInDays, formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export function Iniziali({ nome, cognome }: { nome: string; cognome: string }) {
  return (
    <Avatar className="h-7 w-7 max-md:hidden">
      <AvatarFallback className="bg-muted text-[11px] font-medium text-muted-foreground">{`${nome?.[0] || ""}${cognome?.[0] || ""}`.toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

/** Arancione se non entra da più di trenta giorni. */
export function UltimoAccesso({ quando, mai }: { quando: string | null | undefined; mai: string }) {
  const data = quando ? new Date(quando) : null;
  if (!data || Number.isNaN(data.getTime())) return <span className="text-muted-foreground">{mai}</span>;
  return (
    <span className={differenceInDays(new Date(), data) > 30 ? "font-medium text-orange-700 dark:text-orange-300" : "text-muted-foreground"}>
      {formatDistanceToNow(data, { addSuffix: true, locale: it })}
    </span>
  );
}
