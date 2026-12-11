/**
 * Area superadmin → scheda azienda → Onboarding: copiare qui il modulo di cantiere di un'altra azienda.
 * Serve all'affiancamento di una nuova impresa, che parte dal modulo di una che fa già lo stesso mestiere.
 *
 * Tre cose che non cambiano (lato server, `modulo_cantiere_copia`): solo superadmin, traccia in
 * admin_audit_log, e **mai una sovrascrittura in silenzio** — se l'azienda ha già un modulo che la copia
 * toccherebbe, il server si ferma e qui si chiede conferma.
 */
import { useMemo, useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useCopiaModulo, useModuliPiattaforma, chiedeConferma } from "@/hooks/useLibreriaModuli";
import { messaggioErrore } from "@/lib/messaggioErrore";

export function CopiaModuloCantiere({ companyId, companyName }: { companyId: string; companyName?: string }) {
  const { data: moduli = [], isLoading } = useModuliPiattaforma();
  const copia = useCopiaModulo();
  const [sorgente, setSorgente] = useState("");

  // Il modulo di un'altra azienda: il proprio non si copia su sé stesso.
  const altrui = useMemo(() => moduli.filter(m => m.company_id !== companyId), [moduli, companyId]);
  const suoi = useMemo(() => moduli.filter(m => m.company_id === companyId), [moduli, companyId]);

  const esegui = async (sovrascrivi: boolean) => {
    if (!sorgente) return;
    try {
      const esito = await copia.mutateAsync({ sorgente, aCompany: companyId, sovrascrivi });
      toast.success(esito.sovrascritto
        ? `«${esito.nome}» sostituito su ${esito.a} (da ${esito.da}).`
        : `«${esito.nome}» copiato su ${esito.a} (da ${esito.da}).`);
      setSorgente("");
    } catch (e) {
      // 23505: l'azienda ha già un modulo che questa copia toccherebbe. Si chiede, non si sovrascrive.
      if (chiedeConferma(e)) {
        if (window.confirm(`${messaggioErrore(e)}\n\nIl modulo attuale verrà sostituito; i rapportini già scritti non cambiano.`)) {
          await esegui(true);
        }
        return;
      }
      toast.error(messaggioErrore(e));
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Modulo di cantiere</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">
          {suoi.length
            ? `${companyName ?? "L'azienda"} ha ${suoi.length === 1 ? "un modulo" : `${suoi.length} moduli`}: ${suoi.map(m => `${m.nome} (${m.tipo})`).join(", ")}.`
            : `${companyName ?? "L'azienda"} non ha ancora un modulo: copiane uno da un'impresa dello stesso mestiere, poi adattalo insieme a lei.`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <UniformSelect aria-label="Modulo da copiare" value={sorgente} disabled={isLoading || copia.isPending}
            onChange={e => setSorgente(e.target.value)}
            className="h-9 min-w-64 flex-1 rounded-md border bg-background px-2 text-sm">
            <option value="">{isLoading ? "Carico i moduli…" : "Scegli il modulo da copiare…"}</option>
            {altrui.map(m => (
              <option key={m.id} value={m.id}>
                {m.azienda} · {m.nome} ({m.tipo}, {m.campi} camp{m.campi === 1 ? "o" : "i"}{m.settore ? `, ${m.settore}` : ""})
              </option>
            ))}
          </UniformSelect>
          <Button type="button" size="sm" className="h-9" disabled={!sorgente || copia.isPending} onClick={() => void esegui(false)}>
            {copia.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Copy className="mr-1.5 h-4 w-4" />}
            Copia qui
          </Button>
        </div>
        {altrui.length === 0 && !isLoading && (
          <p className="text-xs text-muted-foreground">Nessun'altra azienda ha un modulo da copiare.</p>
        )}
      </CardContent>
    </Card>
  );
}
