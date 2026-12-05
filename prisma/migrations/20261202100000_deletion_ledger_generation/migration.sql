-- Additive: database generation for the deletion-ledger anchor (Fable NP2-H3). Every anchor write takes the next
-- value and signs it. A sequence is not copied with a table row: an anchor row copied from a newer database into a
-- restored older one carries a generation the older database never reached and is refused.
CREATE SEQUENCE IF NOT EXISTS "deletion_ledger_generation" AS BIGINT START 1;
