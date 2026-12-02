ALTER TABLE email_outbox ADD COLUMN from_name text,ADD COLUMN attachments jsonb DEFAULT '[]';
