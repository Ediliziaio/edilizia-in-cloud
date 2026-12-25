/** Il numero da comporre, o `null` se quello scritto non è un numero (stessa soglia di «Contatta»: sei cifre). */
export function linkTelefono(telefono?: string | null): string | null {
  const pulito = (telefono ?? "").replace(/[^\d+]/g, "");
  return pulito.replace(/\D/g, "").length >= 6 ? `tel:${pulito}` : null;
}

/** Il navigatore già puntato sul cantiere: parte da dove si è. */
export function linkNavigatore(indirizzo?: string | null): string | null {
  const pulito = indirizzo?.trim();
  return pulito ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(pulito)}` : null;
}
