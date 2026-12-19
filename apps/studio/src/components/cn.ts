import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Fusionne les classes en laissant la DERNIÈRE gagner sur le même utilitaire Tailwind. */
export function cn(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}
