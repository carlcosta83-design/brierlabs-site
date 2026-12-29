/* ==========================================================================
   Brier-Labs : « Ce qui vient de paraître », sur la page d'accueil.
   Trois colonnes, une par système : la newsletter du jour (newsletter.json),
   la prochaine prévision de l'État macro du Canada et les derniers appels sur
   les actions (base Supabase, lecture publique). Le texte écrit dans la page
   reste en place si une lecture échoue : il décrit chaque système sans
   chiffre, donc il n'est jamais faux.
   ========================================================================== */

(function () {
  "use strict";

  function echapper(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function b(en, fr) { return '<span lang="en">' + en + '</span><span lang="fr">' + fr + "</span>"; }
  function insecables(t) { return String(t).replace(/ ([%:;!?»])/g, "\u00a0$1").replace(/« /g, "«\u00a0"); }

  function jour(iso, l, sansAnnee) {
    var p = String(iso).split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] || 1));
    var o = { month: "long", day: "numeric", timeZone: "UTC" };
    if (!sansAnnee) o.year = "numeric";
    return isNaN(d) ? iso : d.toLocaleDateString(l === "fr" ? "fr-CA" : "en-CA", o);
  }
  function mois(ref, l) {
    var p = String(ref).split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, 1));
    return isNaN(d) ? ref : d.toLocaleDateString(l === "fr" ? "fr-CA" : "en-CA", { month: "long", timeZone: "UTC" });
  }
  function nombre(x, dec, l) {
    return Number(x).toLocaleString(l === "fr" ? "fr-CA" : "en-CA", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function remplir(cle, morceaux) {
    var col = document.querySelector('[data-paru="' + cle + '"]');
    if (!col) return;
    ["k", "t", "n"].forEach(function (c) {
      var el = col.querySelector(".dp-" + c);
      if (el && morceaux[c] !== undefined) el.innerHTML = morceaux[c];
    });
    if (morceaux.lien) col.querySelectorAll("a").forEach(function (a) { a.href = morceaux.lien; });
    if (morceaux.l) { var l = col.querySelector(".dp-l"); if (l) l.innerHTML = morceaux.l; }
  }

  /* ------------------------------ newsletter ------------------------------ */
  function newsletter() {
    return fetch("/newsletter.json", { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (d) {
      var liste = (d && Array.isArray(d.editions) ? d.editions : []).slice()
        .sort(function (a, b2) { return String(b2.date).localeCompare(String(a.date)); });
      var e = liste[0];
      if (!e) return;
      var nouvelles = (e.nouvelles || []).length;
      var prevs = (e.nouvelles || []).reduce(function (s, n) { return s + (n.impacts || []).length; }, 0);
      remplir("newsletter", {
        k: b("Newsletter, " + echapper(jour(e.date, "en", true)), "Newsletter du " + echapper(jour(e.date, "fr", true))),
        t: b(echapper(e.titre_en || e.titre_fr), echapper(insecables(e.titre_fr || e.titre_en))),
        n: b(nouvelles + " stories and " + prevs + " sector calls, checked against the close.",
             nouvelles + " nouvelles et " + prevs + " prévisions sectorielles, vérifiées à la clôture."),
        lien: "/newsletter/" + encodeURIComponent(e.date),
        l: b("Read the issue →", "Lire l’édition →")
      });
    });
  }

  /* --------------------------- base Supabase ----------------------------- */
  function lire(table, params) {
    if (typeof SUPABASE_URL === "undefined" || typeof SUPABASE_PUBLIC_KEY === "undefined") return Promise.reject(new Error("config"));
    return fetch(String(SUPABASE_URL).replace(/\/+$/, "") + "/rest/v1/" + table + "?" + params, { headers: { apikey: SUPABASE_PUBLIC_KEY } })
      .then(function (r) { if (!r.ok) throw new Error(table + " " + r.status); return r.json(); });
  }

  var SUJETS = {
    emploi: ["the unemployment rate", "le taux de chômage", "Statistics Canada", "Statistique Canada"],
    inflation: ["annual inflation", "l’inflation annuelle", "Statistics Canada", "Statistique Canada"],
    pib: ["monthly growth", "la croissance mensuelle", "Statistics Canada", "Statistique Canada"],
    taux: ["the policy rate", "le taux directeur", "the Bank of Canada", "la Banque du Canada"]
  };
  var NOTES = { emploi: ["unemployment", "le chômage"], inflation: ["inflation", "l’inflation"],
                pib: ["growth", "la croissance"], taux: ["the policy rate", "le taux directeur"] };

  function canada() {
    var auj = new Date().toISOString().slice(0, 10);
    return Promise.all([
      lire("canada_calendrier", "select=evenement,date_publication,periode_reference&date_publication=gte." + auj + "&order=date_publication&limit=1"),
      lire("canada_scores", "select=question,reference,date_publication,brier&brier=not.is.null&order=date_publication.desc&limit=12")
    ]).then(function (r) {
      var c = r[0][0];
      if (!c || !SUJETS[c.evenement]) return;
      var s = SUJETS[c.evenement], taux = c.evenement === "taux";
      var tEn = taux ? "Next forecast: the Bank of Canada’s rate decision"
                     : "Next forecast: " + mois(c.periode_reference, "en") + " " + s[0];
      var tFr = taux ? "Prochaine prévision : la décision de la Banque du Canada sur son taux"
                     : "Prochaine prévision : " + s[1] + " de " + mois(c.periode_reference, "fr");
      var nEn = "Released by " + s[2] + " on " + jour(c.date_publication, "en", true) + "; our forecast is published the evening before.";
      var nFr = "Publié par " + s[3] + " le " + jour(c.date_publication, "fr", true) + " ; notre prévision paraît la veille au soir.";
      // La dernière prévision notée : la fourchette des scores de Brier de ses versions.
      var notees = r[1] || [];
      if (notees.length) {
        var d0 = notees[0].date_publication, q0 = notees[0].question;
        var memes = notees.filter(function (x) { return x.date_publication === d0 && x.question === q0; }).map(function (x) { return +x.brier; });
        var bas = Math.min.apply(null, memes), haut = Math.max.apply(null, memes), q = NOTES[q0] || [q0, q0];
        function f(l) { return bas.toFixed(2) === haut.toFixed(2) ? nombre(bas, 2, l) : nombre(bas, 2, l) + (l === "fr" ? " à " : " to ") + nombre(haut, 2, l); }
        nEn += " Last scored forecast, " + q[0] + ": Brier score " + f("en") + " (0 is perfect).";
        nFr += " Dernière prévision notée, " + q[1] + " : score de Brier de " + f("fr") + " (0 serait parfait).";
      }
      remplir("canada", { t: b(echapper(tEn), echapper(insecables(tFr))), n: b(echapper(nEn), echapper(insecables(nFr))) });
    });
  }

  function actions() {
    return lire("predictions", "select=prediction_date&order=prediction_date.desc&limit=1").then(function (r) {
      var d = r[0] && r[0].prediction_date;
      if (!d) return;
      return lire("predictions", "select=ticker&prediction_date=eq." + encodeURIComponent(d)).then(function (l) {
        var n = l.length;
        remplir("actions", {
          k: b("Daily results, " + echapper(jour(d, "en", true)), "Résultats du " + echapper(jour(d, "fr", true))),
          t: b(n + " stocks, one call each on four horizons", n + " actions, un verdict chacune sur quatre horizons"),
          n: b("Made before the open and scored at the close. The record so far is just below.",
               "Faits avant l’ouverture et notés à la clôture. Le relevé jusqu’ici est juste en dessous.")
        });
      });
    });
  }

  function demarrer() {
    if (!document.querySelector("[data-paru]")) return;
    [newsletter, canada, actions].forEach(function (f) {
      f().catch(function (e) { if (window.console) console.warn("Brier-Labs, accueil :", e.message); });
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
