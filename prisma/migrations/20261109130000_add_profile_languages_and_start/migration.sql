CREATE TYPE "StartAvailability" AS ENUM ('IMMEDIATELY', 'ONE_WEEK', 'TWO_WEEKS', 'ONE_MONTH', 'TWO_MONTHS', 'THREE_MONTHS');

ALTER TABLE "UserProfile" ADD COLUMN "languages" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "startAvailability" "StartAvailability";
