// JobPilot : un clic sur l'icône envoie la page ouverte à JobPilot.
// Le travail est fait par capture.js (le même code que le favori « Envoyer à JobPilot », généré par `npm run extension`).
// Aucune autorisation large : « activeTab » ne donne accès qu'à l'onglet sur lequel la personne vient de cliquer, et seulement à ce moment-là.

var DEFAULT_TITLE = "Envoyer cette page à JobPilot";
var BLOCKED_TITLE = "JobPilot ne peut pas lire cette page (page interne du navigateur, boutique Chrome ou fichier). Ouvre l'annonce sur son site, puis clique de nouveau.";

function flagBlocked(tabId) {
  return chrome.action.setBadgeBackgroundColor({ color: "#c4175f", tabId: tabId })
    .then(function () { return chrome.action.setBadgeText({ text: "!", tabId: tabId }); })
    .then(function () { return chrome.action.setTitle({ title: BLOCKED_TITLE, tabId: tabId }); })
    .then(function () {
      setTimeout(function () {
        chrome.action.setBadgeText({ text: "", tabId: tabId }).catch(function () {});
        chrome.action.setTitle({ title: DEFAULT_TITLE, tabId: tabId }).catch(function () {});
      }, 5000);
    })
    .catch(function () {});
}

function captureTab(tab) {
  if (!tab || typeof tab.id !== "number") return Promise.resolve();
  return chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["capture.js"] })
    .catch(function () { return flagBlocked(tab.id); });
}

chrome.action.onClicked.addListener(captureTab);
