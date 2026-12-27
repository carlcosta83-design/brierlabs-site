"""Brevo, pour Brier-Labs : listes, gabarits de confirmation et envois.

Tout se retrouve par son nom, rien n'est codé en dur : six listes
(newsletter, actions, macro, chacune en fr et en en), la liste « test »
(Carl seulement, pour les essais), deux attributs de contact et deux gabarits
de confirmation. configurer() crée ce qui manque et met les gabarits à jour,
sans rien envoyer.

La clé vient de la variable d'environnement BREVO_API_KEY (secret GitHub ou
Vercel) ; elle n'est écrite nulle part et n'apparaît dans aucun message.

Garde-fous :
  - rien ne part aux abonnés tant que courriels.ADRESSE_POSTALE vaut None
    (seule la liste « test » reçoit) ;
  - une campagne porte un nom unique (ex. « newsletter-fr 2026-12-24 ») :
    si elle est déjà partie, on ne la renvoie pas ;
  - une liste vide est sautée.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request

from . import courriels as c

API = "https://api.brevo.com/v3"
DOSSIER = "Brier-Labs"
LISTES = ("newsletter", "actions", "macro")
LANGUES = ("fr", "en")
TEST = "test"
ATTRIBUTS = ("LANGUE", "CONSENTEMENT", "BIENVENUE")
EXPEDITEUR = {"name": "Brier-Labs", "email": "contact@brier-labs.com"}
PARTIES = {"sent", "queued", "in_process", "inProcess"}


class ErreurBrevo(RuntimeError):
    pass


def nom_liste(liste: str, langue: str) -> str:
    return f"{liste}-{langue}"


def nom_gabarit(langue: str) -> str:
    return f"Brier-Labs confirmation ({langue})"


def nom_bienvenue(langue: str) -> str:
    return f"Brier-Labs bienvenue ({langue})"


def appel(methode: str, chemin: str, corps: dict | None = None, essais: int = 3) -> dict:
    cle = os.environ.get("BREVO_API_KEY")
    if not cle:
        raise ErreurBrevo("BREVO_API_KEY manque : rien n'est fait.")
    donnees = json.dumps(corps).encode() if corps is not None else None
    for i in range(essais):
        req = urllib.request.Request(API + chemin, data=donnees, method=methode,
                                     headers={"api-key": cle, "accept": "application/json",
                                              "content-type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                brut = r.read()
                return json.loads(brut) if brut else {}
        except urllib.error.HTTPError as err:
            texte = err.read().decode("utf-8", "replace")[:300]
            if err.code in (429, 500, 502, 503, 504) and i < essais - 1:
                time.sleep(3 * (i + 1))
                continue
            raise ErreurBrevo(f"{methode} {chemin.split('?')[0]} : {err.code} {texte}") from None
        except urllib.error.URLError as err:
            if i < essais - 1:
                time.sleep(3 * (i + 1))
                continue
            raise ErreurBrevo(f"{methode} {chemin.split('?')[0]} : {err.reason}") from None
    return {}


def tout(chemin: str, cle: str, limite: int = 50) -> list[dict]:
    """Toutes les pages d'une liste de l'API."""
    sortie, decalage = [], 0
    sep = "&" if "?" in chemin else "?"
    while True:
        lot = appel("GET", f"{chemin}{sep}limit={limite}&offset={decalage}").get(cle) or []
        sortie += lot
        if len(lot) < limite:
            return sortie
        decalage += limite


# ------------------------------------------------------------------ configuration

def listes() -> dict[str, dict]:
    """{nom: {id, abonnes}} pour les listes du compte."""
    return {l["name"]: {"id": l["id"], "abonnes": l.get("uniqueSubscribers", l.get("totalSubscribers", 0))}
            for l in tout("/contacts/lists", "lists")}


def gabarits() -> dict[str, int]:
    return {g["name"]: g["id"] for g in tout("/smtp/templates?templateStatus=true", "templates", 100)}


def configurer(dire=print) -> dict:
    """Crée ce qui manque (dossier, listes, attributs, gabarits de confirmation) ; met les gabarits à jour."""
    dossiers = {d["name"]: d["id"] for d in tout("/contacts/folders", "folders")}
    if DOSSIER not in dossiers:
        dossiers[DOSSIER] = appel("POST", "/contacts/folders", {"name": DOSSIER})["id"]
        dire(f"dossier « {DOSSIER} » créé")
    deja = listes()
    for nom in [nom_liste(l, g) for l in LISTES for g in LANGUES] + [TEST]:
        if nom not in deja:
            deja[nom] = {"id": appel("POST", "/contacts/lists", {"name": nom, "folderId": dossiers[DOSSIER]})["id"],
                         "abonnes": 0}
            dire(f"liste « {nom} » créée")
    attributs = {a["name"] for a in appel("GET", "/contacts/attributes").get("attributes", [])}
    for a in ATTRIBUTS:
        if a not in attributs:
            appel("POST", f"/contacts/attributes/normal/{a}", {"type": "text"})
            dire(f"attribut {a} créé")
    modeles = gabarits()
    for langue in LANGUES:
        for nom, m, tag in ((nom_gabarit(langue), c.courriel_confirmation(langue), "optin"),
                            (nom_bienvenue(langue), c.courriel_bienvenue(langue), "bienvenue")):
            corps = {"templateName": nom, "subject": m["sujet"], "htmlContent": m["html"],
                     "sender": EXPEDITEUR, "replyTo": EXPEDITEUR["email"], "isActive": True, "tag": tag}
            if nom in modeles:
                appel("PUT", f"/smtp/templates/{modeles[nom]}", corps)
                dire(f"gabarit « {nom} » mis à jour")
            else:
                modeles[nom] = appel("POST", "/smtp/templates", corps)["id"]
                dire(f"gabarit « {nom} » créé")
    return {"listes": {k: v["id"] for k, v in deja.items()}, "gabarits": modeles}


# ------------------------------------------------------------------ envois

def campagnes_recentes() -> dict[str, dict]:
    """{nom: campagne} pour les 100 dernières campagnes (de quoi voir si un envoi est déjà parti)."""
    r = appel("GET", "/emailCampaigns?limit=100&offset=0&sort=desc&excludeHtmlContent=true")
    return {x["name"]: x for x in r.get("campaigns") or []}


def envoyer(nom: str, courriel: dict, liste: str, langue: str, test: bool = False, dire=print) -> str:
    """Envoie un courriel à une liste (newsletter, actions, macro) dans une langue, ou à la liste test.
    Rend ce qui s'est passé : 'envoye', 'deja', 'vide' ou 'bloque'."""
    if not test and not c.pret():
        dire(f"{nom} : adresse postale pas encore en place, rien n'est envoyé aux abonnés.")
        return "bloque"
    nom = f"{'[test] ' if test else ''}{nom}"
    cible = TEST if test else nom_liste(liste, langue)
    toutes = listes()
    if cible not in toutes:
        raise ErreurBrevo(f"la liste « {cible} » n'existe pas : lancer configurer d'abord.")
    if not toutes[cible]["abonnes"]:
        dire(f"{nom} : la liste « {cible} » est vide, rien à envoyer.")
        return "vide"
    existantes = campagnes_recentes()
    if nom in existantes and existantes[nom].get("status") in PARTIES:
        dire(f"{nom} : déjà parti ({existantes[nom]['status']}), pas de doublon.")
        return "deja"
    if nom in existantes:  # brouillon d'un essai interrompu : on le remplace
        ident = existantes[nom]["id"]
        appel("PUT", f"/emailCampaigns/{ident}", {"subject": courriel["sujet"], "htmlContent": courriel["html"],
                                                  "recipients": {"listIds": [toutes[cible]["id"]]}})
    else:
        ident = appel("POST", "/emailCampaigns", {
            "name": nom, "subject": courriel["sujet"], "sender": EXPEDITEUR, "replyTo": EXPEDITEUR["email"],
            "htmlContent": courriel["html"], "previewText": courriel.get("apercu", "")[:150],
            "recipients": {"listIds": [toutes[cible]["id"]]}, "inlineImageActivation": False})["id"]
            # (pas de « tag » : le plan gratuit de Brevo le refuse)
    appel("POST", f"/emailCampaigns/{ident}/sendNow")
    dire(f"{nom} : envoyé à « {cible} » ({toutes[cible]['abonnes']} abonné(s)).")
    return "envoye"


def credits_du_jour() -> int | None:
    """Envois restants aujourd'hui sur le plan gratuit (None si le plan n'a pas de limite quotidienne)."""
    for p in appel("GET", "/account").get("plan", []):
        if p.get("creditsType") == "sendLimit":
            return int(p.get("credits", 0))
    return None


# ------------------------------------------------------------------ abonnement (essais locaux)

def abonner(courriel: str, choix: list[str], langue: str, retour: str) -> None:
    """Ce que fait la fonction Vercel (api/abonnement.js) : double abonnement chez Brevo."""
    toutes, modeles = listes(), gabarits()
    appel("POST", "/contacts/doubleOptinConfirmation", {
        "email": courriel, "includeListIds": [toutes[nom_liste(l, langue)]["id"] for l in choix],
        "templateId": modeles[nom_gabarit(langue)], "redirectionUrl": retour,
        "attributes": {"LANGUE": langue, "CONSENTEMENT": f"formulaire v1 ({langue})"}})


def quand(fuseau: str = "America/Toronto") -> str:
    from datetime import datetime
    from zoneinfo import ZoneInfo
    return datetime.now(ZoneInfo(fuseau)).date().isoformat()
