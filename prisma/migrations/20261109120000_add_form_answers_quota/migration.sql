-- AlterEnum
ALTER TYPE "AiFeature" ADD VALUE 'FORM_ANSWERS';

-- AlterTable
ALTER TABLE "AiGlobalLimits" ADD COLUMN     "formAnswersGenerationLimit" INTEGER NOT NULL DEFAULT 20;

-- AlterTable
ALTER TABLE "AiUserLimit" ADD COLUMN     "formAnswersGenerationLimit" INTEGER;

-- AlterTable
ALTER TABLE "AiUsageDaily" ADD COLUMN     "formAnswersGenerationCount" INTEGER NOT NULL DEFAULT 0;
