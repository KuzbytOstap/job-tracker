CREATE TYPE "Salutation" AS ENUM ('MR', 'MRS', 'MS');

ALTER TABLE "UserProfile" ADD COLUMN "salutation" "Salutation";
