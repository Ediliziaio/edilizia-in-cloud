/** La prima riga di una scheda: chi è, come raggiungerlo e, a destra, i pulsanti. */
import { useIsMobile } from "@/hooks/use-mobile";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TestataScheda as TestataPagina } from "@/components/orders/TestataScheda";

export function TestataScheda({
  onIndietro,
  etichettaIndietro,
  iniziali,
  nome,
  tipo,
  menu,
  azioniTelefono,
  nuovoTelefono,
  contatti,
  azioni,
}: {
  onIndietro: () => void;
  etichettaIndietro: string;
  iniziali: string;
  nome: string;
  /** Tipo di anagrafica, subito dopo il nome. */
  tipo: ReactNode;
  /** Il menu delle altre azioni: accanto al nome; da telefono dentro il «⋯» della testata. */
  menu: ReactNode;
  /** Da telefono, nel «⋯» prima delle voci del menu. */
  azioniTelefono?: ReactNode;
  /** Da telefono: cosa si può creare, dietro il «+» in fondo alla testata. */
  nuovoTelefono?: ReactNode;
  contatti: ReactNode;
  /** Da computer, a destra sulla stessa riga. */
  azioni: ReactNode;
}) {
  const telefono = useIsMobile();
  if (telefono) return (
    <TestataPagina titolo={nome} indietro={{ etichetta: etichettaIndietro, onClick: onIndietro }} azioni={<>{azioniTelefono}{menu}</>} nuovo={nuovoTelefono} sotto={<>{tipo}{contatti}</>} />
  );
  return (
    // Quando la finestra si stringe i pulsanti vanno a capo, a destra, invece
    // di schiacciare il nome: prima il nome spariva e «41 km · 55 min dalla
    // sede» andava a capo parola per parola.
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
      <Button variant="ghost" size="icon" className="-ml-2 shrink-0" onClick={onIndietro} aria-label={etichettaIndietro}>
        <ArrowLeft className="h-4 w-4" />
      </Button>
      <div aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
        {iniziali}
      </div>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-lg font-semibold tracking-tight" title={nome}>{nome}</h1>
          {tipo}
          {menu}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground [&>*]:whitespace-nowrap">{contatti}</div>
      </div>
      <div className="ml-auto hidden max-w-full flex-wrap items-center justify-end gap-1 md:flex">{azioni}</div>
    </div>
  );
}
