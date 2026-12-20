/**
 * LA SAUVEGARDE D'UN LIVRE DANS UN PASSAGE (tâche 3.2-b, D-194) : le branchement réel entre le
 * sauvegardeur (rythme), l'archive du livre (3.2-a), le dépôt GitHub (3.2-a) et la garde d'argent.
 *
 *   reprendre : restaure la plus récente archive valide, puis ajoute une PROVISION par ouverture
 *               non fermée (jamais deux fois la même), puis sauvegarde pour que la provision survive ;
 *   ouvrir    : livre neuf = première sauvegarde (sa marque est posée AVANT son envoi, PR 63 2e
 *               passage), AVANT le premier appel. Échec = aucune ouverture = aucun appel ;
 *   sauvegarderFin : sauvegarde de fin (pause, relais, livre fini), et ferme l'ouverture si le
 *               passage finit proprement (aucun appel en vol).
 *
 * La dépense notée avec chaque sauvegarde est lue AVANT et APRÈS le dump, ligne par ligne, et on
 * garde le plus petit des deux montants (une ligne absente d'une lecture compte 0) : le dump contient
 * au moins ce qu'elle compte, donc « depuis la dernière sauvegarde » ne sous-estime jamais
 * (PR 63, 2e passage, point 2 : la seule mesure AVANT pouvait être trop haute si un appel était
 * soldé pendant la copie).
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  choisirReprise,
  deposerAvecRotation,
  restaurerLivreDepuisSauvegarde,
  sauvegarderLivre,
  verifierArchiveLivre,
  type BackupOptions,
  type DepotSauvegardes,
  type ManifesteLivre,
  type PrismaClient,
} from "@bookforge/db";
import {
  ajouterProvisions,
  baseSure,
  depenseParLigne,
  depenseTotaleNano,
} from "../../../apps/worker/src/garde-depense";
import { choisirCommit } from "./entrees";
import { ouverturesAProvisionner } from "./ouvertures";
import { creerSauvegardeur, type Sauvegardeur } from "./sauvegardeur";
import type { PortSauvegarde } from "./ecrire-livre";

/**
 * « Le livre a déjà commencé » (PR 63, point 9) : une archive existe, OU la base porte déjà de la
 * dépense, OU c'est un passage de relais (2 et plus : il a forcément un passé). Le numéro de passage
 * seul ne suffit plus à dire « livre tout neuf » : un livre relancé au passage 1 avec un passé dans
 * la base ne repart pas de zéro en silence.
 */
export async function livreDejaCommence(
  prisma: PrismaClient,
  livre: string,
  vu: { passage: number; archives: number },
): Promise<boolean> {
  if (vu.archives > 0 || vu.passage > 1) return true;
  const runs = (
    await prisma.pipelineRun.findMany({ where: { bookId: livre }, select: { id: true } })
  ).map((r) => r.id);
  return runs.length > 0 && (await prisma.llmCall.count({ where: { runId: { in: runs } } })) > 0;
}

export interface ResultatReprise {
  /** Nom de l'archive restaurée ; nul = livre tout neuf (aucune archive). */
  nom: string | null;
  manifeste: ManifesteLivre | null;
  provisions: number;
  avertissements: string[];
}

/**
 * Ce que l'étape « Reprendre » dit à l'étape d'écriture (sorties du job, relues par `lireReprise`).
 * L'archive transmise est la PLUS RÉCENTE connue de ce job (`derniere`) : si la reprise a déposé une
 * archive de plus (celle qui porte les provisions), c'est elle, pas l'archive restaurée (PR 63, point 2).
 */
export function sortiesDeReprise(
  r: ResultatReprise,
  commitLivre: string,
  derniere: string | null,
): string {
  return `reprise=${derniere ?? r.nom ?? ""}\ncommit_livre=${commitLivre}\n`;
}

export interface OptionsSauvegardeLivre {
  prisma: PrismaClient;
  livre: string;
  passage: number;
  /** Commit courant du code (celui de l'exécution). */
  commit: string;
  /** Commit de départ déjà enregistré par le livre (étape « reprendre » d'un passage précédent). */
  commitEnregistre?: string | null;
  /** Archive déjà restaurée par l'étape « reprendre » du même job. */
  derniere?: string | null;
  depot: DepotSauvegardes;
  options: BackupOptions;
  /** Lu APRÈS la restauration (le bref est dans la base). Forfait : aucune provision. */
  paiement: () => Promise<"api" | "forfait">;
  /** La dépense de la sauvegarde vérifiée, lue avant et après la copie (base de l'enveloppe). */
  noterSauvegarde: (depenseNano: bigint) => void;
  /**
   * Nombre de réserves (donc d'appels payants possibles) faites par CE processus, lu à la garde ;
   * `null` ou absent = inconnu. Zéro prouve qu'aucun appel n'est parti depuis la marque : la fin du
   * passage ferme alors ses marques même sans fin « propre » (PR 63, 2e passage, point 4).
   */
  appelsLances?: () => number | null;
  avertir?: (message: string) => void;
  programmer?: (fn: () => void, ms: number) => () => void;
  attendre?: (ms: number) => Promise<void>;
  /** Pause entre deux essais de téléchargement à la reprise (injectable pour les tests). */
  pause?: (ms: number) => Promise<void>;
}

export interface SauvegardeLivre extends PortSauvegarde {
  /** `dejaCommence` omis : lu dans la base et les archives (`livreDejaCommence`). */
  reprendre(options: { dejaCommence?: boolean }): Promise<ResultatReprise>;
  /** Nom de l'archive la plus récente connue de ce passage. */
  readonly derniere: string | null;
  /** Le commit de départ du livre (celui du manifeste restauré, sinon le courant). */
  commitDuLivre(): string;
  readonly sauvegardeur: Sauvegardeur;
}

export function creerSauvegardeLivre(o: OptionsSauvegardeLivre): SauvegardeLivre {
  const avertir = o.avertir ?? (() => {});
  let derniere = o.derniere ?? null;
  let commitEnregistre = o.commitEnregistre ?? null;
  /** Les marques posées par CE passage (une par sauvegarde déposée) : la fin propre les ferme toutes. */
  const marques: string[] = [];
  let dernierInstant = 0;

  const livresDansBase = async (): Promise<string[]> =>
    (await o.prisma.book.findMany({ select: { id: true } })).map((l) => l.id);
  const migrationsAppliquees = async (): Promise<string[]> =>
    (
      await o.prisma.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
        ORDER BY migration_name`
    ).map((l) => l.migration_name);

  const commitDuLivre = (): string => {
    const c = choisirCommit({
      passage: o.passage,
      commitCourant: o.commit,
      commitEnregistre,
    });
    if (!c.ok) throw new Error("Le commit de départ du livre est illisible.");
    return c.commit;
  };

  /** Deux archives du même passage ne portent jamais le même identifiant (il est à la seconde). */
  const instantSuivant = (): Date => {
    dernierInstant = Math.max(Date.now(), dernierInstant + 1000);
    return new Date(dernierInstant);
  };

  const marquer = async (archive: string | null): Promise<void> => {
    if (archive === null) throw new Error("Aucune sauvegarde sur laquelle s'ouvrir.");
    if (marques.includes(archive)) return;
    await o.depot.marquerOuverture(o.livre, archive, o.passage);
    marques.push(archive);
  };

  /**
   * PR 63, finitions M1 : à la fin de `reprendre`, l'archive qu'elle vient de déposer porte les
   * provisions, et aucun appel payant n'est parti depuis. Sa marque n'a donc plus de raison d'être :
   * la laisser ouverte ferait payer une provision de plus (6 $) à CHAQUE relance sortie avant
   * `ouvrir`. On ferme les marques posées par CE processus, et elles seules, et seulement avec la
   * preuve que l'archive est bien dans le dépôt. `ouvrir` redépose toujours une archive fraîche et
   * marquée avant le premier appel payant (la marque fermée de ce passage compte comme « déjà posée »).
   * Marque impossible à fermer : elle reste ouverte, au pire une provision de trop, jamais de perte.
   */
  const fermerMarquesDeLaReprise = async (): Promise<void> => {
    if (derniere === null || !marques.includes(derniere)) return;
    const presentes = new Set((await o.depot.lister(o.livre)).map((a) => a.nom));
    const aFermer = marques.filter((archive) => presentes.has(archive));
    if (!aFermer.includes(derniere)) return;
    for (const archive of aFermer) {
      try {
        await o.depot.fermerOuverture(o.livre, archive, o.passage);
        marques.splice(marques.indexOf(archive), 1);
      } catch {
        avertir("Une ouverture de la reprise n'a pas pu être fermée.");
      }
    }
  };

  const sauvegardeur = creerSauvegardeur({
    executer: async ({ finale }) => {
      const depense = await depenseTotaleNano(o.prisma, o.livre);
      const avant = await depenseParLigne(o.prisma, o.livre);
      const { fichier } = await sauvegarderLivre({
        livre: o.livre,
        commit: commitDuLivre(),
        passage: o.passage,
        finale,
        depenseNanoUsd: depense.toString(),
        options: { ...o.options, now: instantSuivant() },
        livresDansBase,
        migrationsAppliquees,
      });
      try {
        // PR 63 (2e passage), point 1 : la marque est posée AVANT l'envoi, sur le nom de l'archive
        // (celui du fichier). Marque impossible = rien n'est envoyé = sauvegarde en échec. Une marque
        // sans archive reste ignorée à la reprise ; une archive sans marque serait restaurable sans
        // que la reprise sache qu'un passage s'est ouvert au-dessus d'elle.
        await marquer(basename(fichier));
        const depose = await deposerAvecRotation({ depot: o.depot, livre: o.livre, fichier });
        derniere = depose.nom;
        for (const a of depose.avertissements) avertir(a);
      } finally {
        await rm(fichier, { force: true });
      }
      // PR 63 (2e passage), point 2 : un appel soldé entre la mesure et la copie ferait noter plus
      // que l'archive ne contient. On relit APRÈS la copie et on garde, ligne par ligne, le plus petit.
      o.noterSauvegarde(baseSure(avant, await depenseParLigne(o.prisma, o.livre)));
    },
    ...(o.programmer === undefined ? {} : { programmer: o.programmer }),
    ...(o.attendre === undefined ? {} : { attendre: o.attendre }),
    avertir,
  });

  return {
    sauvegardeur,
    get derniere() {
      return derniere;
    },
    commitDuLivre,

    async reprendre(entree): Promise<ResultatReprise> {
      const dejaCommence =
        entree.dejaCommence ??
        (await livreDejaCommence(o.prisma, o.livre, {
          passage: o.passage,
          archives: (await o.depot.lister(o.livre)).length,
        }));
      const dossier = await mkdtemp(join(tmpdir(), "bookforge-reprise-"));
      try {
        const reprise = await choisirReprise({
          depot: o.depot,
          livre: o.livre,
          dossierTemporaire: dossier,
          verifier: (fichier) =>
            verifierArchiveLivre(fichier, o.options.exec ? { exec: o.options.exec } : {}),
          dejaCommence,
          ...(o.pause === undefined ? {} : { pause: o.pause }),
        });
        if (reprise === null)
          return { nom: null, manifeste: null, provisions: 0, avertissements: [] };
        const manifeste = await restaurerLivreDepuisSauvegarde({
          fichier: reprise.fichier,
          livre: o.livre,
          options: o.options,
          livresPresents: async () => o.prisma.book.count(),
          livresApres: livresDansBase,
        });
        derniere = reprise.nom;
        commitEnregistre = manifeste.commit;

        let provisions = 0;
        if ((await o.paiement()) === "api") {
          provisions = await ajouterProvisions(
            o.prisma,
            o.livre,
            ouverturesAProvisionner({
              ouvertures: await o.depot.listerOuvertures(o.livre),
              restauree: reprise.nom,
              sauvegardes: await o.depot.lister(o.livre),
            }),
          );
        }
        // La base de l'enveloppe : ce que la base restaurée (provisions comprises) connaît.
        o.noterSauvegarde(await depenseTotaleNano(o.prisma, o.livre));
        // Les provisions ne sont dans aucune archive : sans cette sauvegarde, une nouvelle coupure
        // les ferait recalculer (c'est sûr, mais l'argent incertain resterait invisible).
        if (provisions > 0) {
          if (await sauvegardeur.fin({ finale: false })) {
            await fermerMarquesDeLaReprise();
          } else {
            avertir("Les provisions n'ont pas pu être sauvegardées : elles seront recalculées.");
          }
        }
        return { nom: reprise.nom, manifeste, provisions, avertissements: reprise.avertissements };
      } finally {
        await rm(dossier, { recursive: true, force: true });
      }
    },

    async ouvrir(ouverture?: { etatNouveau?: boolean }): Promise<void> {
      const etatNouveau = ouverture?.etatNouveau === true;
      // Une archive déposée par ce passage porte déjà sa marque (posée avec le dépôt).
      if (!etatNouveau && derniere !== null && marques.includes(derniere)) return;
      const deja =
        derniere === null
          ? []
          : (await o.depot.listerOuvertures(o.livre)).filter(
              (m) => m.sauvegarde === derniere && m.passage === o.passage,
            );
      if (derniere === null || deja.length > 0 || etatNouveau) {
        // Livre tout neuf : sa Release et sa première sauvegarde (qui porte sa marque), AVANT tout
        // appel. Ouverture déjà posée au même endroit (passage rejoué) : une archive fraîche d'abord.
        if (!(await sauvegardeur.fin({ finale: false }))) {
          throw new Error("La première sauvegarde du livre est impossible.");
        }
        return;
      }
      await marquer(derniere);
    },

    demarrer: () => sauvegardeur.demarrer(),
    arreter: () => sauvegardeur.arreter(),
    abandonnee: () => sauvegardeur.abandonnee,

    async sauvegarderFin({ finale, propre }): Promise<boolean> {
      const ok = await sauvegardeur.fin({ finale });
      // Fin propre (aucun appel en vol), OU preuve par le compteur de la garde qu'aucun appel payant
      // n'est parti depuis la marque. Dans le doute (compteur absent), la marque reste ouverte.
      const aucunAppel = o.appelsLances?.() === 0;
      if (ok && (propre || aucunAppel)) {
        // TOUTES les marques du passage se ferment.
        for (const archive of marques) {
          try {
            await o.depot.fermerOuverture(o.livre, archive, o.passage);
          } catch {
            // Une ouverture laissée ouverte coûte au pire une provision de trop : jamais une perte.
            avertir("Une ouverture du passage n'a pas pu être fermée.");
          }
        }
      }
      return ok;
    },
  };
}
