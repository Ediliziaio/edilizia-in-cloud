/**
 * «Modulo del rapportino» sulla scheda della commessa: l'ufficio forza su questo cantiere un modulo diverso da quello
 * che l'azienda ha deciso (predefinito o assegnato per committente, lavorazione, tipo di commessa).
 *
 * Il valore di partenza è «quello che decide l'azienda»: finché nessuno sceglie, la commessa non ha nulla di suo e
 * segue le impostazioni. Il selettore compare solo dove serve davvero — l'azienda ha più di un modulo, o questa
 * commessa ne ha già uno forzato: con un modulo solo non c'è niente da scegliere.
 */
import { toast } from "sonner";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useModuliAzienda, useModuloScelto, useScegliModulo } from "@/hooks/useModuliCantiere";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ModuloRapportinoCommessa({ orderId, companyId, puoModificare }: {
  orderId: string; companyId: string | undefined; puoModificare: boolean;
}) {
  const t = useT();
  const { data: moduli = [] } = useModuliAzienda(companyId, "rapportino");
  const { data: scelto = null } = useModuloScelto(orderId, "rapportino");
  const scegli = useScegliModulo(orderId, "rapportino");
  // Uno spento non si propone più, ma se è quello già scelto qui va mostrato: altrimenti il selettore mente.
  const sceglibili = moduli.filter(m => m.attivo || m.id === scelto);
  if (sceglibili.length < 2 && !scelto) return null;
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {t("Modulo del rapportino")}
      <UniformSelect
        aria-label={t("Modulo del rapportino")}
        className="h-9 min-w-0 max-w-56 rounded-md border bg-background px-2 text-sm text-foreground disabled:opacity-60"
        value={scelto ?? ""}
        disabled={!puoModificare || scegli.isPending}
        onChange={e => scegli.mutate(e.target.value || null, {
          onSuccess: () => toast.success(t("Modulo del rapportino aggiornato")),
          onError: err => toast.error(t((err as { code?: string } | null)?.code === "42501"
            ? "Non hai il permesso di cambiare questa commessa."
            : "Non sono riuscito a salvare la scelta. Riprova tra poco.")),
        })}
      >
        <option value="">{t("Quello che decide l’azienda")}</option>
        {sceglibili.map(m => <option key={m.id} value={m.id}>{m.nome}{m.attivo ? "" : ` · ${t("spento")}`}</option>)}
      </UniformSelect>
    </label>
  );
}
