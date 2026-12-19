import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { enCours } from "../../../../../packages/shared/src/console/exemples";
import { identifiantCommande } from "./commandes";
import { creerSource } from "./source";
import { SHA_A, TEMOIN, monde, type Monde } from "./__fixtures__/faux-github";

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "bf-cmd-"));
});
afterEach(async () => {
  await rm(dossier, { recursive: true, force: true });
});

function prepare() {
  const etat = enCours;
  const m = monde([{ livre: etat.id, sha: SHA_A, etat }]);
  return { etat, m, s: creerSource({ ...m, dossier }) };
}
const posts = (m: Monde) => m.appels.filter((a) => a.methode === "POST");
const empreinteChapitre = (n: number) =>
  enCours.chapitres.find((c) => c.numero === n)!.empreinte as string;
const rechap = (id: string, remarque = "À reprendre.") => ({
  version: 1,
  id,
  livre: enCours.id,
  type: "refaire_chapitre",
  chapitre: 1,
  remarque,
  empreinte: empreinteChapitre(1),
});
const arreter = (id: string) => ({ version: 1, id, livre: enCours.id, type: "arreter" });

describe("envoi (règles 24 à 27)", () => {
  it("poste {ref, inputs:{commande}} sur livre.yml, ref main", async () => {
    const { m, s } = prepare();
    const r = await s.envoyer(arreter("cmd-0001"));
    expect(r).toEqual({ statut: "envoyee", id: "cmd-0001" });
    const p = posts(m)[0]!;
    expect(p.url).toBe(
      "https://api.github.com/repos/will383842/bookforge/actions/workflows/livre.yml/dispatches",
    );
    const corps = JSON.parse(p.corps!) as { ref: string; inputs: { commande: string } };
    expect(corps.ref).toBe("main");
    expect(Object.keys(corps)).toEqual(["ref", "inputs"]);
    expect(Object.keys(corps.inputs)).toEqual(["commande"]);
    expect(JSON.parse(corps.inputs.commande)).toMatchObject({ id: "cmd-0001", type: "arreter" });
  });

  it("double clic : un seul envoi", async () => {
    const { m, s } = prepare();
    const [a, b] = await Promise.all([
      s.envoyer(arreter("cmd-0002")),
      s.envoyer(arreter("cmd-0002")),
    ]);
    expect(posts(m)).toHaveLength(1);
    expect([a.statut, b.statut].sort()).toContain("envoyee");
    const c = await s.envoyer(arreter("cmd-0002"));
    expect(c.statut).toBe("deja_envoyee");
    expect(posts(m)).toHaveLength(1);
  });

  it("deux onglets, deux identifiants, même contenu : un seul envoi, « déjà envoyée »", async () => {
    const { m, s } = prepare();
    await s.envoyer(arreter("cmd-onglet-1"));
    const b = await s.envoyer(arreter("cmd-onglet-2"));
    expect(b).toMatchObject({ statut: "deja_envoyee", id: "cmd-onglet-1" });
    expect(posts(m)).toHaveLength(1);
    // au-delà de 10 minutes, c'est une autre demande
    m.t += 11 * 60_000;
    expect((await s.envoyer(arreter("cmd-onglet-3"))).statut).toBe("envoyee");
  });

  it("délai dépassé : « incertaine », jamais de renvoi automatique", async () => {
    const { m, s } = prepare();
    m.sur = (a) => (a.methode === "POST" ? new Error(`timeout ${TEMOIN}`) : undefined);
    const r = await s.envoyer(arreter("cmd-0003"));
    expect(r).toEqual({ statut: "incertaine", id: "cmd-0003" });
    m.sur = null;
    const r2 = await s.envoyer(arreter("cmd-0003"));
    expect(r2.statut).toBe("incertaine");
    expect(posts(m)).toHaveLength(1);
  });

  it("5xx après l'envoi : « incertaine »", async () => {
    const { m, s } = prepare();
    m.dispatch = 502;
    expect((await s.envoyer(arreter("cmd-0004"))).statut).toBe("incertaine");
    expect(posts(m)).toHaveLength(1);
  });

  it("« vérifier » retrouve l'identifiant dans le nom des passages", async () => {
    const { m, s } = prepare();
    m.dispatch = 502;
    await s.envoyer(arreter("cmd-0005"));
    expect(await s.verifierEnvoi("cmd-0005")).toEqual({ statut: "incertaine", id: "cmd-0005" });
    m.runs = [
      { run_number: 41, display_title: "autre" },
      { run_number: 42, display_title: "livre cmd-0005" },
    ];
    expect(await s.verifierEnvoi("cmd-0005")).toEqual({
      statut: "envoyee",
      id: "cmd-0005",
      passage: 42,
    });
    expect((await s.envoyer(arreter("cmd-0005"))).statut).toBe("deja_envoyee");
    expect((await s.verifierEnvoi("../x")).statut).toBe("refusee");
    expect((await s.verifierEnvoi("cmd-inconnue")).statut).toBe("refusee");
  });

  it("refus net de GitHub (401) : rien n'est parti, l'identifiant reste utilisable", async () => {
    const { m, s } = prepare();
    m.sur = (a) => (a.methode === "POST" ? new Response("{}", { status: 401 }) : undefined);
    const r = await s.envoyer(arreter("cmd-0006"));
    expect(r.statut).toBe("refusee");
    expect(JSON.stringify(r)).not.toContain(TEMOIN);
  });

  it("refuse : empreinte périmée, autre livre, type inconnu, version inconnue", async () => {
    const { m, s } = prepare();
    expect((await s.envoyer({ ...rechap("cmd-0007"), empreinte: "f".repeat(64) })).statut).toBe(
      "refusee",
    );
    expect((await s.envoyer({ ...rechap("cmd-0008"), livre: "ex-autre" })).statut).toBe("refusee");
    expect((await s.envoyer({ ...arreter("cmd-0009"), type: "pirate" })).statut).toBe("refusee");
    expect((await s.envoyer({ ...arreter("cmd-0010"), version: 9 })).statut).toBe("refusee");
    expect((await s.envoyer("n'importe quoi")).statut).toBe("refusee");
    expect(
      (
        await s.envoyer({
          version: 1,
          id: "cmd-0011",
          type: "changer_reglages",
          plafondParDefautCentimes: 100,
        })
      ).statut,
    ).toBe("refusee");
    expect(posts(m)).toHaveLength(0);
  });

  it("refuse une commande incompatible avec l'état général", async () => {
    const { m, s } = prepare();
    const r = await s.envoyer({ version: 1, id: "cmd-0012", livre: enCours.id, type: "reprendre" });
    expect(r.statut).toBe("refusee");
    expect(posts(m)).toHaveLength(0);
  });

  it("refuse au-delà de 60 000 caractères, avec « raccourcis tes histoires »", async () => {
    const { m, s } = prepare();
    const lancer = {
      version: 1,
      id: "cmd-0013",
      livre: "ex-nouveau",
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
      histoires: Array.from({ length: 13 }, () => "x".repeat(5000)),
      longueurVisee: 30000,
      formatPapier: "6x9",
      paiement: "credits_api",
      plafondCentimes: 5000,
    };
    const r = await s.envoyer(lancer);
    expect(r.statut === "refusee" && r.raison).toContain("raccourcis tes histoires");
    expect(posts(m)).toHaveLength(0);
  });

  it("lancer : refusé si la branche existe ou si un lancer antérieur existe", async () => {
    const { m, s } = prepare();
    const lancer = (id: string, livre: string) => ({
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
    expect((await s.envoyer(lancer("cmd-0014", enCours.id))).statut).toBe("refusee");
    expect((await s.envoyer(lancer("cmd-0015", "ex-nouveau"))).statut).toBe("envoyee");
    m.t += 20 * 60_000;
    expect((await s.envoyer(lancer("cmd-0016", "ex-nouveau"))).statut).toBe("refusee");
    expect(posts(m)).toHaveLength(1);
  });

  it("hors ligne : refus, aucune file différée", async () => {
    const { m, s } = prepare();
    m.sur = () => new Error("réseau");
    expect((await s.envoyer(arreter("cmd-0017"))).statut).toBe("refusee");
    m.sur = null;
    expect(posts(m)).toHaveLength(0);
  });

  it("n'utilise jamais l'état en cache pour décider (relecture en ligne)", async () => {
    const { m, s } = prepare();
    await s.lireLivre(enCours.id);
    m.t += 1000;
    const avant = m.appels.filter((a) => a.url.includes("matching-refs")).length;
    await s.envoyer(arreter("cmd-0018"));
    expect(m.appels.filter((a) => a.url.includes("matching-refs")).length).toBe(avant + 1);
  });

  it("plafonne à 10 par minute", async () => {
    const { m, s } = prepare();
    const sorties = [];
    for (let i = 0; i < 12; i++)
      sorties.push(await s.envoyer(rechap(`cmd-rate-${i}x`, `remarque ${i}`)));
    expect(sorties.filter((x) => x.statut === "envoyee")).toHaveLength(10);
    expect(posts(m)).toHaveLength(10);
  });

  it("plafonne à 30 par heure", async () => {
    const { m, s } = prepare();
    let envoyees = 0;
    for (let i = 0; i < 40; i++) {
      m.t += 20_000;
      const r = await s.envoyer(rechap(`cmd-heure-${i}x`, `remarque ${i}`));
      if (r.statut === "envoyee") envoyees++;
    }
    expect(envoyees).toBeLessThanOrEqual(30);
    expect(posts(m).length).toBeLessThanOrEqual(30);
  });

  it("le journal ne contient ni jeton ni contenu", async () => {
    const { s } = prepare();
    await s.envoyer(rechap("cmd-0019", "SECRET-REMARQUE"));
    const j = await readFile(join(dossier, "journal.log"), "utf8");
    expect(j).toContain("cmd-0019");
    expect(j).not.toContain(TEMOIN);
    expect(j).not.toContain("SECRET-REMARQUE");
  });
});

describe("identifiant", () => {
  it("est créé par le serveur, unique et valide", () => {
    const a = identifiantCommande();
    expect(a).toMatch(/^cmd-[0-9a-f-]{36}$/);
    expect(identifiantCommande()).not.toBe(a);
  });
});
