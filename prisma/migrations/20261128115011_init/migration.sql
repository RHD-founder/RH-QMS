-- CreateEnum
CREATE TYPE "ClinicStatus" AS ENUM ('TRIAL', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CLINIC_ADMIN', 'RECEPTION', 'DOCTOR');

-- CreateEnum
CREATE TYPE "DoctorAvailability" AS ENUM ('AVAILABLE', 'ON_BREAK', 'OFFLINE');

-- CreateEnum
CREATE TYPE "TokenSource" AS ENUM ('RECEPTION', 'QR_SELF');

-- CreateEnum
CREATE TYPE "VisitType" AS ENUM ('WALK_IN', 'APPOINTMENT', 'FOLLOW_UP');

-- CreateEnum
CREATE TYPE "TokenPriority" AS ENUM ('NORMAL', 'URGENT');

-- CreateEnum
CREATE TYPE "TokenStatus" AS ENUM ('PENDING_APPROVAL', 'WAITING', 'IN_CONSULTATION', 'ON_HOLD', 'SKIPPED', 'NO_SHOW', 'COMPLETED', 'TRANSFERRED', 'CANCELLED', 'EXPIRED_EOD');

-- CreateEnum
CREATE TYPE "TokenAction" AS ENUM ('REQUESTED', 'ISSUED', 'APPROVED', 'CALLED', 'RECALLED', 'HELD', 'REQUEUED', 'TRANSFERRED', 'UNDONE', 'COMPLETED', 'SKIPPED', 'NO_SHOW', 'CANCELLED', 'EXPIRED_EOD');

-- CreateTable
CREATE TABLE "Clinic" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "status" "ClinicStatus" NOT NULL DEFAULT 'ACTIVE',
    "isQueueOpen" BOOLEAN NOT NULL DEFAULT true,
    "qrCheckInKey" TEXT NOT NULL,
    "qrEnabled" BOOLEAN NOT NULL DEFAULT true,
    "qrAutoIssueToken" BOOLEAN NOT NULL DEFAULT true,
    "qrRequirePin" BOOLEAN NOT NULL DEFAULT false,
    "qrDailyPin" TEXT,
    "maxDoctors" INTEGER NOT NULL DEFAULT 5,
    "maxDisplays" INTEGER NOT NULL DEFAULT 2,
    "maskPatientName" BOOLEAN NOT NULL DEFAULT true,
    "voiceAnnounce" BOOLEAN NOT NULL DEFAULT true,
    "tickerMessage" TEXT NOT NULL DEFAULT 'Welcome to our clinic. Please watch the display monitor for your token number.',
    "queueVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Clinic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoctorProfile" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "specialty" TEXT NOT NULL DEFAULT 'General Medicine',
    "roomNumber" TEXT NOT NULL,
    "tokenPrefix" TEXT NOT NULL,
    "availability" "DoctorAvailability" NOT NULL DEFAULT 'AVAILABLE',
    "avgConsultMins" INTEGER NOT NULL DEFAULT 8,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DoctorProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DisplayScreen" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "displayKey" TEXT NOT NULL,
    "doctorFilterIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DisplayScreen_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Patient" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "uhid" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "age" INTEGER,
    "gender" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Patient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueToken" (
    "id" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "queueDate" TEXT NOT NULL,
    "tokenNumber" INTEGER NOT NULL,
    "tokenCode" TEXT NOT NULL,
    "queueOrder" BIGINT NOT NULL,
    "source" "TokenSource" NOT NULL DEFAULT 'RECEPTION',
    "visitType" "VisitType" NOT NULL DEFAULT 'WALK_IN',
    "trackSecret" TEXT NOT NULL,
    "priority" "TokenPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "TokenStatus" NOT NULL DEFAULT 'WAITING',
    "notes" TEXT,
    "transferredToId" TEXT,
    "recallCount" INTEGER NOT NULL DEFAULT 0,
    "calledAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QueueToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TokenEvent" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" "TokenAction" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TokenEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Clinic_slug_key" ON "Clinic"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Clinic_qrCheckInKey_key" ON "Clinic"("qrCheckInKey");

-- CreateIndex
CREATE INDEX "User_clinicId_role_idx" ON "User"("clinicId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "User_clinicId_username_key" ON "User"("clinicId", "username");

-- CreateIndex
CREATE UNIQUE INDEX "DoctorProfile_userId_key" ON "DoctorProfile"("userId");

-- CreateIndex
CREATE INDEX "DoctorProfile_clinicId_isActive_idx" ON "DoctorProfile"("clinicId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "DoctorProfile_clinicId_tokenPrefix_key" ON "DoctorProfile"("clinicId", "tokenPrefix");

-- CreateIndex
CREATE UNIQUE INDEX "DisplayScreen_displayKey_key" ON "DisplayScreen"("displayKey");

-- CreateIndex
CREATE INDEX "DisplayScreen_clinicId_idx" ON "DisplayScreen"("clinicId");

-- CreateIndex
CREATE INDEX "Patient_clinicId_phone_idx" ON "Patient"("clinicId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_clinicId_uhid_key" ON "Patient"("clinicId", "uhid");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_clinicId_phone_normalizedName_key" ON "Patient"("clinicId", "phone", "normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "QueueToken_trackSecret_key" ON "QueueToken"("trackSecret");

-- CreateIndex
CREATE UNIQUE INDEX "QueueToken_transferredToId_key" ON "QueueToken"("transferredToId");

-- CreateIndex
CREATE INDEX "QueueToken_clinicId_queueDate_status_idx" ON "QueueToken"("clinicId", "queueDate", "status");

-- CreateIndex
CREATE INDEX "QueueToken_clinicId_doctorId_queueDate_status_queueOrder_idx" ON "QueueToken"("clinicId", "doctorId", "queueDate", "status", "queueOrder");

-- CreateIndex
CREATE UNIQUE INDEX "QueueToken_clinicId_doctorId_queueDate_tokenNumber_key" ON "QueueToken"("clinicId", "doctorId", "queueDate", "tokenNumber");

-- CreateIndex
CREATE INDEX "TokenEvent_tokenId_createdAt_idx" ON "TokenEvent"("tokenId", "createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoctorProfile" ADD CONSTRAINT "DoctorProfile_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoctorProfile" ADD CONSTRAINT "DoctorProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisplayScreen" ADD CONSTRAINT "DisplayScreen_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueToken" ADD CONSTRAINT "QueueToken_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueToken" ADD CONSTRAINT "QueueToken_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "DoctorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueToken" ADD CONSTRAINT "QueueToken_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QueueToken" ADD CONSTRAINT "QueueToken_transferredToId_fkey" FOREIGN KEY ("transferredToId") REFERENCES "QueueToken"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TokenEvent" ADD CONSTRAINT "TokenEvent_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "QueueToken"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TokenEvent" ADD CONSTRAINT "TokenEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
