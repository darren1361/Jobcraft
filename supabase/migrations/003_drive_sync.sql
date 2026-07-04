-- Drive sync support: track provenance + extracted text on vault documents
ALTER TABLE documents ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'upload';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS drive_file_id TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS drive_modified_time TIMESTAMPTZ;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS extracted_text TEXT;

-- Idempotency safety net. Partial index: NOT targetable by supabase-js upsert;
-- the sync route does explicit select-then-insert/update.
CREATE UNIQUE INDEX IF NOT EXISTS documents_user_drive_file_idx
  ON documents(user_id, drive_file_id) WHERE drive_file_id IS NOT NULL;

-- Connected Drive folder lives on the one-per-user profiles row
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS drive_folder_id TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS drive_folder_name TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS drive_last_synced_at TIMESTAMPTZ;
