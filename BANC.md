# Branche `recette` = la refonte + un banc d'essai

Pour tester l'AFFICHAGE de la refonte sans Supabase : la base est fausse (en mémoire, données fictives de « Camille Martin »),
il n'y a aucune connexion, aucune IA, aucun Gmail. Les écritures ne sont pas durables (chaque instance serveur a sa propre mémoire,
un rechargement complet remet les données de départ).

Le banc tient dans UN commit (« Banc d'essai ») : il remplace `lib/supabase/server.ts`, `lib/supabase/client.ts` et `proxy.ts`, ajoute `bench/`,
`.env.production` (valeurs fictives) et retire `tests/`, `e2e/`, `.github/` et la tâche planifiée de `vercel.json`.
La refonte seule, sans banc, est sur `refonte-flemmards` (même base de code). **Avant de fusionner `recette` dans `main` : annuler ce commit**
(`git revert <commit du banc>`), sinon le vrai site perdrait sa connexion et sa base.
