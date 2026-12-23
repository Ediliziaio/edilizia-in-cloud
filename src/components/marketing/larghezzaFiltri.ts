// Larghezza della colonna dei filtri del calendario, in pixel.
export const FILTRI_MINIMA = 220;
export const FILTRI_MASSIMA = 420;
export const FILTRI_PREDEFINITA = 280;
export const larghezzaFiltriValida = (px: number) => px >= FILTRI_MINIMA && px <= FILTRI_MASSIMA;
