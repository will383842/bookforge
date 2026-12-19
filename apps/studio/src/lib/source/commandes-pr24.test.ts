import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { enCours } from "../../../../../packages/shared/src/console/exemples";
import { creerSource } from "./source";
import { SHA_A, TEMOIN, monde, type Monde } from "./__fixtures__/faux-github";

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "bf-cmd24-"));
});
afterEach(async () => {
  await rm(dossier, { recursive: true, force: true });
});

let compteur = 0;
/** Identifiant de la forme exigée : `cmd-<uuid>`. */
const uid = () => `cmd-00000000-0000-4000-8000-${String(++compteur).padStart(12, "0")}`;

function prepare() {
  const m = monde([{ livre: enCours.id, sha: SHA_A, etat: enCours }]);
  return { m, s: creerSource({ ...m, dossier }) };
}
const posts = (m: Monde) => m.appels.filter((a) => a.methode === "POST");
const arreter = (id = uid()) => ({ version: 1, id, livre: enCours.id, type: "arreter" });
const plafond = (centimes: number, id = uid()) => ({
  version: 1,
  id,
  livre: enCours.id,
  type: "changer_plafond",
  plafondCentimes: centimes,
});
const lancer = (id: string, livre = "ex-nouveau") => ({
  version: 1,
  id,
  livre,
  type: "lancer",
  titre: "T",
  sousTitre: null,
  auteur: "A",
  sujet: "s",
  lecteur: "l",
  typeLivre: "guide",
  style: "clair",
  styleModele: null,
  mentionAxionIa: false,
  histoires: [],
  longueurVisee: 30000,
  formatPapier: "6x9",
  paiement: "credits_api",
  plafondCentimes: 5000,
});

describe("identifiant : forme cmd-<uuid> exigée (point 10)", () => {
  it("refuse un identifiant qui n'a pas la forme, sans rien envoyer", async () => {
    const { m, s } = prepare();
    for (const id of ["cmd-0001", "abc", "cmd-xyz", "CMD-00000000-0000-4000-8000-000000000001"]) {
      expect((await s.envoyer(arreter(id))).statut).toBe("refusee");
    }
    expect(posts(m)).toHaveLength(0);
    expect((await s.verifierEnvoi("cmd-0001")).statut).toBe("refusee");
  });

  it("« vérifier » compare le titre EXACTEMENT, jamais par fragment", async () => {
    const { m, s } = prepare();
    const id = uid();
    m.dispatch = 502;
    await s.envoyer(arreter(id));
    m.runs = [
      { run_number: 7, display_title: `livre ${id}-suite` },
      { run_number: 8, display_title: `x${id}` },
      { run_number: 9, display_title: id.slice(0, -2) },
    ];
    expect((await s.verifierEnvoi(id)).statut).toBe("incertaine");
    m.runs = [{ run_number: 10, display_title: `livre ${id}` }];
    expect(await s.verifierEnvoi(id)).toEqual({ statut: "envoyee", id, passage: 10 });
  });

  it("des passages mal formés ne lèvent pas", async () => {
    const { m, s } = prepare();
    const id = uid();
    m.dispatch = 502;
    await s.envoyer(arreter(id));
    m.runs = [null, 3, { display_title: 5 }, "x"];
    expect((await s.verifierEnvoi(id)).statut).toBe("incertaine");
  });
});

describe("doublon : seulement si la DERNIÈRE commande est identique (point 2)", () => {
  it("arrêter, changer le plafond, arrêter : trois envois", async () => {
    const { m, s } = prepare();
    expect((await s.envoyer(arreter())).statut).toBe("envoyee");
    expect((await s.envoyer(plafond(2000))).statut).toBe("envoyee");
    expect((await s.envoyer(arreter())).statut).toBe("envoyee");
    expect(posts(m)).toHaveLength(3);
  });

  it("plafond 20, puis 50, puis 20 : trois envois", async () => {
    const { m, s } = prepare();
    for (const c of [2000, 5000, 2000]) {
      expect((await s.envoyer(plafond(c))).statut).toBe("envoyee");
    }
    expect(posts(m)).toHaveLength(3);
  });

  it("deux fois la même de suite : la seconde est « déjà envoyée »", async () => {
    const { m, s } = prepare();
    const a = uid();
    await s.envoyer(arreter(a));
    expect(await s.envoyer(arreter())).toMatchObject({ statut: "deja_envoyee", id: a });
    expect(posts(m)).toHaveLength(1);
  });
});

describe("commande incertaine : renvoyer explicitement (points 3 et 12)", () => {
  async function incertaine() {
    const o = prepare();
    const id = uid();
    o.m.dispatch = 502;
    const c = arreter(id);
    expect((await o.s.envoyer(c)).statut).toBe("incertaine");
    o.m.dispatch = 204;
    return { ...o, id, c };
  }

  it("point 12 : un NOUVEL identifiant identique est refusé, même après 10 minutes", async () => {
    const { m, s } = await incertaine();
    m.t += 3 * 3_600_000;
    const r = await s.envoyer(arreter());
    expect(r.statut).toBe("refusee");
    expect(r.statut === "refusee" && r.raison).toContain("renvoyer");
    expect(posts(m)).toHaveLength(1);
  });

  it("jamais de renvoi automatique : rejouer le même identifiant reste « incertaine »", async () => {
    const { m, s, c } = await incertaine();
    expect((await s.envoyer(c)).statut).toBe("incertaine");
    expect(posts(m)).toHaveLength(1);
  });

  it("renvoyer : vérification fraîche sans passage, puis envoi avec le MÊME identifiant", async () => {
    const { m, s, id, c } = await incertaine();
    const r = await s.renvoyer(c);
    expect(r).toEqual({ statut: "envoyee", id });
    expect(posts(m)).toHaveLength(2);
    const dernier = JSON.parse(JSON.parse(posts(m)[1]!.corps!).inputs.commande) as { id: string };
    expect(dernier.id).toBe(id);
    // la vérification a eu lieu AVANT le second envoi
    const iRuns = m.appels.findIndex((a) => a.url.includes("/runs"));
    const iPost2 = m.appels.indexOf(posts(m)[1]!);
    expect(iRuns).toBeGreaterThan(-1);
    expect(iRuns).toBeLessThan(iPost2);
  });

  it("renvoyer : si la vérification trouve un passage, rien n'est renvoyé", async () => {
    const { m, s, id, c } = await incertaine();
    m.runs = [{ run_number: 5, display_title: `livre ${id}` }];
    const r = await s.renvoyer(c);
    expect(r).toEqual({ statut: "envoyee", id, passage: 5 });
    expect(posts(m)).toHaveLength(1);
  });

  it("renvoyer : vérification impossible (hors ligne) = refus, rien n'est renvoyé", async () => {
    const { m, s, c } = await incertaine();
    m.sur = (a) => (a.url.includes("/runs") ? new Response("{}", { status: 502 }) : undefined);
    const r = await s.renvoyer(c);
    expect(r.statut).toBe("refusee");
    expect(posts(m)).toHaveLength(1);
  });

  it("renvoyer : refusé pour une commande qui n'est pas incertaine, inconnue ou modifiée", async () => {
    const { m, s, c } = await incertaine();
    expect((await s.renvoyer({ ...c, id: uid() })).statut).toBe("refusee");
    const ok = plafond(3000);
    expect((await s.envoyer(ok)).statut).toBe("envoyee");
    expect((await s.renvoyer(ok)).statut).toBe("refusee");
    expect(posts(m)).toHaveLength(2);
  });

  it("lancer incertain sans passage ni branche : ne bloque pas le livre à vie", async () => {
    const { m, s } = prepare();
    const id = uid();
    m.dispatch = 502;
    expect((await s.envoyer(lancer(id))).statut).toBe("incertaine");
    m.dispatch = 204;
    // un autre identifiant est refusé, avec la voie « renvoyer »
    const r = await s.envoyer(lancer(uid()));
    expect(r.statut === "refusee" && r.raison).toContain("renvoyer");
    // la voie explicite est ouverte
    expect((await s.renvoyer(lancer(id))).statut).toBe("envoyee");
  });

  it("lancer : si la branche existe déjà, « renvoyer » n'envoie rien", async () => {
    const { m, s } = prepare();
    const id = uid();
    m.dispatch = 502;
    await s.envoyer(lancer(id));
    m.refs.push({ livre: "ex-nouveau", sha: SHA_A });
    const r = await s.renvoyer(lancer(id));
    expect(r.statut).toBe("refusee");
    expect(posts(m)).toHaveLength(1);
  });

  it("lancer envoyé : le livre reste « déjà lancé »", async () => {
    const { s } = prepare();
    expect((await s.envoyer(lancer(uid()))).statut).toBe("envoyee");
    expect((await s.envoyer(lancer(uid()))).statut).toBe("refusee");
  });
});

describe("trace « en_cours » relue après un arrêt brutal (point 4)", () => {
  it("devient « incertaine », jamais « déjà envoyée »", async () => {
    const { m, s } = prepare();
    const id = uid();
    await s.envoyer(plafond(1000)); // fait exister le dossier des traces
    const noms = await readdir(join(dossier, "commandes"));
    expect(noms.length).toBeGreaterThan(0);
    await writeFile(
      join(dossier, "commandes", `${id}.json`),
      JSON.stringify({
        id,
        livre: enCours.id,
        type: "arreter",
        contenu: "0".repeat(64),
        creeLe: m.t,
        statut: "en_cours",
      }),
    );
    const r = await s.envoyer(arreter(id));
    expect(r.statut).toBe("incertaine");
  });
});

describe("deux clics simultanés, même identifiant (point 5)", () => {
  it("le second reçoit EXACTEMENT le résultat du premier", async () => {
    const { m, s } = prepare();
    const id = uid();
    const [a, b] = await Promise.all([s.envoyer(arreter(id)), s.envoyer(arreter(id))]);
    expect(posts(m)).toHaveLength(1);
    expect(a).toEqual({ statut: "envoyee", id });
    expect(b).toEqual(a);
  });

  it("même chose pour un envoi incertain", async () => {
    const { m, s } = prepare();
    m.dispatch = 502;
    const id = uid();
    const [a, b] = await Promise.all([s.envoyer(arreter(id)), s.envoyer(arreter(id))]);
    expect(a).toEqual({ statut: "incertaine", id });
    expect(b).toEqual(a);
    expect(posts(m)).toHaveLength(1);
  });
});

describe("débit compté sur les traces du disque (point 18)", () => {
  it("survit à un redémarrage : une nouvelle source voit les 10 envois de la minute", async () => {
    const a = prepare();
    for (let i = 0; i < 10; i++) {
      expect((await a.s.envoyer(plafond(1000 + i))).statut).toBe("envoyee");
    }
    // « redémarrage » : nouvelle source, même dossier
    const s2 = creerSource({ ...a.m, dossier });
    const r = await s2.envoyer(plafond(5000));
    expect(r.statut).toBe("refusee");
    expect(posts(a.m)).toHaveLength(10);
    a.m.t += 61_000;
    expect((await s2.envoyer(plafond(5001))).statut).toBe("envoyee");
  });
});

describe("« arrêter » garde une marge réservée (point 15)", () => {
  it("part même au plafond de 10 commandes par minute", async () => {
    const { m, s } = prepare();
    for (let i = 0; i < 10; i++) await s.envoyer(plafond(1000 + i));
    expect((await s.envoyer(plafond(9999))).statut).toBe("refusee");
    expect((await s.envoyer(arreter())).statut).toBe("envoyee");
    expect(posts(m)).toHaveLength(11);
  });

  it("part même quand le budget de lecture de l'heure est épuisé", async () => {
    const { m, s } = prepare();
    // 600 appels de lecture consommés (vérifications d'une commande connue)
    const id = uid();
    await s.envoyer(plafond(1111, id));
    for (let i = 0; i < 700 && m.appels.length < 600; i++) await s.verifierEnvoi(id);
    expect(m.appels.length).toBeGreaterThanOrEqual(600);
    m.t += 11_000;
    const lecture = await s.testerConnexion();
    expect(!lecture.ok && lecture.code).toBe("limite_atteinte");
    const autre = await s.envoyer(plafond(2222));
    expect(autre.statut).toBe("refusee");
    const r = await s.envoyer(arreter());
    expect(r.statut).toBe("envoyee");
  });

  it("si vraiment il ne peut pas partir : la phrase dit d'arrêter depuis GitHub", async () => {
    const { m, s } = prepare();
    m.sur = () => new Error("réseau");
    const r = await s.envoyer(arreter());
    expect(r.statut === "refusee" && r.raison).toContain("GitHub");
    expect(r.statut === "refusee" && r.raison).toMatch(/arrête le passage/i);
    // une autre commande n'a pas cette phrase
    const p = await s.envoyer(plafond(1234));
    expect(p.statut === "refusee" && p.raison).not.toMatch(/arrête le passage/i);
  });
});

describe("messages justes (point 11)", () => {
  it("limite atteinte : « limite », jamais « injoignable »", async () => {
    const { m, s } = prepare();
    await s.lireLivre(enCours.id);
    m.sur = () => new Response("{}", { status: 429, headers: { "retry-after": "120" } });
    m.t += 20_000;
    const r = await s.envoyer(plafond(1500));
    expect(r.statut === "refusee" && r.raison).toMatch(/limite/i);
    expect(r.statut === "refusee" && r.raison).not.toMatch(/injoignable/i);
  });

  it("vraiment hors ligne : « injoignable »", async () => {
    const { m, s } = prepare();
    m.sur = () => new Error("réseau");
    const r = await s.envoyer(plafond(1500));
    expect(r.statut === "refusee" && r.raison).toMatch(/injoignable/i);
  });
});

describe("journal et traces : aucun secret", () => {
  it("ne contiennent ni jeton ni contenu", async () => {
    const { s } = prepare();
    const id = uid();
    await s.envoyer({
      version: 1,
      id,
      livre: enCours.id,
      type: "refaire_chapitre",
      chapitre: 1,
      remarque: "SECRET-REMARQUE",
      empreinte: enCours.chapitres.find((c) => c.numero === 1)!.empreinte as string,
    });
    const j = await readFile(join(dossier, "journal.log"), "utf8");
    const t = await readFile(join(dossier, "commandes", `${id}.json`), "utf8");
    for (const x of [j, t]) {
      expect(x).not.toContain(TEMOIN);
      expect(x).not.toContain("SECRET-REMARQUE");
    }
  });
});
