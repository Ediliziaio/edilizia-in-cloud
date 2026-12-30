export function serviziDisponibili(admin: boolean, studio: boolean) {
  return import.meta.env.DEV && admin && !studio;
}
