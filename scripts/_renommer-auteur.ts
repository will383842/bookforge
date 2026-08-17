/** Renommage du nom de plume — ponctuel, à supprimer après usage. */
import { getPrisma, disconnectPrisma } from "@bookforge/db";

const ANCIEN = "Williams J.";
const NOUVEAU = "Antoine Fabre";

const prisma = getPrisma();
try {
  const persona = await prisma.authorPersona.findFirstOrThrow({
    where: { penName: ANCIEN },
    select: { id: true, penName: true, bio: true },
  });
  const bio = persona.bio.split(ANCIEN).join(NOUVEAU);
  await prisma.authorPersona.update({
    where: { id: persona.id },
    data: { penName: NOUVEAU, bio },
  });
  console.log(`penName : « ${persona.penName} » → « ${NOUVEAU} »`);
  console.log(`bio     : ${bio}`);
} finally {
  await disconnectPrisma();
}
