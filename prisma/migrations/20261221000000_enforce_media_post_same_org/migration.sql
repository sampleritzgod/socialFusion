-- Add composite unique key on Media to match Post and SocialAccount.
CREATE UNIQUE INDEX "Media_organizationId_id_key" ON "Media"("organizationId", "id");

-- Enforce at the database level that _MediaToPost only links Media and Post
-- belonging to the same organization.
CREATE OR REPLACE FUNCTION enforce_media_post_same_org()
RETURNS TRIGGER AS $$
DECLARE
  media_org TEXT;
  post_org TEXT;
BEGIN
  SELECT "organizationId" INTO media_org FROM "Media" WHERE "id" = NEW."A";
  SELECT "organizationId" INTO post_org FROM "Post" WHERE "id" = NEW."B";
  IF media_org IS NULL OR post_org IS NULL OR media_org <> post_org THEN
    RAISE EXCEPTION 'Cross-organization media attachment is not allowed'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "enforce_media_post_same_org_trigger"
BEFORE INSERT OR UPDATE ON "_MediaToPost"
FOR EACH ROW
EXECUTE FUNCTION enforce_media_post_same_org();
