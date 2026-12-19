import type { ReactNode } from "react";
import { FormeGrise } from "@/components/forme-grise";

/** Attente de la lecture des livres : des formes grises de même taille (CONSOLE.md). */
export default function Chargement(): ReactNode {
  return <FormeGrise titre="Réglages" lignes={3} />;
}
