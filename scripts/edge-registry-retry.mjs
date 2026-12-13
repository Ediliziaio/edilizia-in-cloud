// Solo errori di avvio Docker. Un errore del compilatore deve emergere subito.
export function limiteRegistro({ status, error, stderr }) {
  return status === 125 && !error &&
    /too\s*many\s*requests|rate (?:limit )?exceed|\b429\b/i.test(stderr ?? "");
}
