/** «Sembra già in anagrafica»: chi è, perché, e cosa farci. Avvisa e non blocca: le omonimie esistono. */
import type { ReactNode } from "react";
import { UserCheck } from "lucide-react";
import { RigaCliente } from "@/components/orders/RigaCliente";
import type { ClienteDaCercare } from "@/lib/orders/nuovaCommessaProposte";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function AvvisoClienteEsistente<T extends ClienteDaCercare & { id: string }>({ simili, azione }: {
  simili: Array<{ cliente: T; motivo: string }>;
  azione?: (cliente: T) => ReactNode;
}) {
  const t = useT();
  if (simili.length === 0) return null;
  return (
    <div role="status" className="rounded-lg border border-orange-300 bg-orange-50/60 p-2.5 dark:border-orange-500/40 dark:bg-orange-500/10">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-800 dark:text-orange-300">
        <UserCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
        {t(simili.length === 1 ? "Sembra già in anagrafica" : "{n} clienti simili già in anagrafica", { n: simili.length })}
      </p>
      <ul className="mt-1.5 space-y-1.5">
        {simili.map(({ cliente, motivo }) => (
          <li key={cliente.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-background p-2 text-sm">
            <RigaCliente cliente={cliente} className="basis-40" />
            <span className="shrink-0 text-xs text-muted-foreground">{motivo}</span>
            {azione?.(cliente)}
          </li>
        ))}
      </ul>
    </div>
  );
}
