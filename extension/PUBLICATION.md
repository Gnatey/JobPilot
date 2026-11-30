# Publier l'extension sur le Chrome Web Store (à faire par toi)

Je ne peux pas publier à ta place : il faut un compte éditeur à ton nom. Ce qui suit est prêt à copier.

## 1. Le compte

1. Va sur le [tableau de bord éditeur](https://chrome.google.com/webstore/devconsole) avec le compte Google de ton choix et inscris-toi comme éditrice.
2. Frais d'inscription uniques à payer à ce moment-là (le montant n'est pas écrit dans la documentation que j'ai lue ; à vérifier sur l'écran d'inscription). Google peut aussi exiger la validation en deux étapes et une adresse e-mail éditeur qu'on ne peut plus changer ensuite : choisis-la avec soin (idéalement celle des pages légales, `PUBLISHER_EMAIL`).

## 2. Le paquet à envoyer

Un fichier `.zip` qui contient `manifest.json`, `background.js`, `capture.js` et le dossier `icons/` à sa racine (pas le dossier `extension/` lui-même, pas ces notices). Je te le fournis tout fait ; pour le refaire :

```
npm run extension
cd extension && zip -r ../jobpilot-extension.zip manifest.json background.js capture.js icons
```

## 3. La fiche (onglet « Fiche du produit »)

- **Nom** : JobPilot : envoyer une offre
- **Résumé (132 signes au plus)** : Envoie en un clic une annonce ou une page de résultats à JobPilot, qui l'analyse et la range dans tes offres à trier.
- **Description détaillée** :
  > JobPilot est une appli de suivi de candidatures. Cette extension ajoute un bouton dans Chrome : sur une annonce, ou sur une page de résultats (LinkedIn, Indeed, Welcome to the Jungle, HelloWork, APEC…), un clic envoie le texte et les liens de la page à ton compte JobPilot. L'annonce est analysée tout de suite ; une page de résultats est triée et notée, et les offres qui correspondent à ton profil arrivent dans Recommandées.
  >
  > Rien n'est lu sans ton clic : l'extension n'a accès qu'à l'onglet sur lequel tu cliques, et seulement à ce moment-là. Il faut un compte JobPilot.
- **Catégorie** : Productivité. **Langue** : français.
- **Images** : l'icône 128 × 128 est dans `icons/icon-128.png`. Il faut au moins une capture d'écran en 1280 × 800 (ou 640 × 400) : je les prépare quand l'habillage est en place.

## 4. Onglet « Pratiques en matière de confidentialité »

- **Objectif unique** : Envoyer à JobPilot la page web que la personne regarde, quand elle clique sur l'icône de l'extension.
- **Justification de `activeTab`** : Donne accès à l'onglet actif uniquement au moment du clic sur l'icône, pour lire le texte et les liens de la page que la personne veut envoyer à JobPilot.
- **Justification de `scripting`** : Pose, dans cet onglet et au moment du clic, le script qui lit la page et l'envoie à JobPilot.
- **Code distant** : « Non, je n'utilise pas de code distant » (tout le code est dans le paquet).
- **Données collectées** : cocher « Contenu des sites web » (texte et liens de la page envoyée, à la demande de la personne). Ne rien cocher d'autre.
- **Certifications** : les trois cases (pas de vente de données, pas d'usage sans rapport avec l'objectif unique, pas d'usage pour évaluer la solvabilité).
- **Adresse de la politique de confidentialité** : https://jobpilot-ashy.vercel.app/confidentialite (la section « Pages que tu envoies avec le favori ou l'extension » la décrit ; elle n'est en ligne qu'après l'envoi de la refonte).

## 5. Après l'envoi

La relecture par Google prend de quelques jours à quelques semaines ; elle peut poser des questions sur les autorisations (les justifications ci-dessus y répondent). Une fois publiée, dis-le-moi : j'ajoute le lien d'installation dans Réglages, à côté du favori.
