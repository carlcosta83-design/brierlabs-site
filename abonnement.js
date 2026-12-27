/* Brier-Labs : carte d'abonnement par courriel (newsletter, rapport actions,
   État macro du Canada), sous l'en-tête de la Newsletter, des Résultats
   quotidiens et de l'État macro du Canada (section [data-abo]).

   Le formulaire envoie la saisie à /api/abonnement (fonction Vercel), qui
   demande à Brevo d'envoyer le courriel de confirmation (double abonnement).
   Les adresses ne passent jamais par Supabase et ne sont pas gardées sur le site.

   Sur brier-labs.com, les abonnements restent fermés tant que OUVERT vaut false
   (lancement : adresse postale en place) ; les aperçus Vercel sont ouverts,
   pour les essais. Avant le lancement, la section reste cachée sur le site
   public. Au retour du lien de confirmation, la page reçoit
   ?abonnement=confirme et le dit. */
(function () {
  "use strict";

  var OUVERT = true;
  var SERVICE = "/api/abonnement";

  var production = /(^|\.)brier-labs\.com$/.test(location.hostname);
  var ouvert = OUVERT || !production;
  var confirme = /[?&]abonnement=confirme\b/.test(location.search);
  function langue() { return document.documentElement.lang === "fr" ? "fr" : "en"; }

  Array.prototype.forEach.call(document.querySelectorAll("[data-abo]"), brancher);

  // Au retour du lien de confirmation : demander le courriel « votre abonnement est actif » (une seule fois),
  // puis retirer le jeton de l'adresse affichée.
  function bienvenue() {
    if (bienvenue.fait) return;
    bienvenue.fait = true;
    var m = /[?&]jeton=([^&#]+)/.exec(location.search);
    if (!m) return;
    fetch("/api/bienvenue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jeton: decodeURIComponent(m[1]) })
    }).catch(function () { /* le courriel de bienvenue est un plus : on ne dérange pas le visiteur */ });
    try { history.replaceState(null, "", location.pathname + "?abonnement=confirme" + location.hash); } catch (e) { /* rien */ }
  }
  if (ouvert) Array.prototype.forEach.call(document.querySelectorAll("[data-abo-lien]"), function (a) { a.hidden = false; });

  function brancher(section) {
    var form = section.querySelector(".abo-form");
    if (!form) return;
    var message = section.querySelector(".abo-message");
    var bouton = form.querySelector("button[type=submit]");
    function dire(en, fr, etat) {
      message.textContent = langue() === "fr" ? fr : en;
      message.className = "abo-message abo-" + etat;
    }

    if (ouvert || confirme) section.hidden = false; // caché en production jusqu'au lancement
    if (confirme) {
      dire("Subscription confirmed. A welcome email is on its way, and the next email you picked will arrive on its usual schedule.",
        "Abonnement confirmé. Un courriel de bienvenue est en route, et le prochain envoi choisi arrivera à son heure habituelle.", "ok");
      bienvenue();
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (form.site_web && form.site_web.value) return; // un robot a rempli le champ caché
      var listes = Array.prototype.filter.call(form.querySelectorAll("input[name=listes]"), function (c) { return c.checked; })
        .map(function (c) { return c.value; });
      var courriel = form.courriel.value.trim();
      if (!listes.length) {
        dire("Pick at least one email to receive.", "Choisissez au moins un envoi.", "erreur");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(courriel)) {
        dire("Enter a valid email address.", "Entrez une adresse courriel valide.", "erreur");
        form.courriel.focus();
        return;
      }
      if (!ouvert) {
        dire("Subscriptions open soon. Nothing was sent or saved.",
          "Les abonnements ouvrent bientôt. Rien n’a été envoyé ni enregistré.", "info");
        return;
      }
      bouton.disabled = true;
      dire("Sending…", "Envoi…", "info");
      fetch(SERVICE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courriel: courriel, listes: listes, langue: langue(), site_web: form.site_web ? form.site_web.value : "" })
      }).then(function (r) {
        if (r.status === 429) throw new Error("trop");
        if (!r.ok) {
          return r.json().catch(function () { return {}; }).then(function (b) {
            throw new Error(r.status + " " + (b.raison || "") + (b.detail ? " : " + b.detail : ""));
          });
        }
        dire("Check your inbox: click the link in the confirmation email to finish. Nothing is sent until you do.",
          "Vérifiez votre boîte de réception : cliquez sur le lien du courriel de confirmation pour terminer. Rien ne part avant.", "ok");
        form.reset();
      }).catch(function (err) {
        if (err.message === "trop") {
          dire("Too many tries from this connection. Wait a few minutes.", "Trop d’essais depuis cette connexion. Attendez quelques minutes.", "erreur");
        } else {
          var technique = production ? "" : " [" + err.message + "]"; // le détail seulement sur les aperçus
          dire("That didn’t work. Try again in a moment." + technique, "Ça n’a pas fonctionné. Réessayez dans un instant." + technique, "erreur");
        }
      }).then(function () { bouton.disabled = false; });
    });
  }
})();
