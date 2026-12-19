/** Limite della sola anteprima interattiva. I fotogrammi esportati hanno risoluzione propria. */
export function densitaVista3D(
  w: number,
  h: number,
  dpr: number,
  compatta: boolean,
  memoriaGb?: number,
) {
  const ridotta = compatta || (memoriaGb != null && memoriaGb <= 4);
  const mobile = w <= 540;
  const pixel = mobile ? 520_000 : ridotta ? 850_000 : 1_800_000;
  return Math.min(
    dpr || 1,
    ridotta || mobile ? 1.5 : 2,
    Math.sqrt(pixel / Math.max(1, w * h)),
  );
}
