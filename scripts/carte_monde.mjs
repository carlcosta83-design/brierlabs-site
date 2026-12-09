// Fabrique carte-monde.json, le fond de carte de la page « Carte macro ».
//
// À relancer seulement si l'on veut changer le dessin des frontières.
//   1. Télécharger countries-50m.json depuis
//      https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json
//      (Natural Earth 1:50m, domaine public).
//   2. Dans un dossier à part : npm i d3-geo topojson-client topojson-simplify
//   3. Copier ce script dans ce dossier, puis : node carte_monde.mjs
//   4. Copier le carte-monde.json produit à la racine du site.
//
// Sortie : chaque pays est un tracé SVG déjà projeté (Equal Earth, qui respecte
// les surfaces), avec pour clé son code ISO numérique, ou le code du FMI quand
// il n'y en a pas (Kosovo : UVK). Les très petits pays ont aussi un point, pour
// qu'on puisse les voir et cliquer dessus. Le contour de la zone euro est
// précalculé pour les vues où elle forme un seul bloc.

import fs from "node:fs";
import { geoEqualEarth, geoPath, geoArea, geoCentroid } from "d3-geo";
import * as topojson from "topojson-client";
import * as simplify from "topojson-simplify";

const LARGEUR = 1000;
const SEUIL_POINT = 8;  // px² : en dessous, le pays reçoit un point cliquable

// 21 membres de la zone euro au 1er janvier 2026 (Bulgarie comprise).
const ZONE_EURO = ["040", "056", "100", "196", "276", "724", "233", "246", "250", "300",
  "191", "372", "380", "440", "442", "428", "470", "528", "620", "703", "705"];

// Entités de Natural Earth sans code ISO : rattachées comme dans les données du FMI.
const SANS_CODE = { "Kosovo": "UVK", "Somaliland": "706", "N. Cyprus": "196" };
// Absents de Natural Earth 1:50m : placés par leurs coordonnées (longitude, latitude).
const MANQUANTS = { "798": [179.2, -8.52] }; // Tuvalu
const IGNORER = new Set(["010", "Indian Ocean Ter.", "Siachen Glacier"]); // Antarctique, etc.

let topo = JSON.parse(fs.readFileSync("countries-50m.json", "utf8"));
topo = simplify.presimplify(topo);
topo = simplify.simplify(topo, simplify.quantile(topo, 0.15));

const objets = topo.objects.countries.geometries;
const groupes = new Map();
for (const g of objets) {
  const cle = g.id !== undefined ? g.id : SANS_CODE[g.properties.name];
  if (!cle || IGNORER.has(cle) || IGNORER.has(g.properties.name)) continue;
  if (!groupes.has(cle)) groupes.set(cle, []);
  groupes.get(cle).push(g);
}

const monde = topojson.feature(topo, {
  type: "GeometryCollection",
  geometries: objets.filter(g => g.id !== "010"),
});
const projection = geoEqualEarth().fitWidth(LARGEUR, monde);
const chemin = geoPath(projection).digits(1);
const hauteur = Math.ceil(chemin.bounds(monde)[1][1]) + 2;

// Centre du plus grand morceau d'un pays : évite un point au milieu de l'océan
// pour les archipels (Kiribati, Fidji).
function centrePrincipal(f) {
  const g = f.geometry;
  if (g.type !== "MultiPolygon") return projection(geoCentroid(f));
  let meilleur = null, aire = -1;
  for (const p of g.coordinates) {
    const morceau = { type: "Polygon", coordinates: p };
    const a = geoArea(morceau);
    if (a > aire) { aire = a; meilleur = morceau; }
  }
  return projection(geoCentroid(meilleur));
}

const pays = {};
const points = {};
for (const [cle, geoms] of groupes) {
  const f = topojson.merge(topo, geoms);
  const feature = { type: "Feature", geometry: f };
  const d = chemin(feature);
  if (d) pays[cle] = d;
  if (!d || chemin.area(feature) < SEUIL_POINT) {
    const [x, y] = centrePrincipal(feature);
    points[cle] = [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  }
}

for (const [cle, lonlat] of Object.entries(MANQUANTS)) {
  if (pays[cle] || points[cle]) continue;
  const [x, y] = projection(lonlat);
  points[cle] = [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

const euro = objets.filter(g => ZONE_EURO.includes(g.id) || g.properties.name === "N. Cyprus");
const zoneEuro = chemin({ type: "Feature", geometry: topojson.merge(topo, euro) });

const sortie = {
  source: "Natural Earth 1:50m via world-atlas 2.0.2, projection Equal Earth",
  largeur: LARGEUR, hauteur, pays, points, zone_euro: zoneEuro,
};
fs.writeFileSync("carte-monde.json", JSON.stringify(sortie));
console.log(Object.keys(pays).length, "pays,", Object.keys(points).length, "points,",
  hauteur, "px de haut,", (fs.statSync("carte-monde.json").size / 1024).toFixed(0), "Ko");
