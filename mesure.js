/* Brier-Labs : mesure d'audience avec consentement (Loi 25, Québec).

   Le Google tag (GTM-K6XMQ34F) dépose des témoins : il ne se charge qu'après un
   « Accepter » explicite. Tant que le visiteur n'a pas choisi, un bandeau
   propose Accepter ou Refuser, aussi faciles l'un que l'autre ; refuser ne
   charge rien. Le choix est gardé dans ce navigateur (clé « brier-mesure ») et
   se change sur la page de confidentialité (bouton #mesure-changer). */
(function () {
  "use strict";

  var CLE = "brier-mesure";
  var CONTENEUR = "GTM-K6XMQ34F";

  function lire() { try { return localStorage.getItem(CLE); } catch (e) { return null; } }
  function ecrire(v) { try { if (v) localStorage.setItem(CLE, v); else localStorage.removeItem(CLE); } catch (e) { /* navigation privée */ } }

  function chargerGoogle() {
    if (window.__brierMesure) return;
    window.__brierMesure = true;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtm.js?id=" + CONTENEUR;
    document.head.appendChild(s);
  }

  function bandeau() {
    if (document.getElementById("mesure-bandeau")) return;
    var b = document.createElement("div");
    b.id = "mesure-bandeau";
    b.className = "mesure-bandeau";
    b.setAttribute("role", "region");
    b.setAttribute("aria-label", "Mesure d’audience / Audience measurement");
    b.innerHTML =
      '<p><span lang="en">May we count visits with Google Analytics? It uses cookies. Nothing is measured unless you accept. ' +
      '<a href="privacy.html#mesure">Details</a></span>' +
      '<span lang="fr">Pouvons-nous compter les visites avec Google Analytics ? Il dépose des témoins. Rien n’est mesuré sans votre accord. ' +
      '<a href="privacy.html#mesure">Détails</a></span></p>' +
      '<div class="mesure-boutons">' +
      '<button type="button" data-choix="non"><span lang="en">Refuse</span><span lang="fr">Refuser</span></button>' +
      '<button type="button" data-choix="oui"><span lang="en">Accept</span><span lang="fr">Accepter</span></button>' +
      "</div>";
    b.addEventListener("click", function (e) {
      var bouton = e.target.closest("button[data-choix]");
      if (!bouton) return;
      ecrire(bouton.getAttribute("data-choix"));
      b.remove();
      if (bouton.getAttribute("data-choix") === "oui") chargerGoogle();
    });
    document.body.appendChild(b);
  }

  function demarrer() {
    var choix = lire();
    if (choix === "oui") chargerGoogle();
    else if (choix !== "non") bandeau();
    var changer = document.getElementById("mesure-changer");
    if (changer) {
      changer.addEventListener("click", function () {
        var avait = lire();
        ecrire(null);
        if (avait === "oui") { location.reload(); return; } // décharger Google : on recharge sans lui
        bandeau();
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
