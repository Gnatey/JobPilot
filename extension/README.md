# Extension Chrome « JobPilot : envoyer une offre »

Un clic sur l'icône envoie la page que tu regardes (une annonce, ou une page de résultats) à JobPilot. C'est le favori « Envoyer à JobPilot » de Réglages, sans le glisser dans la barre de favoris, et sans être arrêté par les sites qui interdisent les favoris à code.

## Comment ça marche

- `capture.js` est **généré** d'après `lib/bookmarklet.ts` (`npm run extension`) : le favori et l'extension partagent le même code, donc la même charge utile et le même dialogue avec la page `/importer`. Rien à changer côté site.
- `background.js` ne fait qu'une chose : au clic, injecter `capture.js` dans l'onglet actif.
- Autorisations : `activeTab` (l'onglet sur lequel tu cliques, au moment du clic) et `scripting` (pour y poser le script). Aucun accès permanent à des sites, aucun script de contenu, aucune requête réseau de l'extension elle-même.
- Si le navigateur refuse d'ouvrir JobPilot (fenêtre jugée intempestive), un bouton « Ouvrir JobPilot » apparaît dans un coin de la page : un clic dessus l'ouvre.
- Sur une page que l'extension ne peut pas lire (pages internes de Chrome, boutique Chrome, fichiers), l'icône affiche « ! » quelques secondes et ne fait rien.

## L'essayer sans la boutique (toi, dès maintenant)

1. Dans Chrome : `chrome://extensions`, active **Mode développeur** (en haut à droite).
2. **Charger l'extension non empaquetée**, choisis ce dossier `extension/`.
3. Épingle l'icône (puzzle, puis l'épingle) et ouvre une annonce : un clic sur l'icône.

## Si l'adresse de JobPilot change

`lib/extension-script.ts` (`EXTENSION_APP`) donne l'adresse écrite dans l'extension. Après un changement : `npm run extension`, puis monter `version` dans `manifest.json` et republier. Le test `tests/extension.test.ts` échoue tant que `capture.js` n'est pas régénéré.

## Vérifier

- `npm test` : le manifeste (autorisations minimales), le fichier généré à jour, aucun code ni adresse venus d'ailleurs.
- `node e2e/extension.mjs` : essai en vrai Chromium avec deux faux sites (Playwright à installer à part, pas une dépendance du dépôt).

## Ce qui n'est pas vérifié

- Le clic sur l'icône de la barre d'outils elle-même : le banc appelle la fonction du service worker, pas l'icône. Le geste de la personne passe en principe à la page (le navigateur laisse alors s'ouvrir JobPilot) ; si ce n'est pas le cas sur un site, le bouton « Ouvrir JobPilot » prend le relais.
- Les vrais sites (LinkedIn, Indeed, Welcome to the Jungle, HelloWork) : réseau fermé depuis l'atelier. Comme le favori, la lecture d'annonces d'Indeed peut être refusée par le site.
- Chrome sur téléphone : les extensions n'y existent pas, le favori reste la voie du téléphone.
