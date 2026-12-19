import type { ReactNode } from "react";
import Link from "next/link";
import { FormulaireNouveau } from "./formulaire";

export default function NouvelAuteur(): ReactNode {
  return (
    <div className="max-w-xl space-y-6">
      <Link href="/auteurs" className="text-sm underline">
        ← Auteurs
      </Link>
      <div className="space-y-2">
        <h1 className="font-edition text-3xl font-semibold tracking-tight">
          Nouvel <i>auteur</i>
        </h1>
        <p className="text-encre-douce">
          Seul le nom est obligatoire. Tu peux compléter quand tu veux.
        </p>
      </div>
      <FormulaireNouveau />
    </div>
  );
}
