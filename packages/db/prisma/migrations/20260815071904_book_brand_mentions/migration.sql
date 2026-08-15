-- DropIndex
DROP INDEX "Export_editionId_type_idx";

-- AlterTable
ALTER TABLE "Book" ADD COLUMN     "brandMentions" INTEGER;
