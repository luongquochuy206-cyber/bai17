CREATE TABLE "MatchRequest" (
    "id" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    CONSTRAINT "MatchRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MatchRequest_tripId_key" ON "MatchRequest"("tripId");
CREATE INDEX "MatchRequest_publishedAt_createdAt_idx" ON "MatchRequest"("publishedAt", "createdAt");

ALTER TABLE "MatchRequest" ADD CONSTRAINT "MatchRequest_tripId_fkey"
  FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
