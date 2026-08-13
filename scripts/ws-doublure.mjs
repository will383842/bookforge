#!/usr/bin/env node
/**
 * DOUBLURE DU CANAL TEMPS RÉEL, pour les tests d'interface (docs/16 §1 : « suivre la
 * génération — événements simulés »).
 *
 * docs/17 §4 fait du « websocket temps réel » une partie du gate du lot 8, et c'était le
 * SEUL comportement du lot qu'aucun test n'exerçait : l'assertion existante acceptait
 * indifféremment « connecté » et « hors ligne », si bien que supprimer entièrement le code
 * de connexion l'aurait laissée verte.
 *
 * Elle tient un port À ELLE — 4881 par défaut, jamais le 4781 du vrai worker. Elle prenait
 * ce dernier, si bien qu'un `bookforge up` en cours bloquait la suite entière sans un mot
 * (D-082). Le port est décidé une seule fois, dans `tests/e2e-ui/scene.ts`, et arrive ici
 * par `BOOKFORGE_WS_PORT`. Deux surfaces :
 *
 * - `ws://127.0.0.1:<port>` — le canal que la timeline écoute ;
 * - `POST /pousser` — par où le test injecte une transition d'étape, exactement comme le
 *   worker le ferait (docs/06 §6 : `{runId, stepKey, status, progress, message}`).
 *
 * `GET /sante` existe pour que Playwright sache quand le serveur est prêt : attendre une
 * connexion WebSocket dans `webServer.url` n'est pas possible.
 */

import { createServer } from "node:http";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.BOOKFORGE_WS_PORT ?? 4781);

const clients = new Set();

const http = createServer((requete, reponse) => {
  if (requete.method === "GET" && requete.url === "/sante") {
    reponse.writeHead(200, { "Content-Type": "text/plain" });
    reponse.end("prêt");
    return;
  }
  if (requete.method === "POST" && requete.url === "/pousser") {
    let corps = "";
    requete.on("data", (morceau) => {
      corps += morceau;
    });
    requete.on("end", () => {
      for (const client of clients) {
        if (client.readyState === 1) client.send(corps);
      }
      reponse.writeHead(200, { "Content-Type": "text/plain" });
      reponse.end(`diffusé à ${clients.size}`);
    });
    return;
  }
  reponse.writeHead(404);
  reponse.end();
});

const ws = new WebSocketServer({ server: http });
ws.on("connection", (client) => {
  clients.add(client);
  client.on("close", () => clients.delete(client));
});

http.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`doublure websocket sur ${PORT}\n`);
});
