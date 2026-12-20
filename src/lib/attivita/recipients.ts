// Stessi ruoli ammessi per la delega singola e da modello.
const roles = new Set([
  "company_admin",
  "company_staff",
  "employee",
  "worker",
  "salesperson",
  "call_center",
]);
export function canReceiveTask(person: { roles?: readonly string[] | null }) {
  return !person.roles || person.roles.some((role) => roles.has(role));
}
