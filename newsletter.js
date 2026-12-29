/* ==========================================================================
   Brier-Labs — affichage de la newsletter.

   Lit newsletter.json et affiche la dernière édition en entier, puis les
   précédentes repliées (?edition=AAAA-MM-JJ met une édition en tête). Format 2 :
   l'histoire du jour (contexte, image sous licence libre, graphique tiré de
   FRED), puis les autres nouvelles, chacune avec son « pourquoi ça compte ». Les deux langues sont toujours écrites dans la page :
   c'est la feuille de style qui masque l'inactive, comme partout sur le site.

   newsletter.json est écrit chaque jour de bourse, avant l'ouverture, par une
   tâche automatique, après validation par scripts/ajouter_newsletter.py. Si
   le fichier manque ou est abîmé, seule cette page affiche un message : le
   reste du site n'en dépend pas.
   ========================================================================== */

(function () {
  "use strict";

  /* Les onze fonds sectoriels SPDR. Le fonds sert de référence pour vérifier
     chaque prévision après coup ; le nom du secteur en découle. */
  var SECTEURS = {
    XLE:  ["Energy", "Énergie"],
    XLF:  ["Financials", "Finance"],
    XLK:  ["Technology", "Technologie"],
    XLV:  ["Health care", "Santé"],
    XLI:  ["Industrials", "Industrie"],
    XLY:  ["Consumer discretionary", "Consommation discrétionnaire"],
    XLP:  ["Consumer staples", "Consommation de base"],
    XLU:  ["Utilities", "Services publics"],
    XLB:  ["Materials", "Matériaux"],
    XLRE: ["Real estate", "Immobilier"],
    XLC:  ["Communication services", "Communication"]
  };

  var DIRECTIONS = {
    hausse:    { classe: "s-buy",  en: "▲ Up",      fr: "▲ Hausse" },
    baisse:    { classe: "s-sell", en: "▼ Down",    fr: "▼ Baisse" },
    incertain: { classe: "",       en: "◆ Unclear", fr: "◆ Incertain" }
  };

  /* Séries de marché tirées de FRED par le pipeline (table Supabase marches_series).
     Même liste que marches.py et scripts/ajouter_newsletter.py. */
  // av_/ap_ : ce qui s'écrit avant et après le nombre, dans chaque langue.
  var SERIES = {
    DCOILWTICO:   { en: "WTI crude oil", fr: "Pétrole WTI", av_en: "US$", ap_en: " a barrel", ap_fr: " $ US le baril", d: 2 },
    DCOILBRENTEU: { en: "Brent crude oil", fr: "Pétrole Brent", av_en: "US$", ap_en: " a barrel", ap_fr: " $ US le baril", d: 2 },
    DHHNGSP:      { en: "Natural gas (Henry Hub)", fr: "Gaz naturel (Henry Hub)", av_en: "US$", ap_en: " per MMBtu", ap_fr: " $ US par MMBtu", d: 2 },
    DGS10:        { en: "US 10-year Treasury yield", fr: "Taux américain à 10 ans", ap_en: "%", ap_fr: " %", d: 2 },
    DGS2:         { en: "US 2-year Treasury yield", fr: "Taux américain à 2 ans", ap_en: "%", ap_fr: " %", d: 2 },
    DFF:          { en: "Fed funds rate (effective)", fr: "Taux directeur de la Fed (effectif)", ap_en: "%", ap_fr: " %", d: 2 },
    SP500:        { en: "S&P 500", fr: "S&P 500", ap_en: " points", ap_fr: " points", d: 0 },
    NASDAQCOM:    { en: "Nasdaq Composite", fr: "Nasdaq composite", ap_en: " points", ap_fr: " points", d: 0 },
    VIXCLS:       { en: "VIX (expected volatility)", fr: "VIX (volatilité attendue)", ap_en: " points", ap_fr: " points", d: 1 },
    DTWEXBGS:     { en: "US dollar (broad index)", fr: "Dollar américain (indice large)", ap_en: "", ap_fr: "", d: 1 },
    DEXCAUS:      { en: "Canadian dollars per US dollar", fr: "Dollars canadiens pour 1 $ US", av_en: "C$", ap_en: " per US$", ap_fr: " $ CA pour 1 $ US", d: 4 }
  };
  function avecUnite(info, v, l) { return (info["av_" + l] || "") + nombre(v, info.d, l) + (info["ap_" + l] || ""); }
  var HOTES_IMAGES = /^https:\/\/(upload\.wikimedia\.org|images\.unsplash\.com|images\.pexels\.com)\/[^\s"<>]+$/;

  function echapper(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function bilingue(en, fr) {
    return '<span lang="en">' + en + '</span><span lang="fr">' + fr + "</span>";
  }

  /* Texte libre venu du fichier : toujours échappé, une langue retombe sur
     l'autre si elle manque. */
  function texte(o, champ) {
    var en = o[champ + "_en"] || o[champ + "_fr"] || "";
    var fr = o[champ + "_fr"] || o[champ + "_en"] || "";
    return bilingue(echapper(en), echapper(insecables(fr)));
  }

  /* En français, l'espace avant % : ; ! ? » et après « ne doit jamais couper la ligne. */
  function insecables(t) {
    return String(t).replace(/ ([%:;!?»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
  }

  function dateLisible(iso, l) {
    var p = String(iso || "").split("-");
    if (p.length !== 3) return echapper(iso);
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    if (isNaN(d)) return echapper(iso);
    return d.toLocaleDateString(l === "fr" ? "fr-CA" : "en-CA",
      { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  }

  /* Seuls les liens https sont rendus cliquables. */
  function lienSur(url) {
    return /^https:\/\/[^\s"<>]+$/.test(String(url || ""));
  }

  function impact(i) {
    var s = SECTEURS[i.etf] || [echapper(i.etf), echapper(i.etf)];
    var d = DIRECTIONS[i.direction] || DIRECTIONS.incertain;
    return '<li class="impact">' +
      '<span class="call-sig ' + d.classe + '">' + bilingue(d.en, d.fr) + "</span>" +
      '<span class="impact-k">' + bilingue(s[0], s[1]) +
        ' <span class="impact-etf">' + echapper(i.etf) + "</span></span>" +
      '<span class="impact-why">' + texte(i, "raison") + "</span>" +
      "</li>";
  }

  function paragraphes(o, champ) {
    var en = String(o[champ + "_en"] || o[champ + "_fr"] || ""), fr = String(o[champ + "_fr"] || o[champ + "_en"] || "");
    function p(t) { return t.split(/\n\s*\n/).filter(Boolean).map(function (x) { return "<p>" + echapper(x.trim()) + "</p>"; }).join(""); }
    return '<div lang="en">' + p(en) + '</div><div lang="fr">' + p(insecables(fr)) + "</div>";
  }

  /* Une image sous licence libre, toujours créditée (auteur, licence, page d'origine). */
  function image(im) {
    if (!im || !HOTES_IMAGES.test(String(im.url || ""))) return "";
    var credit = echapper(im.auteur || "") + ", " + echapper(im.licence || "");
    if (lienSur(im.page)) credit = '<a href="' + echapper(im.page) + '" target="_blank" rel="noopener nofollow">' + credit + "</a>";
    return '<figure class="nl-image">' +
      '<img src="' + echapper(im.url) + '" alt="' + echapper(im.alt_fr || im.alt_en || "") + '" data-alt-en="' + echapper(im.alt_en || "") +
        '" data-alt-fr="' + echapper(im.alt_fr || "") + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
      "<figcaption>" + bilingue("Photo: ", "Photo : ") + credit + "</figcaption></figure>";
  }

  /* Le graphique : un emplacement que dessiner() remplit avec les vraies données de FRED. */
  function graphique(g) {
    if (!g || !SERIES[g.serie]) return "";
    return '<figure class="nl-graph" data-serie="' + echapper(g.serie) + '" data-jours="' + (+g.jours || 90) + '">' +
      '<figcaption class="nl-graph-t">' + texte(g, "titre") + "</figcaption>" +
      '<div class="nl-graph-zone" aria-hidden="true"></div>' +
      '<p class="nl-graph-n">' + (g.note_en || g.note_fr ? texte(g, "note") + " " : "") +
        '<span class="nl-graph-src"></span></p></figure>';
  }

  function sourcesDe(n) {
    var sources = (n.sources || []).map(function (src) {
      var nom = echapper(src.nom || src.url);
      return lienSur(src.url)
        ? '<a href="' + echapper(src.url) + '" target="_blank" rel="noopener nofollow">' + nom + "</a>"
        : nom;
    }).join(", ");
    return sources ? '<p class="nouvelle-src">' + bilingue("Sources: ", "Sources : ") + sources + "</p>" : "";
  }

  function nouvelle(n, rang, une) {
    var pourquoi = (n.pourquoi_en || n.pourquoi_fr)
      ? '<p class="nl-pourquoi"><strong>' + bilingue("Why it matters. ", "Pourquoi ça compte. ") + "</strong>" + texte(n, "pourquoi") + "</p>"
      : "";
    var contexte = (n.contexte_en || n.contexte_fr)
      ? '<div class="nl-contexte"><h4>' + bilingue("How we got here", "Comment on en est arrivé là") + "</h4>" + paragraphes(n, "contexte") + "</div>"
      : "";
    var impacts = (n.impacts || []).length ? '<ul class="impacts">' + n.impacts.map(impact).join("") + "</ul>" : "";
    if (une) {
      return '<div class="nouvelle nl-une">' +
        '<p class="nl-une-k">' + bilingue("Story of the day", "L’histoire du jour") + "</p>" +
        "<h3>" + texte(n, "titre") + "</h3>" +
        image(n.image) +
        "<p>" + texte(n, "resume") + "</p>" +
        contexte + pourquoi + graphique(n.graphique) + impacts + sourcesDe(n) + "</div>";
    }
    return '<div class="nouvelle">' +
      "<h3>" + (rang + 1) + ". " + texte(n, "titre") + "</h3>" +
      image(n.image) +
      "<p>" + texte(n, "resume") + "</p>" +
      contexte + pourquoi + graphique(n.graphique) + impacts + sourcesDe(n) + "</div>";
  }

  function aSurveiller(e) {
    var en = e.a_surveiller_en || [], fr = e.a_surveiller_fr || [];
    var n = Math.max(en.length, fr.length);
    if (!n) return "";
    var items = "";
    for (var i = 0; i < n; i++) {
      items += "<li>" + bilingue(echapper(en[i] || fr[i]), echapper(fr[i] || en[i])) + "</li>";
    }
    return '<div class="a-surveiller"><h3>' + bilingue("Coming up", "À surveiller") + "</h3><ul>" + items + "</ul></div>";
  }

  /* « pour la séance du 13 novembre » quand l'horizon tient en un jour,
     « du … au … » sinon. */
  function horizonTexte(h, l) {
    if (!h || !h.du || !h.au) return "";
    if (h.du === h.au) {
      return l === "fr" ? " · pour la séance du " + dateLisible(h.du, "fr")
                        : " · for the session of " + dateLisible(h.du, "en");
    }
    return l === "fr" ? " · du " + dateLisible(h.du, "fr") + " au " + dateLisible(h.au, "fr")
                      : " · from " + dateLisible(h.du, "en") + " to " + dateLisible(h.au, "en");
  }

  /* Chaque édition a sa propre page : /newsletter/AAAA-MM-JJ (servie par api/edition.js). */
  function pageDe(e) { return "/newsletter/" + encodeURIComponent(e.date); }

  function edition(e, lienPage, sansTete) {
    var entete = bilingue(
      dateLisible(e.date, "en") + horizonTexte(e.horizon, "en"),
      dateLisible(e.date, "fr") + horizonTexte(e.horizon, "fr"));
    var v2 = (e.format || 1) >= 2;
    return '<article class="lettre" id="edition-' + echapper(e.date) + '">' +
      '<div class="record-meta">' + entete + (e.pilote ? bilingue(" · pilot issue", " · édition pilote") : "") + "</div>" +
      (sansTete ? "" : '<h2 class="lettre-titre">' + texte(e, "titre") + "</h2>" +
        (e.intro_en || e.intro_fr ? '<p class="sec-intro' + (v2 ? " nl-essentiel" : "") + '">' + texte(e, "intro") + "</p>" : "")) +
      (e.nouvelles || []).map(function (n, i) { return nouvelle(n, i, v2 && i === 0); }).join("") +
      aSurveiller(e) +
      '<p class="lettre-sig">' + bilingue("Written by ", "Rédigée par ") + echapper(e.redige_par || "Claude (Anthropic)") +
        (lienPage ? '. <a href="' + pageDe(e) + '">' + bilingue("Link to this issue", "Lien vers cette édition") + "</a>" : "") + "</p>" +
      "</article>";
  }

  function message(zone, en, fr) {
    zone.innerHTML = '<div class="empty">' + bilingue(en, fr) + "</div>";
  }

  /* Une édition par jour de bourse : on n'affiche que les plus récentes
     repliées, le fichier complet reste téléchargeable. */
  var ANCIENNES_AFFICHEES = 30;

  function afficher(donnees) {
    var zone = document.getElementById("newsletter");
    if (!zone) return;
    var liste = (donnees && Array.isArray(donnees.editions)) ? donnees.editions.slice() : [];
    if (!liste.length) {
      message(zone, "The first newsletter is on its way. It comes out every trading day before the open.",
                    "La première newsletter arrive. Elle paraît chaque jour de bourse avant l’ouverture.");
      return;
    }
    liste.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    // Le lien d'un courriel ouvre l'édition de ce jour-là (newsletter.html?edition=AAAA-MM-JJ).
    var voulue = /[?&]edition=(\d{4}-\d{2}-\d{2})/.exec(location.search);
    if (voulue) {
      var k = liste.findIndex(function (e) { return e.date === voulue[1]; });
      if (k > 0) liste.unshift(liste.splice(k, 1)[0]);
    }

    var html = edition(liste[0], true);
    if (liste.length > 1) {
      var anciennes = liste.slice(1, 1 + ANCIENNES_AFFICHEES);
      html += '<h3 class="corr-h">' + bilingue("Previous issues", "Éditions précédentes") + "</h3>" +
        anciennes.map(function (e) {
          return '<details class="lettre-ancienne"><summary>' +
            bilingue(dateLisible(e.date, "en"), dateLisible(e.date, "fr")) + " · " + texte(e, "titre") +
            "</summary>" + edition(e, true) + "</details>";
        }).join("") +
        (liste.length - 1 > ANCIENNES_AFFICHEES
          ? '<p class="corr-n">' + bilingue(
              "Older issues are in the full file: ", "Les éditions plus anciennes sont dans le fichier complet : ") +
            '<a href="newsletter.json">newsletter.json</a></p>'
          : "");
    }
    zone.innerHTML = html;
    altLangue();
    dessinerTout(zone);
  }

  /* Le texte de remplacement des images suit la langue choisie. */
  function altLangue() {
    var l = document.documentElement.lang === "fr" ? "fr" : "en";
    Array.prototype.forEach.call(document.querySelectorAll(".nl-image img"), function (im) {
      im.alt = im.getAttribute("data-alt-" + l) || im.alt;
    });
  }

  /* ---------- graphiques : les vraies séries de FRED, lues dans Supabase ---------- */

  function nombre(v, d, l) {
    return Number(v).toLocaleString(l === "fr" ? "fr-CA" : "en-CA", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function lireSerie(serie, jours) {
    if (typeof SUPABASE_URL === "undefined" || typeof SUPABASE_PUBLIC_KEY === "undefined") return Promise.reject(new Error("config"));
    var debut = new Date(Date.now() - jours * 864e5).toISOString().slice(0, 10);
    var url = String(SUPABASE_URL).replace(/\/+$/, "") + "/rest/v1/marches_series?select=date,valeur&serie=eq." +
      encodeURIComponent(serie) + "&date=gte." + debut + "&order=date.asc";
    return fetch(url, { headers: { apikey: SUPABASE_PUBLIC_KEY } }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  function dessinerTout(racine) {
    Array.prototype.forEach.call(racine.querySelectorAll(".nl-graph"), function (fig) {
      var serie = fig.getAttribute("data-serie"), jours = +fig.getAttribute("data-jours") || 90;
      if (!fig.closest("details") || fig.closest("details").open) dessiner(fig, serie, jours);
      var d = fig.closest("details");
      if (d) d.addEventListener("toggle", function () { if (d.open && !fig.dataset.fait) dessiner(fig, serie, jours); });
    });
  }

  function dessiner(fig, serie, jours) {
    fig.dataset.fait = "1";
    var zone = fig.querySelector(".nl-graph-zone");
    lireSerie(serie, jours).then(function (pts) {
      pts = (pts || []).map(function (p) { return { d: p.date, v: +p.valeur }; }).filter(function (p) { return isFinite(p.v); });
      if (pts.length < 2) throw new Error("peu de points");
      trace(fig, zone, serie, pts);
      var dernier = pts[pts.length - 1].d;
      fig.querySelector(".nl-graph-src").innerHTML = bilingue(
        "Data: FRED, Federal Reserve Bank of St. Louis, last point " + dateLisible(dernier, "en") + ".",
        "Données : FRED, Banque fédérale de réserve de St. Louis, dernier point le " + dateLisible(dernier, "fr") + ".");
    }).catch(function () { fig.hidden = true; });
  }

  function trace(fig, zone, serie, pts) {
    var info = SERIES[serie];
    var l = document.documentElement.lang === "fr" ? "fr" : "en";
    var W = Math.max(280, Math.round(zone.clientWidth || 640)), H = 220;
    var g = { h: 6, d: 64, b: 26 }; // marges : haut, droite (valeur finale), bas (dates)
    var vs = pts.map(function (p) { return p.v; });
    var bas = Math.min.apply(null, vs), haut = Math.max.apply(null, vs);
    // Graduations rondes (1, 2, 2,5 ou 5 fois une puissance de 10), environ quatre lignes.
    var brut = (haut - bas || Math.abs(haut) * 0.02 || 1) / 3, p10 = Math.pow(10, Math.floor(Math.log10(brut)));
    var pas = [1, 2, 2.5, 5, 10].map(function (m) { return m * p10; }).filter(function (x) { return x >= brut; })[0];
    var min = Math.floor(bas / pas) * pas, max = Math.ceil(haut / pas) * pas;
    if (max === min) max = min + pas;
    var dTick = Math.max(0, -Math.floor(Math.log10(pas) + 1e-9)) + (pas / p10 === 2.5 ? 1 : 0);
    var x = function (i) { return 8 + i * (W - g.d - 8) / (pts.length - 1); };
    var y = function (v) { return g.h + (max - v) * (H - g.h - g.b) / (max - min); };
    var lignes = "", etiquettes = "";
    for (var v = min; v <= max + pas / 2; v += pas) {
      var yy = y(v).toFixed(1);
      lignes += '<line x1="0" x2="' + (W - g.d) + '" y1="' + yy + '" y2="' + yy + '" class="nl-g-grille"/>';
      etiquettes += '<text x="' + (W - g.d + 6) + '" y="' + (+yy + 4) + '" class="nl-g-axe">' + nombre(v, Math.min(dTick, info.d), l) + "</text>";
    }
    var chemin = pts.map(function (p, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p.v).toFixed(1); }).join(" ");
    var fin = pts[pts.length - 1];
    var svg = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img">' +
      lignes + etiquettes +
      '<path d="' + chemin + '" class="nl-g-ligne"/>' +
      '<circle cx="' + x(pts.length - 1).toFixed(1) + '" cy="' + y(fin.v).toFixed(1) + '" r="4" class="nl-g-fin"/>' +
      '<text x="8" y="' + (H - 6) + '" class="nl-g-axe">' + dateLisible(pts[0].d, l) + "</text>" +
      '<text x="' + (W - g.d) + '" y="' + (H - 6) + '" class="nl-g-axe" text-anchor="end">' + dateLisible(fin.d, l) + "</text>" +
      '<line class="nl-g-curseur" y1="' + g.h + '" y2="' + (H - g.b) + '" x1="0" x2="0" visibility="hidden"/>' +
      '<circle class="nl-g-point" r="4" cx="0" cy="0" visibility="hidden"/>' +
      "</svg>" + '<div class="nl-g-bulle" hidden></div>';
    zone.innerHTML = svg;
    zone.setAttribute("aria-hidden", "false");
    zone.querySelector("svg").setAttribute("aria-label",
      (l === "fr" ? info.fr : info.en) + ", " + dateLisible(pts[0].d, l) + " – " + dateLisible(fin.d, l) + " : " +
      avecUnite(info, fin.v, l));
    // Survol : un curseur et une bulle avec la date et la valeur.
    var s = zone.querySelector("svg"), cur = s.querySelector(".nl-g-curseur"), pt = s.querySelector(".nl-g-point"),
        bulle = zone.querySelector(".nl-g-bulle");
    function montrer(ev) {
      var r = s.getBoundingClientRect(), px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      var i = Math.max(0, Math.min(pts.length - 1, Math.round((px - 8) * (pts.length - 1) / (W - g.d - 8))));
      var cx = x(i), cy = y(pts[i].v);
      cur.setAttribute("x1", cx); cur.setAttribute("x2", cx);
      pt.setAttribute("cx", cx); pt.setAttribute("cy", cy);
      cur.setAttribute("visibility", "visible"); pt.setAttribute("visibility", "visible");
      bulle.hidden = false;
      bulle.textContent = dateLisible(pts[i].d, l) + (l === "fr" ? " : " : ": ") + avecUnite(info, pts[i].v, l);
      bulle.style.left = Math.min(Math.max(cx - 70, 0), W - 160) + "px";
    }
    function cacher() { bulle.hidden = true; cur.setAttribute("visibility", "hidden"); pt.setAttribute("visibility", "hidden"); }
    s.addEventListener("mousemove", montrer); s.addEventListener("touchstart", montrer, { passive: true });
    s.addEventListener("touchmove", montrer, { passive: true }); s.addEventListener("mouseleave", cacher);
    // Valeur finale, en clair sous le graphique (aussi pour qui ne survole pas).
    var t = fig.querySelector(".nl-graph-t");
    if (t && !t.querySelector(".nl-g-val")) {
      t.insertAdjacentHTML("beforeend", ' <span class="nl-g-val">' + bilingue(
        avecUnite(info, fin.v, "en"), avecUnite(info, fin.v, "fr")) + "</span>");
    }
  }

  function demarrer() {
    var zone = document.getElementById("newsletter");
    if (!zone) return;
    if (zone.hasAttribute("data-edition")) {   // page d'une édition : le texte est déjà là
      altLangue();
      dessinerTout(zone);
      return;
    }
    /* no-cache : l'édition du matin doit apparaître dès sa publication. */
    fetch("newsletter.json", { cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(afficher)
      .catch(function (e) {
        if (window.console) console.warn("Brier-Labs, newsletter :", e.message);
        message(zone, "The newsletter could not be loaded right now. Please try again in a moment.",
                      "La newsletter n’a pas pu être chargée pour l’instant. Réessaie dans un moment.");
      });
  }

  /* Sur le serveur (api/edition.js), pas de page : on prête seulement le rendu des éditions. */
  if (typeof document === "undefined") {
    if (typeof module !== "undefined") module.exports = { edition: edition, texte: texte, bilingue: bilingue, echapper: echapper, dateLisible: dateLisible, pageDe: pageDe };
    return;
  }

  /* Changement de langue : textes de remplacement et graphiques redessinés dans la nouvelle langue. */
  new MutationObserver(function () {
    altLangue();
    Array.prototype.forEach.call(document.querySelectorAll(".nl-graph[data-fait]"), function (fig) {
      var t = fig.querySelector(".nl-g-val");
      if (t) t.remove();
      dessiner(fig, fig.getAttribute("data-serie"), +fig.getAttribute("data-jours") || 90);
    });
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", demarrer);
  } else {
    demarrer();
  }
})();
