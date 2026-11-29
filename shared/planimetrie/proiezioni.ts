/** Definizioni persistenti dei tagli, in centimetri nelle coordinate della pianta. */
export interface PuntoTaglio { x: number; y: number }
export type Taglio = { asse: "orizzontale" | "verticale"; valore: number } | { p1: PuntoTaglio; p2: PuntoTaglio; inverti?: boolean };
export interface TaglioNominato { id: string; nome: string; taglio: Taglio }
const puntoValido = (p: unknown): p is PuntoTaglio => !!p && typeof p === "object" && "x" in p && "y" in p && typeof p.x === "number" && Number.isFinite(p.x) && typeof p.y === "number" && Number.isFinite(p.y);
export function taglioValido(dato: unknown): dato is Taglio {
  if (!dato || typeof dato !== "object") return false;
  if ("asse" in dato) return (dato.asse === "orizzontale" || dato.asse === "verticale") && "valore" in dato && typeof dato.valore === "number" && Number.isFinite(dato.valore);
  if (!("p1" in dato) || !("p2" in dato) || !puntoValido(dato.p1) || !puntoValido(dato.p2)) return false;
  return Math.hypot(dato.p2.x - dato.p1.x, dato.p2.y - dato.p1.y) >= 0.01 && (!("inverti" in dato) || typeof dato.inverti === "boolean");
}
export function sezioniProgettoValide(dato: unknown): dato is TaglioNominato[] {
  if (!Array.isArray(dato) || dato.length > 100) return false;
  const ids = new Set<string>();
  return dato.every(s => {
    if (!s || typeof s !== "object" || typeof s.id !== "string" || !s.id.trim() || s.id.length > 100 || ids.has(s.id) || typeof s.nome !== "string" || !s.nome.trim() || s.nome.length > 120 || !taglioValido(s.taglio)) return false;
    ids.add(s.id); return true;
  });
}
