import type { useAffidabilitaConto } from "@/hooks/useAffidabilitaConto";
import type { useMerceDaFatturare } from "@/hooks/useMerceDaFatturare";

export function margineDaVerificare(m: ReturnType<typeof useMerceDaFatturare>["data"], verifiche?: ReturnType<typeof useAffidabilitaConto>) {
  return !!verifiche && (!m || m.bolle > 0 || m.bolleFuori > 0 || m.righeSenzaValore > 0 ||
    verifiche.parziale || verifiche.isError || verifiche.isLoading || !verifiche.esito ||
    verifiche.esito.nonControllati.length > 0 || verifiche.esito.controlli.some(c => c.gravita === "margine" || c.codice === "oda_ricevuti_senza_fattura"));
}
