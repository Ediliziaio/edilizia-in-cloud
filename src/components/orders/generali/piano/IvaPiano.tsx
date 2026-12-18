// La vista «Con IVA» del piano: interruttore, aliquota della voce, riga «di cui IVA».
// I conti stanno in lib/orders/generali/pianoIva.ts; qui solo come si vede.
import { AlertTriangle, Percent } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ALIQUOTE_IVA, aliquotaProposta } from "@/lib/orders/generali/pianoIva";
import type { RigaConfronto } from "@/lib/orders/generali/pianoConti";
import { cn } from "@/lib/utils";
import { euro } from "./formato";

export const NESSUNA_ALIQUOTA = "__nessuna";

/** «Senza IVA / Con IVA»: due pulsanti, uno premuto. */
export function InterruttoreIva({ conIva, onCambia, className }: { conIva: boolean; onCambia: (v: boolean) => void; className?: string }) {
  const tr = useT();
  return (
    <div className={cn("generale-iva-interruttore", className)} role="group" aria-label={tr("Importi del piano: senza o con IVA")}>
      <button type="button" aria-pressed={!conIva} onClick={() => onCambia(false)}>{tr("Senza IVA")}</button>
      <button type="button" aria-pressed={conIva} onClick={() => onCambia(true)}>{tr("Con IVA")}</button>
    </div>
  );
}

/** La scritta fissa che dice che gli importi a schermo hanno l'IVA dentro. */
export function ScrittaConIva({ className }: { className?: string }) {
  const tr = useT();
  return (
    <span className={cn("generale-iva-scritta", className)} role="status">
      <Percent aria-hidden="true" className="size-3" />{tr("Importi con IVA")}
    </span>
  );
}

const nomeAliquota = (a: number) => `${String(a).replace(".", ",")}%`;

/** Le aliquote per i menu; quella proposta per la categoria è segnata, non scelta. */
export function ScelteAliquota({ valore, categoria, onScegli }: {
  valore: number | null;
  categoria: string;
  onScegli: (a: number | null) => void;
}) {
  const tr = useT();
  const proposta = aliquotaProposta(categoria);
  const scelte = valore !== null && !ALIQUOTE_IVA.includes(valore) ? [...ALIQUOTE_IVA, valore].sort((a, b) => a - b) : ALIQUOTE_IVA;
  return (
    <DropdownMenuRadioGroup value={valore === null ? NESSUNA_ALIQUOTA : String(valore)}
      onValueChange={(x) => onScegli(x === NESSUNA_ALIQUOTA ? null : Number(x))}>
      {scelte.map((a) => (
        <DropdownMenuRadioItem key={a} value={String(a)}>
          {nomeAliquota(a)}
          {a === proposta && valore !== a && <span className="ml-2 text-[11px] text-muted-foreground">{tr("proposta")}</span>}
        </DropdownMenuRadioItem>
      ))}
      <DropdownMenuRadioItem value={NESSUNA_ALIQUOTA}>{tr("Non indicata")}</DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
}

/**
 * Accanto al nome della voce, solo con l'interruttore acceso: l'aliquota usata per previsto e a
 * finire. Se manca lo dice (lordo = netto) e, se si può modificare, propone quella della categoria.
 */
export function AliquotaVoceRiga({ r, nome, modificabile, onSalva }: {
  r: RigaConfronto;
  nome: string;
  modificabile: boolean;
  onSalva: (a: number | null) => void;
}) {
  const tr = useT();
  if (!r.voce) return null;
  const aliquota = r.aliquota ?? null;
  const proposta = aliquotaProposta(r.voce.categoria);
  const etichetta = aliquota !== null
    ? <span className="generale-iva-pill">{tr("IVA {aliquota}", { aliquota: nomeAliquota(aliquota) })}</span>
    : <span className="generale-iva-pill" data-mancante={r.ivaMancante ? "" : undefined}
        title={r.ivaMancante ? tr("Aliquota non indicata: qui il lordo è uguale al netto.") : undefined}>
        {r.ivaMancante && <AlertTriangle aria-hidden="true" className="size-3" />}{tr("IVA ?")}
      </span>;
  if (!modificabile) return etichetta;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
            aria-label={tr("Aliquota IVA di {voce}", { voce: nome })}>
            {etichetta}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <ScelteAliquota valore={aliquota} categoria={r.voce.categoria} onScegli={onSalva} />
        </DropdownMenuContent>
      </DropdownMenu>
      {aliquota === null && proposta !== null && r.ivaMancante && (
        <button type="button" className="generale-colore-proposta" aria-label={tr("Usa IVA {aliquota} per {voce}", { aliquota: nomeAliquota(proposta), voce: nome })}
          title={tr("L'aliquota usuale per questa categoria. Controlla che sia quella giusta.")}
          onClick={() => onSalva(proposta)}>
          {tr("Usa {aliquota}", { aliquota: nomeAliquota(proposta) })}
        </button>
      )}
    </span>
  );
}

/** Sotto il margine: quanta IVA c'è dentro, perché l'utile con l'IVA non sembri utile vero. */
export function TestoDiCuiIva({ vendite, acquisti }: { vendite: number; acquisti: number }) {
  const tr = useT();
  return <>{tr("di cui IVA: sulle vendite {vendite}, sugli acquisti {acquisti}", { vendite: euro(vendite), acquisti: euro(acquisti) })}</>;
}
