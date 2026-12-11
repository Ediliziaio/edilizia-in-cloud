import { readFileSync } from "node:fs";
import { authorizationLedgerCanonicalNativeFixture } from "./authorizationLedgerCanonicalNative";
export function authorizationLedgerStorageFixture() {
  const native = readFileSync("supabase/migrations/20281026140000_storage_regole_azienda_dal_profilo.sql", "utf8");
  return authorizationLedgerCanonicalNativeFixture() + `
CREATE SCHEMA storage;
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,UNIQUE(bucket_id,name));
CREATE FUNCTION storage.foldername(_name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$SELECT(string_to_array(_name,'/'))[1:cardinality(string_to_array(_name,'/'))-1]$$;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO authenticated;
CREATE POLICY native_unrelated_bucket ON storage.objects TO authenticated USING(bucket_id='unrelated') WITH CHECK(bucket_id='unrelated');
` + native.slice(native.indexOf('drop policy if exists "pna_sel"'))
    + readFileSync("supabase/migrations/20290912174000_action_permissions_ledger_storage.sql", "utf8");
}
