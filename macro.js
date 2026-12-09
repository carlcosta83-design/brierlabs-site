/* ==========================================================================
   Carte macro : choisir une vue, lire les couleurs, cliquer sur un pays.

   Les données viennent de Supabase (tables macro_pays, macro_vues,
   macro_valeurs), lues avec la clé publishable de config.js : lecture seule.
   Elles sont rechargées à la main par le bouton « Carte macro » des Actions
   du dépôt privé (carte_macro.py). Le fond de carte est carte-monde.json,
   fabriqué une fois par scripts/carte_monde.mjs.

   Les deux langues sont écrites côte à côte (<span lang="en"> et
   <span lang="fr">) : le bouton FR/EN de site.js masque l'autre, sans
   recalcul.
   ========================================================================== */
(function () {
  "use strict";

  /* Couleurs par vue, dans l'ordre de la légende. Vérifiées avec le
     validateur de palettes (écart suffisant entre toutes les paires, y
     compris pour les daltonismes). Les rampes vont du clair au foncé. */
  var COULEURS = {
    regime_change: { ancrage_dur: "#1b3f8f", ancrage_souple: "#4f8fdb", flottant: "#a9cdf5", residuel: "#ef8a4f" },
    variation_change: { chute: "#b42b2b", baisse: "#f2a19c", stable: "#e3e6eb", hausse: "#5f9fe8" },
    taux_directeur: { hausse: "#d9573b", stable: "#dde1e7", baisse: "#4f8fdb" },
    inflation: { tres_basse: "#feeadb", moderee: "#f7a66b", elevee: "#e5642f", forte: "#a93a18", tres_forte: "#5e1e0b" },
    situation_dette: { detresse: "#b8282b", risque_eleve: "#e8743f", surveiller: "#f4c542", aucun_signe: "#dde5ee" },
    dette_pib: { d0: "#dbeafc", d30: "#8fc0f5", d60: "#3f8ae0", d90: "#1a55a3", d120: "#0a2a5c" },
    voyants: { v0: "#fbe4d6", v1: "#f4a77f", v2: "#df6338", v3: "#a8321c" }
  };
  var SANS_DONNEES = "url(#mm-hachure)";
  // Libellés courts pour que les sept onglets tiennent sur une ligne.
  // Le titre complet reste dans la base et sert de nom à la carte.
  var COURTS = {
    regime_change: ["Currency regime", "Régime de change"],
    variation_change: ["Currency move", "Variation de la monnaie"],
    taux_directeur: ["Central banks", "Banques centrales"],
    inflation: ["Inflation", "Inflation"],
    situation_dette: ["Debt situation", "Situation de la dette"],
    dette_pib: ["Government debt", "Dette publique"],
    voyants: ["Warning lights", "Voyants d’alerte"]
  };

  var etat = {
    pays: [], parIso: {}, parCle: {}, vues: [], parVue: {}, valeurs: {},
    carte: null, vue: null, choisi: null, epingle: null, membresEuro: 0
  };

  /* ------------------------------ outils --------------------------------- */

  function echapper(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  // Texte déjà sûr dans les deux langues.
  function b(en, fr) {
    return '<span lang="en">' + en + '</span><span lang="fr">' + (fr == null ? en : fr) + "</span>";
  }
  // En français, pas de retour à la ligne avant « : ; ? ! % » : espace insécable.
  function typoFr(s) { return String(s).replace(/ ([:;?!%])/g, "\u00a0$1"); }
  function bt(en, fr) { return b(echapper(en), typoFr(echapper(fr == null ? en : fr))); }
  function langue() { return document.documentElement.lang === "fr" ? "fr" : "en"; }
  function nomDe(p, l) { return (l || langue()) === "fr" ? (p.nom_fr || p.nom_en) : (p.nom_en || p.nom_fr); }
  function nomB(p) { return bt(p.nom_en || p.nom_fr, p.nom_fr || p.nom_en); }

  var LOCALE = { en: "en-US", fr: "fr-CA" };
  function nb1(x, l, min, max) {
    return new Intl.NumberFormat(LOCALE[l], { minimumFractionDigits: min, maximumFractionDigits: max }).format(x);
  }
  function signe(x, txt) { return (x > 0 ? "+" : x < 0 ? "−" : "") + txt; }
  // Nombre dans les deux langues. dec : décimales fixes ; auto : selon la taille.
  function nb(x, dec, avecSigne) {
    if (x == null || isNaN(x)) return "";
    var v = Number(x);
    var mx = dec != null ? dec : (Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 10 ? 2 : 4);
    var mn = dec != null ? dec : 0;
    return b(
      avecSigne ? signe(v, nb1(Math.abs(v), "en", mn, mx)) : nb1(v, "en", mn, mx),
      avecSigne ? signe(v, nb1(Math.abs(v), "fr", mn, mx)) : nb1(v, "fr", mn, mx)
    );
  }
  function pct(x, dec, avecSigne) {
    if (x == null || isNaN(x)) return "";
    var v = Number(x), d = dec == null ? 1 : dec;
    var en = nb1(avecSigne ? Math.abs(v) : v, "en", d, d), fr = nb1(avecSigne ? Math.abs(v) : v, "fr", d, d);
    if (avecSigne) { en = signe(v, en); fr = signe(v, fr); }
    return b(en + "%", fr + " %");
  }

  var MOIS = {
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
  };
  function moisL(s, l) {
    var m = /^(\d{4})-(\d{2})$/.exec(s || "");
    return m ? MOIS[l][+m[2] - 1] + " " + m[1] : s;
  }
  function jourL(s, l) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
    if (!m) return s;
    return l === "fr" ? (+m[3] === 1 ? "1er" : +m[3]) + " " + MOIS.fr[+m[2] - 1] + " " + m[1]
      : MOIS.en[+m[2] - 1] + " " + +m[3] + ", " + m[1];
  }
  // Date ou mois, tel quel : « October 2026 », « November 24, 2026 ».
  function quand(s) {
    if (/^\d{4}-\d{2}$/.test(s || "")) return bt(moisL(s, "en"), moisL(s, "fr"));
    if (/^\d{4}-\d{2}-\d{2}/.test(s || "")) return bt(jourL(s, "en"), jourL(s, "fr"));
    return echapper(s || "");
  }
  // Le libellé « données au » vient du chargeur, en anglais : on le traduit.
  function donneesAu(s) {
    s = String(s || "");
    if (/^\d{4}-\d{2}(-\d{2})?$/.test(s)) return quand(s);
    var en = s, fr = s;
    fr = fr.replace(/\(IMF estimate\)/g, "(estimation du FMI)")
      .replace(/\(IMF estimates\)/g, "(estimations du FMI)")
      .replace(/; ratings as of (\d{4}-\d{2}-\d{2})/, function (_, d) { return " ; notes au " + jourL(d, "fr"); })
      .replace(/ and latest exchange rates/, " et derniers taux de change");
    en = en.replace(/; ratings as of (\d{4}-\d{2}-\d{2})/, function (_, d) { return "; ratings as of " + jourL(d, "en"); });
    return bt(en, fr);
  }

  /* --------------------------- lecture des données ----------------------- */

  function etatConfig() {
    if (typeof SUPABASE_URL === "undefined" || typeof SUPABASE_PUBLIC_KEY === "undefined") return "absente";
    if (!SUPABASE_URL || !SUPABASE_PUBLIC_KEY) return "absente";
    // Une clé secrète ne doit jamais se trouver dans une page web.
    if (String(SUPABASE_PUBLIC_KEY).indexOf("sb_secret_") === 0) return "cle_secrete";
    return "ok";
  }
  function racine() {
    return String(SUPABASE_URL).trim().replace(/\/+$/, "").replace(/\/rest(\/v1)?$/, "");
  }
  function lire(table, params) {
    return fetch(racine() + "/rest/v1/" + table + "?" + params, {
      headers: { apikey: SUPABASE_PUBLIC_KEY }
    }).then(function (r) {
      if (!r.ok) throw new Error(table + " HTTP " + r.status);
      return r.json();
    });
  }
  // Supabase renvoie au plus 1000 lignes par appel : on pagine.
  function lireTout(table, params, depart, acc) {
    depart = depart || 0; acc = acc || [];
    return lire(table, params + "&limit=1000&offset=" + depart).then(function (lignes) {
      acc = acc.concat(lignes);
      return lignes.length === 1000 ? lireTout(table, params, depart + 1000, acc) : acc;
    });
  }

  /* -------------------------------- rendu -------------------------------- */

  function vueCourante() { return etat.parVue[etat.vue]; }
  // Sur les vues « par zone euro », un membre de l'euro prend les valeurs du bloc.
  function entitePour(iso3, vue) {
    var p = etat.parIso[iso3];
    return vue && vue.par_zone_euro && p && p.zone_euro ? "EUZ" : iso3;
  }
  function valeurPour(iso3, vue) {
    var t = etat.valeurs[vue.code] || {};
    return t[entitePour(iso3, vue)] || null;
  }
  function categorieDe(vue, code) {
    var c = (vue.categories || []).filter(function (k) { return k.code === code; })[0];
    return c || { code: code, en: code, fr: code };
  }
  function pastille(couleur) {
    return '<span class="mm-pastille" style="background:' + (couleur || "transparent") + '"' +
      (couleur ? "" : ' data-vide="1"') + ' aria-hidden="true"></span>';
  }

  function dessinerCarte() {
    var c = etat.carte, morceaux = [];
    morceaux.push('<svg class="mm-svg" viewBox="0 0 ' + c.largeur + " " + c.hauteur + '" role="img" aria-labelledby="mm-titre">');
    morceaux.push('<defs><pattern id="mm-hachure" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
      '<rect width="5" height="5" fill="#f4f5f7"/><line x1="0" y1="0" x2="0" y2="5" stroke="#d3d7de" stroke-width="1.4"/></pattern></defs>');
    morceaux.push('<g class="mm-pays">');
    Object.keys(c.pays).forEach(function (cle) {
      var p = etat.parCle[cle];
      morceaux.push('<path d="' + c.pays[cle] + '" data-iso="' + (p ? p.iso3 : "") + '"' + (p ? "" : ' class="mm-hors"') + "/>");
    });
    morceaux.push("</g>");
    morceaux.push('<path class="mm-euro" d="' + c.zone_euro + '"/>');
    morceaux.push('<g class="mm-points">');
    Object.keys(c.points).forEach(function (cle) {
      var p = etat.parCle[cle];
      if (!p) return;
      var xy = c.points[cle];
      morceaux.push('<g data-iso="' + p.iso3 + '"><circle class="mm-zone" cx="' + xy[0] + '" cy="' + xy[1] + '" r="6"/>' +
        '<circle class="mm-point" cx="' + xy[0] + '" cy="' + xy[1] + '" r="2.6"/></g>');
    });
    morceaux.push("</g></svg>");
    document.getElementById("mm-carte").innerHTML = morceaux.join("") +
      '<div class="mm-bulle" id="mm-bulle" hidden></div>' +
      '<div class="mm-zoom">' +
      '<button type="button" data-zoom="plus"><span aria-hidden="true">+</span><span class="mm-sr">' + b("Zoom in", "Agrandir") + "</span></button>" +
      '<button type="button" data-zoom="moins"><span aria-hidden="true">−</span><span class="mm-sr">' + b("Zoom out", "Réduire") + "</span></button>" +
      '<button type="button" data-zoom="monde" class="mm-monde" hidden>' + b("Whole world", "Monde entier") + "</button></div>";
    etat.cadre = { x: 0, y: 0, w: c.largeur, h: c.hauteur };
    ajusterPoints();
  }

  // Les points des petits pays gardent la même taille à l'écran, quelle que
  // soit la largeur de la carte.
  function ajusterPoints() {
    var svg = document.querySelector(".mm-svg");
    if (!svg || !svg.clientWidth) return;
    var echelle = svg.clientWidth / (etat.cadre ? etat.cadre.w : etat.carte.largeur);
    var r = (3.4 / echelle).toFixed(2), zone = (10 / echelle).toFixed(2);
    Array.prototype.forEach.call(svg.querySelectorAll(".mm-point"), function (el) { el.setAttribute("r", r); });
    Array.prototype.forEach.call(svg.querySelectorAll(".mm-zone"), function (el) { el.setAttribute("r", zone); });
  }

  /* Zoom : boutons + et −, glisser pour se déplacer une fois agrandi. */
  function cadrer(v) {
    var W = etat.carte.largeur, H = etat.carte.hauteur;
    var w = Math.min(W, Math.max(W / 10, v.w)), h = w * H / W;
    var x = Math.max(0, Math.min(W - w, v.x + (v.w - w) / 2)), y = Math.max(0, Math.min(H - h, v.y + (v.h - h) / 2));
    etat.cadre = { x: x, y: y, w: w, h: h };
    var svg = document.querySelector(".mm-svg");
    svg.setAttribute("viewBox", [x, y, w, h].map(function (n) { return n.toFixed(1); }).join(" "));
    var zoome = w < W - 0.5;
    svg.classList.toggle("mm-zoome", zoome);
    document.querySelector(".mm-monde").hidden = !zoome;
    ajusterPoints();
  }
  function zoomer(facteur) {
    var c = etat.cadre, w = c.w / facteur, h = c.h / facteur;
    cadrer({ x: c.x + c.w / 2 - w / 2, y: c.y + c.h / 2 - h / 2, w: w, h: h });
  }
  // Centre la carte sur un pays choisi dans la recherche ou la liste ; les
  // petits pays sont agrandis pour être visibles.
  function centrerSur(iso) {
    var el = document.querySelector('.mm-svg [data-iso="' + iso + '"]');
    if (!el || !el.getBBox) return;
    var bb = el.getBBox(), W = etat.carte.largeur, H = etat.carte.hauteur;
    var w = Math.min(W, Math.max(W / 6, bb.width * 3, bb.height * 3 * W / H));
    var h = w * H / W;
    cadrer({ x: bb.x + bb.width / 2 - w / 2, y: bb.y + bb.height / 2 - h / 2, w: w, h: h });
  }
  function glisser() {
    var svg = document.querySelector(".mm-svg"), depart = null;
    svg.addEventListener("pointerdown", function (e) {
      if (!svg.classList.contains("mm-zoome") || e.button > 0) return;
      depart = { x: e.clientX, y: e.clientY, cadre: etat.cadre, bouge: false, id: e.pointerId };
    });
    svg.addEventListener("pointermove", function (e) {
      if (!depart || e.pointerId !== depart.id) return;
      var dx = e.clientX - depart.x, dy = e.clientY - depart.y;
      if (!depart.bouge && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!depart.bouge) { depart.bouge = true; svg.setPointerCapture(e.pointerId); svg.classList.add("mm-glisse"); }
      var k = depart.cadre.w / svg.clientWidth;
      cadrer({ x: depart.cadre.x - dx * k, y: depart.cadre.y - dy * k, w: depart.cadre.w, h: depart.cadre.h });
    });
    function fin() {
      if (depart && depart.bouge) {
        etat.vientDeGlisser = true;
        setTimeout(function () { etat.vientDeGlisser = false; }, 0);
      }
      svg.classList.remove("mm-glisse");
      depart = null;
    }
    svg.addEventListener("pointerup", fin);
    svg.addEventListener("pointercancel", fin);
  }

  function colorier() {
    var vue = vueCourante(), palette = COULEURS[vue.code] || {};
    var svg = document.querySelector(".mm-svg");
    Array.prototype.forEach.call(svg.querySelectorAll("[data-iso]"), function (el) {
      var iso = el.getAttribute("data-iso");
      var v = iso ? valeurPour(iso, vue) : null;
      var fill = v && palette[v.categorie] ? palette[v.categorie] : SANS_DONNEES;
      el.setAttribute("data-cat", v ? v.categorie : "");
      if (el.tagName.toLowerCase() === "g") el.querySelector(".mm-point").style.fill = fill;
      else el.style.fill = fill;
    });
    svg.classList.toggle("avec-euro", !!vue.par_zone_euro);
    marquerChoisi();
    surligner(etat.epingle);
  }

  function surligner(cat) {
    var svg = document.querySelector(".mm-svg");
    if (!svg) return;
    svg.classList.toggle("mm-filtre", !!cat);
    Array.prototype.forEach.call(svg.querySelectorAll("[data-iso]"), function (el) {
      el.classList.toggle("mm-allume", !!cat && el.getAttribute("data-cat") === cat);
    });
    Array.prototype.forEach.call(document.querySelectorAll("button.mm-leg-item"), function (el) {
      el.classList.toggle("on", !!cat && el.getAttribute("data-cat") === cat);
      el.setAttribute("aria-pressed", etat.epingle === el.getAttribute("data-cat") ? "true" : "false");
    });
  }

  function marquerChoisi() {
    var svg = document.querySelector(".mm-svg");
    Array.prototype.forEach.call(svg.querySelectorAll(".mm-choisi"), function (el) { el.classList.remove("mm-choisi"); });
    if (!etat.choisi) return;
    var vue = vueCourante();
    // Sur une vue « zone euro », cliquer la France met en avant tout le bloc.
    var cibles = entitePour(etat.choisi, vue) === "EUZ"
      ? etat.pays.filter(function (p) { return p.zone_euro; }).map(function (p) { return p.iso3; })
      : [etat.choisi];
    cibles.forEach(function (iso) {
      Array.prototype.forEach.call(svg.querySelectorAll('[data-iso="' + iso + '"]'), function (el) {
        el.classList.add("mm-choisi");
        el.parentNode.appendChild(el); // passe au premier plan pour que le contour se voie
      });
    });
  }

  function onglets() {
    document.getElementById("mm-vues").innerHTML = etat.vues.map(function (v) {
      return '<button type="button" class="mm-vue" data-vue="' + echapper(v.code) + '" aria-pressed="' +
        (v.code === etat.vue) + '">' + (COURTS[v.code] ? bt(COURTS[v.code][0], COURTS[v.code][1]) : bt(v.titre_en, v.titre_fr)) + "</button>";
    }).join("");
  }

  function entete() {
    var v = vueCourante();
    document.getElementById("mm-titre").innerHTML = bt(v.titre_en, v.titre_fr);
    document.getElementById("mm-lecture").innerHTML = bt(v.lecture_en, v.lecture_fr);
  }

  // Entités affichées pour la vue : la zone euro compte une fois sur les vues « bloc ».
  function entitesDeLaVue(vue) {
    return etat.pays.filter(function (p) {
      if (vue.par_zone_euro) return !p.zone_euro && (p.iso3 !== "EUZ" || (etat.valeurs[vue.code] || {}).EUZ);
      return p.iso3 !== "EUZ";
    });
  }

  function legende() {
    var vue = vueCourante(), palette = COULEURS[vue.code] || {}, comptes = {}, sans = 0;
    entitesDeLaVue(vue).forEach(function (p) {
      var v = (etat.valeurs[vue.code] || {})[p.iso3];
      if (v) comptes[v.categorie] = (comptes[v.categorie] || 0) + 1; else sans++;
    });
    var html = (vue.categories || []).map(function (c) {
      return '<button type="button" class="mm-leg-item" data-cat="' + echapper(c.code) + '" aria-pressed="false">' +
        pastille(palette[c.code]) + '<span class="mm-leg-txt">' + bt(c.en, c.fr) + "</span>" +
        '<span class="mm-leg-n">' + (comptes[c.code] || 0) + "</span></button>";
    }).join("");
    html += '<span class="mm-leg-item mm-leg-vide">' + '<span class="mm-pastille mm-hachee" aria-hidden="true"></span>' +
      '<span class="mm-leg-txt">' + b("No data", "Pas de données") + '</span><span class="mm-leg-n">' + sans + "</span></span>";
    if (vue.par_zone_euro) {
      html += '<span class="mm-leg-item mm-leg-vide"><span class="mm-pastille mm-cadre" aria-hidden="true"></span>' +
        '<span class="mm-leg-txt">' + b("Euro area, one block", "Zone euro, un seul bloc") + "</span></span>";
    }
    document.getElementById("mm-legende").innerHTML = html;
  }

  function regle() {
    var v = vueCourante();
    var maj = v.mis_a_jour ? String(v.mis_a_jour).slice(0, 10) : "";
    document.getElementById("mm-regle").innerHTML =
      '<h3>' + b("How the colors are set", "Comment les couleurs sont fixées") + "</h3>" +
      "<p>" + bt(v.regle_en, v.regle_fr) + "</p>" +
      '<dl class="mm-meta">' +
      '<div><dt>' + b("Source", "Source") + "</dt><dd>" +
      (v.source_url ? '<a href="' + echapper(v.source_url) + '" rel="noopener" target="_blank">' + bt(v.source_en, v.source_fr) + "</a>" : bt(v.source_en, v.source_fr)) +
      "</dd></div>" +
      '<div><dt>' + b("Data as of", "Données au") + "</dt><dd>" + donneesAu(v.donnees_au) + "</dd></div>" +
      '<div><dt>' + b("Last updated", "Dernière mise à jour") + "</dt><dd>" + quand(maj) + "</dd></div>" +
      "</dl>";
  }

  /* ---------------------------- fiche du pays ---------------------------- */

  function ligne(etiquette, valeur, note) {
    if (!valeur) return "";
    return '<div class="mm-ligne"><dt>' + etiquette + "</dt><dd>" + valeur +
      (note ? '<span class="mm-quand">' + note + "</span>" : "") + "</dd></div>";
  }
  var ANCRES = {
    USD: ["US dollar", "dollar américain"], EUR: ["euro", "euro"], AUD: ["Australian dollar", "dollar australien"],
    CHF: ["Swiss franc", "franc suisse"], SGD: ["Singapore dollar", "dollar de Singapour"],
    HKD: ["Hong Kong dollar", "dollar de Hong Kong"], ZAR: ["South African rand", "rand sud-africain"],
    INR: ["Indian rupee", "roupie indienne"], PANIER: ["a basket of currencies", "un panier de monnaies"]
  };
  function monnaie(x, code) { return x == null ? "" : nb(x) + (code ? " " + echapper(code) : ""); }
  function points(x) {
    if (x == null) return "";
    var v = Number(x), n = Math.abs(v) === 1 ? "" : "s";
    return b(signe(v, nb1(Math.abs(v), "en", 2, 2)) + " point" + n, signe(v, nb1(Math.abs(v), "fr", 2, 2)) + " point" + n);
  }
  function solde(x) {
    if (x == null) return "";
    var v = Number(x);
    return v < 0 ? b("deficit ", "déficit de ") + pct(-v, 1) : b("surplus ", "excédent de ") + pct(v, 1);
  }
  var NOTES_LIC = {
    detresse: ["In debt distress", "En surendettement"], eleve: ["High risk", "Risque élevé"],
    modere: ["Moderate risk", "Risque modéré"], faible: ["Low risk", "Risque faible"]
  };
  var RAISONS = {
    defaut: ["In default or restructuring its debt", "En défaut ou en train de restructurer sa dette"],
    lic_detresse: ["Rated in debt distress by the IMF and World Bank", "Jugé en surendettement par le FMI et la Banque mondiale"],
    lic_eleve: ["Rated at high risk of debt distress by the IMF and World Bank", "Jugé à risque élevé de surendettement par le FMI et la Banque mondiale"],
    dette_haute_en_hausse: ["Debt above 90% of GDP and higher than five years ago", "Dette au-dessus de 90 % du PIB et plus haute qu’il y a cinq ans"],
    interets_lourds: ["Interest takes more than 15% of government revenue", "Les intérêts prennent plus de 15 % des recettes publiques"]
  };
  var VOYANTS = [
    ["dette", "Debt above 90% of GDP", "Dette au-dessus de 90 % du PIB", function (x) { return pct(x, 1); }],
    ["deficit", "Budget deficit above 5% of GDP", "Déficit public au-dessus de 5 % du PIB", solde],
    ["inflation", "Inflation above 10%", "Inflation au-dessus de 10 %", function (x) { return pct(x, 1); }],
    ["interets", "Interest above 15% of revenue", "Intérêts au-dessus de 15 % des recettes", function (x) { return pct(x, 1); }],
    ["monnaie", "Currency down more than 20% in 12 months", "Monnaie en baisse de plus de 20 % sur 12 mois", function (x) { return pct(x, 1, true); }],
    ["compte_courant", "Current account deficit above 5% of GDP", "Déficit courant au-dessus de 5 % du PIB", solde]
  ];

  var FICHES = {
    regime_change: function (d) {
      var a = d.ancre && ANCRES[d.ancre];
      return ligne(b("IMF category", "Catégorie du FMI"), bt(d.categorie_fmi_en || "", d.categorie_fmi_fr || "")) +
        ligne(b("Tied to", "Attachée à"), a ? bt(a[0], a[1]) : (d.ancre ? echapper(d.ancre) : "")) +
        ligne(b("Per US dollar", "Pour un dollar américain"), monnaie(d.par_dollar, d.monnaie), quand(d.date_taux)) +
        ligne(b("Against the dollar, 12 months", "Face au dollar, sur 12 mois"), pct(d.variation_12_mois, 1, true));
    },
    variation_change: function (d, v) {
      return ligne(b("Against the dollar, 12 months", "Face au dollar, sur 12 mois"), pct(v.valeur, 1, true),
          b("Plus means the currency gained.", "Plus veut dire que la monnaie a gagné.")) +
        ligne(b("Per US dollar", "Pour un dollar américain"), monnaie(d.par_dollar, d.monnaie), d.mois ? b("end of ", "fin ") + quand(d.mois) : "") +
        ligne(b("A year earlier", "Un an plus tôt"), monnaie(d.par_dollar_il_y_a_12_mois, d.monnaie), d.mois_precedent ? b("end of ", "fin ") + quand(d.mois_precedent) : "") +
        ligne(b("Latest daily rate", "Dernier taux du jour"), monnaie(d.par_dollar_jour, d.monnaie), quand(d.jour));
    },
    taux_directeur: function (d) {
      return ligne(b("Policy rate", "Taux directeur"), pct(d.taux, 2), d.mois ? b("end of ", "fin ") + quand(d.mois) : "") +
        ligne(b("Six months earlier", "Six mois plus tôt"), pct(d.taux_6_mois_avant, 2), d.mois_6_avant ? b("end of ", "fin ") + quand(d.mois_6_avant) : "") +
        ligne(b("Change", "Variation"), points(d.ecart_points));
    },
    inflation: function (d, v) {
      return ligne(b("Consumer price inflation", "Inflation des prix à la consommation"), pct(v.valeur, 1), echapper(d.annee || v.periode));
    },
    situation_dette: function (d, v) {
      var n = d.note_fmi_bm && NOTES_LIC[d.note_fmi_bm];
      var defaut = d.defaut ? (typeof d.defaut === "string" ? echapper(d.defaut) : bt(d.defaut.en || "", d.defaut.fr || d.defaut.en || "")) : "";
      var raisons = (d.raisons || []).map(function (r) {
        var t = RAISONS[r]; return "<li>" + (t ? bt(t[0], t[1]) : echapper(r)) + "</li>";
      }).join("");
      return (raisons ? '<div class="mm-ligne mm-pourquoi"><dt>' + b("Why this color", "Pourquoi cette couleur") + "</dt><dd><ul>" + raisons + "</ul></dd></div>" : "") +
        ligne(b("Government debt, % of GDP", "Dette publique, % du PIB"), pct(d.dette_pib, 1), echapper(v.periode)) +
        ligne(b("Five years earlier", "Cinq ans plus tôt"), pct(d.dette_pib_il_y_a_5_ans, 1)) +
        ligne(b("Interest, % of government revenue", "Intérêts, % des recettes publiques"), pct(d.interets_sur_recettes, 1)) +
        ligne(b("IMF and World Bank rating", "Note du FMI et de la Banque mondiale"), n ? bt(n[0], n[1]) : b("Not rated", "Non noté")) +
        ligne(b("Default", "Défaut"), defaut);
    },
    dette_pib: function (d, v) {
      var ecart = d.dette_pib != null && d.dette_pib_il_y_a_5_ans != null ? d.dette_pib - d.dette_pib_il_y_a_5_ans : null;
      return ligne(b("Government debt, % of GDP", "Dette publique, % du PIB"), pct(v.valeur, 1), echapper(d.annee || v.periode)) +
        ligne(b("Five years earlier", "Cinq ans plus tôt"), pct(d.dette_pib_il_y_a_5_ans, 1), echapper(d.annee_5_ans || "")) +
        ligne(b("Change", "Variation"), ecart == null ? "" : points(Math.round(ecart * 10) / 10));
    },
    voyants: function (d) {
      var connus = d.connus || [], allumes = d.allumes || [], chiffres = d.chiffres || {};
      return '<ul class="mm-voyants">' + VOYANTS.map(function (w) {
        var connu = connus.indexOf(w[0]) >= 0, on = allumes.indexOf(w[0]) >= 0;
        var etatTxt = on ? b("On", "Allumé") : connu ? b("Off", "Éteint") : b("No data", "Pas de données");
        return '<li class="' + (on ? "on" : connu ? "" : "inconnu") + '"><span class="mm-lampe" aria-hidden="true"></span>' +
          '<span class="mm-v-txt">' + bt(w[1], w[2]) + '<span class="mm-v-chiffre">' +
          (connu && chiffres[w[0]] != null ? w[3](chiffres[w[0]]) : "") + "</span></span>" +
          '<span class="mm-v-etat">' + etatTxt + "</span></li>";
      }).join("") + "</ul>";
    }
  };

  var STATUTS = { estimation: ["IMF estimate", "Estimation du FMI"], prevision: ["IMF forecast", "Prévision du FMI"] };

  function fiche() {
    var zone = document.getElementById("mm-fiche");
    if (!etat.choisi || !etat.parIso[etat.choisi]) {
      zone.innerHTML = '<p class="mm-invite">' + b(
        "Click a country on the map, or search for one, to see the figures behind its color.",
        "Cliquez sur un pays de la carte, ou cherchez-le, pour voir les chiffres derrière sa couleur."
      ) + "</p>";
      return;
    }
    var p = etat.parIso[etat.choisi], vue = vueCourante(), palette = COULEURS[vue.code] || {};
    var ent = entitePour(p.iso3, vue), v = valeurPour(p.iso3, vue);
    var html = '<div class="mm-fiche-tete"><h3>' + nomB(p) + '</h3><button type="button" class="mm-fermer">' +
      '<span aria-hidden="true">×</span><span class="mm-sr">' + b("Close", "Fermer") + "</span></button></div>";
    if (ent === "EUZ" && p.iso3 !== "EUZ") {
      html += '<p class="mm-bloc">' + b(
        "Shown with the euro area: its " + etat.membresEuro + " countries share one currency and one central bank, so this view treats them as one block.",
        "Affiché avec la zone euro : ses " + etat.membresEuro + " pays partagent une monnaie et une banque centrale, et cette vue les traite donc comme un seul bloc.") + "</p>";
    }
    if (!v) {
      html += '<p class="mm-cat">' + '<span class="mm-pastille mm-hachee" aria-hidden="true"></span>' + b("No data for this view", "Pas de données pour cette vue") + "</p>";
    } else {
      var c = categorieDe(vue, v.categorie);
      html += '<p class="mm-cat">' + pastille(palette[v.categorie]) + bt(c.en, c.fr) + "</p>";
      var rendu = FICHES[vue.code] ? FICHES[vue.code](v.details || {}, v) : "";
      html += rendu.indexOf("<ul") === 0 ? rendu : '<dl class="mm-lignes">' + rendu + "</dl>";
      if (STATUTS[v.statut]) html += '<p class="mm-statut">' + bt(STATUTS[v.statut][0], STATUTS[v.statut][1]) + "</p>";
    }
    // La même entité sur les autres vues, pour passer de l'une à l'autre.
    html += '<h4 class="mm-ailleurs-t">' + b("On the other views", "Sur les autres vues") + '</h4><ul class="mm-ailleurs">' +
      etat.vues.filter(function (w) { return w.code !== vue.code; }).map(function (w) {
        var x = valeurPour(p.iso3, w), cat = x ? categorieDe(w, x.categorie) : null;
        return '<li><button type="button" data-vue="' + echapper(w.code) + '">' +
          '<span class="mm-a-vue">' + (COURTS[w.code] ? bt(COURTS[w.code][0], COURTS[w.code][1]) : bt(w.titre_en, w.titre_fr)) + "</span>" +
          '<span class="mm-a-cat">' + (cat ? pastille((COULEURS[w.code] || {})[x.categorie]) + bt(cat.en, cat.fr)
            : '<span class="mm-pastille mm-hachee" aria-hidden="true"></span>' + b("No data", "Pas de données")) + "</span></button></li>";
      }).join("") + "</ul>";
    zone.innerHTML = html;
  }

  /* ---------------------------- liste des pays --------------------------- */

  function chiffreCourt(vue, v) {
    if (!v) return "";
    var d = v.details || {};
    switch (vue.code) {
      case "regime_change": return bt(d.categorie_fmi_en || "", d.categorie_fmi_fr || "");
      case "variation_change": return pct(v.valeur, 1, true);
      case "taux_directeur": return pct(d.taux, 2) + ' <span class="mm-gris">(' + points(d.ecart_points) + ")</span>";
      case "voyants": return b((d.allumes || []).length + " of " + (d.connus || []).length, (d.allumes || []).length + " sur " + (d.connus || []).length);
      default: return pct(v.valeur, 1);
    }
  }

  function liste() {
    var vue = vueCourante(), palette = COULEURS[vue.code] || {}, l = langue();
    var ordre = {}; (vue.categories || []).forEach(function (c, i) { ordre[c.code] = i; });
    var lignes = entitesDeLaVue(vue).map(function (p) {
      return { p: p, v: (etat.valeurs[vue.code] || {})[p.iso3] || null };
    });
    lignes.sort(function (a, b2) {
      var oa = a.v ? ordre[a.v.categorie] : 99, ob = b2.v ? ordre[b2.v.categorie] : 99;
      return oa - ob || nomDe(a.p, l).localeCompare(nomDe(b2.p, l), l);
    });
    document.getElementById("mm-liste-n").textContent = String(lignes.length);
    document.getElementById("mm-liste-corps").innerHTML = lignes.map(function (x) {
      var c = x.v ? categorieDe(vue, x.v.categorie) : null;
      return '<tr><th scope="row"><button type="button" data-iso="' + x.p.iso3 + '">' + nomB(x.p) + "</button></th>" +
        "<td>" + (c ? pastille(palette[x.v.categorie]) + bt(c.en, c.fr) : '<span class="mm-pastille mm-hachee" aria-hidden="true"></span>' + b("No data", "Pas de données")) + "</td>" +
        '<td class="mm-num">' + chiffreCourt(vue, x.v) + "</td></tr>";
    }).join("");
  }

  /* -------------------------------- recherche ---------------------------- */

  function plat(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function chercher(q) {
    var res = document.getElementById("mm-resultats");
    q = plat(q).trim();
    if (!q) { res.hidden = true; res.innerHTML = ""; return; }
    var trouves = etat.pays.filter(function (p) {
      return plat(p.nom_en).indexOf(q) >= 0 || plat(p.nom_fr).indexOf(q) >= 0 || plat(p.iso3) === q;
    });
    trouves.sort(function (a, c) {
      var da = plat(nomDe(a)).indexOf(q) === 0 ? 0 : 1, dc = plat(nomDe(c)).indexOf(q) === 0 ? 0 : 1;
      return da - dc || nomDe(a).localeCompare(nomDe(c));
    });
    res.innerHTML = trouves.length
      ? trouves.slice(0, 8).map(function (p) { return '<li><button type="button" data-iso="' + p.iso3 + '">' + nomB(p) + "</button></li>"; }).join("")
      : '<li class="mm-rien">' + b("No country by that name.", "Aucun pays de ce nom.") + "</li>";
    res.hidden = false;
  }

  /* ------------------------------- actions ------------------------------- */

  function adresse() {
    try {
      var u = new URL(window.location.href);
      u.searchParams.set("vue", etat.vue);
      if (etat.choisi) u.searchParams.set("pays", etat.choisi); else u.searchParams.delete("pays");
      history.replaceState(null, "", u.pathname + u.search);
    } catch (e) {}
  }

  function choisirVue(code) {
    if (!etat.parVue[code]) return;
    etat.vue = code; etat.epingle = null;
    Array.prototype.forEach.call(document.querySelectorAll(".mm-vue"), function (el) {
      el.setAttribute("aria-pressed", el.getAttribute("data-vue") === code ? "true" : "false");
    });
    entete(); legende(); colorier(); fiche(); regle(); liste(); adresse();
  }

  function choisirPays(iso, defiler, centrer) {
    etat.choisi = iso && etat.parIso[iso] ? iso : null;
    marquerChoisi(); fiche(); adresse();
    if (centrer && etat.choisi) centrerSur(etat.choisi);
    if (defiler && etat.choisi) {
      var f = document.getElementById("mm-fiche");
      var r = f.getBoundingClientRect();
      if (r.top < 80 || r.top > window.innerHeight - 120) f.scrollIntoView({ block: "start" });
    }
  }

  function bulle(e) {
    var el = e.target.closest && e.target.closest("[data-iso]");
    var info = document.getElementById("mm-bulle");
    if (!el || !el.getAttribute("data-iso") || e.pointerType === "touch") { info.hidden = true; return; }
    var p = etat.parIso[el.getAttribute("data-iso")], vue = vueCourante();
    if (!p) { info.hidden = true; return; }
    var v = valeurPour(p.iso3, vue), c = v ? categorieDe(vue, v.categorie) : null;
    info.innerHTML = "<strong>" + nomB(p) + "</strong>" +
      (c ? bt(c.en, c.fr) : b("No data", "Pas de données"));
    var boite = document.getElementById("mm-carte").getBoundingClientRect();
    var x = e.clientX - boite.left, y = e.clientY - boite.top;
    info.hidden = false;
    var w = info.offsetWidth;
    info.style.left = Math.min(Math.max(x - w / 2, 4), boite.width - w - 4) + "px";
    info.style.top = Math.max(y - info.offsetHeight - 14, 4) + "px";
  }

  function brancher() {
    document.getElementById("mm-vues").addEventListener("click", function (e) {
      var bt2 = e.target.closest("[data-vue]"); if (bt2) choisirVue(bt2.getAttribute("data-vue"));
    });
    var carte = document.getElementById("mm-carte");
    carte.addEventListener("click", function (e) {
      var z = e.target.closest("[data-zoom]");
      if (z) {
        var q = z.getAttribute("data-zoom");
        if (q === "plus") zoomer(2); else if (q === "moins") zoomer(0.5);
        else cadrer({ x: 0, y: 0, w: etat.carte.largeur, h: etat.carte.hauteur });
        return;
      }
      if (etat.vientDeGlisser) return;
      var el = e.target.closest("[data-iso]");
      if (el && el.getAttribute("data-iso")) choisirPays(el.getAttribute("data-iso"), true);
    });
    carte.addEventListener("pointermove", bulle);
    carte.addEventListener("pointerleave", function () { document.getElementById("mm-bulle").hidden = true; });

    var leg = document.getElementById("mm-legende");
    leg.addEventListener("click", function (e) {
      var it = e.target.closest("button.mm-leg-item"); if (!it) return;
      var cat = it.getAttribute("data-cat");
      etat.epingle = etat.epingle === cat ? null : cat;
      surligner(etat.epingle);
    });
    leg.addEventListener("mouseover", function (e) {
      var it = e.target.closest("button.mm-leg-item"); if (it) surligner(it.getAttribute("data-cat"));
    });
    leg.addEventListener("mouseleave", function () { surligner(etat.epingle); });
    leg.addEventListener("focusin", function (e) {
      var it = e.target.closest("button.mm-leg-item"); if (it) surligner(it.getAttribute("data-cat"));
    });
    leg.addEventListener("focusout", function () { surligner(etat.epingle); });

    document.getElementById("mm-fiche").addEventListener("click", function (e) {
      if (e.target.closest(".mm-fermer")) { choisirPays(null); return; }
      var w = e.target.closest("[data-vue]"); if (w) choisirVue(w.getAttribute("data-vue"));
    });
    document.getElementById("mm-liste-corps").addEventListener("click", function (e) {
      var r = e.target.closest("[data-iso]"); if (!r) return;
      choisirPays(r.getAttribute("data-iso"), false, true);
      document.getElementById("mm-carte").scrollIntoView({ block: "start" });
    });

    var champ = document.getElementById("mm-cherche"), res = document.getElementById("mm-resultats");
    champ.addEventListener("input", function () { chercher(champ.value); });
    champ.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        var premier = res.querySelector("[data-iso]");
        if (premier) { e.preventDefault(); premier.click(); }
      } else if (e.key === "Escape") { champ.value = ""; chercher(""); }
      else if (e.key === "ArrowDown") {
        var b1 = res.querySelector("button"); if (b1) { e.preventDefault(); b1.focus(); }
      }
    });
    res.addEventListener("click", function (e) {
      var r = e.target.closest("[data-iso]"); if (!r) return;
      choisirPays(r.getAttribute("data-iso"), true, true);
      champ.value = ""; chercher("");
    });
    res.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      var boutons = Array.prototype.slice.call(res.querySelectorAll("button"));
      var i = boutons.indexOf(document.activeElement);
      e.preventDefault();
      if (e.key === "ArrowDown" && i < boutons.length - 1) boutons[i + 1].focus();
      else if (e.key === "ArrowUp") (i > 0 ? boutons[i - 1] : champ).focus();
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".mm-recherche")) res.hidden = true;
    });

    var minuterie;
    window.addEventListener("resize", function () { clearTimeout(minuterie); minuterie = setTimeout(ajusterPoints, 120); });
    // La liste se trie par nom : on la refait quand la langue change.
    new MutationObserver(function () { liste(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }

  function erreur(message) {
    document.getElementById("mm-etat").innerHTML = message;
    document.getElementById("mm-etat").hidden = false;
    document.getElementById("mm-corps").hidden = true;
  }

  function demarrer() {
    var conf = etatConfig();
    if (conf === "cle_secrete") {
      erreur(b("The page refuses to load: a secret key was found in config.js. Replace it with the publishable key.",
        "La page refuse de se charger : une clé secrète a été trouvée dans config.js. Remplacez-la par la clé publishable."));
      return;
    }
    if (conf !== "ok") {
      erreur(b("The database connection is not configured yet.", "La connexion à la base de données n’est pas encore configurée."));
      return;
    }
    Promise.all([
      fetch("carte-monde.json").then(function (r) { if (!r.ok) throw new Error("carte " + r.status); return r.json(); }),
      lire("macro_pays", "select=iso3,iso_num,nom_en,nom_fr,zone_euro&order=iso3"),
      lire("macro_vues", "select=*&order=ordre"),
      lireTout("macro_valeurs", "select=vue,entite,categorie,valeur,periode,statut,details&order=vue,entite")
    ]).then(function (r) {
      etat.carte = r[0]; etat.pays = r[1]; etat.vues = r[2];
      etat.pays.forEach(function (p) {
        etat.parIso[p.iso3] = p;
        etat.parCle[p.iso_num || p.iso3] = p;
        if (p.zone_euro) etat.membresEuro++;
      });
      etat.vues.forEach(function (v) { etat.parVue[v.code] = v; });
      r[3].forEach(function (x) {
        (etat.valeurs[x.vue] = etat.valeurs[x.vue] || {})[x.entite] = x;
      });
      if (!etat.vues.length) throw new Error("aucune vue");

      var params = new URLSearchParams(window.location.search);
      etat.vue = etat.parVue[params.get("vue")] ? params.get("vue") : etat.vues[0].code;
      etat.choisi = etat.parIso[params.get("pays")] ? params.get("pays") : null;

      document.getElementById("mm-etat").hidden = true;
      document.getElementById("mm-corps").hidden = false;
      dessinerCarte(); onglets(); brancher(); glisser(); choisirVue(etat.vue);
    }).catch(function (e) {
      if (window.console) console.error(e);
      erreur(b("The map data could not be loaded. Refresh the page to try again.",
        "Les données de la carte n’ont pas pu être chargées. Rechargez la page pour réessayer."));
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
