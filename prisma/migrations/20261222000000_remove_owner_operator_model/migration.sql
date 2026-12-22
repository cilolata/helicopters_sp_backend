ALTER TABLE "aircraft" DROP COLUMN IF EXISTS "owner";
ALTER TABLE "aircraft" DROP COLUMN IF EXISTS "operator";
ALTER TABLE "aircraft" DROP COLUMN IF EXISTS "model";

ALTER TABLE "anac_registry" DROP COLUMN IF EXISTS "owner";
ALTER TABLE "anac_registry" DROP COLUMN IF EXISTS "operator";
ALTER TABLE "anac_registry" DROP COLUMN IF EXISTS "model";
