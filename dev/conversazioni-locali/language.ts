export const useT = () => (text: string, values?: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (original, key) => values?.[key] === undefined ? original : String(values[key]));
export const intlCampo = () => 'it-IT';
