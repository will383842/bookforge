"use client";

import type { ReactNode } from "react";

/**
 * Dernier filet : la coque elle-même a levé. Next remplace alors toute la page, sans nos
 * styles ni nos polices : le message est donc autonome (styles en ligne, couleurs de la charte).
 */
export default function ErreurGlobale({ reset }: { error: Error; reset: () => void }): ReactNode {
  return (
    <html lang="fr">
      <body
        style={{
          background: "#faf8f3",
          color: "#1a1815",
          fontFamily: "system-ui, sans-serif",
          margin: 0,
          padding: "2rem 1rem",
        }}
      >
        <main role="alert" style={{ maxWidth: "36rem", margin: "0 auto" }}>
          <h1 style={{ fontSize: "1.5rem" }}>La console n&apos;a pas pu s&apos;afficher</h1>
          <p>Rien n&apos;est perdu. Tu peux réessayer.</p>
          <button
            type="button"
            onClick={reset}
            style={{
              minHeight: "3rem",
              padding: "0 1.25rem",
              borderRadius: "999px",
              border: 0,
              background: "#b23f16",
              color: "#ffffff",
              fontWeight: 700,
              fontSize: "1rem",
              cursor: "pointer",
            }}
          >
            Réessayer
          </button>
        </main>
      </body>
    </html>
  );
}
