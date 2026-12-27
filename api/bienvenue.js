/* Brier-Labs : courriel « votre abonnement est actif » (fonction Vercel, POST /api/bienvenue).

   Après le clic de confirmation, Brevo renvoie le visiteur sur
   newsletter.html?abonnement=confirme&jeton=… ; la page envoie ce jeton ici.
   On vérifie la signature (api/_jeton.js), on demande à Brevo si l'adresse est
   bien inscrite à au moins une liste, puis on envoie le gabarit
   « Brier-Labs bienvenue (fr|en) » avec les envois choisis, une seule fois
   (attribut BIENVENUE). L'adresse n'est jamais écrite dans les journaux. */
"use strict";
const { verifier } = require("./_jeton");

const API = "https://api.brevo.com/v3";
const HOTES = /^(www\.)?brier-labs\.com$|^brierlabs-site-[a-z0-9-]+-brier-labs\.vercel\.app$/;
const NOMS = {
  fr: { newsletter: "la newsletter", actions: "le rapport actions", macro: "l’État macro du Canada" },
  en: { newsletter: "the newsletter", actions: "the stock report", macro: "the Canada Macro State" }
};
const ORDRE = ["newsletter", "macro", "actions"];

let cache = null;
const recents = new Map();

async function brevo(chemin, options) {
  const r = await fetch(API + chemin, Object.assign({}, options, {
    headers: { "api-key": String(process.env.BREVO_API_KEY || "").trim(), accept: "application/json", "content-type": "application/json" }
  }));
  const texte = await r.text();
  if (!r.ok) {
    const err = new Error("Brevo " + r.status);
    err.statut = r.status;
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
    listes: Object.fromEntries((l.lists || []).map(function (x) { return [x.id, x.name]; })),
    gabarits: Object.fromEntries((g.templates || []).map(function (x) { return [x.name, x.id]; })),
    quand: Date.now()
  };
  return cache;
}

function enumerer(elements, langue) {
  if (elements.length < 2) return elements.join("");
  return elements.slice(0, -1).join(", ") + (langue === "fr" ? " et " : " and ") + elements[elements.length - 1];
}

module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false });
  }
  if (!process.env.BREVO_API_KEY) return res.status(503).json({ ok: false, raison: "configuration" });
  const origine = String(req.headers.origin || "").replace(/^https:\/\//, "");
  if (!HOTES.test(origine)) return res.status(403).json({ ok: false, raison: "origine" });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "inconnue";
  const t = (recents.get(ip) || []).filter(function (x) { return Date.now() - x < 10 * 60 * 1000; });
  t.push(Date.now()); recents.set(ip, t);
  if (t.length > 10) return res.status(429).json({ ok: false, raison: "trop" });

  let d = req.body;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) { d = null; } }
  const qui = verifier(d && d.jeton);
  if (!qui) return res.status(400).json({ ok: false, raison: "jeton" });

  try {
    const contact = await brevo("/contacts/" + encodeURIComponent(qui.courriel));
    if ((contact.attributes || {}).BIENVENUE) return res.status(200).json({ ok: true, deja: true });
    if (contact.emailBlacklisted) return res.status(409).json({ ok: false, raison: "desabonne" });
    const ref = await references();
    const choisis = ORDRE.filter(function (l) {
      return (contact.listIds || []).some(function (id) { return ref.listes[id] === l + "-" + qui.langue; });
    });
    if (!choisis.length) return res.status(409).json({ ok: false, raison: "pas-inscrit" });
    const gabarit = ref.gabarits["Brier-Labs bienvenue (" + qui.langue + ")"];
    if (!gabarit) return res.status(503).json({ ok: false, raison: "configuration" });
    await brevo("/smtp/email", {
      method: "POST",
      body: JSON.stringify({
        to: [{ email: qui.courriel }],
        templateId: gabarit,
        params: { ENVOIS: enumerer(choisis.map(function (l) { return NOMS[qui.langue][l]; }), qui.langue) }
      })
    });
    await brevo("/contacts/" + encodeURIComponent(qui.courriel), {
      method: "PUT",
      body: JSON.stringify({ attributes: { BIENVENUE: new Date().toISOString().slice(0, 10) } })
    });
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("bienvenue : " + err.message + " " + (err.detail || ""));
    if (err.statut === 404) return res.status(409).json({ ok: false, raison: "pas-inscrit" });
    return res.status(502).json({ ok: false, raison: "service" });
  }
};
