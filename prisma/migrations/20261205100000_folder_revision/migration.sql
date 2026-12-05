-- Additive (owner order D1, 05.12.2026): every folder write gets a new revision; a client write is accepted
-- only against the revision it was based on. Existing folders start with '0'. write_id names the client
-- request that wrote the row, so that a client whose answer got lost recognises its own write.
ALTER TABLE "amanah_data" ADD COLUMN "revision" TEXT NOT NULL DEFAULT '0';
ALTER TABLE "amanah_data" ADD COLUMN "write_id" TEXT;
