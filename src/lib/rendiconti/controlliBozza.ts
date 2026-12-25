import type { usePermissions } from "@/hooks/usePermissions";
import type { RendicontoAzienda } from "./rendicontiAzienda";
import { situazioneFatturazione } from "./riepilogoCommittenti";

type Accesso = Pick<
  ReturnType<typeof usePermissions>,
  | "canViewOrders"
  | "canEditOrders"
  | "canViewCustomers"
  | "canViewOrderAmounts"
  | "isLoading"
  | "loadError"
  | "solaLettura"
>;

export function bloccoBozza(p: Accesso) {
  if (p.isLoading) return "Verifica dei permessi in corso…";
  if (p.loadError) return "Permessi non disponibili. Ricarica la pagina.";
  if (!p.canViewOrders)
    return "Per preparare la bozza serve l’accesso alle commesse.";
  if (!p.canViewOrderAmounts)
    return "Per preparare la bozza serve il permesso «Venduto e importi».";
  if (p.solaLettura)
    return "Profilo in sola lettura. Chiedi al titolare di abilitare la scrittura.";
  if (!p.canEditOrders)
    return "Per salvare la bozza serve il permesso di modifica delle commesse.";
  if (!p.canViewCustomers)
    return "Per salvare e riaprire la bozza serve il permesso di lettura dei clienti.";
  return null;
}

export function anomaliePeriodo(dati: readonly RendicontoAzienda[]) {
  const valide = dati.filter(
    (r) =>
      situazioneFatturazione(r) && situazioneFatturazione(r) !== "fatturato",
  );
  const attesa = valide.filter((r) => situazioneFatturazione(r) === "da_sal");
  return {
    prezzi: valide.filter((r) => r.senza_prezzo > 0),
    giornalieri: valide.filter(
      (r) =>
        r.stato === "bozza" ||
        r.rapportini_nuovi > 0 ||
        r.rapportini_ritirati > 0 ||
        r.righe === 0,
    ),
    attesa,
    senzaCliente: attesa.filter((r) => !r.committente_id),
  };
}
