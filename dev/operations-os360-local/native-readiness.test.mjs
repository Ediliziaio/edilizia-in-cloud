import {test,after}from'node:test';
import assert from'node:assert/strict';
import {PGlite}from'@electric-sql/pglite';
import {paginationFixtureSql}from'../../scripts/operations-os360/pagination-fixture.mjs';
import {nativeReadinessSql,evaluateNativeReadiness,expectedMigrationHistory}from'./native-readiness.mjs';
const db=new PGlite();after(()=>db.close());
test('current fixture cannot be mistaken for canonical native backend',async()=>{await db.exec(paginationFixtureSql(1));const metadata=(await db.query(nativeReadinessSql)).rows[0].metadata;const verdict=evaluateNativeReadiness(metadata,null);assert.equal(verdict.metadata_ready,false);assert.equal(verdict.permissions_certified,false);assert.ok(verdict.blockers.some(b=>b.kind==='synthetic_helper'));assert.ok(verdict.blockers.some(b=>b.kind==='canonical_history_mismatch'));});
test('missing or empty metadata never grants readiness even with matching history',()=>{const verdict=evaluateNativeReadiness({helpers:[],tables:[],protected_columns:[],auth_sessions:true,migration_history:true},expectedMigrationHistory());assert.equal(verdict.metadata_ready,false);assert.ok(verdict.blockers.some(b=>b.kind==='incomplete_metadata'));});
