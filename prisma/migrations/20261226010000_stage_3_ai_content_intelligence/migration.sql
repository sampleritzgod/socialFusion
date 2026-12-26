-- CreateEnum
CREATE TYPE "AiRequestStatus" AS ENUM ('RESERVED', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "BrandVoice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessDescription" TEXT,
    "industry" TEXT,
    "targetAudience" TEXT,
    "preferredTone" TEXT,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'English',
    "defaultCallToAction" TEXT,
    "preferredKeywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "avoidWords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandVoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiDailyQuota" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "usageDate" TEXT NOT NULL,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiDailyQuota_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "usageDate" TEXT NOT NULL,
    "status" "AiRequestStatus" NOT NULL DEFAULT 'RESERVED',
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AiUsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BrandVoice_organizationId_key" ON "BrandVoice"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "BrandVoice_organizationId_id_key" ON "BrandVoice"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AiDailyQuota_organizationId_usageDate_key" ON "AiDailyQuota"("organizationId", "usageDate");

-- CreateIndex
CREATE INDEX "AiDailyQuota_usageDate_idx" ON "AiDailyQuota"("usageDate");

-- CreateIndex
CREATE INDEX "AiUsageLog_organizationId_usageDate_idx" ON "AiUsageLog"("organizationId", "usageDate");

-- CreateIndex
CREATE INDEX "AiUsageLog_organizationId_createdAt_idx" ON "AiUsageLog"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "AiUsageLog_userId_idx" ON "AiUsageLog"("userId");

-- AddForeignKey
ALTER TABLE "BrandVoice" ADD CONSTRAINT "BrandVoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrandVoice" ADD CONSTRAINT "BrandVoice_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiDailyQuota" ADD CONSTRAINT "AiDailyQuota_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageLog" ADD CONSTRAINT "AiUsageLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageLog" ADD CONSTRAINT "AiUsageLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
