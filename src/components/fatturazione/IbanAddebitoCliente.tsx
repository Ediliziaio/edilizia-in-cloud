import { useEffect, useId } from "react";
import { isValidIBAN } from "ibantools";
import { AlertTriangle } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { useIbanAnagrafica, useSalvaIbanAnagrafica } from "@/hooks/useIbanAnagrafica";
import { contiDellAzienda, contoDellIban, pulisciIbanConto } from "@/lib/fatturazione/contiAzienda";
import { METODI_PAGAMENTO_SDI } from "@/types/fatturazione";
import type { AnagraficaAzienda, CoordinateAddebitoCliente } from "@/types/fatturazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function IbanAddebitoCliente({ metodo, anagraficaId, iban, bic, azienda, precompila, onCambia, disabled }: {
  metodo: string;
  anagraficaId: string | null | undefined;
  iban: string | null | undefined;
  bic: string | null | undefined;
  azienda: Partial<AnagraficaAzienda> | null | undefined;
  precompila?: boolean;
  onCambia: (coordinate: CoordinateAddebitoCliente, automatico?: boolean) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const id = useId();
  const { data: anagrafica } = useIbanAnagrafica(anagraficaId);
  const salva = useSalvaIbanAnagrafica();
  const ibanPulito = pulisciIbanConto(iban);
  const nostro = !!contoDellIban(contiDellAzienda(azienda), ibanPulito);
  const valido = !ibanPulito || isValidIBAN(ibanPulito);
  const dallAnagrafica = pulisciIbanConto(anagrafica?.iban_cliente);

  const bicAnagrafica = String(anagrafica?.bic_cliente ?? "").trim();
  const daAnagrafica = !!dallAnagrafica && isValidIBAN(dallAnagrafica) &&
    !contoDellIban(contiDellAzienda(azienda), dallAnagrafica);
  useEffect(() => {
    if (disabled || !precompila || !daAnagrafica || ibanPulito || bic) return;
    onCambia({ iban: dallAnagrafica, bic: bicAnagrafica }, true);
  }, [disabled, precompila, daAnagrafica, ibanPulito, bic, dallAnagrafica, bicAnagrafica, onCambia]);

  const daRicordare = !disabled && !!anagraficaId && !!ibanPulito && valido && !nostro &&
    (dallAnagrafica !== ibanPulito || bicAnagrafica !== String(bic ?? "").trim());

  return (
    <div className="space-y-1.5">
      <Label className="text-[10px] text-muted-foreground" htmlFor={`${id}-iban`}>{t("IBAN del cliente (addebito)")}</Label>
      <Input
        id={`${id}-iban`}
        value={iban ?? ""}
        onChange={(e) => onCambia({ iban: pulisciIbanConto(e.target.value), bic: "" })}
        className={cn("h-7 text-xs font-mono", (!valido || nostro) && "border-destructive")}
        placeholder="IT60X0542811101000000123456"
        disabled={disabled}
      />
      <p className="text-[10px] text-muted-foreground">
        {t("Con {metodo} qui puoi registrare il conto del cliente. L'IBAN nel tracciato FatturaPA è quello del beneficiario.", { metodo: `${metodo} – ${METODI_PAGAMENTO_SDI[metodo as keyof typeof METODI_PAGAMENTO_SDI] ?? ""}` })}
      </p>
      {!valido && <p className="text-[10px] text-destructive">{t("IBAN di addebito non valido.")}</p>}
      {nostro && (
        <p className="flex items-start gap-1 text-[10px] text-amber-700">
          <AlertTriangle className="h-3 w-3 shrink-0 mt-[1px]" />
          {t("Questo è un conto della tua azienda: per l'addebito serve l'IBAN del cliente.")}
        </p>
      )}
      <div className="w-1/2 min-w-[8rem]">
        <Label className="text-[10px] text-muted-foreground" htmlFor={`${id}-bic`}>BIC</Label>
        <Input
          id={`${id}-bic`}
          value={bic ?? ""}
          onChange={(e) => onCambia({ bic: e.target.value.toUpperCase().trim() })}
          className="h-7 text-xs font-mono"
          disabled={disabled}
        />
      </div>
      {!disabled && daAnagrafica && !ibanPulito && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6 w-full text-[10px]"
          onClick={() => onCambia({ iban: dallAnagrafica, bic: bicAnagrafica })}
        >
          {t("Usa l'IBAN del cliente dall'anagrafica")}
        </Button>
      )}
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
