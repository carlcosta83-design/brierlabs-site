/* Brier-Labs : inscription par courriel (fonction Vercel, POST /api/abonnement).

   Reçoit { courriel, listes, langue, site_web } du formulaire de newsletter.html
   et demande à Brevo d'envoyer le courriel de confirmation (double abonnement) :
   l'adresse n'entre dans les listes qu'après le clic sur le lien. Rien n'est
   gardé ici, et l'adresse n'est jamais écrite dans les journaux.

   La clé Brevo vient de BREVO_API_KEY (variable d'environnement Vercel) et ne
   quitte jamais le serveur. Les listes et le gabarit se retrouvent par leur nom
   (voir courriels/brevo.py, qui les crée).

   Fermé en production tant que OUVERT vaut false (lancement : adresse postale
   en place) ; ouvert sur les aperçus Vercel, pour les essais. */
"use strict";
const { signer } = require("./_jeton");

const API = "https://api.brevo.com/v3";
const LISTES = ["newsletter", "actions", "macro"];
const LANGUES = ["fr", "en"];
const OUVERT = true;
const HOTES = /^(www\.)?brier-labs\.com$|^brierlabs-site-[a-z0-9-]+-brier-labs\.vercel\.app$/; // le site et ses aperçus

let cache = null; // listes et gabarits de Brevo, gardés 10 minutes
const recents = new Map(); // limite simple par adresse IP, propre à chaque instance

async function brevo(chemin, options) {
  const r = await fetch(API + chemin, Object.assign({}, options, {
    headers: { "api-key": String(process.env.BREVO_API_KEY || "").trim(), accept: "application/json", "content-type": "application/json" }
  }));
  const texte = await r.text();
  if (!r.ok) {
    const err = new Error("Brevo " + r.status);
    err.detail = texte.slice(0, 200);
    throw err;
  }
  return texte ? JSON.parse(texte) : {};
}

async function references() {
  if (cache && Date.now() - cache.quand < 10 * 60 * 1000) return cache;
  const [l, g] = await Promise.all([
    brevo("/contacts/lists?limit=50&offset=0"),
    brevo("/smtp/templates?templateStatus=true&limit=100&offset=0")
  ]);
  cache = {
    listes: Object.fromEntries((l.lists || []).map(function (x) { return [x.name, x.id]; })),
    gabarits: Object.fromEntries((g.templates || []).map(function (x) { return [x.name, x.id]; })),
    quand: Date.now()
  };
  return cache;
}

function tropDeDemandes(ip) {
  const maintenant = Date.now();
  const t = (recents.get(ip) || []).filter(function (x) { return maintenant - x < 10 * 60 * 1000; });
  t.push(maintenant);
  recents.set(ip, t);
  return t.length > 5;
}

module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false });
  }
  if (!(OUVERT || process.env.VERCEL_ENV === "preview")) return res.status(403).json({ ok: false, raison: "ferme" });
  if (!process.env.BREVO_API_KEY) return res.status(503).json({ ok: false, raison: "configuration" });
  // Seulement depuis le formulaire du site : un navigateur envoie toujours l'origine avec un POST.
  const origine = String(req.headers.origin || "").replace(/^https:\/\//, "");
  if (!HOTES.test(origine)) return res.status(403).json({ ok: false, raison: "origine" });

  let d = req.body;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = null; } }
  if (!d || typeof d !== "object") return res.status(400).json({ ok: false, raison: "saisie" });
  if (d.site_web) return res.status(200).json({ ok: true }); // un robot a rempli le champ caché : on fait semblant

  const courriel = String(d.courriel || "").trim().toLowerCase();
  const langue = LANGUES.indexOf(d.langue) >= 0 ? d.langue : "en";
  const listes = Array.isArray(d.listes) ? LISTES.filter(function (l) { return d.listes.indexOf(l) >= 0; }) : [];
  if (!listes.length || courriel.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(courriel)) {
    return res.status(400).json({ ok: false, raison: "saisie" });
  }
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "inconnue";
  if (tropDeDemandes(ip)) return res.status(429).json({ ok: false, raison: "trop" });

  try {
    const ref = await references();
    const ids = listes.map(function (l) { return ref.listes[l + "-" + langue]; });
    // Sur un aperçu (protégé par Vercel : Carl seulement), on ajoute aussi la liste « test » pour les essais d'envoi.
    if (process.env.VERCEL_ENV === "preview" && ref.listes.test) ids.push(ref.listes.test);
    const gabarit = ref.gabarits["Brier-Labs confirmation (" + langue + ")"];
    if (ids.some(function (x) { return !x; }) || !gabarit) return res.status(503).json({ ok: false, raison: "configuration" });
    const hote = String(req.headers["x-forwarded-host"] || req.headers.host || "");
    const site = "https://" + (HOTES.test(hote) ? hote : "brier-labs.com");
    await brevo("/contacts/doubleOptinConfirmation", {
      method: "POST",
      body: JSON.stringify({
        email: courriel,
        includeListIds: ids,
        templateId: gabarit,
        // Au retour du clic, la page envoie ce jeton à /api/bienvenue : « votre abonnement est actif ».
        redirectionUrl: site + "/newsletter.html?abonnement=confirme&jeton=" + encodeURIComponent(signer(courriel, langue)) + "#abonnement",
        attributes: { LANGUE: langue, CONSENTEMENT: "formulaire v1 (" + langue + ") " + new Date().toISOString().slice(0, 10) }
      })
    });
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("abonnement : " + err.message + " " + (err.detail || ""));
    // Sur un aperçu (protégé, Carl seulement), on rend la réponse de Brevo pour diagnostiquer.
    const detail = process.env.VERCEL_ENV === "preview" ? (err.message + " " + (err.detail || "")) : undefined;
    return res.status(502).json({ ok: false, raison: "service", detail: detail });
  }
};
