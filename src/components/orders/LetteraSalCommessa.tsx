// src/components/orders/LetteraSalCommessa.tsx
// La lettera di trasmissione per il SAL di una commessa qualsiasi (scheda SAL): stessa finestra della
// commessa generale. Gli importi vengono dal verbale e dal suo certificato; CIG, CUP e numero del
// contratto dai riferimenti PA della commessa; il committente pubblico decide le citazioni di legge
// e la nota sulla scissione dei pagamenti.
import { useEffect, useMemo } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiRiferimentiPa, type DatiRiferimentiPaCommessa } from "@/hooks/useRiferimentiPaCommessa";
import { DialogLettera } from "@/components/orders/generali/contratto/LetteraTrasmissione";
import { salLetteraDaVerbale, type VerbalePerLettera } from "@/lib/orders/salLettera";
import type { ContrattoLettera } from "@/lib/orders/generali/letteraTrasmissione";

interface DatiCommessaLettera {
  codice: string | null;
  nome: string;
  cliente: string | null;
  contratto: ContrattoLettera | null;
  pubblico: boolean;
}

async function leggiCommessa(orderId: string): Promise<DatiCommessaLettera> {
  const { data, error } = await supabase.from("orders").select("order_code, description, client_name").eq("id", orderId).maybeSingle();
  if (error) throw error;
  // I riferimenti PA sono un aiuto: se non si leggono la lettera esce lo stesso, senza CIG.
  const pa: DatiRiferimentiPaCommessa | null = await leggiRiferimentiPa(orderId).catch((): null => null);
  const rif = pa?.righe.find((r) => r.cig || r.cup || r.numero) ?? null;
  const riferimento = rif?.numero
    ? `${rif.tipo === "convenzione" ? "convenzione" : rif.tipo === "ordine_acquisto" ? "ordine" : "contratto"} n. ${rif.numero}${rif.data ? ` del ${rif.data.split("-").reverse().join("/")}` : ""}`
    : rif?.determina ? `determina ${rif.determina}` : null;
  return {
    codice: data?.order_code ?? null,
    nome: data?.description?.trim() ?? "",
    cliente: data?.client_name?.trim() || null,
    contratto: rif ? { cig: rif.cig, cup: rif.cup, riferimento } : null,
    pubblico: !!pa && (pa.clientePa || pa.righe.some((r) => r.cig || r.cup)),
  };
}

export function LetteraSalCommessa({ orderId, salId, verbali, valoreContratto, puoModificare, onChiusa }: {
  orderId: string;
  /** Il SAL della lettera; null = finestra chiusa. */
  salId: string | null;
  verbali: ReadonlyArray<VerbalePerLettera>;
  valoreContratto: number | null;
  puoModificare: boolean;
  onChiusa: () => void;
}) {
  const t = useT();
  const verbale = salId ? verbali.find((v) => v.id === salId) ?? null : null;
  const commessa = useQuery({
    queryKey: ["lettera-sal-commessa", orderId],
    enabled: !!verbale,
    staleTime: 60_000,
    queryFn: () => leggiCommessa(orderId),
  });
  const sal = useMemo(() => (verbale ? salLetteraDaVerbale(verbale, verbali) : null), [verbale, verbali]);
  const identita = useMemo(
    () => commessa.data ? { codice: commessa.data.codice ?? "", nome: commessa.data.nome, cliente: commessa.data.cliente } : null,
    [commessa.data],
  );
  // Se i dati della commessa non si leggono, la finestra non si aprirebbe mai: lo si dice.
  useEffect(() => {
    if (!salId || !commessa.isError) return;
    toast.error(t("Non riesco a preparare la lettera: i dati della commessa non si leggono. Riprova."));
    onChiusa();
  }, [salId, commessa.isError, onChiusa, t]);
  if (!verbale || !sal || !identita || !commessa.data) return null;
  return (
    <DialogLettera
      aperta
      onChiusa={onChiusa}
      orderId={orderId}
      salId={verbale.id}
      sal={sal}
      contratto={commessa.data.contratto}
      valoreContratto={valoreContratto && valoreContratto > 0 ? valoreContratto : null}
      splitPayment={commessa.data.pubblico}
      pubblico={commessa.data.pubblico}
      commessa={identita}
      puoModificare={puoModificare}
    />
  );
}
