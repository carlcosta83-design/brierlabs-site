/* ==========================================================================
   Brier-Labs : page « Risque de krach » (crash-risk.html).

   Neuf indicateurs publics, lus dans la table Supabase marches_series que le
   pipeline remplit deux fois par jour depuis FRED et la Fed de New York
   (marches.py). Pour chacun : la valeur du jour, sa place dans son propre
   historique, une lecture en mots et un graphique, mois de récession en gris.
   Aucun chiffre n'est écrit à la main dans la page : tout vient des données.
   ========================================================================== */

(function () {
  "use strict";

  /* ------------------------------ outils ---------------------------------- */
  function echapper(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function b(en, fr) { return '<span lang="en">' + en + '</span><span lang="fr">' + fr + "</span>"; }
  function langue() { return document.documentElement.lang === "fr" ? "fr" : "en"; }
  function nombre(x, d, l) {
    return Number(x).toLocaleString(l === "fr" ? "fr-CA" : "en-CA", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function pct(x, d, l) { return nombre(x, d, l) + (l === "fr" ? "\u00a0%" : "%"); }
  function dateCourte(iso, l, jour) {
    var p = String(iso).split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] || 1));
    var o = { month: "long", year: "numeric", timeZone: "UTC" };
    if (jour) o.day = "numeric";
    return d.toLocaleDateString(l === "fr" ? "fr-CA" : "en-CA", o);
  }
  function deux(fn) { return b(fn("en"), fn("fr")); }   // même phrase, construite dans chaque langue

  function lire(serie, params) {
    if (typeof SUPABASE_URL === "undefined" || typeof SUPABASE_PUBLIC_KEY === "undefined") return Promise.reject(new Error("config"));
    var url = String(SUPABASE_URL).replace(/\/+$/, "") + "/rest/v1/marches_series?select=date,valeur&serie=eq." +
      encodeURIComponent(serie) + "&" + (params || "order=date.asc");
    return fetch(url, { headers: { apikey: SUPABASE_PUBLIC_KEY } }).then(function (r) {
      if (!r.ok) throw new Error(serie + " " + r.status);
      return r.json();
    }).then(function (l) { return l.map(function (x) { return { d: x.date, v: +x.valeur }; }); });
  }
  function dernier(serie) { return lire(serie, "order=date.desc&limit=1").then(function (l) { return l[0] || null; }); }
  // Une série qui manque ne doit pas vider toute la page : on continue sans elle.
  function ouVide(p) { return p.catch(function (e) { if (window.console) console.warn("Brier-Labs :", e.message); return []; }); }
  function ouRien(p) { return p.catch(function () { return null; }); }
  function essayer(f) { try { return f(); } catch (e) { return null; } }

  /* Part de l'historique sous la valeur du jour (0 à 100). */
  function rang(liste, v) {
    var n = liste.length, sous = 0;
    liste.forEach(function (p) { if (p.v < v) sous++; });
    return n ? Math.round(sous / n * 100) : null;
  }
  function plusHaut(liste) { return liste.reduce(function (m, p) { return !m || p.v > m.v ? p : m; }, null); }
  function moyenne(liste) { return liste.reduce(function (s, p) { return s + p.v; }, 0) / (liste.length || 1); }
  function finTrimestre(iso) {   // « 2026-07-01 » (3e trimestre) -> « 2026-09-30 »
    var p = iso.split("-"), d = new Date(Date.UTC(+p[0], +p[1] - 1 + 3, 0));
    return d.toISOString().slice(0, 10);
  }

  /* Trois niveaux de lecture, toujours avec un mot et un symbole (jamais la couleur seule). */
  var NIVEAUX = { calme: { s: "●", c: "kr-calme" }, attention: { s: "▲", c: "kr-attention" }, alerte: { s: "◆", c: "kr-alerte" } };
  function lecture(niveau, en, fr) {
    var n = NIVEAUX[niveau];
    return '<span class="kr-lecture ' + n.c + '"><span aria-hidden="true">' + n.s + "</span> " + b(en, fr) + "</span>";
  }
  function niveauRang(r) { return r >= 90 ? "alerte" : r >= 70 ? "attention" : "calme"; }

  /* ----------------------------- graphique -------------------------------- */
  /* Une courbe, l'axe à droite, les récessions en gris, des lignes de repère
     facultatives, un point sur la dernière valeur et une bulle au survol. */
  function graphique(zone, o) {
    var pts = o.points.filter(function (p) { return isFinite(p.v); });
    if (pts.length < 2) { zone.closest(".kr-graph").hidden = true; return; }
    var l = langue();
    var W = Math.max(300, Math.round(zone.clientWidth || 680)), H = o.hauteur || 230;
    var g = { h: 10, d: 58, b: 26, gauche: 4 };
    var t0 = Date.parse(pts[0].d), t1 = Date.parse(pts[pts.length - 1].d);
    var vs = pts.map(function (p) { return p.v; }).concat((o.reperes || []).map(function (r) { return r.v; }));
    var bas = Math.min.apply(null, vs), haut = Math.max.apply(null, vs);
    var brut = (haut - bas || 1) / 4, p10 = Math.pow(10, Math.floor(Math.log10(brut)));
    var pas = [1, 2, 2.5, 5, 10].map(function (m) { return m * p10; }).filter(function (x) { return x >= brut; })[0];
    var min = Math.floor(bas / pas) * pas, max = Math.ceil(haut / pas) * pas;
    var dec = (String(+pas.toFixed(6)).split(".")[1] || "").length;
    var x = function (d) { return g.gauche + (Date.parse(d) - t0) / (t1 - t0 || 1) * (W - g.d - g.gauche); };
    var y = function (v) { return g.h + (max - v) * (H - g.h - g.b) / (max - min || 1); };
    var svg = "";

    // récessions (mois à 1 dans USREC), en bandes grises
    (o.recessions || []).forEach(function (r) {
      if (Date.parse(r.fin) < t0 || Date.parse(r.debut) > t1) return;
      var a = Math.max(x(r.debut), g.gauche), z = Math.min(x(r.fin), W - g.d);
      svg += '<rect class="kr-g-rec" x="' + a.toFixed(1) + '" y="' + g.h + '" width="' + Math.max(1.5, z - a).toFixed(1) +
        '" height="' + (H - g.h - g.b) + '"/>';
    });
    // grille et axe des valeurs
    for (var v = min; v <= max + pas / 2; v += pas) {
      var yy = y(v).toFixed(1);
      svg += '<line class="kr-g-grille" x1="' + g.gauche + '" x2="' + (W - g.d) + '" y1="' + yy + '" y2="' + yy + '"/>' +
        '<text class="kr-g-axe" x="' + (W - g.d + 6) + '" y="' + (+yy + 4) + '">' + nombre(v, dec, l) + (o.unite || "") + "</text>";
    }
    // axe du temps : des années rondes
    var a0 = new Date(t0).getUTCFullYear(), a1 = new Date(t1).getUTCFullYear(), ecart = a1 - a0;
    var tous = ecart > 40 ? 10 : ecart > 16 ? 5 : ecart > 6 ? 2 : 1;
    for (var an = Math.ceil(a0 / tous) * tous; an <= a1; an += tous) {
      var xx = x(an + "-01-01");
      if (xx < g.gauche + 12 || xx > W - g.d - 12) continue;
      svg += '<text class="kr-g-axe" x="' + xx.toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle">' + an + "</text>";
    }
    // lignes de repère
    (o.reperes || []).forEach(function (r) {
      var yy = y(r.v).toFixed(1);
      svg += '<line class="kr-g-repere" x1="' + g.gauche + '" x2="' + (W - g.d) + '" y1="' + yy + '" y2="' + yy + '"/>' +
        '<text class="kr-g-repere-t" x="' + (g.gauche + 6) + '" y="' + (+yy - 5) + '">' + echapper(r[l]) + "</text>";
    });
    // la courbe (la partie « à venir » en tirets)
    var auj = o.aujourdhui || "9999";
    var passe = pts.filter(function (p) { return p.d <= auj; }), futur = pts.filter(function (p) { return p.d >= (passe.length ? passe[passe.length - 1].d : "") ; });
    function chemin(l2) { return l2.map(function (p, i) { return (i ? "L" : "M") + x(p.d).toFixed(1) + " " + y(p.v).toFixed(1); }).join(" "); }
    svg += '<path class="kr-g-ligne" d="' + chemin(passe) + '"/>';
    if (futur.length > 1 && o.aujourdhui) svg += '<path class="kr-g-ligne kr-g-futur" d="' + chemin(futur) + '"/>';
    if (o.estimation) {   // la valeur estimée du jour, reliée à la dernière valeur officielle
      var der = passe[passe.length - 1];
      svg += '<path class="kr-g-ligne kr-g-futur" d="M' + x(der.d).toFixed(1) + " " + y(der.v).toFixed(1) + "L" +
        (W - g.d).toFixed(1) + " " + y(o.estimation.v).toFixed(1) + '"/>' +
        '<circle class="kr-g-fin" cx="' + (W - g.d).toFixed(1) + '" cy="' + y(o.estimation.v).toFixed(1) + '" r="4"/>';
    }
    var fin = passe[passe.length - 1];
    if (!o.estimation) svg += '<circle class="kr-g-fin" cx="' + x(fin.d).toFixed(1) + '" cy="' + y(fin.v).toFixed(1) + '" r="4"/>';
    svg += '<line class="kr-g-curseur" y1="' + g.h + '" y2="' + (H - g.b) + '" x1="0" x2="0" visibility="hidden"/>' +
      '<circle class="kr-g-point" r="4" cx="0" cy="0" visibility="hidden"/>';

    zone.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' +
      echapper(o.titre[l]) + '">' + svg + '</svg><div class="kr-g-bulle" hidden></div>';
    var s = zone.querySelector("svg"), cur = s.querySelector(".kr-g-curseur"), pt = s.querySelector(".kr-g-point"),
        bulle = zone.querySelector(".kr-g-bulle");
    function montrer(ev) {
      var r = s.getBoundingClientRect(), px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      var t = t0 + (px - g.gauche) / (W - g.d - g.gauche) * (t1 - t0), k = 0, best = Infinity;
      pts.forEach(function (p, i) { var e = Math.abs(Date.parse(p.d) - t); if (e < best) { best = e; k = i; } });
      var p = pts[k], cx = x(p.d), cy = y(p.v);
      cur.setAttribute("x1", cx); cur.setAttribute("x2", cx); pt.setAttribute("cx", cx); pt.setAttribute("cy", cy);
      cur.setAttribute("visibility", "visible"); pt.setAttribute("visibility", "visible");
      bulle.hidden = false;
      bulle.textContent = dateCourte(p.d, l, o.jour) + (l === "fr" ? " : " : ": ") + nombre(p.v, o.decimales, l) + (o.unite || "");
      bulle.style.left = Math.min(Math.max(cx - 80, 0), W - 180) + "px";
    }
    function cacher() { bulle.hidden = true; cur.setAttribute("visibility", "hidden"); pt.setAttribute("visibility", "hidden"); }
    s.addEventListener("mousemove", montrer); s.addEventListener("mouseleave", cacher);
    s.addEventListener("touchstart", montrer, { passive: true }); s.addEventListener("touchmove", montrer, { passive: true });
  }

  /* ------------------------------ données --------------------------------- */
  function recessions(usrec) {
    var r = [], en = null;
    usrec.forEach(function (p) {
      if (p.v >= 1 && !en) en = { debut: p.d };
      if (p.v < 1 && en) { en.fin = p.d; r.push(en); en = null; }
    });
    if (en) { en.fin = usrec[usrec.length - 1].d; r.push(en); }
    return r;
  }

  /* La dernière période où la courbe est restée inversée (moyenne du mois sous 0). */
  function derniereInversion(mois) {
    var fin = null, debut = null;
    for (var i = mois.length - 1; i >= 0; i--) {
      if (mois[i].v < 0) { if (!fin) fin = mois[i].d; debut = mois[i].d; }
      else if (fin) break;
    }
    return fin ? { debut: debut, fin: fin } : null;
  }

  /* La plus longue période d'inversion du graphique. */
  function plusLongueInversion(mois) {
    var best = null, en = null;
    mois.forEach(function (p, i) {
      if (p.v < 0) { if (!en) en = { debut: p.d, n: 0 }; en.n++; en.fin = p.d; }
      if ((p.v >= 0 || i === mois.length - 1) && en) { if (!best || en.n > best.n) best = en; en = null; }
    });
    return best;
  }

  function poser(id, html) { var el = document.getElementById(id); if (el) el.innerHTML = html; }

  /* ------------------------------ la page --------------------------------- */
  var D = {};   // toutes les séries, pour redessiner au changement de langue ou de largeur

  function demarrer() {
    if (!document.getElementById("kr-resume")) return;
    var depuis45 = "date=gte.1945-01-01&order=date.asc";
    Promise.all([
      ouVide(lire("NCBEILQ027S", depuis45)), ouVide(lire("TNWMVBSNNCB", depuis45)), ouVide(lire("GDP", depuis45)),
      ouVide(lire("T10Y3M@M")), ouRien(dernier("T10Y3M")), ouVide(lire("NYFED_PROB")), ouVide(lire("SAHMREALTIME")),
      ouVide(lire("BAA10Y@M")), ouRien(dernier("BAA10Y")), ouVide(lire("VIXCLS@M")), ouRien(dernier("VIXCLS")),
      ouVide(lire("STLFSI4@M")), ouRien(dernier("STLFSI4")), ouVide(lire("SP500@S")), ouRien(dernier("SP500")), ouVide(lire("USREC", depuis45))
    ]).then(function (r) {
      if (r.every(function (x) { return !x || !x.length && !x.d; })) throw new Error("aucune donnée");
      D = { equites: r[0], valeurNette: r[1], pib: r[2], courbe: r[3], courbeJour: r[4], nyfed: r[5], sahm: r[6],
            credit: r[7], creditJour: r[8], vix: r[9], vixJour: r[10], stress: r[11], stressJour: r[12],
            sp: r[13], spJour: r[14], usrec: r[15], rec: recessions(r[15]) };
      // le S&P 500 à la fin du dernier trimestre connu, pour estimer l'indicateur de Buffett d'aujourd'hui
      var dq = r[0][r[0].length - 1];
      if (!dq) return null;
      return ouVide(lire("SP500", "date=lte." + finTrimestre(dq.d) + "&order=date.desc&limit=1")).then(function (l) { D.spTrimestre = l[0]; });
    }).then(function () {
      calculer();
      afficher();
    }).catch(function (e) {
      if (window.console) console.warn("Brier-Labs, risque de krach :", e.message);
      poser("kr-resume", '<p class="kr-vide">' + b("The live data did not load. Refresh the page in a moment; some privacy tools block this connection.",
        "Les données en direct ne se sont pas chargées. Rechargez la page dans un instant ; certains bloqueurs coupent cette connexion.") + "</p>");
    });
  }

  var I = {};   // les indicateurs calculés (null quand la donnée manque encore)
  function calculer() {
    var morceaux = [calculerValeur, calculerRecession, calculerStress, calculerRecul];
    morceaux.forEach(function (f) { essayer(f); });
  }
  function calculerValeur() {
    I.buffett = I.q = null;
    if (D.equites.length < 40 || D.pib.length < 40) return;
    var pib = {}; D.pib.forEach(function (p) { pib[p.d] = p.v; });
    var nette = {}; D.valeurNette.forEach(function (p) { nette[p.d] = p.v; });
    // indicateur de Buffett : valeur boursière (M$) / PIB annualisé (G$), en %
    var buffett = D.equites.filter(function (p) { return pib[p.d]; }).map(function (p) { return { d: p.d, v: p.v / 1000 / pib[p.d] * 100 }; });
    var qT = D.equites.filter(function (p) { return nette[p.d]; }).map(function (p) { return { d: p.d, v: p.v / nette[p.d] }; });
    var der = buffett[buffett.length - 1];
    var est = null;
    if (D.spJour && D.spTrimestre && D.spJour.d > D.spTrimestre.d) est = { d: D.spJour.d, v: der.v * D.spJour.v / D.spTrimestre.v };
    var avant = buffett.slice(0, -1), record = plusHaut(avant);
    I.buffett = { serie: buffett, der: der, est: est, jour: est ? est.v : der.v, record: record, moy: moyenne(buffett) };
    I.buffett.rang = rang(buffett, I.buffett.jour);
    I.q = { serie: qT, der: qT[qT.length - 1], moy: moyenne(qT), record: plusHaut(qT.slice(0, -1)) };
    I.q.rang = rang(qT, I.q.der.v);
  }
  function calculerRecession() {
    I.courbe = essayer(function () { return D.courbeJour && D.courbe.length > 12 ? { serie: D.courbe, jour: D.courbeJour, inversion: derniereInversion(D.courbe), longue: plusLongueInversion(D.courbe) } : null; });
    I.nyfed = essayer(function () {
      if (D.nyfed.length < 12 || !D.usrec.length) return null;
      var mois60 = D.usrec.filter(function (p) { return p.d >= "1960-01-01"; });
      return { serie: D.nyfed, jour: D.nyfed[D.nyfed.length - 1],
               base: mois60.filter(function (p) { return p.v >= 1; }).length / (mois60.length || 1) * 100 };
    });
    I.sahm = D.sahm.length > 12 ? { serie: D.sahm, jour: D.sahm[D.sahm.length - 1] } : null;
  }
  function calculerStress() {
    I.credit = D.creditJour && D.credit.length > 12 ? { serie: D.credit, jour: D.creditJour, record: plusHaut(D.credit), rang: rang(D.credit, D.creditJour.v) } : null;
    I.vix = D.vixJour && D.vix.length > 12 ? { serie: D.vix, jour: D.vixJour, record: plusHaut(D.vix), rang: rang(D.vix, D.vixJour.v) } : null;
    I.stress = D.stressJour && D.stress.length > 12 ? { serie: D.stress, jour: D.stressJour, record: plusHaut(D.stress) } : null;
  }
  function calculerRecul() {
    // recul depuis le plus haut (S&P 500, chaque semaine ; FRED n'a que 10 ans)
    if (!D.spJour || D.sp.length < 12) { I.recul = null; return; }
    var sommet = 0, dd = D.sp.map(function (p) { sommet = Math.max(sommet, p.v); return { d: p.d, v: (p.v / sommet - 1) * 100 }; });
    var sommetJour = Math.max(sommet, D.spJour.v);
    I.recul = { serie: dd, jour: { d: D.spJour.d, v: (D.spJour.v / sommetJour - 1) * 100 }, pire: dd.reduce(function (m, p) { return !m || p.v < m.v ? p : m; }, null) };
  }

  /* Pour chaque indicateur : niveau, mots, valeur affichée, phrase « par rapport à son histoire ». */
  function lectures() {
    var L = {};
    essayer(function () {
      var bf = I.buffett;
      L.buffett = bf.jour >= bf.record.v
        ? { n: "alerte", en: "Highest on record", fr: "Le plus haut jamais vu" }
        : { n: niveauRang(bf.rang), en: bf.rang >= 90 ? "Very high" : bf.rang >= 70 ? "High" : bf.rang >= 30 ? "Average" : "Low",
            fr: bf.rang >= 90 ? "Très élevé" : bf.rang >= 70 ? "Élevé" : bf.rang >= 30 ? "Moyen" : "Bas" };
    });
    essayer(function () {
      var q = I.q;
      L.q = q.der.v >= q.record.v
        ? { n: "alerte", en: "Highest on record", fr: "Le plus haut jamais vu" }
        : { n: niveauRang(q.rang), en: q.rang >= 90 ? "Very high" : q.rang >= 70 ? "High" : q.rang >= 30 ? "Average" : "Low",
            fr: q.rang >= 90 ? "Très élevé" : q.rang >= 70 ? "Élevé" : q.rang >= 30 ? "Moyen" : "Bas" };
    });
    essayer(function () {
      var c = I.courbe.jour.v;
      L.courbe = c < 0 ? { n: "alerte", en: "Inverted", fr: "Inversée" } : c < 0.5 ? { n: "attention", en: "Nearly flat", fr: "Presque plate" }
        : { n: "calme", en: "Normal, not inverted", fr: "Normale, pas inversée" };
      // par rapport à la part des mois passés en récession depuis 1960 (environ un sur huit)
    });
    essayer(function () {
      var p = I.nyfed.jour.v, base = I.nyfed.base;
      L.nyfed = p >= 3 * base ? { n: "alerte", en: "High", fr: "Élevée" } : p >= 1.5 * base ? { n: "attention", en: "Above normal", fr: "Au-dessus de la normale" }
        : { n: "calme", en: "Close to normal", fr: "Proche de la normale" };
    });
    essayer(function () {
      var s = I.sahm.jour.v;
      L.sahm = s >= 0.5 ? { n: "alerte", en: "Triggered", fr: "Déclenchée" } : s >= 0.3 ? { n: "attention", en: "Rising", fr: "En hausse" }
        : { n: "calme", en: "Not triggered", fr: "Pas déclenchée" };
    });
    essayer(function () {
      var cr = I.credit.rang;
      L.credit = { n: niveauRang(cr), en: cr >= 90 ? "Very wide: stress" : cr >= 70 ? "Wide" : cr >= 30 ? "Normal" : "Narrow: calm",
                   fr: cr >= 90 ? "Très large : stress" : cr >= 70 ? "Large" : cr >= 30 ? "Normal" : "Étroit : calme" };
    });
    essayer(function () {
      var v = I.vix.jour.v;
      L.vix = v >= 30 ? { n: "alerte", en: "Fear", fr: "Peur" } : v >= 20 ? { n: "attention", en: "Nervous", fr: "Nervosité" }
        : { n: "calme", en: v < 15 ? "Calm" : "Normal", fr: v < 15 ? "Calme" : "Normal" };
    });
    essayer(function () {
      var st = I.stress.jour.v;
      L.stress = st >= 1 ? { n: "alerte", en: "High stress", fr: "Stress élevé" } : st >= 0 ? { n: "attention", en: "Above average", fr: "Au-dessus de la normale" }
        : { n: "calme", en: "Below average", fr: "Sous la normale" };
    });
    essayer(function () {
      var d = I.recul.jour.v;
      L.recul = d <= -20 ? { n: "alerte", en: "Bear market", fr: "Marché baissier" } : d <= -10 ? { n: "attention", en: "Correction", fr: "Correction" }
        : d <= -5 ? { n: "attention", en: "Pullback", fr: "Repli" } : { n: "calme", en: "Near its record", fr: "Près de son record" };
    });
    return L;
  }

  function afficher() {
    var l = langue(), L = lectures();
    var bf = I.buffett || {}, q = I.q || {}, c = I.courbe || {}, ny = I.nyfed || {}, sa = I.sahm || {}, cr = I.credit || {},
        vx = I.vix || {}, st = I.stress || {}, re = I.recul || {};

    // ----- le résumé du jour
    function ligne(ancre, nom, valeur, histoire, lec) {
      return "<tr><th scope=\"row\"><a href=\"#" + ancre + "\">" + nom + "</a></th><td class=\"kr-v\">" + valeur + "</td><td>" + histoire +
        "</td><td>" + lecture(lec.n, lec.en, lec.fr) + "</td></tr>";
    }
    function plusQue(r) { return deux(function (x) { return x === "fr" ? "plus haut que " + r + " % de l’historique" : "higher than " + r + "% of its history"; }); }
    var lignes = [
      function () { return ligne("buffett", b("Buffett indicator", "Indicateur de Buffett"), deux(function (x) { return pct(bf.jour, 0, x); }), plusQue(bf.rang), L.buffett); },
      function () { return ligne("q", b("Tobin’s Q", "Q de Tobin"), deux(function (x) { return nombre(q.der.v, 2, x); }), plusQue(q.rang), L.q); },
      function () { return ligne("courbe", b("Yield curve (10 years minus 3 months)", "Courbe des taux (10 ans moins 3 mois)"),
        deux(function (x) { return (c.jour.v > 0 ? "+" : "") + nombre(c.jour.v, 2, x) + " pt"; }),
        b("below 0 = inverted", "sous 0 = inversée"), L.courbe); },
      function () { return ligne("nyfed", b("Recession probability (New York Fed)", "Probabilité de récession (Fed de New York)"),
        deux(function (x) { return pct(ny.jour.v, 0, x); }),
        deux(function (x) { return (x === "fr" ? "pour " : "for ") + dateCourte(ny.jour.d, x); }), L.nyfed); },
      function () { return ligne("sahm", b("Sahm rule", "Règle de Sahm"), deux(function (x) { return nombre(sa.jour.v, 2, x) + " pt"; }),
        b("triggered at 0.50", "déclenchée à 0,50"), L.sahm); },
      function () { return ligne("credit", b("Corporate bond spread", "Écart des obligations de sociétés"), deux(function (x) { return nombre(cr.jour.v, 2, x) + " pt"; }), plusQue(cr.rang), L.credit); },
      function () { return ligne("vix", b("VIX, expected volatility", "VIX, volatilité attendue"), deux(function (x) { return nombre(vx.jour.v, 1, x); }), plusQue(vx.rang), L.vix); },
      function () { return ligne("stress", b("Financial stress (St. Louis Fed)", "Stress financier (Fed de St. Louis)"), deux(function (x) { return nombre(st.jour.v, 2, x); }),
        b("0 = normal", "0 = normal"), L.stress); },
      function () { return ligne("recul", b("S&amp;P 500 below its record", "S&amp;P 500 sous son record"), deux(function (x) { return pct(re.jour.v, 1, x); }),
        b("−10% correction, −20% bear market", "−10 % correction, −20 % marché baissier"), L.recul); }
    ].map(essayer).filter(Boolean).join("");

    // la phrase en tête : trois familles, chacune résumée par son signal le plus fort
    function pire(liste) {
      liste = liste.filter(Boolean).map(function (x) { return x.n; });
      if (!liste.length) return null;
      return liste.indexOf("alerte") >= 0 ? "alerte" : liste.indexOf("attention") >= 0 ? "attention" : "calme";
    }
    var fVal = pire([L.buffett, L.q]), fRec = pire([L.courbe, L.nyfed, L.sahm]), fStr = pire([L.credit, L.vix, L.stress]);
    var mots = {
      val: { alerte: ["Stocks are very expensive by historical standards", "Les actions sont très chères au regard de l’histoire"],
             attention: ["Stocks are expensive by historical standards", "Les actions sont chères au regard de l’histoire"],
             calme: ["Stocks are not expensive by historical standards", "Les actions ne sont pas chères au regard de l’histoire"] },
      rec: { alerte: ["at least one recession signal is flashing", "au moins un signal de récession clignote"],
             attention: ["recession signals are mixed", "les signaux de récession sont partagés"],
             calme: ["recession signals are calm", "les signaux de récession sont calmes"] },
      str: { alerte: ["markets show stress", "les marchés montrent du stress"],
             attention: ["markets show some nervousness", "les marchés montrent un peu de nervosité"],
             calme: ["markets show little stress", "les marchés montrent peu de stress"] }
    };
    var parts = [["val", fVal], ["rec", fRec], ["str", fStr]].filter(function (x) { return x[1]; });
    function majuscule(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
    var phrase = parts.length ? b(majuscule(parts.map(function (x) { return mots[x[0]][x[1]][0]; }).join("; ")) + ".",
                                  majuscule(parts.map(function (x) { return mots[x[0]][x[1]][1]; }).join(" ; ")) + ".") : "";
    if (!lignes) {
      poser("kr-resume", '<p class="kr-attente">' + b("The indicators are not available yet: they arrive with the next data update.",
        "Les indicateurs ne sont pas encore disponibles : ils arrivent avec la prochaine mise à jour des données.") + "</p>");
    } else poser("kr-resume",
      '<p class="kr-phrase">' + phrase + "</p>" +
      '<div class="kr-table-wrap"><table class="kr-table"><thead><tr><th scope="col">' + b("Indicator", "Indicateur") + '</th><th scope="col">' +
      b("Today", "Aujourd’hui") + '</th><th scope="col">' + b("Compared with its history", "Par rapport à son histoire") + '</th><th scope="col">' +
      b("Reading", "Lecture") + "</th></tr></thead><tbody>" + lignes + "</tbody></table></div>" +
      (I.buffett && I.recul ? '<p class="kr-maj">' + deux(function (x) {
        return (x === "fr" ? "Données les plus récentes : S&P 500 et taux au " : "Latest data: S&P 500 and rates as of ") + dateCourte(re.jour.d, x, true) +
          (x === "fr" ? " ; valeur boursière des sociétés et PIB à la fin de " : "; corporate market value and GDP at the end of ") +
          dateCourte(finTrimestre(bf.der.d), x) + ".";
      }) + "</p>" : ""));

    // ----- chaque indicateur : valeur, lecture, graphique
    function tete(id, valeur, lec, detail) {
      poser(id + "-v", '<span class="kr-grand">' + valeur + "</span> " + lecture(lec.n, lec.en, lec.fr) + (detail ? '<span class="kr-detail">' + detail + "</span>" : ""));
    }
    essayer(function () {
      tete("buffett", deux(function (x) { return pct(bf.jour, 0, x); }), L.buffett, deux(function (x) {
        return (bf.est ? (x === "fr" ? "Estimation du jour : le dernier chiffre officiel (" + pct(bf.der.v, 0, x) + " à la fin de " + dateCourte(finTrimestre(bf.der.d), x) +
          "), suivi depuis avec le S&P 500. " : "Today’s estimate: the last official figure (" + pct(bf.der.v, 0, x) + " at the end of " + dateCourte(finTrimestre(bf.der.d), x) +
          "), moved since with the S&P 500. ") : "") +
          (x === "fr" ? "Moyenne depuis 1945 : " + pct(bf.moy, 0, x) + ". Plus haut avant le dernier chiffre : " + pct(bf.record.v, 0, x) + " (" + dateCourte(finTrimestre(bf.record.d), x) + ")."
                      : "Average since 1945: " + pct(bf.moy, 0, x) + ". Highest before the latest figure: " + pct(bf.record.v, 0, x) + " (" + dateCourte(finTrimestre(bf.record.d), x) + ").");
      }));
    });
    essayer(function () {
      tete("q", deux(function (x) { return nombre(q.der.v, 2, x); }), L.q, deux(function (x) {
        return x === "fr" ? "À la fin de " + dateCourte(finTrimestre(q.der.d), x) + ". Moyenne depuis 1945 : " + nombre(q.moy, 2, x) + ". Au-dessus de 1, la Bourse vaut plus que ce que coûterait reconstruire les actifs des sociétés."
                          : "At the end of " + dateCourte(finTrimestre(q.der.d), x) + ". Average since 1945: " + nombre(q.moy, 2, x) + ". Above 1, the market values companies at more than it would cost to rebuild their assets.";
      }));
    });
    essayer(function () {
      tete("courbe", deux(function (x) { return (c.jour.v > 0 ? "+" : "") + nombre(c.jour.v, 2, x) + " pt"; }), L.courbe, deux(function (x) {
        var inv = c.inversion, t = x === "fr" ? "Au " + dateCourte(c.jour.d, x, true) + "." : "As of " + dateCourte(c.jour.d, x, true) + ".";
        function suivie(per) { return D.rec.some(function (r) { return r.debut >= per.debut; }); }
        if (inv) {
          t += x === "fr" ? " Dernière inversion (moyenne du mois sous 0) : de " + dateCourte(inv.debut, x) + " à " + dateCourte(inv.fin, x) + (suivie(inv) ? "." : ", sans récession enregistrée depuis.")
                          : " Last inversion (monthly average below 0): from " + dateCourte(inv.debut, x) + " to " + dateCourte(inv.fin, x) + (suivie(inv) ? "." : ", with no recession recorded since.");
        }
        var lg = c.longue;
        if (lg && (!inv || lg.debut !== inv.debut)) {
          t += x === "fr" ? " La plus longue depuis 1982 : " + lg.n + " mois, de " + dateCourte(lg.debut, x) + " à " + dateCourte(lg.fin, x) + (suivie(lg) ? ", suivie d’une récession." : ", sans récession enregistrée depuis.")
                          : " The longest since 1982: " + lg.n + " months, from " + dateCourte(lg.debut, x) + " to " + dateCourte(lg.fin, x) + (suivie(lg) ? ", followed by a recession." : ", with no recession recorded since.");
        }
        return t;
      }));
    });
    essayer(function () {
      tete("nyfed", deux(function (x) { return pct(ny.jour.v, 0, x); }), L.nyfed, deux(function (x) {
        return x === "fr" ? "Probabilité que les États-Unis soient en récession en " + dateCourte(ny.jour.d, x) + ", calculée par la Fed de New York à partir de la pente des taux douze mois plus tôt. Pour comparer : depuis 1960, les États-Unis ont été en récession " + pct(ny.base, 0, x) + " des mois."
                          : "Chance that the US is in recession in " + dateCourte(ny.jour.d, x) + ", computed by the New York Fed from the slope of the yield curve twelve months earlier. For comparison: since 1960, the US has been in recession in " + pct(ny.base, 0, x) + " of months.";
      }));
    });
    essayer(function () {
      tete("sahm", deux(function (x) { return nombre(sa.jour.v, 2, x) + " pt"; }), L.sahm, deux(function (x) {
        return x === "fr" ? "Chiffre de " + dateCourte(sa.jour.d, x) + ". La règle se déclenche à 0,50." : "Figure for " + dateCourte(sa.jour.d, x) + ". The rule triggers at 0.50.";
      }));
    });
    essayer(function () {
      tete("credit", deux(function (x) { return nombre(cr.jour.v, 2, x) + " pt"; }), L.credit, deux(function (x) {
        return x === "fr" ? "Au " + dateCourte(cr.jour.d, x, true) + ". Plus haut moyenne mensuelle depuis 1986 : " + nombre(cr.record.v, 2, x) + " pt (" + dateCourte(cr.record.d, x) + ")."
                          : "As of " + dateCourte(cr.jour.d, x, true) + ". Highest monthly average since 1986: " + nombre(cr.record.v, 2, x) + " pt (" + dateCourte(cr.record.d, x) + ").";
      }));
    });
    essayer(function () {
      tete("vix", deux(function (x) { return nombre(vx.jour.v, 1, x); }), L.vix, deux(function (x) {
        return x === "fr" ? "Au " + dateCourte(vx.jour.d, x, true) + ". Plus haute moyenne mensuelle depuis 1990 : " + nombre(vx.record.v, 1, x) + " (" + dateCourte(vx.record.d, x) + ")."
                          : "As of " + dateCourte(vx.jour.d, x, true) + ". Highest monthly average since 1990: " + nombre(vx.record.v, 1, x) + " (" + dateCourte(vx.record.d, x) + ").";
      }));
    });
    essayer(function () {
      tete("stress", deux(function (x) { return nombre(st.jour.v, 2, x); }), L.stress, deux(function (x) {
        return x === "fr" ? "Semaine du " + dateCourte(st.jour.d, x, true) + ". Plus haute moyenne mensuelle depuis 1994 : " + nombre(st.record.v, 2, x) + " (" + dateCourte(st.record.d, x) + ")."
                          : "Week of " + dateCourte(st.jour.d, x, true) + ". Highest monthly average since 1994: " + nombre(st.record.v, 2, x) + " (" + dateCourte(st.record.d, x) + ").";
      }));
    });
    essayer(function () {
      tete("recul", deux(function (x) { return pct(re.jour.v, 1, x); }), L.recul, deux(function (x) {
        return x === "fr" ? "Au " + dateCourte(re.jour.d, x, true) + ". Pire recul des dix dernières années (en fin de semaine) : " + pct(re.pire.v, 0, x) + " (" + dateCourte(re.pire.d, x) + ")."
                          : "As of " + dateCourte(re.jour.d, x, true) + ". Worst fall of the last ten years (weekly closes): " + pct(re.pire.v, 0, x) + " (" + dateCourte(re.pire.d, x) + ").";
      }));
    });
    ["buffett", "q", "courbe", "nyfed", "sahm", "credit", "vix", "stress", "recul"].forEach(function (id) {
      if (!I[id]) poser(id + "-v", '<span class="kr-attente">' + b("Data not available yet: it arrives with the next update.",
        "Données pas encore disponibles : elles arrivent avec la prochaine mise à jour.") + "</span>");
    });
    dessiner();
  }

  function dessiner() {
    if (!D.usrec) return;
    var auj = new Date().toISOString().slice(0, 10);
    function g(id, o) { var z = document.querySelector("#" + id + " .kr-graph-zone"); if (z) graphique(z, o); }
    essayer(function () {
      g("buffett", { points: I.buffett.serie, est: null, estimation: I.buffett.est, recessions: D.rec, unite: "\u202f%", decimales: 0,
        reperes: [{ v: I.buffett.moy, en: "average since 1945", fr: "moyenne depuis 1945" }],
        titre: { en: "Market value of US companies as a share of GDP, since 1945", fr: "Valeur boursière des sociétés américaines en part du PIB, depuis 1945" } });
    });
    essayer(function () {
      g("q", { points: I.q.serie, recessions: D.rec, decimales: 2,
        reperes: [{ v: 1, en: "1: market value = cost to rebuild", fr: "1 : valeur en Bourse = coût de reconstruction" }],
        titre: { en: "Tobin’s Q, US non-financial companies, since 1945", fr: "Q de Tobin, sociétés non financières américaines, depuis 1945" } });
    });
    essayer(function () {
      g("courbe", { points: I.courbe.serie, recessions: D.rec, decimales: 2, unite: " pt",
        reperes: [{ v: 0, en: "below 0: inverted", fr: "sous 0 : inversée" }],
        titre: { en: "10-year minus 3-month Treasury yield, monthly average, since 1982", fr: "Taux à 10 ans moins taux à 3 mois, moyenne mensuelle, depuis 1982" } });
    });
    essayer(function () {
      g("nyfed", { points: I.nyfed.serie, recessions: D.rec, decimales: 0, unite: "\u202f%", aujourdhui: auj,
        titre: { en: "New York Fed: chance of recession twelve months ahead, since 1960", fr: "Fed de New York : probabilité de récession douze mois plus tard, depuis 1960" } });
    });
    essayer(function () {
      g("sahm", { points: I.sahm.serie, recessions: D.rec, decimales: 2, unite: " pt",
        reperes: [{ v: 0.5, en: "0.50: rule triggered", fr: "0,50 : règle déclenchée" }],
        titre: { en: "Real-time Sahm rule, since 1959", fr: "Règle de Sahm en temps réel, depuis 1959" } });
    });
    essayer(function () {
      g("credit", { points: I.credit.serie, recessions: D.rec, decimales: 2, unite: " pt",
        titre: { en: "Baa corporate bond yield minus 10-year Treasury, monthly average, since 1986", fr: "Obligations de sociétés Baa moins taux à 10 ans, moyenne mensuelle, depuis 1986" } });
    });
    essayer(function () {
      g("vix", { points: I.vix.serie, recessions: D.rec, decimales: 1,
        reperes: [{ v: 30, en: "30: fear", fr: "30 : peur" }],
        titre: { en: "VIX, monthly average, since 1990", fr: "VIX, moyenne mensuelle, depuis 1990" } });
    });
    essayer(function () {
      g("stress", { points: I.stress.serie, recessions: D.rec, decimales: 2,
        reperes: [{ v: 0, en: "0: normal", fr: "0 : normal" }],
        titre: { en: "St. Louis Fed Financial Stress Index, monthly average, since 1994", fr: "Indice de stress financier de la Fed de St. Louis, moyenne mensuelle, depuis 1994" } });
    });
    essayer(function () {
      g("recul", { points: I.recul.serie, recessions: D.rec, decimales: 1, unite: "\u202f%", jour: true,
        reperes: [{ v: -10, en: "−10%: correction", fr: "−10 % : correction" }, { v: -20, en: "−20%: bear market", fr: "−20 % : marché baissier" }],
        titre: { en: "S&P 500 below its highest close so far, weekly, last ten years", fr: "S&P 500 sous sa plus haute clôture, chaque semaine, dix dernières années" } });
    });
  }

  // Changement de langue : le texte suit seul (lang), les graphiques sont redessinés.
  new MutationObserver(function () { dessiner(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  var minuterie;
  window.addEventListener("resize", function () { clearTimeout(minuterie); minuterie = setTimeout(dessiner, 200); });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
