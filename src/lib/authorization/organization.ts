import type { AuthorizationOrgPerson } from "./api";

/** UI candidates only; every grant is rechecked against authoritative HR by
 * the server. Keep intermediate people without login in the traversal. */
export function descendantAccountPeople(
  people: readonly AuthorizationOrgPerson[],
  userId: string,
): AuthorizationOrgPerson[] {
  const roots = people.filter((person) => person.user_id === userId);
  if (roots.length !== 1) return [];
  const seen = new Set<string>([roots[0].id]);
  const children = new Map<string, AuthorizationOrgPerson[]>();
  for (const person of people)
    if (person.responsabile_id)
      children.set(person.responsabile_id, [
        ...(children.get(person.responsabile_id) ?? []),
        person,
      ]);
  const queue = [...(children.get(roots[0].id) ?? [])];
  const result: AuthorizationOrgPerson[] = [];
  for (let position = 0; position < queue.length; position++) {
    const person = queue[position];
    if (seen.has(person.id)) return [];
    seen.add(person.id);
    if (person.user_id) result.push(person);
    queue.push(...(children.get(person.id) ?? []));
  }
  return result;
}
