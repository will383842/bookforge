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
import { ADRESSE_ECOUTE_WEBSOCKET, startWebSocketServer } from "./main";

let serveur: ReturnType<typeof startWebSocketServer> | undefined;

afterEach(async () => {
  await serveur?.close();
  serveur = undefined;
});

/** Attend que `listen` ait abouti : `port()` rend 0 tant que l'écoute n'est pas ouverte. */
async function demarrer(): Promise<string> {
  await serveur?.close();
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

/** Toutes les entrées de `ports:` du compose, quelle qu'en soit la forme (courte ou longue). */
function portsPublies(texte: string): string[] {
  return [...texte.matchAll(/^\s*-\s*"?(\d[^"\s]*|:[^"\s]*)"?\s*$/gm)].map((m) => m[1]!);
}

describe("sécurité locale du canal temps réel", () => {
  async function ouvrir(origine?: string): Promise<"ouvert" | "refuse"> {
    const base = await demarrer();
    const { WebSocket } = await import("ws");
    const client = new WebSocket(base.replace("http://", "ws://"), {
      headers: origine === undefined ? {} : { Origin: origine },
    });
    return new Promise((resolve) => {
      client.on("open", () => {
        client.close();
        resolve("ouvert");
      });
      client.on("error", () => resolve("refuse"));
      client.on("unexpected-response", () => resolve("refuse"));
    });
  }

  it("écoute sur 127.0.0.1 seulement", async () => {
    await demarrer();
    expect(ADRESSE_ECOUTE_WEBSOCKET).toBe("127.0.0.1");
    // L'adresse réellement liée par le socket d'écoute, pas celle qu'on a eu l'idée de joindre :
    // sans hôte, Node écoute sur « :: » et ce test doit rougir.
    expect(serveur!.adresse()).toBe("127.0.0.1");
  });

  it("refuse une origine étrangère", async () => {
    expect(await ouvrir("http://evil.example")).toBe("refuse");
  });

  it("refuse la bonne machine sur un autre port, et le préfixe trompeur", async () => {
    expect(await ouvrir("http://127.0.0.1:9999")).toBe("refuse");
    expect(await ouvrir("http://localhost:4780.evil.example")).toBe("refuse");
  });

  it("accepte l'origine de la console (127.0.0.1 et localhost)", async () => {
    const port = Number(process.env.BOOKFORGE_E2E_PORT) || 4780;
    expect(await ouvrir(`http://127.0.0.1:${port}`)).toBe("ouvert");
    expect(await ouvrir(`http://localhost:${port}`)).toBe("ouvert");
  });

  it("accepte un client sans Origin (sonde locale)", async () => {
    expect(await ouvrir()).toBe("ouvert");
  });

  it("docker-compose ne publie Postgres et Redis que sur 127.0.0.1", async () => {
    const { readFileSync } = await import("node:fs");
    const texte = readFileSync(new URL("../../../docker-compose.yml", import.meta.url), "utf8");
    const ports = portsPublies(texte);
    expect(ports).toEqual(["127.0.0.1:5433:5432", "127.0.0.1:6380:6379"]);
  });

  it("le contrôle des ports Docker refuse aussi les formes courtes", () => {
    const mauvais = ["8080:80", "0.0.0.0:5433:5432", "5432", "5433:5432/tcp", ":5433:5432"];
    for (const port of mauvais) {
      const ports = portsPublies(`    ports:\n      - "${port}"\n`);
      expect(
        ports.every((p) => p.startsWith("127.0.0.1:")),
        port,
      ).toBe(false);
    }
    expect(portsPublies('    ports:\n      - "127.0.0.1:5433:5432"\n')).toEqual([
      "127.0.0.1:5433:5432",
    ]);
  });
});
