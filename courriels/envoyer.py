"""Envois de Brier-Labs par Brevo, en ligne de commande.

  python -m courriels.envoyer configurer
      crée les listes, attributs et gabarits de confirmation qui manquent (n'envoie rien)
  python -m courriels.envoyer newsletter [--date AAAA-MM-JJ] [--test]
      envoie l'édition du jour de newsletter.json (fr et en), si elle existe
  python -m courriels.envoyer macro --fichier prevision.json [--test]
      envoie la prévision de l'État macro du Canada (fichier écrit par le pipeline)
  python -m courriels.envoyer credits
      affiche les envois restants aujourd'hui

--test : à la liste « test » seulement (Carl), même sans adresse postale.
"""

from __future__ import annotations

import argparse
import json
import sys

from . import brevo
from . import courriels as c


HEURE_LIMITE = 12  # après midi (Toronto), la séance est entamée : l'édition du jour ne part plus d'elle-même


def newsletter(date: str | None, test: bool, chemin: str = "newsletter.json") -> int:
    from datetime import datetime
    from zoneinfo import ZoneInfo
    maintenant = datetime.now(ZoneInfo("America/Toronto"))
    if date is None and not test and maintenant.hour >= HEURE_LIMITE:
        print(f"Il est {maintenant:%H:%M} à Toronto : trop tard pour envoyer l'édition du jour, rien n'est envoyé.")
        return 0
    jour = date or brevo.quand()
    editions = json.load(open(chemin, encoding="utf-8"))["editions"]
    edition = next((x for x in editions if x.get("date") == jour), None)
    if not edition:
        print(f"Pas d'édition de la newsletter pour le {jour} : rien à envoyer.")
        return 0
    for langue in brevo.LANGUES:
        brevo.envoyer(f"newsletter-{langue} {jour}", c.courriel_newsletter(edition, langue), "newsletter", langue, test)
    return 0


def macro(fichier: str, test: bool) -> int:
    d = json.load(open(fichier, encoding="utf-8"))
    p = d["prevision"]
    for langue in brevo.LANGUES:
        brevo.envoyer(f"macro-{langue} {p['question']} {p['reference']}", c.courriel_macro(p, d.get("precedente"), langue),
                      "macro", langue, test)
    return 0


def main(argv: list[str] | None = None) -> int:
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("action", choices=["configurer", "newsletter", "macro", "credits"])
    a.add_argument("--date")
    a.add_argument("--fichier")
    a.add_argument("--json", default="newsletter.json")
    a.add_argument("--test", action="store_true")
    x = a.parse_args(argv)
    try:
        if x.action == "configurer":
            ids = brevo.configurer()
            print("Listes :", ", ".join(f"{k} ({v})" for k, v in sorted(ids["listes"].items())))
            return 0
        if x.action == "credits":
            print(f"Envois restants aujourd'hui : {brevo.credits_du_jour()}")
            return 0
        if x.action == "newsletter":
            return newsletter(x.date, x.test, x.json)
        if not x.fichier:
            a.error("macro demande --fichier")
        return macro(x.fichier, x.test)
    except brevo.ErreurBrevo as err:
        print(f"❌ Brevo : {err}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
