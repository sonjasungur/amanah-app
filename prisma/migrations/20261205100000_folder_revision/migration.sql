-- Additive (owner order D1, 05.12.2026): every folder write gets a new revision; a client write is accepted
-- only against the revision it was based on. Existing folders start with '0'. write_id names the client
-- request that wrote the row, so that a client whose answer got lost recognises its own write.
ALTER TABLE "amanah_data" ADD COLUMN "revision" TEXT NOT NULL DEFAULT '0';
ALTER TABLE "amanah_data" ADD COLUMN "write_id" TEXT;

-- A write that names no new revision (an older image after a rollback) still changes it, so that a tab
-- based on the earlier content is recognised as outdated after rolling forward again.
CREATE FUNCTION amanah_data_new_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."revision" = OLD."revision" THEN
    NEW."revision" := gen_random_uuid()::text;
    NEW."write_id" := NULL;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER amanah_data_revision BEFORE UPDATE OF "data" ON "amanah_data"
  FOR EACH ROW EXECUTE FUNCTION amanah_data_new_revision();
