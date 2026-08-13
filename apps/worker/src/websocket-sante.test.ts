/**
 * Le port du canal temps réel doit RÉPONDRE en HTTP (D-082).
 *
 * Sans gestionnaire de requête, `createServer()` accepte la connexion et se tait : une
 * sonde de santé y reste pendue pour toujours. Ce n'est pas une gêne théorique — la suite
 * d'interface a attendu vingt-cinq minutes sur ce port sans produire une seule ligne,
 * parce qu'un `bookforge up` le tenait déjà.
 *
 * Ces épreuves tournent sur un port éphémère : elles ne peuvent pas voler le 4781 d'un
 * worker en train de fabriquer un livre — c'est exactement la faute qu'elles corrigent.
 */

import { afterEach, describe, expect, it } from "vitest";
import { startWebSocketServer } from "./main";

let serveur: ReturnType<typeof startWebSocketServer> | undefined;

afterEach(async () => {
  await serveur?.close();
  serveur = undefined;
});

/** Attend que `listen` ait abouti : `port()` rend 0 tant que l'écoute n'est pas ouverte. */
async function demarrer(): Promise<string> {
  serveur = startWebSocketServer(0);
  for (let essai = 0; essai < 100; essai += 1) {
    if (serveur.port() !== 0) return `http://127.0.0.1:${serveur.port()}`;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("le serveur websocket n'a pas ouvert son port");
}

describe("le port du canal temps réel", () => {
  it("répond à /sante au lieu de laisser la sonde pendue", async () => {
    const base = await demarrer();
    const reponse = await fetch(`${base}/sante`, { signal: AbortSignal.timeout(5_000) });
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toMatchObject({ ok: true, service: "worker" });
  });

  it("répond 404 au reste — un port muet n'est pas diagnosticable", async () => {
    const base = await demarrer();
    const reponse = await fetch(`${base}/autre-chose`, { signal: AbortSignal.timeout(5_000) });
    expect(reponse.status).toBe(404);
  });

  it("sert toujours le WebSocket : la réponse HTTP n'a pas pris sa place", async () => {
    const base = await demarrer();
    const { WebSocket } = await import("ws");
    const client = new WebSocket(base.replace("http://", "ws://"));
    await new Promise<void>((resolve, reject) => {
      client.on("open", resolve);
      client.on("error", reject);
      setTimeout(() => reject(new Error("connexion websocket jamais ouverte")), 5_000);
    });
    client.close();
  });
});
