import { foldCoach } from "@/lib/coach/conversation";

export function refersToCurrentClient(query?: string) {
  const value = foldCoach(query);
  return /^(?:lui|elle|il|celui ci|celle ci)$/.test(value) || /^(?:(?:ce|cette|cet|le|la|mon|ma) )?(?:client|cliente|contact|fiche|personne)(?: (?:ci|actuel|actuelle|ouvert|ouverte|affiche|affichee|selectionne|selectionnee|en cours))?$/.test(value);
}

export function clientNameTerms(query?: string) {
  return foldCoach(query).replace(/^(?:(?:le client|la cliente|le contact|la fiche de|client|cliente|contact|monsieur|madame|mme|mr|m) )+/, "").split(" ").filter(Boolean);
}

export function groundClientQuery(query: string, text: string) {
  const words = new Set(foldCoach(text).split(" "));
  return query.split(/\s+/).filter(part => {
    const tokens = foldCoach(part).split(" ").filter(Boolean);
    return tokens.length > 0 && tokens.every(word => words.has(word));
  }).join(" ");
}
