-- CreateEnum
CREATE TYPE "DriverAvailability" AS ENUM ('AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('Requested', 'Matched', 'InProgress', 'Completed', 'Cancelled');

-- CreateTable
CREATE TABLE "Passenger" (
    "id" UUID NOT NULL,
    "fullName" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "email" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Passenger_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Driver" (
    "id" UUID NOT NULL,
    "fullName" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "licenseNumber" VARCHAR(50) NOT NULL,
    "availability" "DriverAvailability" NOT NULL DEFAULT 'UNAVAILABLE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Driver_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Trip" (
    "id" UUID NOT NULL,
    "passengerId" UUID NOT NULL,
    "driverId" UUID,
    "pickupAddress" VARCHAR(500) NOT NULL,
    "destinationAddress" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "TripStatus" NOT NULL DEFAULT 'Requested',
    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TripStatusHistory" (
    "id" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "status" "TripStatus" NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedBy" VARCHAR(80) NOT NULL,
    CONSTRAINT "TripStatusHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Passenger_phone_key" ON "Passenger"("phone");
CREATE UNIQUE INDEX "Passenger_email_key" ON "Passenger"("email");
CREATE INDEX "Passenger_createdAt_idx" ON "Passenger"("createdAt");
CREATE UNIQUE INDEX "Driver_phone_key" ON "Driver"("phone");
CREATE UNIQUE INDEX "Driver_licenseNumber_key" ON "Driver"("licenseNumber");
CREATE INDEX "Driver_availability_idx" ON "Driver"("availability");
CREATE INDEX "Trip_passengerId_createdAt_idx" ON "Trip"("passengerId", "createdAt");
CREATE INDEX "Trip_driverId_status_idx" ON "Trip"("driverId", "status");
CREATE INDEX "Trip_status_createdAt_idx" ON "Trip"("status", "createdAt");
CREATE INDEX "TripStatusHistory_tripId_changedAt_idx" ON "TripStatusHistory"("tripId", "changedAt");
CREATE INDEX "TripStatusHistory_status_changedAt_idx" ON "TripStatusHistory"("status", "changedAt");

ALTER TABLE "Trip" ADD CONSTRAINT "Trip_passengerId_fkey" FOREIGN KEY ("passengerId") REFERENCES "Passenger"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TripStatusHistory" ADD CONSTRAINT "TripStatusHistory_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
