-- AlterTable
ALTER TABLE "Media" ADD COLUMN "sourceMediaId" TEXT,
ADD COLUMN "aspectPreset" TEXT;

-- CreateIndex
CREATE INDEX "Media_organizationId_sourceMediaId_idx" ON "Media"("organizationId", "sourceMediaId");

-- AddForeignKey
ALTER TABLE "Media" ADD CONSTRAINT "Media_sourceMediaId_fkey" FOREIGN KEY ("sourceMediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce same-organization derivative provenance and prevent self-references at DB level.
CREATE OR REPLACE FUNCTION enforce_media_source_same_org()
RETURNS TRIGGER AS $$
DECLARE
  source_org TEXT;
BEGIN
  IF NEW."sourceMediaId" IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW."sourceMediaId" = NEW."id" THEN
    RAISE EXCEPTION 'Media asset cannot reference itself as sourceMediaId'
      USING ERRCODE = '23514';
  END IF;

  SELECT "organizationId" INTO source_org
  FROM "Media"
  WHERE "id" = NEW."sourceMediaId";

  IF source_org IS NULL THEN
    RAISE EXCEPTION 'Referenced source media % does not exist', NEW."sourceMediaId"
      USING ERRCODE = '23503';
  END IF;

  IF source_org <> NEW."organizationId" THEN
    RAISE EXCEPTION 'Cross-organization sourceMediaId reference is not allowed'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_media_source_same_org_trigger
BEFORE INSERT OR UPDATE OF "sourceMediaId", "organizationId" ON "Media"
FOR EACH ROW
EXECUTE FUNCTION enforce_media_source_same_org();
