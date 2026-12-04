import assert from "node:assert/strict";

/** Local synthetic data only. Compare against the previous single-order
 * primitive before using this context in company-wide operational readers. */
export async function verifyFieldBatch(db) {
  const A = "a0000000-0000-4000-8000-000000000001";
  const U = "80000000-0000-4000-8000-000000000001";
  const E = "80000000-0000-4000-8000-000000000002";
  const H = "80000000-0000-4000-8000-000000000003";
  await db.query("BEGIN");
  try {
    await db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [U, A]);
    await db.query("INSERT INTO user_roles VALUES($1,'employee')", [U]);
    await db.query(
      "INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)",
      [E, A, U],
    );
    await db.query(
      "INSERT INTO hr_profili(id,company_id,user_id) VALUES($1,$2,$3)",
      [H, A, U],
    );
    await db.query(
      "CREATE TEMP TABLE field_batch_fixture AS SELECT gen_random_uuid() AS order_id,gen_random_uuid() AS phase_id,n%3 AS kind FROM generate_series(1,200)n",
    );
    await db.query(
      "INSERT INTO orders(id,company_id) SELECT order_id,$1 FROM field_batch_fixture",
      [A],
    );
    await db.query(
      "INSERT INTO order_work_phases(id,company_id,order_id) SELECT phase_id,$1,order_id FROM field_batch_fixture",
      [A],
    );
    await db.query(
      "INSERT INTO order_employees(order_id,employee_id,phase_id) SELECT order_id,$1,phase_id FROM field_batch_fixture WHERE kind=0",
      [E],
    );
    await db.query(
      "INSERT INTO order_campo_assignments(company_id,order_id,user_id) SELECT $1,order_id,$2 FROM field_batch_fixture WHERE kind=1",
      [A, U],
    );
    const orders = (
      await db.query(
        "SELECT array_agg(order_id) AS ids FROM field_batch_fixture",
      )
    ).rows[0].ids;
    const args = [A, U, orders, "2026-12-04"];
    const rows = (
      await db.query(
        "SELECT * FROM private.authorization_field_assignments($1,$2,$3::uuid[],$4::date)",
        args,
      )
    ).rows;
    assert.equal(rows.length, 200);
    assert.equal(rows.filter((row) => row.context.assigned).length, 133);
    const differences = await db.query(
      `WITH batch AS MATERIALIZED(SELECT * FROM private.authorization_field_assignments($1,$2,$3::uuid[],$4::date))
      SELECT b.order_id FROM batch b WHERE b.context IS DISTINCT FROM private.authorization_field_assignment($1,$2,b.order_id,$4::date)`,
      args,
    );
    assert.equal(differences.rows.length, 0);
    const source = (
      await db.query(
        "SELECT prosrc FROM pg_proc WHERE oid='private.authorization_field_assignments(uuid,uuid,uuid[],date)'::regprocedure",
      )
    ).rows[0].prosrc;
    const expression = source
      .replace(/\b_company\b/g, "$1::uuid")
      .replace(/\b_actor\b/g, "$2::uuid")
      .replace(/\b_orders\b/g, "$3::uuid[]")
      .replace(/\b_day\b/g, "$4::date");
    const plan = (
      await db.query(`EXPLAIN(ANALYZE,BUFFERS,FORMAT JSON) ${expression}`, args)
    ).rows[0]["QUERY PLAN"][0];
    const nodes = [];
    const visit = (node) => {
      nodes.push(node);
      for (const child of node.Plans ?? []) visit(child);
    };
    visit(plan.Plan);
    const contexts = nodes.filter((node) =>
      /^CTE (actor_scope|people|scoped_order)$/.test(
        node["Subplan Name"] ?? "",
      ),
    );
    assert.equal(contexts.length, 3);
    assert(contexts.every((node) => node["Actual Loops"] <= 1));
    assert.equal(plan.Plan["Actual Rows"], 200);
    return {
      checks: 4,
      orders: 200,
      execution_ms: plan["Execution Time"],
      context_initializations: contexts.map((node) => ({
        name: node["Subplan Name"],
        loops: node["Actual Loops"],
      })),
    };
  } finally {
    await db.query("ROLLBACK");
  }
}
