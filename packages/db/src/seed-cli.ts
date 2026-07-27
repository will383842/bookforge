/** `pnpm --filter @bookforge/db run seed` — applique les seeds idempotents. */

import { createPrismaClient } from "./client";
import { checkSeedInvariants, runSeeds } from "./seed";

const problems = checkSeedInvariants();
if (problems.length > 0) {
  process.stderr.write(`\n  Référentiel de seeds incohérent :\n  - ${problems.join("\n  - ")}\n\n`);
  process.exit(1);
}

const prisma = createPrismaClient();
try {
  const report = await runSeeds(prisma);
  process.stdout.write(
    `  Seeds appliqués : ${report.molds} moules, ${report.judges} définitions de juges, ` +
      `${report.narrationProfiles} profils de narration, ${report.personas} persona, ` +
      `${report.promptTemplates} gabarits de prompts.\n`,
  );
} catch (error) {
  process.stderr.write(
    `\n  Échec des seeds : ${error instanceof Error ? error.message : String(error)}\n\n`,
  );
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
