import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

import { NOMI_RATA } from "@/lib/computo/nomiRata";

/** Il nome non decide importo, scadenza o momento: gli accordi restano indipendenti. */
export function NomeRata({ value, onChange, numero }: { value: string; onChange: (value: string) => void; numero: number }) {
  const t = useT();
  const [libera, setLibera] = useState(!NOMI_RATA.some(n => n === value));
  const standard = NOMI_RATA.some(n => n === value);
  const aMano = libera || !standard;
  return <div className="flex gap-1">
    {aMano && <Input aria-label={t("Nome della rata {k}", { k: numero })} className="h-10 min-w-0 flex-1 text-base lg:h-8 lg:text-sm" maxLength={200} value={value} onChange={e => onChange(e.target.value)} />}
    <Select value={libera || !standard ? "libera" : value} onValueChange={v => {
      setLibera(v === "libera");
      if (v !== "libera") onChange(v);
    }}>
      <SelectTrigger aria-label={t("Tipo di rata {k}", { k: numero })} className={`h-10 text-sm lg:h-8 lg:text-xs ${aMano ? "w-10 shrink-0 justify-center px-0 [&>span]:sr-only lg:w-8" : ""}`}><SelectValue /></SelectTrigger>
      <SelectContent>{NOMI_RATA.map(n => <SelectItem key={n} value={n}>{t(n)}</SelectItem>)}<SelectItem value="libera">{t("Voce libera")}</SelectItem></SelectContent>
    </Select>
  </div>;
}
