"""Tests des courriels (python -m pytest courriels) : gabarits et garde-fous d'envoi, sans appeler Brevo."""

import pytest

from courriels import brevo
from courriels import courriels as c

BALISES = (c.DESABONNEMENT, c.CONFIRMATION, c.ENVOIS)


def _abonnes():
    for langue in ("en", "fr"):
        yield "macro", langue, c.courriel_macro(*c.EXEMPLES["macro"], langue)
        yield "actions", langue, c.courriel_actions(c.EXEMPLES["actions"], langue)
        yield "newsletter", langue, c.courriel_newsletter(
            {"titre_en": "T", "titre_fr": "T", "intro_en": "I", "intro_fr": "I",
             "nouvelles": [{"titre_en": "A", "titre_fr": "A", "resume_en": "x " * 300, "resume_fr": "x " * 300}]}, langue)


def test_pied_de_page_legal_partout():
    for nom, langue, m in _abonnes():
        for part in (m["html"], m["texte"]):
            assert c.DESABONNEMENT in part, (nom, langue)
            assert c.EXPEDITEUR["adresse"] in part and c.EXPEDITEUR["contact"] in part, (nom, langue)
        assert m["sujet"] and m["apercu"] and f'lang="{langue}"' in m["html"]


def test_confirmation_sans_desabonnement_mais_avec_le_lien():
    for langue in ("en", "fr"):
        m = c.courriel_confirmation(langue)
        assert c.CONFIRMATION in m["html"] and c.DESABONNEMENT not in m["html"]
        assert c.EXPEDITEUR["contact"] in m["html"]


def test_pas_de_champ_oublie():
    tous = list(_abonnes()) + [("confirmation", g, c.courriel_confirmation(g)) for g in ("en", "fr")] \
        + [("bienvenue", g, c.courriel_bienvenue(g)) for g in ("en", "fr")]
    for nom, langue, m in tous:
        reste = m["html"]
        for b in BALISES:
            reste = reste.replace(b, "")
        assert "{{" not in reste and "}}" not in reste, (nom, langue)
        assert "[MAILING" not in reste and "[CONTACT" not in reste, (nom, langue)


def test_verdict_et_signe():
    m = c.courriel_macro(*c.EXEMPLES["macro"], "en")
    assert "Right call" in m["html"] and "(+0.2%)" in m["html"]
    prev, dernier = c.EXEMPLES["macro"]
    rate = c.courriel_macro(prev, {**dernier, "position": 2}, "fr")
    assert "Prévision manquée" in rate["html"]


def test_couper_sur_un_mot():
    assert c.couper("un deux trois quatre", 9) == "un deux…"
    assert c.couper("court", 10) == "court"


# ------------------------------------------------------------------ garde-fous d'envoi (Brevo simulé)

class FauxBrevo:
    def __init__(self, abonnes=3, campagnes=None):
        self.abonnes, self.campagnes, self.appels = abonnes, campagnes or [], []

    def __call__(self, methode, chemin, corps=None, essais=3):
        self.appels.append((methode, chemin.split("?")[0]))
        if chemin.startswith("/contacts/lists"):
            return {"lists": [{"id": 7, "name": "newsletter-fr", "uniqueSubscribers": self.abonnes},
                              {"id": 9, "name": "test", "uniqueSubscribers": 1}]}
        if chemin.startswith("/emailCampaigns?"):
            return {"campaigns": self.campagnes}
        if methode == "POST" and chemin == "/emailCampaigns":
            return {"id": 42}
        return {}


@pytest.fixture
def faux(monkeypatch):
    f = FauxBrevo()
    monkeypatch.setattr(brevo, "appel", f)
    return f


def test_rien_aux_abonnes_sans_adresse_postale(faux, monkeypatch):
    monkeypatch.setattr(c, "ADRESSE_POSTALE", None)
    assert brevo.envoyer("newsletter-fr 2027-01-05", {"sujet": "s", "html": "h"}, "newsletter", "fr", dire=lambda *_: None) == "bloque"
    assert faux.appels == []


def test_la_liste_test_marche_sans_adresse(faux, monkeypatch):
    monkeypatch.setattr(c, "ADRESSE_POSTALE", None)
    r = brevo.envoyer("newsletter-fr 2027-01-05", {"sujet": "s", "html": "h"}, "newsletter", "fr", test=True, dire=lambda *_: None)
    assert r == "envoye" and ("POST", "/emailCampaigns/42/sendNow") in faux.appels


def test_pas_de_doublon(monkeypatch):
    f = FauxBrevo(campagnes=[{"id": 5, "name": "newsletter-fr 2027-01-05", "status": "sent"}])
    monkeypatch.setattr(brevo, "appel", f)
    monkeypatch.setattr(c, "ADRESSE_POSTALE", "C.P. 1, Montréal")
    assert brevo.envoyer("newsletter-fr 2027-01-05", {"sujet": "s", "html": "h"}, "newsletter", "fr", dire=lambda *_: None) == "deja"
    assert not any(a[0] == "POST" for a in f.appels)


def test_liste_vide_sautee(monkeypatch):
    f = FauxBrevo(abonnes=0)
    monkeypatch.setattr(brevo, "appel", f)
    monkeypatch.setattr(c, "ADRESSE_POSTALE", "C.P. 1, Montréal")
    assert brevo.envoyer("newsletter-fr 2027-01-05", {"sujet": "s", "html": "h"}, "newsletter", "fr", dire=lambda *_: None) == "vide"


def test_pas_d_envoi_automatique_l_apres_midi(monkeypatch, tmp_path, capsys):
    import datetime as dt
    from courriels import envoyer

    class Tard(dt.datetime):
        @classmethod
        def now(cls, tz=None):
            return dt.datetime(2027, 1, 5, 23, 15, tzinfo=tz)

    monkeypatch.setattr(dt, "datetime", Tard)
    appels = []
    monkeypatch.setattr(brevo, "envoyer", lambda *a, **k: appels.append(a))
    f = tmp_path / "n.json"
    f.write_text('{"editions": [{"date": "2027-01-05"}]}')
    assert envoyer.newsletter(None, False, str(f)) == 0
    assert appels == [] and "trop tard" in capsys.readouterr().out


def test_bienvenue_sans_desabonnement_mais_avec_les_envois():
    for langue in ("en", "fr"):
        m = c.courriel_bienvenue(langue)
        assert c.ENVOIS in m["html"] and c.DESABONNEMENT not in m["html"]
        assert c.EXPEDITEUR["adresse"] in m["html"] and c.EXPEDITEUR["contact"] in m["html"]


def test_newsletter_courte_avec_lien_vers_l_edition():
    edition = {"date": "2026-12-28", "titre_fr": "T", "titre_en": "T", "intro_fr": "I", "intro_en": "I",
               "nouvelles": [{"titre_fr": "N1", "titre_en": "N1", "resume_fr": "Long résumé " * 40, "resume_en": "Long summary " * 40,
                              "pourquoi_fr": "Ce qui compte.", "pourquoi_en": "What matters."},
                             {"titre_fr": "N2", "titre_en": "N2", "resume_fr": "Ancien format.", "resume_en": "Old format."}]}
    for langue in ("fr", "en"):
        m = c.courriel_newsletter(edition, langue)
        assert "/newsletter/2026-12-28" in m["html"] and "/newsletter/2026-12-28" in m["texte"]
        assert ("Ce qui compte." if langue == "fr" else "What matters.") in m["html"]
        assert ("Ancien format." if langue == "fr" else "Old format.") in m["html"]  # sans « pourquoi », le résumé
        assert ("Long résumé" if langue == "fr" else "Long summary") not in m["html"]


def test_newsletter_avec_en_bref():
    edition = {"date": "2026-12-31", "titre_fr": "T", "titre_en": "T", "intro_fr": "I", "intro_en": "I",
               "nouvelles": [{"titre_fr": "N1", "titre_en": "N1", "pourquoi_fr": "P", "pourquoi_en": "P"}],
               "en_bref": [{"texte_fr": "Une brève.", "texte_en": "A brief.",
                            "sources": [{"nom": "AP (Yahoo Finance)", "url": "https://example.com/a"}]}]}
    for langue in ("fr", "en"):
        m = c.courriel_newsletter(edition, langue)
        mot, txt = ("En bref", "Une brève.") if langue == "fr" else ("In brief", "A brief.")
        assert mot in m["html"] and txt in m["html"] and "https://example.com/a" in m["html"]
        assert txt in m["texte"] and "AP (Yahoo Finance)" in m["texte"]
    sans = dict(edition, en_bref=[])
    assert "In brief" not in c.courriel_newsletter(sans, "en")["html"]
