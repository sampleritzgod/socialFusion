-- AlterTable
ALTER TABLE "Post" ADD COLUMN "plannedFor" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Post_organizationId_plannedFor_idx" ON "Post"("organizationId", "plannedFor");
