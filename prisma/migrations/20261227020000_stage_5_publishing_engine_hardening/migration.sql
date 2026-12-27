-- Stage 5: Publishing Engine Foundation & Hardening
-- Additive migration only: no destructive DDL.

-- CreateEnum
CREATE TYPE "PublishIdempotencyStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED');

-- AlterTable
ALTER TABLE "PublishAttempt"
ADD COLUMN "requestIdempotencyKey" TEXT,
ADD COLUMN "dispatchedAt" TIMESTAMP(3),
ADD COLUMN "leaseExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "PublishAttempt_organizationId_status_leaseExpiresAt_idx" ON "PublishAttempt"("organizationId", "status", "leaseExpiresAt");

-- CreateIndex
CREATE INDEX "PublishAttempt_organizationId_requestIdempotencyKey_idx" ON "PublishAttempt"("organizationId", "requestIdempotencyKey");

-- CreateTable
CREATE TABLE "PublishIdempotencyRecord" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "status" "PublishIdempotencyStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "PublishIdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PublishIdempotencyRecord_organizationId_idempotencyKey_key" ON "PublishIdempotencyRecord"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "PublishIdempotencyRecord_organizationId_postId_idx" ON "PublishIdempotencyRecord"("organizationId", "postId");

-- AddForeignKey
ALTER TABLE "PublishIdempotencyRecord" ADD CONSTRAINT "PublishIdempotencyRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishIdempotencyRecord" ADD CONSTRAINT "PublishIdempotencyRecord_organizationId_postId_fkey" FOREIGN KEY ("organizationId", "postId") REFERENCES "Post"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
