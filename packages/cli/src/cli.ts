/** Exécutable : lance `main` et convertit le code de retour en code de sortie. */

import { main } from "./index";

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`\n  Erreur : ${message}\n\n`);
    process.exitCode = 1;
  });
