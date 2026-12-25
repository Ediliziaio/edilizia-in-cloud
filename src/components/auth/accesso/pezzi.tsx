/** I pezzi del modulo d'accesso, uguali in tutte le porte d'ingresso. */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isMobileAppRuntime } from "@/lib/mobile/platform";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

/** `text-base` sul telefono: sotto i 16 px iOS ingrandisce la pagina appena si tocca il campo. */
const STILE_CAMPO = "h-12 rounded-lg pl-11 text-base md:text-[15px] focus-visible:border-eic-orange focus-visible:ring-1 focus-visible:ring-eic-orange focus-visible:ring-offset-0 aria-[invalid=true]:border-destructive";
export const STILE_BOTTONE = "h-12 w-full rounded-lg bg-eic-orange text-base font-semibold text-white hover:bg-eic-orange-dark focus-visible:ring-eic-orange";
export const STILE_LINK = "rounded font-medium text-eic-orange-deep underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-eic-orange";
export const ID_NOTA = "accesso-nota";

/**
 * Titolo e riga sotto. L'errore prende il posto della riga, che tiene sempre lo spazio di due: così il modulo non salta
 * quando l'errore compare. Se l'errore è più lungo, lo spazio che ha preso resta anche dopo: sparisce mentre si riscrive
 * la password, e lì niente si deve spostare.
 */
export function TestataAccesso({ titolo, nota, errore }: { titolo: string; nota?: ReactNode; errore?: string | null }) {
  const riga = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (errore && riga.current) riga.current.style.minHeight = `${riga.current.offsetHeight}px`;
  }, [errore]);
  return (
    <div>
      <h1 className="text-balance text-2xl font-bold tracking-tight text-foreground">{titolo}</h1>
      <div ref={riga} id={ID_NOTA} className="mt-1.5 min-h-[2.75rem] text-sm leading-[1.375rem]">
        {errore
          ? <p role="alert" className="flex items-start gap-2 font-medium text-destructive"><AlertCircle aria-hidden="true" className="mt-[3px] h-4 w-4 shrink-0" /><span>{errore}</span></p>
          : <p className="text-muted-foreground">{nota}</p>}
      </div>
    </div>
  );
}

interface PropCampo {
  id: string; valore: string; onCambia: (v: string) => void; occupato?: boolean; etichetta?: string; esempio?: string; errore?: boolean; autoFocus?: boolean;
}

export function CampoEmail({ id, valore, onCambia, occupato, etichetta = "Email", esempio = "nome@tuaazienda.it", errore, autoFocus, obbligatorio = true }: PropCampo & { obbligatorio?: boolean }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{etichetta}</Label>
      <div className="relative">
        <Mail aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
        <Input id={id} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={esempio} required={obbligatorio}
          value={valore} onChange={(e) => onCambia(e.target.value)} disabled={occupato} autoFocus={autoFocus && !isMobileAppRuntime}
          aria-invalid={errore || undefined} aria-describedby={errore ? ID_NOTA : undefined} className={cn(STILE_CAMPO, "pr-3")} />
      </div>
    </div>
  );
}

/** Nessuna lunghezza minima all'accesso: chi ha una password vecchia e corta resterebbe fuori. `minimo` serve solo a chi ne sceglie una. */
export function CampoPassword({ id, valore, onCambia, occupato, etichetta, esempio, errore, nuova, minimo }: PropCampo & { nuova?: boolean; minimo?: number }) {
  const t = useT();
  const [visibile, setVisibile] = useState(false);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{etichetta ?? t("Password")}</Label>
      <div className="relative">
        <Lock aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
        <Input id={id} type={visibile ? "text" : "password"} autoComplete={nuova ? "new-password" : "current-password"} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          placeholder={esempio ?? "••••••••"} required minLength={minimo} value={valore} onChange={(e) => onCambia(e.target.value)} disabled={occupato}
          aria-invalid={errore || undefined} aria-describedby={errore ? ID_NOTA : undefined} className={cn(STILE_CAMPO, "pr-12")} />
        <button type="button" onClick={() => setVisibile((v) => !v)} aria-pressed={visibile} aria-label={visibile ? t("Nascondi password") : t("Mostra password")}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-eic-orange">
          {visibile ? <EyeOff aria-hidden="true" className="h-[18px] w-[18px]" /> : <Eye aria-hidden="true" className="h-[18px] w-[18px]" />}
        </button>
      </div>
    </div>
  );
}

/** Gli altri campi delle registrazioni (nome, telefono, partita IVA…), con lo stesso aspetto. */
export function CampoTesto({ id, etichetta, icona: Icona, className, ...resto }: { id: string; etichetta: string; icona?: LucideIcon } & React.ComponentProps<"input">) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{etichetta}</Label>
      <div className="relative">
        {Icona && <Icona aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />}
        <Input id={id} className={cn(STILE_CAMPO, !Icona && "pl-3", className)} {...resto} />
      </div>
    </div>
  );
}

export function BottoneAccesso({ occupato, testo, inCorso }: { occupato: boolean; testo: string; inCorso: string }) {
  return (
    <Button type="submit" className={STILE_BOTTONE} disabled={occupato}>
      {occupato ? <><Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />{inCorso}</> : testo}
    </Button>
  );
}

export function TornaAccesso({ onClick, testo }: { onClick: () => void; testo: string }) {
  return (
    <Button type="button" variant="ghost" className="h-11 w-full text-muted-foreground" onClick={onClick}>
      <ArrowLeft aria-hidden="true" className="mr-2 h-4 w-4" />{testo}
    </Button>
  );
}

/** Fatto: email inviata, account creato, password cambiata. */
export function EsitoAccesso({ titolo, children }: { titolo: string; children?: ReactNode }) {
  return (
    <div role="status" className="space-y-2">
      <CheckCircle2 aria-hidden="true" className="h-10 w-10 text-green-600" />
      <h1 className="pt-1 text-2xl font-bold tracking-tight text-foreground">{titolo}</h1>
      <div className="text-sm leading-relaxed text-muted-foreground">{children}</div>
    </div>
  );
}

/** Entrato, ma da un'altra porta: si dice dove andare e si può uscire. */
export function PortaSbagliata({ children, bottone, onEsci }: { children: ReactNode; bottone: string; onEsci: () => void }) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Accesso non autorizzato</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
      </div>
      <Button type="button" className={STILE_BOTTONE} onClick={onEsci}>{bottone}</Button>
    </div>
  );
}
