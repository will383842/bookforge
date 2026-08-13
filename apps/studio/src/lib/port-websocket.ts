/**
 * Le port du canal temps réel que la page doit indiquer au navigateur.
 *
 * 4781 en production (docs/02 §3, `PORTS.websocket`) — c'est le worker qui l'héberge. La
 * suite d'interface, elle, fait tourner une DOUBLURE ailleurs : sans cette injection, elle
 * devait prendre le port du vrai worker, et lancer les tests pendant qu'un livre se
 * fabriquait bloquait tout (D-082).
 *
 * Lu à l'EXÉCUTION, côté serveur, puis passé en propriété. Surtout pas un `NEXT_PUBLIC_*` :
 * celui-là serait gravé dans le bundle à la compilation, et la build des tests écrit dans
 * le même `.next` que celle que `bookforge up` sert — on y figerait le port des tests pour
 * le vrai Studio.
 *
 * Une valeur illisible retombe sur le défaut plutôt que de rendre `ws://localhost:NaN` :
 * une timeline muette est un défaut qu'on met une heure à imputer à une variable
 * d'environnement mal tapée.
 */

import { PORTS } from "@bookforge/shared";

export function resoudrePortWebsocket(brut: string | undefined): number {
  if (brut === undefined || brut.trim() === "") return PORTS.websocket;
  const port = Number(brut);
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) return PORTS.websocket;
  return port;
}

/** La valeur pour CETTE exécution du Studio. */
export function portWebsocket(): number {
  return resoudrePortWebsocket(process.env.BOOKFORGE_WS_PORT);
}
