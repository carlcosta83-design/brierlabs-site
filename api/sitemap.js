/* ==========================================================================
   Brier-Labs : le plan du site pour les moteurs de recherche, /sitemap.xml
   (réécrit vers /api/sitemap dans vercel.json). Les pages fixes, puis une
   adresse par édition de la newsletter, lue dans newsletter.json.
   ========================================================================== */

const { lireEditions } = require("./edition");

const SITE = "https://brier-labs.com";
const PAGES = [
  ["/", "1.0"], ["/canada-macro-state.html", "0.9"], ["/results.html", "0.9"], ["/newsletter.html", "0.8"],
  ["/macro-map.html", "0.7"], ["/crash-risk.html", "0.8"], ["/research.html", "0.7"], ["/method.html", "0.6"], ["/updates.html", "0.6"],
  ["/about.html", "0.5"], ["/privacy.html", "0.2"]
];

module.exports = (req, res) => {
  let editions = [];
  try { editions = lireEditions(); } catch (e) { console.error("sitemap", e); }
  const urls = PAGES.map(([p, prio]) => "  <url><loc>" + SITE + p + "</loc><priority>" + prio + "</priority></url>")
    .concat(editions.slice().reverse().map((e) =>
      "  <url><loc>" + SITE + "/newsletter/" + e.date + "</loc><lastmod>" + e.date + "</lastmod><priority>0.6</priority></url>"));
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400");
  res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.join("\n") + "\n</urlset>\n");
};
