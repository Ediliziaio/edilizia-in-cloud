export function serviziDisponibili(admin: boolean, studio: boolean) {
  return admin && !studio;
}
