/**
 * Lecture de l'entrée standard — le seul chemin par lequel une valeur de secret entre
 * dans BookForge (docs/18 §1).
 *
 * Pourquoi pas un argument `--value` : une valeur passée en ligne de commande reste dans
 * l'historique du shell (`~/.bash_history`, `ConsoleHost_history.txt`) et dans la liste des
 * processus, en clair, pour des mois. C'est le mode de fuite le plus banal d'une clé API,
 * et il ne se rattrape pas après coup.
 */

/**
 * Lit tout ce qui arrive sur l'entrée standard. Rend `undefined` quand rien n'est branché
 * (terminal interactif) : mieux vaut expliquer l'usage que rester figé sans un mot devant
 * un curseur qui clignote.
 */
export async function readStdin(
  stream: NodeJS.ReadStream = process.stdin,
): Promise<string | undefined> {
  if (stream.isTTY) return undefined;
  const morceaux: Buffer[] = [];
  for await (const morceau of stream) {
    morceaux.push(Buffer.isBuffer(morceau) ? morceau : Buffer.from(String(morceau), "utf8"));
  }
  return Buffer.concat(morceaux).toString("utf8");
}
