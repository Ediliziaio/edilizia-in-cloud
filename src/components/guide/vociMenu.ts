import { createContext, useContext, useEffect } from "react";

/** Il menu sa quali pagine può aprire la persona: lo dice alle guide, che stanno fuori dal menu. */
export const ContestoVociMenu = createContext<((url: string[]) => void) | null>(null);

export function useVociPerGuide(voci: { url: string }[], pronto: boolean) {
  const segnala = useContext(ContestoVociMenu);
  const elenco = pronto ? voci.map(v => v.url).join("\n") : "";
  useEffect(() => { segnala?.(elenco ? elenco.split("\n") : []); }, [segnala, elenco]);
}
