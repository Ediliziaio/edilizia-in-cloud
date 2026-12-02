/**
 * «Sto emettendo una fattura, con questo cliente abbiamo RIBA a 60gg, dove posso inserire il suo
 * IBAN?» (02/12/2026). Da nessuna parte: i campi bancari dell'editor comparivano solo con
 * «MP05 – Bonifico», e con RiBa, RID o SDD — dove l'incasso è un addebito sul conto del CLIENTE —
 * non c'era posto né sulla fattura né nell'XML, che per DettaglioPagamento ha un unico <IBAN>.
 *
 * Qui si scrive quell'IBAN, lo si prende dall'anagrafica del cliente se c'è già, e lo si ricorda
 * lì per la prossima fattura. L'IBAN finisce in `iban_pagamento`, cioè nell'XML e sul PDF.
 */
import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useIbanAnagrafica, useSalvaIbanAnagrafica } from "@/hooks/useIbanAnagrafica";
import { contiDellAzienda, contoDellIban, ibanValido, pulisciIbanConto } from "@/lib/fatturazione/contiAzienda";
import { METODI_PAGAMENTO_SDI } from "@/types/fatturazione";
import type { AnagraficaAzienda } from "@/types/fatturazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface CampiAddebito {
  iban_pagamento?: string;
  bic_pagamento?: string;
}

export function IbanAddebitoCliente({ metodo, anagraficaId, iban, bic, azienda, onCambia, disabled }: {
  metodo: string;
  anagraficaId: string | null | undefined;
  iban: string | null | undefined;
  bic: string | null | undefined;
  azienda: Partial<AnagraficaAzienda> | null | undefined;
  onCambia: (campi: CampiAddebito) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const { data: anagrafica } = useIbanAnagrafica(anagraficaId);
  const salva = useSalvaIbanAnagrafica();
  const ibanPulito = pulisciIbanConto(iban);
  // Un IBAN nostro qui è quasi sempre un residuo del bonifico: la banca presenterebbe l'effetto
  // su noi stessi, e il cliente vedrebbe in fattura il conto sbagliato.
  const nostro = !!contoDellIban(contiDellAzienda(azienda), ibanPulito);
  const valido = !ibanPulito || ibanValido(ibanPulito);
  const dallAnagrafica = pulisciIbanConto(anagrafica?.iban_cliente);

  // L'IBAN del cliente, se l'anagrafica ce l'ha, si scrive da solo: una volta per documento, e
  // solo quando il campo è vuoto o porta ancora un conto nostro.
  const precompilato = useRef(false);
  useEffect(() => {
    if (disabled || precompilato.current || !dallAnagrafica) return;
    if (ibanPulito && !nostro) return;
    precompilato.current = true;
    onCambia({ iban_pagamento: dallAnagrafica, bic_pagamento: String(anagrafica?.bic_cliente ?? "").trim() });
  }, [disabled, dallAnagrafica, ibanPulito, nostro, anagrafica, onCambia]);

  const daRicordare = !disabled && !!anagraficaId && !!ibanPulito && valido && !nostro && dallAnagrafica !== ibanPulito;

  return (
    <div className="space-y-1.5">
      <Label className="text-[10px] text-muted-foreground" htmlFor="iban-addebito-cliente">{t("IBAN del cliente (addebito)")}</Label>
      <Input
        id="iban-addebito-cliente"
        value={iban ?? ""}
        onChange={(e) => onCambia({ iban_pagamento: pulisciIbanConto(e.target.value) })}
        className={cn("h-7 text-xs font-mono", (!valido || nostro) && "border-destructive")}
        placeholder="IT60X0542811101000000123456"
        disabled={disabled}
      />
      <p className="text-[10px] text-muted-foreground">
        {t("Con {metodo} l'importo è addebitato sul conto del cliente: qui va il suo IBAN, ed è quello che finisce nell'XML.", { metodo: `${metodo} – ${METODI_PAGAMENTO_SDI[metodo as keyof typeof METODI_PAGAMENTO_SDI] ?? ""}` })}
      </p>
      {!valido && <p className="text-[10px] text-destructive">{t("IBAN non valido: lo SdI lo rifiuta.")}</p>}
      {nostro && (
        <p className="flex items-start gap-1 text-[10px] text-amber-700">
          <AlertTriangle className="h-3 w-3 shrink-0 mt-[1px]" />
          {t("Questo è un conto della tua azienda: per l'addebito serve l'IBAN del cliente.")}
        </p>
      )}
      <div className="w-1/2 min-w-[8rem]">
        <Label className="text-[10px] text-muted-foreground" htmlFor="bic-addebito-cliente">BIC</Label>
        <Input
          id="bic-addebito-cliente"
          value={bic ?? ""}
          onChange={(e) => onCambia({ bic_pagamento: e.target.value.toUpperCase().trim() })}
          className="h-7 text-xs font-mono"
          disabled={disabled}
        />
      </div>
      {daRicordare && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6 w-full text-[10px]"
          disabled={salva.isPending}
          onClick={() => salva.mutate(
            { anagraficaId: anagraficaId!, iban: ibanPulito, bic: String(bic ?? "").trim() || null },
            { onSuccess: () => toast.success(t("IBAN salvato sul cliente")), onError: () => toast.error(t("IBAN non salvato sul cliente")) },
          )}
        >
          {t("Ricorda questo IBAN sul cliente")}
        </Button>
      )}
    </div>
  );
}
