import assert from "node:assert/strict";

/** Native SQL assertions; caller supplies only its own synthetic database. */
export async function verifyFieldAssignment(db) {
  const company = "a0000000-0000-4000-8000-000000000001",
    actor = "10000000-0000-4000-8000-000000000002";
  const order = "50000000-0000-4000-8000-000000000001",
    phase = "50000000-0000-4000-8000-000000000002",
    employee = "50000000-0000-4000-8000-000000000003";
  const value = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const context = () =>
    value(
      "SELECT private.authorization_field_assignment($1,$2,$3,'2026-12-04')",
      [company, actor, order],
    );
  await db.query("BEGIN");
  let checks = 0;
  try {
    const before = await value(
      "SELECT to_jsonb(s) FROM public.staff_permissions s WHERE user_id=$1",
      [actor],
    );
    await db.query("INSERT INTO orders(id,company_id) VALUES($1,$2)", [
      order,
      company,
    ]);
    await db.query(
      "INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",
      [phase, company, order],
    );
    await db.query(
      "INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)",
      [employee, company, actor],
    );
    await db.query(
      "INSERT INTO order_employees(order_id,employee_id,phase_id) VALUES($1,$2,$3)",
      [order, employee, phase],
    );
    await db.query(
      "INSERT INTO order_campo_assignments(company_id,order_id,user_id,da_lavori) VALUES($1,$2,$3,true)",
      [company, order, actor],
    );
    const scoped = await context();
    assert.equal(scoped.assigned, true);
    assert.equal(scoped.whole_order, false);
    assert.deepEqual(scoped.phase_ids, [phase]);
    checks++;
    await db.query("DELETE FROM order_employees WHERE order_id=$1", [order]);
    assert.equal((await context()).assigned, false);
    checks++;
    await db.query(
      "UPDATE order_campo_assignments SET da_lavori=false,data_fine_prevista='2020-01-01' WHERE order_id=$1",
      [order],
    );
    assert.equal((await context()).whole_order, true);
    checks++;
    await db.query("UPDATE profiles SET is_blocked=true WHERE id=$1", [actor]);
    assert.equal((await context()).assigned, false);
    checks++;
    await db.query("UPDATE profiles SET is_blocked=false WHERE id=$1", [actor]);
    for (const role of ["anon", "authenticated", "service_role"]) {
      assert.equal(
        await value(
          "SELECT has_function_privilege($1,'private.authorization_field_assignment(uuid,uuid,uuid,date)','EXECUTE')",
          [role],
        ),
        false,
      );
      checks++;
    }
    assert.deepEqual(
      await value(
        "SELECT to_jsonb(s) FROM staff_permissions s WHERE user_id=$1",
        [actor],
      ),
      before,
    );
    checks++;
    return checks;
  } finally {
    await db.query("ROLLBACK");
  }
}
