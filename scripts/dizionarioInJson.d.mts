export function dizionarioDaSorgente(sorgente: string, nome?: string, leggiBase?: ((nome: string) => string) | null): Record<string, string>;

export function frasiUsate(dizionario: Record<string, string>, sorgenti: Iterable<string>): Record<string, string>;
