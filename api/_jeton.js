/* Brier-Labs : jeton signé qui relie le clic de confirmation au courriel de bienvenue.
   Le « _ » au début du nom : Vercel n'en fait pas une fonction publique.
   Le jeton porte l'adresse, la langue et l'heure, signés avec une clé tirée de
   BREVO_API_KEY : personne ne peut en fabriquer un pour une autre adresse. */
"use strict";
const crypto = require("crypto");

const VALIDITE = 14 * 24 * 3600 * 1000; // deux semaines

function cle() {
  return crypto.createHash("sha256").update("bienvenue:" + String(process.env.BREVO_API_KEY || "").trim()).digest();
}

function signer(courriel, langue) {
  const corps = Buffer.from(JSON.stringify({ c: courriel, l: langue, t: Date.now() })).toString("base64url");
  const sceau = crypto.createHmac("sha256", cle()).update(corps).digest("base64url");
  return corps + "." + sceau;
}

function verifier(jeton) {
  const [corps, sceau] = String(jeton || "").split(".");
  if (!corps || !sceau) return null;
  const attendu = crypto.createHmac("sha256", cle()).update(corps).digest();
  const recu = Buffer.from(sceau, "base64url");
  if (recu.length !== attendu.length || !crypto.timingSafeEqual(recu, attendu)) return null;
  let d;
  try { d = JSON.parse(Buffer.from(corps, "base64url").toString("utf8")); } catch (e) { return null; }
  if (!d || typeof d.c !== "string" || (d.l !== "fr" && d.l !== "en") || !(Date.now() - d.t < VALIDITE)) return null;
  return { courriel: d.c, langue: d.l };
}

module.exports = { signer, verifier };
