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

  /* « En bref » : d'autres nouvelles en une ou deux phrases, après les principales. */
  function enBref(e) {
    var brefs = (e.en_bref || []).filter(function (b) { return b && (b.texte_en || b.texte_fr); });
    if (!brefs.length) return "";
    var items = brefs.map(function (b) {
      var src = (b.sources || []).map(function (x) {
        var nom = echapper(x.nom || x.url);
        return lienSur(x.url) ? '<a href="' + echapper(x.url) + '" target="_blank" rel="noopener nofollow">' + nom + "</a>" : nom;
      }).join(", ");
      return "<li>" + texte(b, "texte") + (src ? ' <span class="nl-bref-src">(' + src + ")</span>" : "") + "</li>";
    }).join("");
    return '<div class="nl-bref"><h3>' + bilingue("In brief", "En bref") + "</h3><ul>" + items + "</ul></div>";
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

  /* ---------- la carte des dernières 24 heures (site seulement) ---------- */
  var PRECEDENTE = {};  // date d'une édition -> date de l'édition d'avant (rempli par afficher)
  var TYPES_GEO = {
    energie: { en: "Energy facility", fr: "Installation d’énergie" },
    maritime: { en: "Shipping", fr: "Transport maritime" },
    frappe: { en: "Military strike", fr: "Frappe militaire" },
    infrastructure: { en: "Other infrastructure", fr: "Autre infrastructure" }
  };
  function evenementsValides(e) {
    return (e.evenements || []).filter(function (ev) {
      return ev && TYPES_GEO[ev.type] && isFinite(ev.lat) && isFinite(ev.lon) && Math.abs(ev.lat) <= 90 && Math.abs(ev.lon) <= 180;
    });
  }
  function carteGeo(e) {
    var evs = evenementsValides(e);
    if (!evs.length) return "";
    // Depuis l'édition précédente : « les dernières 24 heures », ou « depuis vendredi » après un week-end ou un jour férié.
    var prec = PRECEDENTE[e.date];
    var ecart = prec ? Math.round((Date.parse(e.date) - Date.parse(prec)) / 864e5) : (new Date(e.date + "T12:00:00Z").getUTCDay() === 1 ? 3 : 1);
    if (!prec && ecart > 1) prec = new Date(Date.parse(e.date) - ecart * 864e5).toISOString().slice(0, 10);
    var JOURS = { en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
                  fr: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"] };
    var jp = prec ? new Date(prec + "T12:00:00Z").getUTCDay() : 5;
    var points = evs.map(function (ev, i) {
      return { n: i + 1, t: ev.type, lat: +ev.lat, lon: +ev.lon, site: ev.precision === "site", id: "geo-" + e.date + "-" + (i + 1) };
    });
    var liste = evs.map(function (ev, i) {
      var src = (ev.sources || []).map(function (s) {
        var nom = echapper(s.nom || s.url);
        return lienSur(s.url) ? '<a href="' + echapper(s.url) + '" target="_blank" rel="noopener nofollow">' + nom + "</a>" : nom;
      }).join(", ");
      var lien = ev.nouvelle ? ' <a href="#nouvelle-' + echapper(e.date) + "-" + (+ev.nouvelle) + '">' +
        bilingue("Read story " + (+ev.nouvelle), "Lire la nouvelle " + (+ev.nouvelle)) + "</a>" : "";
      return '<li class="nl-geo-' + ev.type + '" id="geo-' + echapper(e.date) + "-" + (i + 1) + '">' +
        '<span class="nl-geo-n" aria-hidden="true">' + (i + 1) + "</span><div>" +
        '<p class="nl-geo-t">' + texte(ev, "titre") + "</p>" +
        '<p class="nl-geo-m">' + bilingue(TYPES_GEO[ev.type].en, TYPES_GEO[ev.type].fr) + ", " + texte(ev, "lieu") +
          (ev.date ? ", " + bilingue(dateLisible(ev.date, "en"), dateLisible(ev.date, "fr")) : "") + "</p>" +
        "<p>" + texte(ev, "resume") + lien + "</p>" +
        (src ? '<p class="nl-geo-s">' + bilingue("Sources: ", "Sources : ") + src + "</p>" : "") +
        '<button type="button" class="nl-geo-voir" data-n="' + (i + 1) + '" hidden>' + bilingue("Show on the map", "Voir sur la carte") + "</button>" +
        "</div></li>";
    }).join("");
    var legende = Object.keys(TYPES_GEO).filter(function (t) { return evs.some(function (ev) { return ev.type === t; }); })
      .map(function (t) { return '<span class="nl-geo-cle nl-geo-' + t + '"><span class="nl-geo-pt" aria-hidden="true"></span>' + bilingue(TYPES_GEO[t].en, TYPES_GEO[t].fr) + "</span>"; }).join("");
    return '<section class="nl-geo">' +
      "<h3>" + (ecart > 1 ? bilingue("Since " + JOURS.en[jp] + ", on the map", "Depuis " + JOURS.fr[jp] + ", sur la carte")
                      : bilingue("The last 24 hours, on the map", "Les dernières 24 heures, sur la carte")) + "</h3>" +
      '<p class="nl-geo-intro">' + bilingue(
        "Physical events that can move energy and shipping: attacks on installations, strikes, shipping lanes disrupted. Regulations and sanctions are left out.",
        "Des faits concrets qui peuvent faire bouger l’énergie et le transport maritime : attaques contre des installations, frappes, routes maritimes perturbées. Les règlements et les sanctions sont laissés de côté.") + "</p>" +
      '<div class="nl-geo-carte" data-points="' + echapper(JSON.stringify(points)) + '"></div>' +
      '<p class="nl-geo-legende">' + legende + "</p>" +
      '<p class="nl-geo-credit" hidden>' + bilingue("Map: ", "Carte : ") +
        '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>, ' +
        '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>, ' +
        bilingue("data ", "données ") + '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>' +
        bilingue(" contributors", " (contributeurs)") + "</p>" +
      '<ol class="nl-geo-liste">' + liste + "</ol></section>";
  }

  function edition(e, lienPage, sansTete) {
    var entete = bilingue(
      dateLisible(e.date, "en") + horizonTexte(e.horizon, "en"),
      dateLisible(e.date, "fr") + horizonTexte(e.horizon, "fr"));
    var v2 = (e.format || 1) >= 2;
    return '<article class="lettre" id="edition-' + echapper(e.date) + '">' +
      '<div class="record-meta">' + entete + (e.pilote ? bilingue(" · pilot issue", " · édition pilote") : "") + "</div>" +
      (sansTete ? "" : '<h2 class="lettre-titre">' + texte(e, "titre") + "</h2>" +
        (e.intro_en || e.intro_fr ? '<p class="sec-intro' + (v2 ? " nl-essentiel" : "") + '">' + texte(e, "intro") + "</p>" : "")) +
      carteGeo(e) +
      (e.nouvelles || []).map(function (n, i) {
        return nouvelle(n, i, v2 && i === 0).replace('<div class="nouvelle', '<div id="nouvelle-' + echapper(e.date) + "-" + (i + 1) + '" class="nouvelle');
      }).join("") +
      enBref(e) +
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
    liste.forEach(function (e, i) { if (liste[i + 1]) PRECEDENTE[e.date] = liste[i + 1].date; });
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

  /* Projection de carte-monde.json (scripts/carte_monde.mjs : geoEqualEarth().fitWidth(1000)). */
  var PROJ = { k: 188.29630980270795, tx: 500.00929308913993, ty: 245.7753643438548, w: 1000, h: 449 };
  function projeter(lon, lat) {
    var A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
    var lam = lon * Math.PI / 180, l = Math.asin(M * Math.sin(lat * Math.PI / 180)), l2 = l * l, l6 = l2 * l2 * l2;
    var x = lam * Math.cos(l) / (M * (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2)));
    var y = l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2));
    return [x * PROJ.k + PROJ.tx, -y * PROJ.k + PROJ.ty];
  }
  var fondDeCarte = null;
  function chargerFond() {
    if (!fondDeCarte) fondDeCarte = fetch("/carte-monde.json").then(function (r) { if (!r.ok) throw new Error("carte " + r.status); return r.json(); });
    return fondDeCarte;
  }
  function dessinerCartes(racine) {
    Array.prototype.forEach.call(racine.querySelectorAll(".nl-geo-carte"), function (zone) {
      var d = zone.closest("details");
      if (d && !d.open) { d.addEventListener("toggle", function () { if (d.open) dessinerCarte(zone); }, { once: true }); return; }
      dessinerCarte(zone);
    });
  }
  function dessinerCarte(zone) {
    var points;
    try { points = JSON.parse(zone.getAttribute("data-points")); } catch (e) { return; }
    if (zone.dataset.fait) return;
    zone.dataset.fait = "1";
    if (webgl() && "IntersectionObserver" in window) {
      var obs = new IntersectionObserver(function (vus) {
        if (!vus.some(function (v) { return v.isIntersecting; })) return;
        obs.disconnect();
        carteInteractive(zone, points).catch(function (err) {
          if (window.console) console.warn("Brier-Labs, carte interactive :", err && err.message);
          zone.classList.remove("nl-geo-vivante");
          dessinerCarteFixe(zone, points);
        });
      }, { rootMargin: "400px 0px" });
      obs.observe(zone);
    } else if (webgl()) {
      carteInteractive(zone, points).catch(function (err) {
        if (window.console) console.warn("Brier-Labs, carte interactive :", err && err.message);
        zone.classList.remove("nl-geo-vivante");
        dessinerCarteFixe(zone, points);
      });
    } else dessinerCarteFixe(zone, points);
  }

  function webgl() {
    try { var c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) { return false; }
  }

  /* Pictogrammes des quatre types (24 x 24), blancs sur la pastille de couleur. */
  var PICTOS = {
    energie: '<path d="M12 2.5c-.4 3.2-4.5 5.6-4.5 10a4.5 4.5 0 0 0 9 0c0-2.3-1.2-3.7-2.3-5.1-.3 1.6-1.1 2.6-2.2 3.1.6-2.7.4-5.4 0-8z"/>',
    maritime: '<path d="M11 3h2v3h3.5l1 5H21l-2.6 6.2c-.5.2-1 .3-1.5.3-1.2 0-2.2-.6-2.9-1.4-.7.8-1.8 1.4-3 1.4s-2.2-.6-2.9-1.4c-.7.8-1.7 1.4-2.9 1.4-.5 0-1-.1-1.5-.3L3 11h3.5l1-5H11V3zm-1.8 5-.6 3h6.8l-.6-3H9.2zM3 19.5c1 .6 2.1.9 3.1.9s2.1-.3 2.9-.8c.9.5 1.9.8 3 .8s2.1-.3 3-.8c.8.5 1.8.8 2.9.8s2.1-.3 3.1-.9V21c-1 .5-2 .8-3.1.8s-2.1-.3-2.9-.8c-.9.5-1.9.8-3 .8s-2.1-.3-3-.8c-.8.5-1.8.8-2.9.8S4 21.5 3 21v-1.5z"/>',
    frappe: '<path d="M12 2l1.8 5.2L19 5l-2.2 5.2L22 12l-5.2 1.8L19 19l-5.2-2.2L12 22l-1.8-5.2L5 19l2.2-5.2L2 12l5.2-1.8L5 5l5.2 2.2L12 2zm0 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"/>',
    infrastructure: '<path d="M11 2h2v3.1l5.4 15.9h-2.1l-1-3H8.7l-1 3H5.6L11 5.1V2zm1 6.4L10.4 13h3.2L12 8.4zm-2.6 7.6h5.2l-.7-2H10.1l-.7 2z"/>'
  };

  var bibliotheque = null;
  function chargerBibliotheque() {
    if (!bibliotheque) {
      // La feuille de style d'abord, puis le module (servi par le site : pas de CDN, politique de sécurité stricte).
      if (!document.querySelector('link[href="/vendor/maplibre/maplibre-gl.css"]')) {
        var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/vendor/maplibre/maplibre-gl.css"; document.head.appendChild(l);
      }
      bibliotheque = import("/vendor/maplibre/maplibre-gl.mjs").then(function (m) {
        var ml = m.default || m;
        ml.setWorkerUrl(new URL("/vendor/maplibre/maplibre-gl-worker.mjs", location.href).href);
        return ml;
      });
    }
    return bibliotheque;
  }

  /* Les noms de lieux dans la langue du site, sinon en alphabet latin. */
  function nomsDansLaLangue(carte) {
    var l = document.documentElement.lang === "fr" ? "fr" : "en";
    (carte.getStyle().layers || []).forEach(function (c) {
      if (c.type !== "symbol" || !/^(label_|water_name|airport)/.test(c.id)) return;
      carte.setLayoutProperty(c.id, "text-field", ["coalesce", ["get", "name:" + l], ["get", "name:latin"], ["get", "name"]]);
    });
  }

  /* Le fond clair cache les zones industrielles : on les montre (raffineries, terminaux, ports), pour voir l'installation touchée. */
  function zonesIndustrielles(carte) {
    var avant = carte.getLayer("waterway") ? "waterway" : undefined;
    carte.addLayer({
      id: "bl-industrie", type: "fill", source: "openmaptiles", "source-layer": "landuse", minzoom: 8,
      filter: ["match", ["get", "class"], ["industrial", "commercial", "railway", "quarry"], true, false],
      paint: { "fill-color": "#e9e1d4", "fill-outline-color": "#d6c9b4", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 11, 1] }
    }, avant);
    if (carte.getLayer("building")) {
      carte.setPaintProperty("building", "fill-color", "#dcd6cc");
    }
  }

  function carteInteractive(zone, points) {
    return chargerBibliotheque().then(function (ml) {
      return new Promise(function (ok, echec) {
        var l = document.documentElement.lang === "fr" ? "fr" : "en";
        zone.classList.add("nl-geo-vivante");
        zone.innerHTML = "";
        var limites = new ml.LngLatBounds();
        points.forEach(function (p) { limites.extend([p.lon, p.lat]); });
        var carte = new ml.Map({
          container: zone,
          style: "https://tiles.openfreemap.org/styles/positron",
          bounds: limites, fitBoundsOptions: { padding: { top: 70, bottom: 40, left: 50, right: 70 }, maxZoom: 6 },
          cooperativeGestures: true, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false,
          locale: l === "fr" ? {
            "CooperativeGesturesHandler.WindowsHelpText": "Ctrl + molette pour zoomer sur la carte",
            "CooperativeGesturesHandler.MacHelpText": "⌘ + molette pour zoomer sur la carte",
            "CooperativeGesturesHandler.MobileHelpText": "Deux doigts pour déplacer la carte",
            "NavigationControl.ZoomIn": "Agrandir", "NavigationControl.ZoomOut": "Réduire",
            "FullscreenControl.Enter": "Plein écran", "FullscreenControl.Exit": "Quitter le plein écran"
          } : undefined
        });
        var fini = false;
        function abandon(err) {
          if (fini) return; fini = true; clearTimeout(delai);
          try { carte.remove(); } catch (e) { /* déjà retirée */ }
          zone.innerHTML = "";
          echec(err);
        }
        var delai = setTimeout(function () { abandon(new Error("la carte ne s'est pas chargée")); }, 12000);
        carte.on("error", function (ev) { if (!carte.loaded()) abandon(ev && ev.error || new Error("tuiles")); });
        carte.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        carte.addControl(new ml.FullscreenControl(), "top-right");

        // « Tous les événements » : revenir au cadre de départ
        var tout = document.createElement("button");
        tout.type = "button"; tout.className = "nl-geo-tout";
        tout.innerHTML = bilingue("All events", "Tous les événements");
        tout.addEventListener("click", function () { carte.fitBounds(limites, { padding: { top: 70, bottom: 40, left: 50, right: 70 }, maxZoom: 6 }); });
        zone.appendChild(tout);

        var bulles = {}, ouverte = null;
        function fermer() { if (ouverte) { ouverte.remove(); ouverte = null; } }
        // Un clic sur une icône : la carte glisse pour placer l'icône en bas, la fiche s'ouvre au-dessus.
        function ouvrir(n, auClavier) {
          var x = bulles[n]; if (!x) return;
          fermer();
          var h = zone.clientHeight;
          var contenu = x.contenu.cloneNode(true);
          contenu.style.maxHeight = Math.max(140, Math.round(h * 0.58)) + "px";
          var bulle = new ml.Popup({ anchor: "bottom", offset: 24, maxWidth: zone.clientWidth < 480 ? "260px" : "330px",
                                     closeButton: true, focusAfterOpen: !!auClavier })
            .setLngLat([x.p.lon, x.p.lat]).setDOMContent(contenu);
          carte.once("moveend", function () { bulle.addTo(carte); ouverte = bulle; });
          carte.easeTo({ center: [x.p.lon, x.p.lat], offset: [0, Math.round(h * 0.3)], duration: 450 });
        }
        // Depuis la liste : le texte est déjà sous les yeux, la carte vole jusqu'au lieu sans fiche et fait briller l'icône.
        function allerA(n) {
          var x = bulles[n]; if (!x) return;
          fermer();
          carte.once("moveend", function () {
            x.el.classList.remove("nl-geo-actif"); void x.el.offsetWidth; x.el.classList.add("nl-geo-actif");
            setTimeout(function () { x.el.classList.remove("nl-geo-actif"); }, 2600);
          });
          carte.flyTo({ center: [x.p.lon, x.p.lat], zoom: x.p.site ? 11 : Math.max(carte.getZoom(), 6.5), speed: 1.3, curve: 1.5,
                        essential: false });
        }
        points.forEach(function (p) {
          var el = document.createElement("button");
          el.type = "button";
          el.className = "nl-geo-marque nl-geo-" + p.t;
          el.setAttribute("aria-label", (l === "fr" ? "Événement " : "Event ") + p.n);
          el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (PICTOS[p.t] || "") + '</svg><span>' + p.n + "</span>";
          var item = document.getElementById(p.id);
          var contenu = document.createElement("div");
          contenu.className = "nl-geo-bulle";
          if (item) {
            var copie = item.querySelector("div").cloneNode(true);
            var b = copie.querySelector(".nl-geo-voir"); if (b) b.remove();
            var pos = document.createElement("p");
            pos.className = "nl-geo-pos";
            pos.innerHTML = p.site ? bilingue("Position: the facility itself", "Position : l’installation elle-même")
                                   : bilingue("Position: approximate (town or area)", "Position : approximative (ville ou zone)");
            copie.insertBefore(pos, copie.querySelector(".nl-geo-s"));
            contenu.appendChild(copie);
          }
          bulles[p.n] = { contenu: contenu, p: p, el: el };
          el.addEventListener("click", function (ev) { ev.stopPropagation(); ouvrir(p.n, ev.detail === 0); });
          new ml.Marker({ element: el, anchor: "center" }).setLngLat([p.lon, p.lat]).addTo(carte);
        });
        tout.addEventListener("click", fermer);

        // Depuis la liste : voler jusqu'à l'événement, au plus près si l'installation est localisée
        Array.prototype.forEach.call(zone.closest(".nl-geo").querySelectorAll(".nl-geo-voir"), function (bt) {
          bt.addEventListener("click", function () {
            var n = +bt.getAttribute("data-n");
            var r = zone.getBoundingClientRect();
            var visible = r.top >= 0 && r.bottom <= window.innerHeight;
            if (!visible) zone.scrollIntoView({ behavior: "smooth", block: "center" });
            setTimeout(function () { allerA(n); }, visible ? 0 : 450);
          });
        });

        carte.on("load", function () {
          if (fini) return; fini = true;
          clearTimeout(delai);
          Array.prototype.forEach.call(zone.closest(".nl-geo").querySelectorAll(".nl-geo-voir"), function (bt) { bt.hidden = false; });
          try { nomsDansLaLangue(carte); } catch (e) { /* les noms d'origine restent */ }
          try { zonesIndustrielles(carte); } catch (e) { /* le fond reste tel quel */ }
          new MutationObserver(function () { try { nomsDansLaLangue(carte); } catch (e) {} })
            .observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
          // Le crédit est affiché sous la carte : la mention dans la carte reste repliée derrière le (i).
          var att = zone.querySelector(".maplibregl-ctrl-attrib");
          if (att) att.classList.remove("maplibregl-compact-show");
          var credit = zone.closest(".nl-geo").querySelector(".nl-geo-credit");
          if (credit) credit.hidden = false;
          ok(carte);
        });
      });
    });
  }

  /* L'ancienne carte, fixe : si le navigateur n'a pas WebGL ou si les tuiles ne répondent pas. */
  function dessinerCarteFixe(zone, points) {
    chargerFond().then(function (fond) {
      var xy = points.map(function (p) { var q = projeter(p.lon, p.lat); return { n: p.n, t: p.t, x: q[0], y: q[1] }; });
      // Cadre : les événements, avec de la marge, jamais moins d'un quart du monde, au format 2 sur 1.
      var xs = xy.map(function (p) { return p.x; }), ys = xy.map(function (p) { return p.y; });
      var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
      var w = Math.max(250, (x1 - x0) * 1.5 + 60), h = w / 2;
      if ((y1 - y0) * 1.4 + 40 > h) { h = (y1 - y0) * 1.4 + 40; w = h * 2; }
      w = Math.min(w, PROJ.w); h = Math.min(h, PROJ.h);
      var cx = Math.min(Math.max((x0 + x1) / 2, w / 2), PROJ.w - w / 2), cy = Math.min(Math.max((y0 + y1) / 2, h / 2), PROJ.h - h / 2);
      var vb = [cx - w / 2, cy - h / 2, w, h];
      var largeur = zone.clientWidth || 680, echelle = largeur / w, r = 11 / echelle;
      // Deux événements au même endroit : on écarte le second pour qu'on puisse lire les numéros.
      xy.forEach(function (p, i) {
        for (var j = 0; j < i; j++) {
          var q = xy[j], dx = p.x - q.x, dy = p.y - q.y;
          if (Math.sqrt(dx * dx + dy * dy) < 2.2 * r) { var a = (i * 2.4) % (2 * Math.PI); p.x = q.x + 2.3 * r * Math.cos(a); p.y = q.y + 2.3 * r * Math.sin(a); }
        }
      });
      var pays = Object.keys(fond.pays).map(function (k) { return '<path d="' + fond.pays[k] + '"/>'; }).join("");
      var marques = xy.map(function (p) {
        return '<g class="nl-geo-' + p.t + '"><circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + r.toFixed(2) + '" class="nl-geo-m-c"/>' +
          '<text x="' + p.x.toFixed(1) + '" y="' + (p.y + r * 0.38).toFixed(1) + '" font-size="' + (r * 1.05).toFixed(2) + '" text-anchor="middle">' + p.n + "</text></g>";
      }).join("");
      var l = document.documentElement.lang === "fr" ? "fr" : "en";
      zone.innerHTML = '<svg viewBox="' + vb.map(function (v) { return v.toFixed(1); }).join(" ") + '" role="img" aria-label="' +
        (l === "fr" ? "Carte des événements, numérotés comme la liste ci-dessous" : "Map of the events, numbered as in the list below") + '">' +
        '<rect class="nl-geo-mer" x="0" y="0" width="' + PROJ.w + '" height="' + PROJ.h + '"/>' +
        '<g class="nl-geo-pays" stroke-width="' + (0.8 / echelle).toFixed(2) + '">' + pays + "</g>" + marques + "</svg>";
    }).catch(function () { zone.hidden = true; });
  }

  function dessinerTout(racine) {
    dessinerCartes(racine);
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
