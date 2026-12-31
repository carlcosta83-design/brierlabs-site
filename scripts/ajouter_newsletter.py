"""Valide une édition de la newsletter et l'ajoute à newsletter.json.

    python3 scripts/ajouter_newsletter.py edition.json             ajoute l'édition
    python3 scripts/ajouter_newsletter.py edition.json --remplacer remplace celle du même jour
    python3 scripts/ajouter_newsletter.py --verifier               vérifie newsletter.json seul

Rien n'est écrit si une seule règle est enfreinte : le script affiche toutes
les erreurs et s'arrête avec un code 1. C'est le garde-fou de la publication
automatique de chaque matin : une édition incomplète, ou qui viserait une
séance déjà ouverte, un week-end ou un jour férié, n'atteint jamais le site.
"""

import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
FICHIER = RACINE / "newsletter.json"

# Les onze fonds sectoriels SPDR : la même liste que dans newsletter.js.
FONDS = {"XLE", "XLF", "XLK", "XLV", "XLI", "XLY", "XLP", "XLU", "XLB", "XLRE", "XLC"}
DIRECTIONS = {"hausse", "baisse", "incertain"}

# Jours fériés de la Bourse de New York, calendrier officiel publié par NYSE
# Group le 23 décembre 2025 (même liste que stock_ai_report.py). À compléter
# fin 2028 : le script refuse toute séance d'une année qu'il ne connaît pas.
JOURS_FERIES_NYSE = {
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
    "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
    "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19",
    "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
}
ANNEES_CONNUES = {2026, 2027, 2028}


def pourquoi_pas_une_seance(j):
    """None si j est un jour de bourse, sinon la raison."""
    if j.year not in ANNEES_CONNUES:
        return f"jours fériés de {j.year} inconnus : complète JOURS_FERIES_NYSE"
    if j.weekday() >= 5:
        return "c'est un week-end"
    if j.isoformat() in JOURS_FERIES_NYSE:
        return "la Bourse de New York est fermée ce jour-là"
    return None

def seance_precedente(j):
    """La dernière séance avant j (saute les week-ends et les jours fériés) : la carte et « En bref »
    couvrent tout ce qui s'est passé depuis l'édition de ce jour-là."""
    p = j - timedelta(days=1)
    for _ in range(10):
        if p.weekday() < 5 and p.isoformat() not in JOURS_FERIES_NYSE:
            return p
        p -= timedelta(days=1)
    return j - timedelta(days=1)


CLES_EDITION = {"date", "horizon", "titre_fr", "titre_en", "intro_fr", "intro_en",
                "nouvelles", "a_surveiller_fr", "a_surveiller_en", "redige_par", "pilote", "format",
                "evenements", "en_bref"}
CLES_NOUVELLE = {"titre_fr", "titre_en", "resume_fr", "resume_en", "sources", "impacts",
                 "pourquoi_fr", "pourquoi_en", "contexte_fr", "contexte_en", "image", "graphique"}
CLES_IMPACT = {"etf", "direction", "raison_fr", "raison_en"}
CLES_IMAGE = {"url", "page", "auteur", "licence", "alt_fr", "alt_en"}
CLES_GRAPHIQUE = {"serie", "jours", "titre_fr", "titre_en", "note_fr", "note_en"}
CLES_EVENEMENT = {"type", "date", "titre_fr", "titre_en", "lieu_fr", "lieu_en", "lat", "lon",
                  "precision", "resume_fr", "resume_en", "sources", "nouvelle"}
# « site » : la position est celle de l'installation elle-même (coordonnées publiées
# par une source ouverte : OpenStreetMap, Wikipédia, l'exploitant). « zone » : une ville,
# une région ou une zone maritime. La carte zoome plus près sur un site.
PRECISIONS_EVENEMENT = {"site", "zone"}

# La carte des dernières 24 heures (site seulement, pas le courriel) : des faits
# physiques, pas des décisions. Attaques contre des installations d'énergie,
# navires attaqués ou routes maritimes fermées, frappes militaires, autres
# infrastructures (câbles, ports, réseaux). Jamais de règlements ni de sanctions.
TYPES_EVENEMENT = {"energie", "maritime", "frappe", "infrastructure"}
# « En bref » : après les nouvelles principales, d'autres nouvelles en une ou deux phrases,
# sans prévision, chacune avec sa source (site et courriel).
CLES_BREF = {"texte_fr", "texte_en", "sources"}
BREFS_MAX = 8
EVENEMENTS_MAX = 10

LONGUEURS = {"titre": 140, "intro": 600, "resume": 900, "raison": 400, "surveiller": 220,
             "pourquoi": 450, "contexte": 2600, "alt": 200, "graphique": 90, "note": 220,
             "ev_titre": 110, "ev_lieu": 60, "ev_resume": 320, "bref": 220}

# Format 2 (déc. 2026) : chaque nouvelle a son « pourquoi ça compte », la première
# (l'histoire du jour) a aussi son contexte ; images et graphiques facultatifs.
# Les éditions plus anciennes (sans « format ») restent valides telles quelles.
FORMAT_ACTUEL = 2

# Images sous licence libre seulement, servies par ces hôtes (aussi autorisés
# dans vercel.json). Jamais de photo d'agence de presse, jamais de personne.
HOTES_IMAGES = {"upload.wikimedia.org", "images.unsplash.com", "images.pexels.com"}
LICENCES = {"CC0", "CC BY 2.0", "CC BY 3.0", "CC BY 4.0", "CC BY-SA 2.0", "CC BY-SA 3.0", "CC BY-SA 4.0",
            "Domaine public", "Licence Unsplash", "Licence Pexels"}

# Séries de marché tirées de FRED par le pipeline (marches.py) : le graphique
# dessine les vraies données, jamais des chiffres recopiés.
SERIES = {"DCOILWTICO", "DCOILBRENTEU", "DHHNGSP", "DGS10", "DGS2", "DFF",
          "SP500", "NASDAQCOM", "VIXCLS", "DTWEXBGS", "DEXCAUS"}
DUREES = {30, 90, 180, 365}


class Erreurs(list):
    def ajouter(self, ou, quoi):
        self.append(f"{ou} : {quoi}")


def date_iso(v):
    try:
        return date.fromisoformat(v) if isinstance(v, str) and len(v) == 10 else None
    except ValueError:
        return None


def texte(err, ou, obj, champ, limite):
    """Un texte obligatoire, dans les deux langues."""
    for l in ("fr", "en"):
        v = obj.get(f"{champ}_{l}")
        lieu = f"{ou}.{champ}_{l}"
        if not isinstance(v, str) or not v.strip():
            err.ajouter(lieu, "manquant ou vide")
            continue
        verifier_style(err, lieu, v, limite)


def verifier_style(err, lieu, v, limite):
    if len(v) > limite:
        err.ajouter(lieu, f"trop long ({len(v)} caractères, maximum {limite})")
    if "\n" in v and not lieu.split(".")[-1].startswith("contexte_"):
        err.ajouter(lieu, "contient un retour à la ligne : seul le contexte peut avoir des paragraphes")
    if "—" in v:
        err.ajouter(lieu, "contient un tiret long « — » : le site n'en utilise pas, "
                          "remplace-le par une virgule, deux-points ou un point")
    if re.search(r"<[a-zA-Z/!]", v):
        err.ajouter(lieu, "contient une balise HTML : écris du texte simple")


def valider_edition(e, ou="edition"):
    err = Erreurs()
    if not isinstance(e, dict):
        err.ajouter(ou, "doit être un objet")
        return err

    for k in set(e) - CLES_EDITION:
        err.ajouter(ou, f"clé inconnue « {k} » (faute de frappe ?)")

    d = date_iso(e.get("date"))
    if not d:
        err.ajouter(f"{ou}.date", "attendu au format AAAA-MM-JJ")

    h = e.get("horizon")
    if not isinstance(h, dict):
        err.ajouter(f"{ou}.horizon", "attendu : {\"du\": \"AAAA-MM-JJ\", \"au\": \"AAAA-MM-JJ\"}")
    else:
        du, au = date_iso(h.get("du")), date_iso(h.get("au"))
        if not du or not au:
            err.ajouter(f"{ou}.horizon", "du et au doivent être au format AAAA-MM-JJ")
        elif du > au:
            err.ajouter(f"{ou}.horizon", "du est après au")
        elif d and du < d:
            # Même principe que le run du matin : une prévision ne porte jamais
            # sur une période déjà entamée au moment de la publication.
            err.ajouter(f"{ou}.horizon", f"la période visée commence le {du}, avant la "
                                         f"publication du {d} : prévision sur une période déjà entamée")
        else:
            for nom, j in (("du", du), ("au", au)):
                raison = pourquoi_pas_une_seance(j)
                if raison:
                    err.ajouter(f"{ou}.horizon.{nom}", f"{j} n'est pas une séance : {raison}")

    texte(err, ou, e, "titre", LONGUEURS["titre"])
    texte(err, ou, e, "intro", LONGUEURS["intro"])

    if not isinstance(e.get("redige_par"), str) or not e["redige_par"].strip():
        err.ajouter(f"{ou}.redige_par", "manquant (ex. « Claude (Anthropic) »)")
    if "pilote" in e and not isinstance(e["pilote"], bool):
        err.ajouter(f"{ou}.pilote", "doit valoir true ou false")
    fmt = e.get("format", 1)
    if fmt not in (1, FORMAT_ACTUEL):
        err.ajouter(f"{ou}.format", f"attendu : {FORMAT_ACTUEL}")

    sf, se = e.get("a_surveiller_fr", []), e.get("a_surveiller_en", [])
    if not isinstance(sf, list) or not isinstance(se, list):
        err.ajouter(f"{ou}.a_surveiller", "doivent être des listes")
    else:
        if len(sf) != len(se):
            err.ajouter(f"{ou}.a_surveiller", f"{len(sf)} élément(s) en français, {len(se)} en anglais")
        if len(sf) > 6:
            err.ajouter(f"{ou}.a_surveiller", "6 éléments au maximum")
        for i, v in enumerate(sf + se):
            if not isinstance(v, str) or not v.strip():
                err.ajouter(f"{ou}.a_surveiller[{i}]", "texte vide")
            else:
                verifier_style(err, f"{ou}.a_surveiller[{i}]", v, LONGUEURS["surveiller"])

    nv = e.get("nouvelles")
    if not isinstance(nv, list) or not (2 <= len(nv) <= 7):
        err.ajouter(f"{ou}.nouvelles", "entre 2 et 7 nouvelles attendues")
        nv = nv if isinstance(nv, list) else []

    for i, n in enumerate(nv):
        lieu = f"{ou}.nouvelles[{i}]"
        if not isinstance(n, dict):
            err.ajouter(lieu, "doit être un objet")
            continue
        for k in set(n) - CLES_NOUVELLE:
            err.ajouter(lieu, f"clé inconnue « {k} »")
        texte(err, lieu, n, "titre", LONGUEURS["titre"])
        texte(err, lieu, n, "resume", LONGUEURS["resume"])
        if fmt >= 2 or "pourquoi_fr" in n or "pourquoi_en" in n:
            texte(err, lieu, n, "pourquoi", LONGUEURS["pourquoi"])
        if (fmt >= 2 and i == 0) or "contexte_fr" in n or "contexte_en" in n:
            texte(err, lieu, n, "contexte", LONGUEURS["contexte"])
        if "image" in n:
            valider_image(err, f"{lieu}.image", n["image"])
        if "graphique" in n:
            valider_graphique(err, f"{lieu}.graphique", n["graphique"])

        src = n.get("sources")
        if not isinstance(src, list) or not (1 <= len(src) <= 5):
            err.ajouter(f"{lieu}.sources", "entre 1 et 5 sources attendues : aucune nouvelle sans source")
            src = src if isinstance(src, list) else []
        for j, s in enumerate(src):
            sl = f"{lieu}.sources[{j}]"
            if not isinstance(s, dict) or set(s) != {"nom", "url"}:
                err.ajouter(sl, "attendu : {\"nom\": ..., \"url\": ...}")
                continue
            if not isinstance(s["nom"], str) or not s["nom"].strip():
                err.ajouter(sl, "nom vide")
            if not isinstance(s["url"], str) or not re.fullmatch(r"https://[^\s\"<>]+", s["url"]):
                err.ajouter(sl, "url absente ou pas en https://")

        imp = n.get("impacts")
        if not isinstance(imp, list) or not (1 <= len(imp) <= 4):
            err.ajouter(f"{lieu}.impacts", "entre 1 et 4 impacts attendus")
            imp = imp if isinstance(imp, list) else []
        vus = set()
        for j, m in enumerate(imp):
            ml = f"{lieu}.impacts[{j}]"
            if not isinstance(m, dict):
                err.ajouter(ml, "doit être un objet")
                continue
            for k in set(m) - CLES_IMPACT:
                err.ajouter(ml, f"clé inconnue « {k} »")
            if m.get("etf") not in FONDS:
                err.ajouter(f"{ml}.etf", f"« {m.get('etf')} » n'est pas l'un des onze fonds : {', '.join(sorted(FONDS))}")
            elif m["etf"] in vus:
                err.ajouter(f"{ml}.etf", f"{m['etf']} apparaît deux fois pour la même nouvelle")
            vus.add(m.get("etf"))
            if m.get("direction") not in DIRECTIONS:
                err.ajouter(f"{ml}.direction", "attendu : hausse, baisse ou incertain")
            texte(err, ml, m, "raison", LONGUEURS["raison"])

    if "evenements" in e:
        valider_evenements(err, f"{ou}.evenements", e["evenements"], d, len(nv))
    if "en_bref" in e:
        valider_brefs(err, f"{ou}.en_bref", e["en_bref"])
    return err


def valider_brefs(err, ou, brefs):
    """« En bref » : au plus 8 nouvelles d'une ou deux phrases, chacune avec 1 ou 2 sources."""
    if not isinstance(brefs, list) or len(brefs) > BREFS_MAX:
        err.ajouter(ou, f"une liste de {BREFS_MAX} brèves au plus")
        return
    vus = set()
    for i, b in enumerate(brefs):
        lieu = f"{ou}[{i}]"
        if not isinstance(b, dict):
            err.ajouter(lieu, "doit être un objet")
            continue
        for k in set(b) - CLES_BREF:
            err.ajouter(lieu, f"clé inconnue « {k} » (une brève n'a ni titre, ni prévision, ni image)")
        texte(err, lieu, b, "texte", LONGUEURS["bref"])
        valider_sources(err, f"{lieu}.sources", b.get("sources"), 2)
        cle = (b.get("texte_en") or "").strip().lower()
        if cle and cle in vus:
            err.ajouter(lieu, "brève en double")
        vus.add(cle)


def valider_sources(err, lieu, src, maxi):
    if not isinstance(src, list) or not (1 <= len(src) <= maxi):
        err.ajouter(lieu, f"entre 1 et {maxi} sources attendues")
        return
    for j, s in enumerate(src):
        sl = f"{lieu}[{j}]"
        if not isinstance(s, dict) or set(s) != {"nom", "url"}:
            err.ajouter(sl, "attendu : {\"nom\": ..., \"url\": ...}")
            continue
        if not isinstance(s["nom"], str) or not s["nom"].strip():
            err.ajouter(sl, "nom vide")
        if not isinstance(s["url"], str) or not re.fullmatch(r"https://[^\s\"<>]+", s["url"]):
            err.ajouter(sl, "url absente ou pas en https://")


def valider_evenements(err, ou, evs, jour, n_nouvelles):
    """La carte géopolitique : au plus 10 événements, chacun daté de la veille ou du jour
    (jusqu'à trois jours en arrière le lundi), placé sur un lieu nommé, avec ses sources."""
    if not isinstance(evs, list) or len(evs) > EVENEMENTS_MAX:
        err.ajouter(ou, f"une liste de {EVENEMENTS_MAX} événements au plus")
        return
    for i, ev in enumerate(evs):
        lieu = f"{ou}[{i}]"
        if not isinstance(ev, dict):
            err.ajouter(lieu, "doit être un objet")
            continue
        for k in set(ev) - CLES_EVENEMENT:
            err.ajouter(lieu, f"clé inconnue « {k} »")
        if ev.get("type") not in TYPES_EVENEMENT:
            err.ajouter(f"{lieu}.type", f"attendu : {', '.join(sorted(TYPES_EVENEMENT))} (jamais de règlements ni de sanctions)")
        de = date_iso(ev.get("date"))
        if not de:
            err.ajouter(f"{lieu}.date", "attendu au format AAAA-MM-JJ (jour de l'événement)")
        elif jour:
            recul = (jour - de).days
            if recul < 0:
                err.ajouter(f"{lieu}.date", f"{de} est après l'édition du {jour}")
            elif recul > (jour - seance_precedente(jour)).days:
                err.ajouter(f"{lieu}.date", f"{de} : avant la séance précédente ({seance_precedente(jour)}), trop ancien pour la carte")
        texte(err, lieu, ev, "titre", LONGUEURS["ev_titre"])
        texte(err, lieu, ev, "lieu", LONGUEURS["ev_lieu"])
        texte(err, lieu, ev, "resume", LONGUEURS["ev_resume"])
        if ev.get("precision") not in PRECISIONS_EVENEMENT:
            err.ajouter(f"{lieu}.precision", "attendu : site (l'installation elle-même) ou zone (ville, région, zone maritime)")
        lat, lon = ev.get("lat"), ev.get("lon")
        if not isinstance(lat, (int, float)) or isinstance(lat, bool) or not -90 <= lat <= 90:
            err.ajouter(f"{lieu}.lat", "latitude entre -90 et 90 attendue")
        if not isinstance(lon, (int, float)) or isinstance(lon, bool) or not -180 <= lon <= 180:
            err.ajouter(f"{lieu}.lon", "longitude entre -180 et 180 attendue")
        valider_sources(err, f"{lieu}.sources", ev.get("sources"), 3)
        if "nouvelle" in ev and (not isinstance(ev["nouvelle"], int) or isinstance(ev["nouvelle"], bool)
                                 or not 1 <= ev["nouvelle"] <= n_nouvelles):
            err.ajouter(f"{lieu}.nouvelle", f"numéro d'une nouvelle de l'édition attendu (1 à {n_nouvelles})")


def valider_image(err, ou, im):
    if not isinstance(im, dict):
        err.ajouter(ou, "doit être un objet")
        return
    for k in set(im) - CLES_IMAGE:
        err.ajouter(ou, f"clé inconnue « {k} »")
    url = im.get("url")
    hote = re.match(r"https://([^/\s\"<>]+)/[^\s\"<>]+$", url) if isinstance(url, str) else None
    if not hote or hote.group(1) not in HOTES_IMAGES:
        err.ajouter(f"{ou}.url", f"une image en https:// sur {', '.join(sorted(HOTES_IMAGES))} (licence libre seulement)")
    if not isinstance(im.get("page"), str) or not re.fullmatch(r"https://[^\s\"<>]+", im["page"]):
        err.ajouter(f"{ou}.page", "la page de l'image (où se lisent l'auteur et la licence), en https://")
    if im.get("licence") not in LICENCES:
        err.ajouter(f"{ou}.licence", f"attendu l'une de : {', '.join(sorted(LICENCES))}")
    if not isinstance(im.get("auteur"), str) or not im["auteur"].strip() or len(im["auteur"]) > 120:
        err.ajouter(f"{ou}.auteur", "le nom de l'auteur, tel que la page le donne (120 caractères au plus)")
    texte(err, ou, im, "alt", LONGUEURS["alt"])


def valider_graphique(err, ou, g):
    if not isinstance(g, dict):
        err.ajouter(ou, "doit être un objet")
        return
    for k in set(g) - CLES_GRAPHIQUE:
        err.ajouter(ou, f"clé inconnue « {k} »")
    if g.get("serie") not in SERIES:
        err.ajouter(f"{ou}.serie", f"attendu l'une de : {', '.join(sorted(SERIES))}")
    if g.get("jours") not in DUREES:
        err.ajouter(f"{ou}.jours", f"attendu l'une de : {', '.join(map(str, sorted(DUREES)))}")
    texte(err, ou, g, "titre", LONGUEURS["graphique"])
    if "note_fr" in g or "note_en" in g:
        texte(err, ou, g, "note", LONGUEURS["note"])


def lire_fichier():
    if not FICHIER.exists():
        return {"editions": []}
    donnees = json.loads(FICHIER.read_text(encoding="utf-8"))
    if not isinstance(donnees, dict) or not isinstance(donnees.get("editions"), list):
        raise SystemExit(f"{FICHIER.name} : la structure attendue est {{\"editions\": [...]}}")
    return donnees


def ecrire_fichier(donnees):
    donnees["editions"].sort(key=lambda e: e["date"], reverse=True)
    FICHIER.write_text(json.dumps(donnees, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def echec(err):
    print(f"REFUSÉ : {len(err)} problème(s), rien n'a été écrit.")
    for e in err:
        print("  -", e)
    raise SystemExit(1)


def main(args):
    if args == ["--verifier"]:
        donnees = lire_fichier()
        err = Erreurs()
        dates = [e.get("date") for e in donnees["editions"]]
        for d in {d for d in dates if dates.count(d) > 1}:
            err.ajouter("newsletter.json", f"deux éditions datées du {d}")
        for i, e in enumerate(donnees["editions"]):
            err += valider_edition(e, f"editions[{i}]")
        if err:
            echec(err)
        print(f"OK : {len(donnees['editions'])} édition(s) valide(s).")
        return

    if not args or args[0].startswith("--"):
        raise SystemExit(__doc__)
    remplacer = "--remplacer" in args
    try:
        nouvelle = json.loads(Path(args[0]).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        raise SystemExit(f"REFUSÉ : impossible de lire {args[0]} ({e})")

    err = valider_edition(nouvelle)
    donnees = lire_fichier()
    existantes = [e for e in donnees["editions"] if e.get("date") == nouvelle.get("date")]
    if existantes and not remplacer:
        err.ajouter("edition.date", f"une édition du {nouvelle.get('date')} existe déjà "
                                    f"(ajoute --remplacer pour la remplacer)")
    if err:
        echec(err)

    donnees["editions"] = [e for e in donnees["editions"] if e.get("date") != nouvelle["date"]]
    donnees["editions"].append(nouvelle)
    ecrire_fichier(donnees)
    n = len(nouvelle["nouvelles"])
    m = sum(len(x["impacts"]) for x in nouvelle["nouvelles"])
    print(f"OK : édition du {nouvelle['date']} {'remplacée' if existantes else 'ajoutée'} "
          f"({n} nouvelles, {m} prévisions sectorielles). "
          f"{len(donnees['editions'])} édition(s) dans newsletter.json.")


if __name__ == "__main__":
    main(sys.argv[1:])
