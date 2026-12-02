-- Match actual catalog referential actions, not the old minimal fixture's NO ACTION.
ALTER TABLE marketing_opportunities DROP CONSTRAINT marketing_opportunities_contact_id_fkey;
ALTER TABLE marketing_opportunities ADD CONSTRAINT marketing_opportunities_contact_id_fkey FOREIGN KEY(contact_id)REFERENCES marketing_contacts(id)ON DELETE CASCADE;
ALTER TABLE marketing_opportunity_notes ADD CONSTRAINT fixture_note_opportunity FOREIGN KEY(opportunity_id)REFERENCES marketing_opportunities(id)ON DELETE CASCADE;
ALTER TABLE marketing_contact_notes ADD CONSTRAINT fixture_note_contact FOREIGN KEY(contact_id)REFERENCES marketing_contacts(id)ON DELETE CASCADE;
ALTER TABLE marketing_contact_activities ADD CONSTRAINT fixture_activity_contact FOREIGN KEY(contact_id)REFERENCES marketing_contacts(id)ON DELETE CASCADE;
ALTER TABLE appointments ADD CONSTRAINT fixture_appointment_contact FOREIGN KEY(contact_id)REFERENCES marketing_contacts(id)ON DELETE SET NULL;
CREATE TABLE fixture_private_contact_relation(company_id uuid,contact_id uuid REFERENCES marketing_contacts(id)ON DELETE CASCADE,commercial_pipeline_id uuid);
