/**
 * Un SAL si approva solo con un contratto uscito dalla bozza o firmato (02/01/2027): approvarlo vuol dire riconoscere
 * un debito verso la ditta. La firma (digitale o su carta) non cambia lo stato, perciò contano tutti e due.
 * I lavori «senza contratto scritto» non hanno un documento da firmare. La stessa regola sta nel database
 * (`sal_sub_contratto_pronto`): si cambiano insieme.
 */
export function contrattoDaFirmare(c: { stato?: string; firmato_il?: string | null; senza_documento?: boolean | null } | null | undefined): boolean {
  return !!c && c.stato === "bozza" && !c.firmato_il && !c.senza_documento;
}
