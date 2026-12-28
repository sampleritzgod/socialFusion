-- CreateEnum
CREATE TYPE "PublishAttemptStatus" AS ENUM ('CLAIMED', 'SUCCEEDED', 'FAILED', 'UNCERTAIN');

-- CreateEnum
CREATE TYPE "PublishRetryClass" AS ENUM ('NONE', 'TRANSIENT', 'RATE_LIMITED', 'AUTH_REQUIRED', 'PERMANENT', 'UNCERTAIN');

-- AlterTable
ALTER TABLE "SocialAccount" ADD COLUMN "pageTasks" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE UNIQUE INDEX "PostTarget_organizationId_id_key" ON "PostTarget"("organizationId", "id");

-- CreateTable
CREATE TABLE "PublishAttempt" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "postTargetId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "PublishAttemptStatus" NOT NULL DEFAULT 'CLAIMED',
    "retryClass" "PublishRetryClass" NOT NULL DEFAULT 'NONE',
    "providerErrorCode" TEXT,
    "errorMessage" TEXT,
    "platformPostId" TEXT,
    "platformPostUrl" TEXT,
    "responseMeta" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "PublishAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PublishAttempt_idempotencyKey_key" ON "PublishAttempt"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PublishAttempt_postTargetId_attemptNumber_key" ON "PublishAttempt"("postTargetId", "attemptNumber");

-- CreateIndex
CREATE INDEX "PublishAttempt_organizationId_postId_idx" ON "PublishAttempt"("organizationId", "postId");

-- CreateIndex
CREATE INDEX "PublishAttempt_organizationId_postTargetId_startedAt_idx" ON "PublishAttempt"("organizationId", "postTargetId", "startedAt");

-- AddForeignKey
ALTER TABLE "PublishAttempt" ADD CONSTRAINT "PublishAttempt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishAttempt" ADD CONSTRAINT "PublishAttempt_organizationId_postId_fkey" FOREIGN KEY ("organizationId", "postId") REFERENCES "Post"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishAttempt" ADD CONSTRAINT "PublishAttempt_organizationId_postTargetId_fkey" FOREIGN KEY ("organizationId", "postTargetId") REFERENCES "PostTarget"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
