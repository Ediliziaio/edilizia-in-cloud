import type { ContoContabile } from "@/lib/contabilita/libroGiornale";

export const NATURE: Array<{
  value: ContoContabile["natura"];
  label: string;
  sezione: "SPA" | "SPP" | "CE";
}> = [
  { value: "attivo", label: "Attività (stato patrimoniale)", sezione: "SPA" },
  {
    value: "passivo",
    label: "Passività e netto (stato patrimoniale)",
    sezione: "SPP",
  },
  { value: "costo", label: "Costo (conto economico)", sezione: "CE" },
  { value: "ricavo", label: "Ricavo (conto economico)", sezione: "CE" },
];
