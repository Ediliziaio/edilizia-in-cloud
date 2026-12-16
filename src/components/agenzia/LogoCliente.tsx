import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

const iniziali = (nome: string) => nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "AZ";
/** Il logo del cliente o le sue iniziali, come nel cambio azienda. Il nome sta scritto accanto, quindi per chi ascolta la pagina è muto. */
export function LogoCliente({ nome, logo, className }: { nome: string; logo?: string | null; className?: string }) {
  return (
    <Avatar aria-hidden="true" className={cn("size-8 shrink-0 rounded-lg border bg-background", className)}>
      <AvatarImage src={logo ?? undefined} alt="" className="object-contain" />
      <AvatarFallback className="rounded-lg bg-primary/10 text-[11px] font-semibold text-primary">{iniziali(nome)}</AvatarFallback>
    </Avatar>
  );
}
