/* ==========================================================================
   Brier-Labs : la page d'une édition de la newsletter, /newsletter/AAAA-MM-JJ
   (réécrite vers /api/edition?date=AAAA-MM-JJ dans vercel.json).

   Le texte est rendu ici, côté serveur, pour que Google et les aperçus de
   LinkedIn voient le titre, le résumé et l'image de chaque édition. Le rendu
   est celui de la page Newsletter (newsletter.js) : un seul code, un seul
   affichage. Le gabarit est newsletter.html, avec ses en-têtes de page
   remplacés par ceux de l'édition.
   ========================================================================== */

const fs = require("fs");
const path = require("path");
const rendu = require("../newsletter.js");

const SITE = "https://brier-labs.com";
const racine = (f) => path.join(process.cwd(), f);

let gabarit = null;
function lireGabarit() {
  if (gabarit) return gabarit;
  let g = fs.readFileSync(racine("newsletter.html"), "utf8");
  // Les liens et fichiers relatifs du gabarit pointent vers la racine du site.
  g = g.replace(/(href|src)="(?!https?:|mailto:|#|\/|data:)([^"]*)"/g, '$1="/$2"');
  gabarit = g;
  return g;
}

function lireEditions() {
  const d = JSON.parse(fs.readFileSync(racine("newsletter.json"), "utf8"));
  return (Array.isArray(d.editions) ? d.editions : [])
    .filter((e) => e && /^\d{4}-\d{2}-\d{2}$/.test(e.date))
    .sort((a, b) => a.date.localeCompare(b.date));
}

const attr = (s) => rendu.echapper(String(s || "").replace(/\s+/g, " ").trim());
const court = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };

/* Remplace la valeur d'une balise <meta> ou <link> du gabarit. */
function poser(html, motif, valeur) {
  return html.replace(motif, (m, avant) => avant + attr(valeur) + '"');
}

function entetes(html, e) {
  const titre = e.titre_en || e.titre_fr;
  const desc = court(e.intro_en || e.intro_fr, 200);
  const url = SITE + rendu.pageDe(e);
  const une = (e.nouvelles || [])[0] || {};
  const image = une.image && une.image.url ? une.image.url : SITE + "/og-brier-labs.png";

  html = html.replace(/<title>[^<]*<\/title>/, "<title>" + attr(titre) + " — Brier-Labs</title>");
  html = poser(html, /(<meta name="description" content=")[^"]*"/, desc);
  html = poser(html, /(<link rel="canonical" href=")[^"]*"/, url);
  html = poser(html, /(<meta property="og:type" content=")[^"]*"/, "article");
  html = poser(html, /(<meta property="og:title" content=")[^"]*"/, titre);
  html = poser(html, /(<meta property="og:description" content=")[^"]*"/, desc);
  html = poser(html, /(<meta property="og:url" content=")[^"]*"/, url);
  html = poser(html, /(<meta property="og:image" content=")[^"]*"/, image);
  if (une.image && une.image.url) {
    // L'image de l'histoire du jour n'a pas les dimensions de l'image par défaut.
    html = html.replace(/\s*<meta property="og:image:(width|height)" content="\d+">/g, "");
  }
  const donnees = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: court(titre, 110),
    description: desc,
    datePublished: e.date,
    mainEntityOfPage: url,
    image: [image],
    author: { "@type": "Organization", name: "Brier-Labs", url: SITE + "/" },
    publisher: { "@type": "Organization", name: "Brier-Labs", logo: { "@type": "ImageObject", url: SITE + "/logo-wordmark.png" } }
  };
  html = html.replace("</head>",
    '<meta property="article:published_time" content="' + attr(e.date) + '">\n' +
    '<script type="application/ld+json">' + JSON.stringify(donnees).replace(/</g, "\\u003c") + "</script>\n</head>");
  return html;
}

/* L'en-tête de la page : la date, le titre de l'édition (h1) et son intro. */
function enTeteEdition(e) {
  const b = rendu.bilingue;
  return '<header class="page-head">\n  <div class="wrap">\n' +
    '    <p class="eyebrow"><a href="/newsletter.html">' + b("Newsletter", "Newsletter") + "</a>, " +
      b(rendu.dateLisible(e.date, "en"), rendu.dateLisible(e.date, "fr")) + "</p>\n" +
    '    <h1 class="ed-titre">' + rendu.texte(e, "titre") + "</h1>\n" +
    (e.intro_en || e.intro_fr ? '    <p class="lede">' + rendu.texte(e, "intro") + "</p>\n" : "") +
    "  </div>\n</header>";
}

/* Sous l'édition : la précédente, la suivante, et toutes les autres. */
function voisines(liste, i) {
  const b = rendu.bilingue, d = rendu.dateLisible;
  const prec = liste[i - 1], suiv = liste[i + 1];
  return '<nav class="ed-voisines" aria-label="Editions">' +
    (prec ? '<a class="ed-prec" href="' + rendu.pageDe(prec) + '">' + b("Previous issue", "Édition précédente") +
      "<span>" + b(d(prec.date, "en"), d(prec.date, "fr")) + "</span></a>" : "<span></span>") +
    '<a class="ed-toutes" href="/newsletter.html">' + b("All issues", "Toutes les éditions") + "</a>" +
    (suiv ? '<a class="ed-suiv" href="' + rendu.pageDe(suiv) + '">' + b("Next issue", "Édition suivante") +
      "<span>" + b(d(suiv.date, "en"), d(suiv.date, "fr")) + "</span></a>" : "<span></span>") +
    "</nav>";
}

function page(liste, date) {
  let html = lireGabarit();
  const i = liste.findIndex((e) => e.date === date);
  const tete = /<header class="page-head">[\s\S]*?<\/header>/;
  const zone = /<div id="newsletter">[\s\S]*?<\/div>/;

  if (i === -1) {
    html = html.replace(/<title>[^<]*<\/title>/, "<title>Issue not found — Brier-Labs</title>")
      .replace(/<link rel="canonical"[^>]*>\s*/, "")
      .replace("</head>", '<meta name="robots" content="noindex">\n</head>')
      .replace(zone, '<div id="newsletter" data-edition=""><div class="empty">' + rendu.bilingue(
        'There is no issue for this date. <a href="/newsletter.html">See all issues</a>.',
        'Il n’y a pas d’édition à cette date. <a href="/newsletter.html">Voir toutes les éditions</a>.') + "</div></div>");
    return { statut: 404, html };
  }

  const e = liste[i];
  html = entetes(html, e);
  html = html.replace(tete, enTeteEdition(e));
  html = html.replace(zone, '<div id="newsletter" data-edition="' + attr(e.date) + '">' +
    rendu.edition(e, false, true) + voisines(liste, i) + "</div>");
  // L'abonnement vient après la lecture, pas entre l'intro et les nouvelles.
  const abo = /<section class="abo-zone"[\s\S]*?<\/section>\s*/;
  const m = html.match(abo);
  if (m) {
    html = html.replace(abo, "").replace('<section class="band">', () => m[0] + '<section class="band">');
  }
  return { statut: 200, html };
}

module.exports = (req, res) => {
  const date = String((req.query && req.query.date) || "");
  let resultat;
  try {
    resultat = /^\d{4}-\d{2}-\d{2}$/.test(date) ? page(lireEditions(), date) : page([], "");
  } catch (err) {
    console.error("edition", err);
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.end("Erreur");
  }
  res.statusCode = resultat.statut;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  // Le cache du CDN se vide à chaque déploiement, donc à chaque nouvelle édition.
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400");
  res.end(resultat.html);
};

module.exports.page = page;
module.exports.lireEditions = lireEditions;
