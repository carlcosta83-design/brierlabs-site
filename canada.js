/* ==========================================================================
   État macro du Canada / Canada Macro State

   Lit dans Supabase (clé publishable de config.js, lecture seule) :
     canada_calendrier   les prochaines publications
     canada_previsions   les prévisions, enregistrées la veille de chaque
                         publication (la base refuse tout ajout tardif et
                         toute modification)
     canada_scores       prévisions + résultats + score de Brier (vue)
     canada_lecons       le bilan de l'IA après chaque publication

   Les deux langues sont écrites côte à côte (<span lang>), le bouton FR/EN
   de site.js masque l'autre.
   ========================================================================== */
(function () {
  "use strict";

  var QUESTIONS = {
    emploi: { en: "Jobs", fr: "Emploi", qen: "Unemployment rate vs the previous month", qfr: "Taux de chômage par rapport au mois précédent",
      issues: [["higher", "en hausse"], ["unchanged", "inchangé"], ["lower", "en baisse"]] },
    inflation: { en: "Inflation", fr: "Inflation", qen: "Annual CPI inflation vs the previous month", qfr: "Inflation annuelle (IPC) par rapport au mois précédent",
      issues: [["higher", "plus haute"], ["same", "identique"], ["lower", "plus basse"]] },
    pib: { en: "Growth", fr: "Croissance", qen: "Monthly change in real GDP", qfr: "Variation mensuelle du PIB réel",
      issues: [["positive", "positive"], ["flat", "nulle"], ["negative", "négative"]] },
    taux: { en: "Interest rates", fr: "Taux d’intérêt", qen: "Bank of Canada decision", qfr: "Décision de la Banque du Canada",
      issues: [["raise", "hausse"], ["hold", "maintien"], ["cut", "baisse"]] }
  };
  var VERSIONS = [
    ["modele", "Model alone", "Modèle seul"],
    ["ia_sans_lecons", "AI without track record", "IA sans bilan"],
    ["ia_avec_lecons", "AI with track record", "IA avec bilan"],
    ["debat", "Debate", "Débat"]
  ];
  var POS = { haut: 0, milieu: 1, bas: 2 };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function typoFr(s) { return String(s).replace(/ ([:;?!%])/g, "\u00a0$1"); }
  function b(en, fr) { return '<span lang="en">' + en + '</span><span lang="fr">' + (fr == null ? en : fr) + "</span>"; }
  function bt(en, fr) { return b(esc(en), typoFr(esc(fr == null ? en : fr))); }
  function pct(x) { return b(Math.round(x * 100) + "%", Math.round(x * 100) + "\u00a0%"); }
  function nb(x, d) {
    if (x == null) return "";
    return b(Number(x).toFixed(d), Number(x).toFixed(d).replace(".", ","));
  }

  var MOIS = {
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
  };
  function jour(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
    if (!m) return esc(s);
    return b(MOIS.en[+m[2] - 1] + " " + +m[3] + ", " + m[1], (+m[3] === 1 ? "1er" : +m[3]) + " " + MOIS.fr[+m[2] - 1] + " " + m[1]);
  }
  function reference(q, ref) {
    if (q === "taux") return jour(ref);
    var m = /^(\d{4})-(\d{2})$/.exec(ref || "");
    return m ? b(MOIS.en[+m[2] - 1] + " " + m[1], MOIS.fr[+m[2] - 1] + " " + m[1]) : esc(ref);
  }
  function titre(q) { return bt(QUESTIONS[q].en, QUESTIONS[q].fr); }
  function issueNom(q, position) { var i = QUESTIONS[q].issues[POS[position]]; return bt(i[0], i[1]); }

  /* ------------------------------ données ------------------------------ */

  function racine() { return String(SUPABASE_URL).trim().replace(/\/+$/, "").replace(/\/rest(\/v1)?$/, ""); }
  function lire(table, params) {
    return fetch(racine() + "/rest/v1/" + table + "?" + params, { headers: { apikey: SUPABASE_PUBLIC_KEY } })
      .then(function (r) { if (!r.ok) throw new Error(table + " " + r.status); return r.json(); });
  }
  function configOk() {
    if (typeof SUPABASE_URL === "undefined" || typeof SUPABASE_PUBLIC_KEY === "undefined") return false;
    if (String(SUPABASE_PUBLIC_KEY).indexOf("sb_secret_") === 0) return false; // jamais de clé secrète dans une page
    return !!SUPABASE_URL && !!SUPABASE_PUBLIC_KEY;
  }

  /* ------------------------------ rendu ------------------------------ */

  function tableauProbas(q, lignes, resultat) {
    var issues = QUESTIONS[q].issues;
    var tete = "<tr><th scope=\"col\">" + b("Version", "Version") + "</th>" + issues.map(function (i, k) {
      var gagnant = resultat && POS[resultat.position] === k;
      return '<th scope="col" class="cm-num' + (gagnant ? " cm-sorti" : "") + '">' + bt(i[0], i[1]) + "</th>";
    }).join("") + (resultat ? '<th scope="col" class="cm-num">' + b("Brier", "Brier") + "</th>" : "") + "</tr>";
    var corps = VERSIONS.map(function (v) {
      var l = lignes[v[0]];
      if (!l) return "";
      var p = [Number(l.p_haut), Number(l.p_milieu), Number(l.p_bas)];
      var max = Math.max.apply(null, p);
      return "<tr><th scope=\"row\">" + bt(v[1], v[2]) + "</th>" + p.map(function (x) {
        return '<td class="cm-num' + (x === max ? " cm-fort" : "") + '">' + pct(x) + "</td>";
      }).join("") + (resultat ? '<td class="cm-num">' + (l.brier != null ? nb(l.brier, 3) : "") + "</td>" : "") + "</tr>";
    }).join("");
    return '<div class="cm-defile"><table class="cm-table"><thead>' + tete + "</thead><tbody>" + corps + "</tbody></table></div>";
  }

  function carteAvenir(groupe) {
    var q = groupe.question, debat = groupe.lignes.debat, d = debat ? debat.details || {} : {};
    var html = '<article class="cm-carte"><p class="cm-quand">' + b("Release: ", "Publication\u00a0: ") + jour(groupe.date_publication) +
      (q === "taux" ? b(", 9:45 ET", ", 9 h 45 HE") : b(", 8:30 ET", ", 8 h 30 HE")) + "</p>" +
      "<h3>" + titre(q) + ' <span class="cm-ref">' + reference(q, groupe.reference) + "</span></h3>" +
      '<p class="cm-question">' + bt(QUESTIONS[q].qen, QUESTIONS[q].qfr) + "</p>";
    if (d.resume_en) html += '<p class="cm-resume">' + bt(d.resume_en, d.resume_fr || d.resume_en) + "</p>";
    html += tableauProbas(q, groupe.lignes, null);
    var enr = groupe.lignes.modele || debat;
    if (enr && enr.enregistre_le) {
      html += '<p class="cm-horodatage">' + b("Recorded ", "Enregistrée le ") + jour(enr.enregistre_le) + "</p>";
    }
    if (d.deplacements && d.deplacements.length) {
      html += '<details class="cm-plus"><summary>' + b("Why the judge moved away from the model", "Pourquoi le juge s’écarte du modèle") +
        "</summary><ul>" + d.deplacements.map(function (m) {
          return "<li>" + esc(m.outcome) + " " + (m.change_points > 0 ? "+" : "") + Math.round(m.change_points) + b(" pts: ", " pts\u00a0: ") + esc(m.reason) + "</li>";
        }).join("") + '</ul><p class="cm-note">' + b("In English, as written by the AI.", "En anglais, tel qu’écrit par l’IA.") + "</p></details>";
    }
    var pl = d.plaidoiries || {};
    if (pl.haussier || pl.baissier) {
      html += '<details class="cm-plus"><summary>' + b("The two arguments", "Les deux plaidoiries") + "</summary>" +
        [["haussier", "Upside advocate", "Plaidoirie vers le haut"], ["baissier", "Downside advocate", "Plaidoirie vers le bas"]].map(function (c) {
          return pl[c[0]] ? "<h4>" + bt(c[1], c[2]) + "</h4><p>" + esc(pl[c[0]].argument) + "</p>" : "";
        }).join("") + '<p class="cm-note">' + b("In English, as written by the AI.", "En anglais, tel qu’écrit par l’IA.") + "</p></details>";
    }
    return html + "</article>";
  }

  function grouper(lignes) {
    var g = {};
    lignes.forEach(function (l) {
      var k = l.question + "|" + l.reference;
      g[k] = g[k] || { question: l.question, reference: l.reference, date_publication: l.date_publication, lignes: {} };
      g[k].lignes[l.version] = l;
      if (l.position) g[k].resultat = { position: l.position, valeur: l.valeur };
    });
    return Object.keys(g).map(function (k) { return g[k]; });
  }

  function aVenir(previsions, notees, calendrier) {
    var dejaNotees = {};
    notees.forEach(function (s) { dejaNotees[s.question + "|" + s.reference] = 1; });
    var ouvertes = grouper(previsions.filter(function (p) { return !dejaNotees[p.question + "|" + p.reference]; }))
      .sort(function (a, c) { return a.date_publication < c.date_publication ? -1 : 1; });
    var zone = document.getElementById("cm-avenir");
    var prochaines = calendrier.filter(function (c) {
      return !ouvertes.some(function (o) { return o.question === c.evenement && o.date_publication === c.date_publication; });
    }).slice(0, 4);
    var html = ouvertes.map(carteAvenir).join("");
    if (!ouvertes.length) {
      html += '<p class="cm-vide">' + b("No forecast is waiting for its release right now. Each one is recorded the evening before the release.",
        "Aucune prévision n’attend sa publication pour l’instant. Chacune est enregistrée la veille au soir.") + "</p>";
    }
    if (prochaines.length) {
      html += '<h3 class="cm-sous">' + b("Next releases", "Prochaines publications") + '</h3><ul class="cm-calendrier">' +
        prochaines.map(function (c) {
          var ref = c.evenement === "taux" ? "" : " · " + reference(c.evenement, c.periode_reference);
          return "<li><span>" + jour(c.date_publication) + "</span><span>" + titre(c.evenement) + ref + "</span></li>";
        }).join("") + "</ul>";
    }
    zone.innerHTML = html;
  }

  function releve(notees) {
    var zone = document.getElementById("cm-releve");
    if (!notees.length) {
      zone.innerHTML = '<p class="cm-vide">' + b("No forecast has been scored yet. Results appear here on the morning of each release.",
        "Aucune prévision n’a encore été notée. Les résultats apparaissent ici le matin de chaque publication.") + "</p>";
      return;
    }
    var moy = VERSIONS.map(function (v) {
      var s = notees.filter(function (n) { return n.version === v[0] && n.brier != null; });
      var m = s.length ? s.reduce(function (a, n) { return a + Number(n.brier); }, 0) / s.length : null;
      return { v: v, n: s.length, m: m };
    });
    var meilleur = Math.min.apply(null, moy.filter(function (x) { return x.m != null; }).map(function (x) { return x.m; }));
    var html = '<div class="cm-defile"><table class="cm-table cm-synthese"><thead><tr><th scope="col">' + b("Version", "Version") +
      '</th><th scope="col" class="cm-num">' + b("Forecasts scored", "Prévisions notées") + '</th><th scope="col" class="cm-num">' +
      b("Average Brier score", "Score de Brier moyen") + "</th></tr></thead><tbody>" + moy.map(function (x) {
        return "<tr><th scope=\"row\">" + bt(x.v[1], x.v[2]) + '</th><td class="cm-num">' + x.n + '</td><td class="cm-num' +
          (x.m === meilleur ? " cm-fort" : "") + '">' + (x.m != null ? nb(x.m, 3) : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="cm-note">' + b("Lower is better. 0 is a perfect forecast; giving one third to each outcome always scores 0.667.",
        "Plus bas = mieux. 0 est une prévision parfaite ; donner un tiers à chaque issue vaut toujours 0,667.") + "</p>";
    html += grouper(notees).sort(function (a, c) { return a.date_publication < c.date_publication ? 1 : -1; }).map(function (g) {
      return '<article class="cm-carte cm-notee"><p class="cm-quand">' + jour(g.date_publication) + "</p><h3>" + titre(g.question) +
        ' <span class="cm-ref">' + reference(g.question, g.reference) + "</span></h3>" +
        '<p class="cm-resultat">' + b("Result: ", "Résultat\u00a0: ") + "<strong>" + issueNom(g.question, g.resultat.position) + "</strong>" +
        (g.resultat.valeur != null ? " (" + nb(g.resultat.valeur, g.question === "taux" ? 2 : 1) + (g.question === "taux" ? " %" : "") + ")" : "") +
        "</p>" + tableauProbas(g.question, g.lignes, g.resultat) + "</article>";
    }).join("");
    zone.innerHTML = html;
  }

  function lecons(liste) {
    var zone = document.getElementById("cm-lecons");
    if (!liste.length) {
      zone.innerHTML = '<p class="cm-vide">' + b("The first lesson will be written after the first scored release.",
        "La première leçon sera écrite après la première publication notée.") + "</p>";
      return;
    }
    zone.innerHTML = liste.map(function (l) {
      return '<article class="cm-lecon"><p class="cm-quand">' + titre(l.question) + " · " + reference(l.question, l.reference) +
        (l.statut === "approuvee" ? ' <span class="cm-badge">' + b("Now a standing rule", "Devenue une règle") + "</span>" : "") + "</p>" +
        '<p class="cm-lecon-texte">' + bt(l.lecon_en, l.lecon_fr || l.lecon_en) + "</p>" +
        '<dl class="cm-bilan">' +
        "<div><dt>" + b("Right", "Juste") + "</dt><dd>" + bt(l.juste_en, l.juste_fr || l.juste_en) + "</dd></div>" +
        "<div><dt>" + b("Wrong", "Faux") + "</dt><dd>" + bt(l.faux_en, l.faux_fr || l.faux_en) + "</dd></div>" +
        "<div><dt>" + b("Why", "Pourquoi") + "</dt><dd>" + bt(l.pourquoi_en, l.pourquoi_fr || l.pourquoi_en) + "</dd></div>" +
        "</dl></article>";
    }).join("");
  }

  /* ------------------------------ bandeau ------------------------------ */
  /* Une carte par question : la dernière prévision enregistrée (celle du
     débat, sinon le modèle), notée si le résultat est sorti. Sans prévision
     encore, la carte dit quand la première sera enregistrée. */

  var MOIS_COURT = {
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    fr: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
  };
  var SUJET = { emploi: ["unemployment", "Chômage"], inflation: ["CPI", "IPC"], pib: ["GDP", "PIB"] };
  var ETATS = { notee: ["Scored", "Notée"], attente: ["Waiting", "En attente"], avenir: ["Upcoming", "À venir"] };

  function jourCourt(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
    if (!m) return esc(s);
    return '<span class="cmh-date">' + b(MOIS_COURT.en[+m[2] - 1] + " " + +m[3], (+m[3] === 1 ? "1er" : +m[3]) + "\u00a0" + MOIS_COURT.fr[+m[2] - 1]) + "</span>";
  }
  function veille(s) {
    var d = new Date(String(s).slice(0, 10) + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  function maj(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function probas(l) { return [Number(l.p_haut), Number(l.p_milieu), Number(l.p_bas)]; }
  function enTete(p) { var t = 0; p.forEach(function (x, i) { if (x > p[t]) t = i; }); return t; }
  // pourcentages entiers qui font 100 (plus grands restes)
  function arrondis(p) {
    var r = p.map(function (x) { return Math.floor(x * 100); });
    var manque = 100 - r.reduce(function (a, x) { return a + x; }, 0);
    p.map(function (x, i) { return { i: i, f: x * 100 - r[i] }; })
      .sort(function (a, c) { return c.f - a.f; })
      .slice(0, Math.max(0, manque)).forEach(function (o) { r[o.i] += 1; });
    return r;
  }
  function pc(n) { return b(n + "%", n + "\u00a0%"); }

  function objet(q, ref, date) {
    if (q === "taux") return b("Bank of Canada decision, ", "Décision de la Banque du Canada, ") + jourCourt(date);
    var m = /^(\d{4})-(\d{2})$/.exec(ref || ""), en = SUJET[q][0], fr = SUJET[q][1];
    if (m) {
      var mois = MOIS.fr[+m[2] - 1];
      en = MOIS.en[+m[2] - 1] + " " + en;
      fr = fr + (/^[aeiouéè]/.test(mois) ? " d’" : " de ") + mois;
    }
    return b(esc(en) + ", out\u00a0", esc(fr) + ", publié le\u00a0") + jourCourt(date);
  }

  function pastille(etat) {
    var forme = etat === "notee" ? '<circle cx="5" cy="5" r="4" fill="currentColor"></circle>'
      : etat === "attente" ? '<circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" stroke-width="1.5"></circle>'
      : '<circle cx="5" cy="5" r="3.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 1.6"></circle>';
    return '<span class="cmh-etat cmh-etat-' + etat + '"><svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10">' +
      forme + "</svg>" + bt(ETATS[etat][0], ETATS[etat][1]) + "</span>";
  }

  function carteBandeau(q, g, notes, prochaine) {
    var issues = QUESTIONS[q].issues;
    var etat = !g ? "avenir" : notes ? "notee" : "attente";
    var html = '<article class="cmh-carte"><div class="cmh-tete"><h2>' + titre(q) + "</h2>" + pastille(etat) + "</div>";

    if (!g) {
      var quand = prochaine && prochaine.date_publication;
      html += '<p class="cmh-objet">' + (quand ? objet(q, prochaine.periode_reference, quand) : bt(QUESTIONS[q].qen, QUESTIONS[q].qfr)) + "</p>" +
        '<p class="cmh-appel-vide">' + b("Not forecast yet", "Pas encore prévue") + "</p>" +
        '<div class="cmh-repere" aria-hidden="true"></div><div class="cmh-barre-vide" aria-hidden="true"></div>' +
        '<p class="cmh-statut">' + (quand
          ? b("To be recorded ", "Sera enregistrée le ") + jourCourt(veille(quand)) +
            (q === "taux" ? b(" after 5 pm ET, the evening before the decision.", " après 17\u00a0h (HE), la veille de la décision.")
                          : b(" after 5 pm ET, the evening before the release.", " après 17\u00a0h (HE), la veille de la publication."))
          : b("To be recorded the evening before the next release.", "Sera enregistrée la veille de la prochaine publication.")) + "</p>";
      return html + "</article>";
    }

    var principale = g.lignes.debat || g.lignes.modele;
    var p = probas(principale), r = arrondis(p), t = enTete(p);
    var une = notes ? notes[principale.version] || notes[Object.keys(notes)[0]] : null;
    var sortie = une ? POS[une.position] : -1;

    html += '<p class="cmh-objet">' + objet(q, g.reference, g.date_publication) + "</p>" +
      '<p class="cmh-appel"><span class="cmh-mot">' + bt(maj(issues[t][0]), maj(issues[t][1])) + '</span><span class="cmh-pct">' + pc(r[t]) + "</span></p>" +
      '<div class="cmh-repere" aria-hidden="true">' + r.map(function (x, i) {
        return '<span style="flex:' + Math.max(x, 1) + ' 1 0px">' + (i === sortie ? '<span class="cmh-sortie">' + b("Result", "Résultat") + "</span>" : "") + "</span>";
      }).join("") + "</div>" +
      '<div class="cmh-barre" aria-hidden="true">' + r.map(function (x, i) {
        return '<span' + (i === t ? ' class="cmh-fort"' : "") + ' style="flex:' + Math.max(x, 1) + ' 1 0px"></span>';
      }).join("") + "</div>" +
      '<p class="cmh-legende">' + issues.map(function (is, i) {
        return "<span>" + bt(is[0], is[1]) + " " + r[i] + "</span>";
      }).join("") + "</p>";

    if (g.lignes.debat && g.lignes.modele) {
      var pm = probas(g.lignes.modele), rm = arrondis(pm), tm = enTete(pm);
      html += '<p class="cmh-modele">' + b("Model alone: ", "Modèle seul\u00a0: ") + bt(issues[tm][0], issues[tm][1]) + " " + pc(rm[tm]) + "</p>";
    } else if (!g.lignes.debat) {
      html += '<p class="cmh-modele">' + b("No debate for this release: model alone shown.", "Pas de débat pour cette publication\u00a0: modèle seul affiché.") + "</p>";
    }

    if (une) {
      html += '<p class="cmh-statut">' + b("Result: ", "Résultat\u00a0: ") + bt(issues[sortie][0], issues[sortie][1]) + "." +
        (une.brier != null ? " " + b("Brier score ", "Score de Brier ") + nb(une.brier, 2) + "." : "") + "</p>";
      if (prochaine) {
        html += '<p class="cmh-suite">' + b("Next forecast ", "Prochaine prévision le ") + jourCourt(veille(prochaine.date_publication)) +
          b(", evening", ", en soirée") + "</p>";
      }
    } else {
      html += '<p class="cmh-statut">' + b("Out ", "Publication le ") + jourCourt(g.date_publication) +
        (q === "taux" ? b(" at 9:45 ET, scored the same morning.", " à 9\u00a0h\u00a045 (HE), notée le matin même.")
                      : b(" at 8:30 ET, scored the same morning.", " à 8\u00a0h\u00a030 (HE), notée le matin même.")) + "</p>";
    }
    return html + "</article>";
  }

  function bandeau(previsions, notees, calendrier) {
    var zone = document.getElementById("cmh-cartes");
    if (!zone) return;
    var notes = {};
    notees.forEach(function (s) {
      var k = s.question + "|" + s.reference;
      (notes[k] = notes[k] || {})[s.version] = s;
    });
    zone.innerHTML = ["emploi", "inflation", "pib", "taux"].map(function (q) {
      var g = grouper(previsions.filter(function (l) { return l.question === q; }))
        .sort(function (a, c) { return a.date_publication < c.date_publication ? 1 : -1; })[0];
      var apres = g ? g.date_publication : "";
      var prochaine = calendrier.filter(function (c) { return c.evenement === q && c.date_publication > apres; })[0];
      return carteBandeau(q, g, g ? notes[q + "|" + g.reference] : null, prochaine);
    }).join("");
  }

  // Le relief s'incline un peu avec la souris ; immobile au doigt et si
  // l'utilisateur a demandé moins d'animations.
  function inclinaison() {
    var zone = document.querySelector(".cmh"), img = document.querySelector(".cmh-relief img");
    if (!zone || !img || !window.matchMedia || !window.requestAnimationFrame) return;
    var souris = window.matchMedia("(pointer: fine)"), calme = window.matchMedia("(prefers-reduced-motion: reduce)");
    var x = 0, y = 0, prevu = false;
    function poser() {
      prevu = false;
      img.style.transform = "rotateX(" + (-y * 3).toFixed(2) + "deg) rotateY(" + (x * 4).toFixed(2) + "deg)";
    }
    zone.addEventListener("pointermove", function (e) {
      if (!souris.matches || calme.matches) return;
      x = e.clientX / window.innerWidth - 0.5;
      y = e.clientY / window.innerHeight - 0.5;
      if (!prevu) { prevu = true; window.requestAnimationFrame(poser); }
    });
    zone.addEventListener("pointerleave", function () { img.style.transform = ""; });
    if (calme.addEventListener) calme.addEventListener("change", function () { if (calme.matches) img.style.transform = ""; });
  }

  function erreur() {
    ["cmh-cartes", "cm-avenir", "cm-releve", "cm-lecons"].forEach(function (id) {
      document.getElementById(id).innerHTML = '<p class="cm-vide">' + b("The data could not be loaded. Refresh the page to try again.",
        "Les données n’ont pas pu être chargées. Rechargez la page pour réessayer.") + "</p>";
    });
  }

  function demarrer() {
    inclinaison();
    if (!configOk()) { erreur(); return; }
    var aujourdhui = new Date().toISOString().slice(0, 10);
    Promise.all([
      lire("canada_previsions", "select=question,reference,date_publication,version,p_haut,p_milieu,p_bas,details,enregistre_le&order=date_publication.desc&limit=400"),
      lire("canada_scores", "select=question,reference,date_publication,version,p_haut,p_milieu,p_bas,position,valeur,brier&order=date_publication.desc&limit=1000"),
      lire("canada_lecons", "select=question,reference,juste_en,juste_fr,faux_en,faux_fr,pourquoi_en,pourquoi_fr,lecon_en,lecon_fr,statut,cree_le&statut=neq.rejetee&order=cree_le.desc&limit=24"),
      lire("canada_calendrier", "select=evenement,date_publication,periode_reference&date_publication=gte." + aujourdhui + "&order=date_publication&limit=16")
    ]).then(function (r) {
      bandeau(r[0], r[1], r[3]);
      aVenir(r[0], r[1], r[3]);
      releve(r[1]);
      lecons(r[2]);
    }).catch(function (e) { if (window.console) console.error(e); erreur(); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
