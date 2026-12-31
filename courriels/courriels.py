"""Courriels de Brier-Labs : les gabarits (l'envoi passe par brevo.py).

Ce module vit dans le dépôt public du site ; le pipeline (dépôt privé) le lit
en récupérant le site, pour que les deux dépôts envoient les mêmes courriels.

Trois envois, au choix de l'abonné, en anglais ou en français :
  macro       État macro du Canada, la veille de chaque publication : notre
              prévision et le résultat de la précédente (environ 4 par mois) ;
  actions     rapport actions, une fois par semaine : les appels de la semaine
              passée, notés, erreurs comprises, à côté des mêmes appels tirés
              au hasard ;
  newsletter  chaque jour de bourse, avant l'ouverture.
Plus le courriel de confirmation (double abonnement).

Chaque courriel a sa version HTML (tableaux et styles en ligne, ce que lisent
les logiciels de courriel) et sa version texte. Le pied de page porte ce
qu'exige la loi canadienne anti-pourriel : qui envoie, une adresse postale,
un contact et un lien de désabonnement ({{ unsubscribe }}, que Brevo remplace
par le lien propre à chaque abonné). Tant que ADRESSE_POSTALE vaut None, rien
ne part aux abonnés : seuls les essais (liste « test ») sont permis.

Usage :
  python -m courriels.courriels --apercu     écrit des aperçus (données d'exemple) dans apercu_courriels/
"""

from __future__ import annotations

import html
import os
import sys

SITE = "https://brier-labs.com"
# L'adresse postale exigée par la loi anti-pourriel (une case postale suffit).
# Tant qu'elle vaut None, brevo.py refuse tout envoi aux abonnés.
ADRESSE_POSTALE: str | None = "3066, avenue Lacombe, Montréal (Québec) H3T 1L4"
EXPEDITEUR = {"nom": "Brier-Labs", "personne": "Carl Costa",
              "adresse": ADRESSE_POSTALE or "[adresse postale à venir]", "contact": "contact@brier-labs.com"}
DESABONNEMENT = "{{ unsubscribe }}"   # balise de Brevo : le lien propre à chaque abonné
CONFIRMATION = "{{ doubleoptin }}"    # balise de Brevo : le lien de confirmation du double abonnement
ENVOIS = "{{ params.ENVOIS }}"        # paramètre du courriel de bienvenue : les envois choisis, en toutes lettres


def pret() -> bool:
    """Vrai quand l'adresse postale est en place : condition pour écrire aux abonnés."""
    return bool(ADRESSE_POSTALE)
NAVY, ENCRE, GRIS, FILET, FOND = "#031d58", "#16181d", "#5c6472", "#e4e7ed", "#f6f7f9"
SERIF = "Georgia, 'Times New Roman', serif"
SANS = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

LISTES = {  # en : « to … » ; fr : « recevoir … » ; fr_a : « abonné … »
    "macro": {"en": "Canada Macro State", "fr": "l’État macro du Canada", "fr_a": "à l’État macro du Canada"},
    "actions": {"en": "the weekly stock report", "fr": "le rapport actions de la semaine", "fr_a": "au rapport actions de la semaine"},
    "newsletter": {"en": "the newsletter", "fr": "la newsletter", "fr_a": "à la newsletter"},
}


def enumerer(elements: list[str], langue: str) -> str:
    if len(elements) < 2:
        return "".join(elements)
    return ", ".join(elements[:-1]) + (" and " if langue == "en" else " et ") + elements[-1]
MOIS = {"en": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
        "fr": ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]}
MOIS_LONG = {"en": ["January", "February", "March", "April", "May", "June", "July", "August", "September",
                    "October", "November", "December"],
             "fr": ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre",
                    "octobre", "novembre", "décembre"]}


def couper(t: str, n: int) -> str:
    """Coupe à n caractères au plus, sur une fin de mot."""
    return t if len(t) <= n else t[:n].rsplit(" ", 1)[0].rstrip(",;:") + "…"


def maj(t: str) -> str:
    return t[:1].upper() + t[1:]


def e(t) -> str:
    return html.escape(str(t), quote=True)


def jour(d: str, langue: str) -> str:
    a, m, j = d[:10].split("-")
    return f"{MOIS[langue][int(m) - 1]} {int(j)}" if langue == "en" else f"{'1er' if j == '01' else int(j)} {MOIS[langue][int(m) - 1]}"


def pct(x: float, langue: str) -> str:
    n = round(x * 100)
    return f"{n}%" if langue == "en" else f"{n}\u00a0%"


def nombre(x: float, dec: int, langue: str) -> str:
    s = f"{x:.{dec}f}"
    return s if langue == "en" else s.replace(".", ",")


# ------------------------------------------------------------------ gabarit

def pourquoi(langue: str, liste: str | None) -> str:
    """La raison de l'envoi, en tête du pied de page (liste None : courriel de confirmation)."""
    if liste == "bienvenue":
        return {"en": "You receive this because you confirmed your subscription on brier-labs.com. Every email we send "
                      "has a link to unsubscribe, and you can also reply to this one.",
                "fr": "Vous recevez ce courriel parce que vous avez confirmé votre abonnement sur brier-labs.com. Chaque "
                      "courriel que nous envoyons a un lien pour vous désabonner, et vous pouvez aussi répondre à celui-ci."}[langue]
    if liste is None:
        return {"en": "You receive this because this address was entered on brier-labs.com. If it was not you, "
                      "ignore this email and nothing more will be sent.",
                "fr": "Vous recevez ce courriel parce que cette adresse a été saisie sur brier-labs.com. Si ce n’est pas "
                      "vous, ignorez-le : rien d’autre ne sera envoyé."}[langue]
    return {"en": f"You receive this because you subscribed to {LISTES[liste]['en']} on brier-labs.com.",
            "fr": f"Vous recevez ce courriel parce que vous êtes abonné {LISTES[liste]['fr_a']} sur brier-labs.com."}[langue]


def page(langue: str, liste: str | None, titre: str, apercu: str, blocs: list[str], avertissement: str | None = None) -> str:
    """Le courriel entier : bandeau, blocs, pied de page légal (sans lien de désabonnement pour la confirmation)."""
    t = {"pourquoi": pourquoi(langue, liste), "stop": {"en": "Unsubscribe", "fr": "Se désabonner"}[langue]}
    stop = ("" if liste in (None, "bienvenue") else
            f'<p style="margin:0 0 10px;font-family:{SANS};font-size:12px;line-height:1.5;color:{GRIS}">'
            f'<a href="{DESABONNEMENT}" style="color:{NAVY}">{e(t["stop"])}</a></p>\n')
    corps = "".join(f'<tr><td style="padding:0 32px 24px">{b}</td></tr>' for b in blocs)
    avert = (f'<p style="margin:0 0 10px;font-family:{SANS};font-size:12px;line-height:1.5;color:{GRIS}">{e(avertissement)}</p>'
             if avertissement else "")
    return f"""<!doctype html>
<html lang="{langue}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>{e(titre)}</title>
</head>
<body style="margin:0;padding:0;background:{FOND}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{e(apercu)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:{FOND}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid {FILET}">
<tr><td style="background:{NAVY};padding:20px 32px">
<a href="{SITE}"><img src="{SITE}/logo-wordmark-white.png" alt="Brier-Labs" height="24" style="display:block;height:24px;border:0"></a>
</td></tr>
<tr><td style="padding:28px 32px 20px"><h1 style="margin:0;font-family:{SERIF};font-weight:400;font-size:28px;line-height:1.2;color:{ENCRE}">{e(titre)}</h1></td></tr>
{corps}
<tr><td style="padding:20px 32px 28px;border-top:1px solid {FILET};background:{FOND}">
{avert}<p style="margin:0 0 10px;font-family:{SANS};font-size:12px;line-height:1.5;color:{GRIS}">{e(t['pourquoi'])}</p>
{stop}<p style="margin:0;font-family:{SANS};font-size:12px;line-height:1.5;color:{GRIS}">{e(EXPEDITEUR['nom'])}, {e(EXPEDITEUR['personne'])}, {e(EXPEDITEUR['adresse'])}. {e(EXPEDITEUR['contact'])}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>"""


def para(texte: str, taille: int = 16, couleur: str = ENCRE, marge: str = "0 0 12px", gras: bool = False) -> str:
    return (f'<p style="margin:{marge};font-family:{SANS};font-size:{taille}px;line-height:1.55;color:{couleur};'
            f'{"font-weight:600;" if gras else ""}">{texte}</p>')


def bouton(texte: str, url: str) -> str:
    return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:{NAVY};border-radius:6px">'
            f'<a href="{e(url)}" style="display:inline-block;padding:12px 22px;font-family:{SANS};font-size:15px;font-weight:600;'
            f'color:#ffffff;text-decoration:none">{e(texte)}</a></td></tr></table>')


def barres(issues: list[str], p: list[float], langue: str) -> str:
    """Les trois issues et leurs probabilités, en barres faites de cellules (lisibles partout)."""
    fort = max(range(3), key=lambda i: p[i])
    lignes = []
    for i in range(3):
        largeur = max(1, round(p[i] * 100))
        couleur = NAVY if i == fort else "#9fb0d4"
        lignes.append(
            f'<tr><td style="padding:4px 12px 4px 0;font-family:{SANS};font-size:14px;color:{ENCRE};width:110px;white-space:nowrap">{e(issues[i])}</td>'
            f'<td style="padding:4px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
            f'<td width="{largeur}%" style="background:{couleur};height:10px;font-size:0;line-height:0">&nbsp;</td>'
            f'<td style="font-size:0;line-height:0">&nbsp;</td></tr></table></td>'
            f'<td style="padding:4px 0 4px 12px;font-family:{SANS};font-size:14px;font-weight:{600 if i == fort else 400};'
            f'color:{ENCRE};width:48px;text-align:right">{e(pct(p[i], langue))}</td></tr>')
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{"".join(lignes)}</table>'


def texte_brut(lignes: list[str], langue: str, liste: str | None) -> str:
    pied = [pourquoi(langue, liste)]
    if liste not in (None, "bienvenue"):
        pied.append({"en": "Unsubscribe: ", "fr": "Se désabonner : "}[langue] + DESABONNEMENT)
    return "\n".join(lignes + ["", "--"] + pied +
                     [f"{EXPEDITEUR['nom']}, {EXPEDITEUR['personne']}, {EXPEDITEUR['adresse']}. {EXPEDITEUR['contact']}"])


# ------------------------------------------------------------------ État macro du Canada

QUESTIONS = {
    "emploi": {"en": ("Jobs", "{mois} unemployment rate", ["higher", "unchanged", "lower"]),
               "fr": ("Emploi", "taux de chômage de {mois}", ["en hausse", "inchangé", "en baisse"])},
    "inflation": {"en": ("Inflation", "{mois} inflation (CPI)", ["higher", "same", "lower"]),
                  "fr": ("Inflation", "inflation de {mois} (IPC)", ["plus haute", "identique", "plus basse"])},
    "pib": {"en": ("Growth", "{mois} GDP", ["positive", "flat", "negative"]),
            "fr": ("Croissance", "PIB de {mois}", ["positive", "nulle", "négative"])},
    "taux": {"en": ("Interest rates", "Bank of Canada decision", ["raise", "hold", "cut"]),
             "fr": ("Taux d’intérêt", "décision de la Banque du Canada", ["hausse", "maintien", "baisse"])},
}
SOURCES = {"taux": {"en": "the Bank of Canada", "fr": "la Banque du Canada"},
           "autre": {"en": "Statistics Canada", "fr": "Statistique Canada"}}


def objet_macro(q: str, ref: str, langue: str) -> str:
    gabarit = QUESTIONS[q][langue][1]
    if q == "taux":
        return gabarit
    mois = MOIS_LONG[langue][int(ref[5:7]) - 1]
    if langue == "fr" and mois[0] in "aeiouéè":
        gabarit = gabarit.replace("de {mois}", "d’{mois}")
    return gabarit.format(mois=mois)


def valeur_lue(q: str, v: float, langue: str) -> str:
    t = nombre(v, 2 if q == "taux" else 1, langue)
    if q == "pib" and v > 0:
        t = "+" + t
    return t + ("%" if langue == "en" else "\u00a0%")


def courriel_macro(prevision: dict, precedente: dict | None, langue: str) -> dict:
    """prevision : {question, reference, date_publication, heure, debat: [p_haut, p_milieu, p_bas], modele: [...],
    resume_en, resume_fr (ou resume)}
    precedente : {question, reference, debat: [...], position: 0|1|2, valeur, brier} ou None."""
    q, ref = prevision["question"], prevision["reference"]
    nom, _, issues = QUESTIONS[q][langue]
    objet = objet_macro(q, ref, langue)
    p, pm = prevision["debat"], prevision["modele"]
    fort = max(range(3), key=lambda i: p[i])
    fm = max(range(3), key=lambda i: pm[i])
    quand = jour(prevision["date_publication"], langue)
    heure = prevision["heure"] if langue == "en" else prevision["heure"].replace(":", "\u00a0h\u00a0")
    if langue == "en":
        titre = f"{maj(objet)}: our forecast"
        sujet = f"{nom}: our forecast, out {quand}"
        apercu = f"{issues[fort].capitalize()}, {pct(p[fort], langue)}. Out {quand} at {heure} ET."
        intro = f"The {objet} comes out tomorrow, {quand}, at {heure} ET. Here is our forecast, recorded tonight and never edited afterwards."
        mod = f"Model alone: {issues[fm]} {pct(pm[fm], langue)}."
        lien = "See all five versions and the arguments"
    else:
        titre = f"{maj(objet)} : notre prévision"
        sujet = f"{nom} : notre prévision, publication le {quand}"
        apercu = f"{issues[fort].capitalize()}, {pct(p[fort], langue)}. Publication le {quand} à {heure} (HE)."
        intro = (f"Publication demain, {quand}, à {heure} (HE) : {objet}. Voici notre prévision, enregistrée ce soir "
                 "et jamais modifiée ensuite.")
        mod = f"Modèle seul : {issues[fm]} {pct(pm[fm], langue)}."
        lien = "Voir les cinq versions et les arguments"
    blocs = [para(e(intro)),
             para(e({"en": "Our forecast", "fr": "Notre prévision"}[langue]), 13, GRIS, "8px 0 6px", True)
             + f'<p style="margin:0 0 12px;font-family:{SERIF};font-size:30px;line-height:1.1;color:{ENCRE}">{e(issues[fort].capitalize())} '
               f'<span style="font-family:{SANS};font-size:20px;font-weight:600">{e(pct(p[fort], langue))}</span></p>'
             + barres(issues, p, langue) + para(e(mod), 14, GRIS, "12px 0 0")]
    resume = prevision.get(f"resume_{langue}") or prevision.get("resume")
    if resume:
        blocs.append(para(e(resume), 15, ENCRE, "0"))
    if precedente:
        pq = precedente["question"]
        pnom, _, pissues = QUESTIONS[pq][langue]
        ppos, pp = precedente["position"], precedente["debat"]
        pf = max(range(3), key=lambda i: pp[i])
        juste = pf == ppos
        src = SOURCES["taux" if pq == "taux" else "autre"][langue]
        if langue == "en":
            verdict = "Right call" if juste else "Missed"
            ligne = (f"{maj(objet_macro(pq, precedente['reference'], langue))}: we said {pissues[pf]} "
                     f"({pct(pp[pf], langue)}); {src} published {pissues[ppos]}"
                     + (f" ({valeur_lue(pq, precedente['valeur'], langue)})" if precedente.get("valeur") is not None else "") + ".")
            brier = f"Brier score {nombre(precedente['brier'], 2, langue)} (0 is perfect; a third on each outcome scores 0.67)."
            entete = "How the last forecast did"
        else:
            verdict = "Bonne prévision" if juste else "Prévision manquée"
            ligne = (f"{maj(objet_macro(pq, precedente['reference'], langue))} : nous disions {pissues[pf]} "
                     f"({pct(pp[pf], langue)}) ; {src} a publié {pissues[ppos]}"
                     + (f" ({valeur_lue(pq, precedente['valeur'], langue)})" if precedente.get("valeur") is not None else "") + ".")
            brier = f"Score de Brier {nombre(precedente['brier'], 2, langue)} (0 est parfait ; un tiers sur chaque issue donne 0,67)."
            entete = "Le résultat de la prévision précédente"
        couleur = "#1d6b43" if juste else "#a3261b"
        signe = "&#10003;" if juste else "&#10007;"
        blocs.append(f'<div style="border-top:1px solid {FILET};padding-top:20px">'
                     + para(e(entete), 13, GRIS, "0 0 8px", True)
                     + para(f'<span style="color:{couleur};font-weight:700">{signe} {e(verdict)}.</span> {e(ligne)}', 15)
                     + para(e(brier), 13, GRIS, "0") + "</div>")
    blocs.append(bouton(lien, f"{SITE}/canada-macro-state.html"))
    avert = {"en": "Forecasts are recorded before each release and scored in public, misses included.",
             "fr": "Les prévisions sont enregistrées avant chaque publication et notées en public, erreurs comprises."}[langue]
    texte = [titre, "", intro, "", f"{issues[fort].capitalize()} {pct(p[fort], langue)}  "
             + "  ".join(f"{issues[i]} {pct(p[i], langue)}" for i in range(3)), mod, "",
             resume or "", "", f"{SITE}/canada-macro-state.html"]
    return {"sujet": sujet, "html": page(langue, "macro", titre, apercu, blocs, avert), "texte": texte_brut(texte, langue, "macro"), "apercu": apercu}


# ------------------------------------------------------------------ rapport actions (hebdomadaire)

def courriel_actions(semaine: dict, langue: str) -> dict:
    """semaine : {du, au, seances, appels, justes, hasard (taux de réussite des mêmes appels tirés au hasard),
    par_type: {BUY: (n, justes), HOLD: (...), SELL: (...)}}"""
    taux = semaine["justes"] / semaine["appels"] if semaine["appels"] else 0
    du, au = jour(semaine["du"], langue), jour(semaine["au"], langue)
    noms = {"en": {"BUY": "Buy", "HOLD": "Hold", "SELL": "Sell"}, "fr": {"BUY": "Acheter", "HOLD": "Conserver", "SELL": "Vendre"}}[langue]
    if langue == "en":
        titre, sujet = f"Stock calls, {du} to {au}", f"Our stock calls this week: {pct(taux, langue)} right"
        apercu = f"{semaine['justes']} of {semaine['appels']} next-session calls were right."
        intro = (f"Over {semaine['seances']} sessions, {semaine['justes']} of our {semaine['appels']} next-session calls were right "
                 f"({pct(taux, langue)}). The same calls shuffled at random among the stocks would have scored "
                 f"{pct(semaine['hasard'], langue)}: that is the bar for skill, not 33%.")
        entetes, lien = ("Call", "Calls", "Right"), "See every call and the full record"
        note = "One week is mostly noise: the January review uses all sessions, with its margin of error."
        avert = "Brier-Labs is a research project, not investment advice. Past accuracy does not predict future accuracy."
    else:
        titre, sujet = f"Appels actions, du {du} au {au}", f"Nos appels de la semaine : {pct(taux, langue)} de réussite"
        apercu = f"{semaine['justes']} appels justes sur {semaine['appels']} à une séance."
        intro = (f"Sur {semaine['seances']} séances, {semaine['justes']} de nos {semaine['appels']} appels à une séance étaient justes "
                 f"({pct(taux, langue)}). Les mêmes appels redistribués au hasard entre les titres auraient obtenu "
                 f"{pct(semaine['hasard'], langue)} : c’est la barre de la compétence, pas 33 %.")
        entetes, lien = ("Appel", "Appels", "Justes"), "Voir chaque appel et tout le relevé"
        note = "Une semaine, c’est surtout du bruit : le bilan de janvier utilise toutes les séances, avec sa marge d’erreur."
        avert = "Brier-Labs est un projet de recherche, pas un conseil en investissement. La justesse passée ne préjuge pas de la justesse future."
    lignes = "".join(
        f'<tr><td style="padding:8px 0;border-top:1px solid {FILET};font-family:{SANS};font-size:15px;color:{ENCRE}">{e(noms[k])}</td>'
        f'<td style="padding:8px 0;border-top:1px solid {FILET};font-family:{SANS};font-size:15px;color:{ENCRE};text-align:right">{n}</td>'
        f'<td style="padding:8px 0;border-top:1px solid {FILET};font-family:{SANS};font-size:15px;color:{ENCRE};text-align:right">'
        f'{e(pct(j / n, langue)) if n else "–"}</td></tr>'
        for k, (n, j) in semaine["par_type"].items())
    tableau = (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
               f'<tr><td style="padding:0 0 6px;font-family:{SANS};font-size:12px;color:{GRIS}">{entetes[0]}</td>'
               f'<td style="padding:0 0 6px;font-family:{SANS};font-size:12px;color:{GRIS};text-align:right">{entetes[1]}</td>'
               f'<td style="padding:0 0 6px;font-family:{SANS};font-size:12px;color:{GRIS};text-align:right">{entetes[2]}</td></tr>{lignes}</table>')
    blocs = [para(e(intro)), tableau, para(e(note), 14, GRIS, "0"), bouton(lien, f"{SITE}/results.html")]
    texte = [titre, "", intro, ""] + [f"{noms[k]}: {n} ({pct(j / n, langue) if n else '–'})" for k, (n, j) in semaine["par_type"].items()] \
        + ["", note, "", f"{SITE}/results.html", "", avert]
    return {"sujet": sujet, "html": page(langue, "actions", titre, apercu, blocs, avert), "texte": texte_brut(texte, langue, "actions"), "apercu": apercu}


# ------------------------------------------------------------------ newsletter

def courriel_newsletter(edition: dict, langue: str) -> dict:
    """edition : une entrée de newsletter.json (titre_en/fr, intro_en/fr, nouvelles[...], date)."""
    titre = edition[f"titre_{langue}"]
    intro = edition[f"intro_{langue}"]
    sujet = titre
    # Le courriel reste court : le titre et le « pourquoi ça compte » de chaque nouvelle (format 2), ou le début du
    # résumé (éditions plus anciennes) ; l'histoire du jour, les images et les graphiques sont sur le site.
    histoires = "".join(
        f'<tr><td style="padding:12px 0;border-top:1px solid {FILET}">'
        + para(e(n[f"titre_{langue}"]), 16, ENCRE, "0 0 4px", True)
        + para(e(couper(n.get(f"pourquoi_{langue}") or n.get(f"resume_{langue}", ""), 260)), 14, GRIS, "0")
        + "</td></tr>" for n in edition.get("nouvelles", [])[:6])
    # « En bref » : une ligne par brève, sa source en lien discret.
    brefs = [b for b in edition.get("en_bref", []) if b.get(f"texte_{langue}")][:8]
    bref_html = ""
    if brefs:
        lignes = "".join(
            f'<tr><td style="padding:0 8px 8px 0;vertical-align:top;font-family:{SANS};font-size:14px;line-height:1.5;color:{NAVY}">•</td>'
            f'<td style="padding:0 0 8px;font-family:{SANS};font-size:14px;line-height:1.5;color:{ENCRE}">{e(b[f"texte_{langue}"])}'
            + "".join(f' <a href="{e(s["url"])}" style="color:{GRIS};font-size:12px">{e(s["nom"])}</a>' for s in b.get("sources", [])[:2])
            + "</td></tr>" for b in brefs)
        bref_html = (para({"en": "In brief", "fr": "En bref"}[langue], 16, ENCRE, "18px 0 8px", True)
                     + f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{lignes}</table>')
    lien = {"en": "Read the full edition: the story, charts and sector calls",
            "fr": "Lire l’édition complète : l’histoire, les graphiques et les prévisions"}[langue]
    adresse = f"{SITE}/newsletter/{edition.get('date', '')}"  # la page de l’édition (api/edition.js)
    avert = {"en": "Written by an AI from the news it cites. Hypotheses for research, not investment advice.",
             "fr": "Rédigée par une IA à partir des nouvelles qu’elle cite. Hypothèses de recherche, pas des conseils d’investissement."}[langue]
    blocs = [para(e(intro)), f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">{histoires}</table>']
    if bref_html:
        blocs.append(bref_html)
    blocs.append(bouton(lien, adresse))
    texte = [titre, "", intro, ""] + [f"- {n[f'titre_{langue}']}" for n in edition.get("nouvelles", [])[:6]]
    if brefs:
        texte += ["", {"en": "In brief", "fr": "En bref"}[langue]] + [
            f"- {b[f'texte_{langue}']} ({', '.join(s['nom'] for s in b.get('sources', [])[:2])})" for b in brefs]
    texte += ["", adresse, "", avert]
    return {"sujet": sujet, "html": page(langue, "newsletter", titre, intro[:140], blocs, avert),
            "texte": texte_brut(texte, langue, "newsletter"), "apercu": intro[:140]}


# ------------------------------------------------------------------ confirmation (double abonnement)

def courriel_confirmation(langue: str) -> dict:
    """Le gabarit de double abonnement, gardé chez Brevo : le même pour tous, quelle que soit la sélection
    (Brevo n'y passe pas les listes choisies). {{ doubleoptin }} devient le lien de confirmation."""
    if langue == "en":
        sujet = titre = "Confirm your Brier-Labs subscription"
        intro = ("You asked to receive emails from Brier-Labs. Click below to confirm, and you will get only the ones "
                 "you picked. The link works once.")
        b = "Confirm my subscription"
    else:
        sujet = titre = "Confirmez votre abonnement à Brier-Labs"
        intro = ("Vous avez demandé à recevoir des courriels de Brier-Labs. Cliquez ci-dessous pour confirmer : vous "
                 "recevrez seulement ceux que vous avez choisis. Le lien ne sert qu’une fois.")
        b = "Confirmer mon abonnement"
    blocs = [para(e(intro)), bouton(b, CONFIRMATION)]
    return {"sujet": sujet, "html": page(langue, None, titre, intro[:140], blocs),
            "texte": texte_brut([titre, "", intro, "", CONFIRMATION], langue, None)}


# ------------------------------------------------------------------ bienvenue (après la confirmation)

def courriel_bienvenue(langue: str) -> dict:
    """Le gabarit « votre abonnement est actif », gardé chez Brevo et envoyé par api/bienvenue.js juste après le clic
    de confirmation. {{ params.ENVOIS }} devient les envois choisis (« la newsletter et l’État macro du Canada »)."""
    if langue == "en":
        sujet = "Your Brier-Labs subscription is active"
        titre = "You’re subscribed"
        intro = f"Your subscription is now active. You will receive {ENVOIS}."
        quand = ("The newsletter arrives each trading day before the market opens. The Canada Macro State arrives the "
                 "evening before each release, about four a month. The stock report comes once a week, starting after "
                 "our January 14 review.")
        fin = "Every call we make is scored in public, misses included. You can follow the record on the site."
        b = "See the record"
    else:
        sujet = "Votre abonnement à Brier-Labs est actif"
        titre = "Vous êtes abonné"
        intro = f"Votre abonnement est maintenant actif. Vous recevrez {ENVOIS}."
        quand = ("La newsletter arrive chaque jour de bourse, avant l’ouverture. L’État macro du Canada arrive la veille "
                 "de chaque publication, environ quatre fois par mois. Le rapport actions viendra une fois par semaine, "
                 "à partir du bilan du 14 janvier.")
        fin = "Chacune de nos prévisions est notée en public, erreurs comprises. Vous pouvez suivre le relevé sur le site."
        b = "Voir le relevé"
    blocs = [para(e(intro), 17, ENCRE, "0 0 14px", True), para(e(quand)), para(e(fin)), bouton(b, SITE)]
    return {"sujet": sujet, "html": page(langue, "bienvenue", titre, intro[:140], blocs),
            "texte": texte_brut([titre, "", intro, "", quand, "", fin, "", SITE], langue, "bienvenue"), "apercu": intro}


# ------------------------------------------------------------------ aperçus

EXEMPLES = {
    "macro": ({"question": "emploi", "reference": "2026-12", "date_publication": "2027-01-08", "heure": "8:30",
               "debat": [0.35, 0.27, 0.38], "modele": [0.32, 0.27, 0.41],
               "resume": "[Sample] The unemployment rate fell to 6.4% in November; the model leans toward a small rise or no change."},
              {"question": "pib", "reference": "2026-10", "debat": [0.7228, 0.099, 0.1782], "position": 0, "valeur": 0.2, "brier": 0.118}),
    "actions": {"du": "2026-12-14", "au": "2026-12-18", "seances": 4, "appels": 116, "justes": 39, "hasard": 0.302,
                "par_type": {"BUY": (34, 12), "HOLD": (64, 17), "SELL": (18, 10)}},
}


def apercus(dossier: str = "apercu_courriels") -> list[str]:
    import json
    os.makedirs(dossier, exist_ok=True)
    edition = None
    chemin = os.environ.get("NEWSLETTER_JSON", "")
    if chemin and os.path.exists(chemin):
        edition = json.load(open(chemin, encoding="utf-8"))["editions"][0]
    elif os.path.exists("newsletter.json"):
        edition = json.load(open("newsletter.json", encoding="utf-8"))["editions"][0]
    faits = []
    for langue in ("en", "fr"):
        lots = {"macro": courriel_macro(*EXEMPLES["macro"], langue), "actions": courriel_actions(EXEMPLES["actions"], langue),
                "confirmation": courriel_confirmation(langue), "bienvenue": courriel_bienvenue(langue)}
        if edition:
            lots["newsletter"] = courriel_newsletter(edition, langue)
        for nom, c in lots.items():
            f = os.path.join(dossier, f"{nom}.{langue}.html")
            open(f, "w", encoding="utf-8").write(c["html"])
            open(f.replace(".html", ".txt"), "w", encoding="utf-8").write(f"Subject: {c['sujet']}\n\n{c['texte']}")
            faits.append(f)
    return faits


if __name__ == "__main__":
    if "--apercu" not in sys.argv:
        print(__doc__)
        sys.exit(0)
    for f in apercus():
        print(f)
