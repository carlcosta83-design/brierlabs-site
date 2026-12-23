/* Brier-Labs : formulaire d'abonnement par courriel (newsletter, rapport actions,
   État macro du Canada).

   Le service d'envoi n'est pas encore choisi : tant que SERVICE vaut null, le
   formulaire vérifie la saisie et dit que les abonnements ouvrent bientôt, sans
   rien envoyer ni enregistrer. Les adresses ne passent jamais par Supabase :
   elles iront directement au service, qui gère la confirmation (double
   abonnement), le désabonnement et le pied de page légal. */
(function () {
  "use strict";

  // À remplir quand le service sera choisi, par exemple :
  // { url: "https://…/subscribe", corps: function (d) { return { email: d.courriel, tags: d.listes, language: d.langue }; } }
  var SERVICE = null;

  var form = document.getElementById("abo-form");
  if (!form) return;
  var message = document.getElementById("abo-message");
  var bouton = form.querySelector("button[type=submit]");

  function langue() { return document.documentElement.lang === "fr" ? "fr" : "en"; }
  function dire(en, fr, etat) {
    message.textContent = langue() === "fr" ? fr : en;
    message.className = "abo-message abo-" + etat;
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
    if (!SERVICE) {
      dire("Subscriptions open soon. Nothing was sent or saved.",
        "Les abonnements ouvrent bientôt. Rien n’a été envoyé ni enregistré.", "info");
      return;
    }
    bouton.disabled = true;
    fetch(SERVICE.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(SERVICE.corps({ courriel: courriel, listes: listes, langue: langue() }))
    }).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      dire("Check your inbox: click the link in the confirmation email to finish.",
        "Vérifiez votre boîte de réception : cliquez sur le lien du courriel de confirmation pour terminer.", "ok");
      form.reset();
    }).catch(function () {
      dire("That didn’t work. Try again in a moment.", "Ça n’a pas fonctionné. Réessayez dans un instant.", "erreur");
    }).then(function () { bouton.disabled = false; });
  });
})();
