-- Additive: signature of the deletion-ledger anchor (owner order 01.12.2026, rollback protection).
-- Existing rows stay without signature; the application refuses them until `deletion-ledger.mjs sign-anchor`.
ALTER TABLE "deletion_ledger_anchor" ADD COLUMN "mac" TEXT;
