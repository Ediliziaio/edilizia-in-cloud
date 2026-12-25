/** Le otto direzioni, come si leggono su una bussola. */
export const DIREZIONI: ReadonlyArray<readonly [azimut: number, nome: string]> = [
  [180, "Sud"], [135, "Sud-est"], [225, "Sud-ovest"], [90, "Est"], [270, "Ovest"], [45, "Nord-est"], [315, "Nord-ovest"], [0, "Nord"],
];
export const nomeDirezione = (azimut: number) =>
  DIREZIONI.reduce((m, d) => Math.abs(((d[0] - azimut + 540) % 360) - 180) < Math.abs(((m[0] - azimut + 540) % 360) - 180) ? d : m)[1];
