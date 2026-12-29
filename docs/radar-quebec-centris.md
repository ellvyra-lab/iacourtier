# Radar Québec et intégration Centris (lecture seule)

## Radar officiel

Dans `/tableau-de-bord/radar-prospection`, choisir une municipalité puis « Analyser les données officielles ». Aucun fichier à fournir. L'API authentifiée consulte les deux index gouvernementaux du rôle, préfère la publication la plus récente connue et relit le XML lors d'une recherche. Elle indique la provenance, la date de publication si disponible, le millésime du rôle, les unités d'évaluation lues et les correspondances. Les données municipales ne sont pas des transactions de vente. Les volumes très importants peuvent donner un résultat explicitement partiel; en cas d'erreur, aucun exemple ne remplace la source. Le catalogue est mis en cache pour une heure (cinq minutes en cas d'avertissement).

Source : https://www.donneesquebec.ca/recherche/dataset/roles-d-evaluation-fonciere-du-quebec

Respecter les conditions de réutilisation des rôles ouverts, notamment l'interdiction de chercher à réidentifier les propriétaires dont les renseignements ont été masqués. Le module ne recherche ni identité ni coordonnées, ne croise pas les données avec des personnes et ne crée pas de contacts ni d'attribution commerciale. L'interface de prospection avec les contacts importés reste séparée. Le rôle ne prouve pas une vente récente, la présence d'un garage/piscine, l'ancienneté de détention ou l'intention de vendre. L'actualisation est à la demande, pas un traitement nocturne activé par ce changement.

## Centris

L'adaptateur est une implémentation conditionnelle d'un flux de lecture conforme au modèle RESO Web API (OData), pas un endpoint Centris confirmé. Il ne peut être activé que si Centris/APCIQ autorise précisément cette méthode, les champs et usages, et fournit les paramètres réels. Ne pas utiliser de mot de passe courtier, d'automatisation navigateur, de scraping ou d'URL supposée.

Contact : https://www.centris.ca/fr/contactez-centris

Pour un seul compte bêta autorisé, l'administrateur déploie les paramètres serveur suivants, uniquement après validation des conditions et spécifications :

- `CENTRIS_RESO_AUTHORIZED=true` : accès autorisé.
- `CENTRIS_RESO_USER_ID` : UUID exact du compte authentifié auquel l'autorisation est rattachée.
- `CENTRIS_RESO_BASE_URL` : URL HTTPS de base OData fournie par le service autorisé, sans /Property, requête ni secret.
- `CENTRIS_RESO_ACCESS_TOKEN` : jeton Bearer fourni ou obtenu conformément aux spécifications du fournisseur. Ne jamais le committer.

La page Connexions vérifie `Property?$top=1&$select=ListingKey` avant d'afficher un état connecté. La requête de lecture limitée (25 résultats, ville et/ou numéro d'inscription) ne renvoie que les champs explicitement sélectionnés. Aucun transfert automatique, saisie de données, écriture ni cache partagé n'est activé. Un jeton expiré doit être renouvelé selon la procédure officielle. Si les spécifications réelles diffèrent de RESO, adapter le connecteur avant activation. La mise à l'échelle à plusieurs courtiers exige un stockage de jetons chiffré par compte et la procédure d'autorisation appropriée.

## Vérifications

```sh
node --test scripts/official-role.test.mjs scripts/centris-reso.test.mjs scripts/connection-center.test.mjs
pnpm build
```

Le test facultatif sur le fichier téléchargé de Lavaltrie ne contient aucune donnée brute dans le dépôt. Lancer les tests d'intégration avec les paramètres d'accès réels uniquement après autorisation.
