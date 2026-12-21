"""Integration test delle pagine del sito con un Supabase finto.

Controllano che ogni pagina chiami Supabase nel modo giusto e mostri
cio' che serve in base ai dati e al ruolo dell'utente.
"""
import re
import pytest
from conftest import scritture, rpc, chiamate

UTENTE = {"id": "u-1", "user_metadata": {"full_name": "Mario", "avatar_url": ""}}
ADMIN = {"id": "a-1", "user_metadata": {"full_name": "Mareeo"}}
CANTANTI = [
    {"id": 1, "nome": "Anna", "brano": "Uno", "foto_url": None},
    {"id": 2, "nome": "Bruno", "brano": "Due", "foto_url": None},
]


def db(televoto=False, giuria=False, cantanti=CANTANTI, extra=None):
    d = {
        "serate": [
            {"id": 1, "numero": 1, "nome": "Audizioni", "televoto_aperto": televoto, "giuria_aperta": giuria,
             "peso_giuria": 60, "risultati_pubblici": False},
            {"id": 2, "numero": 2, "nome": "Duetti", "televoto_aperto": False, "giuria_aperta": False,
             "peso_giuria": 60, "risultati_pubblici": False},
        ],
        "cantanti": cantanti,
        "serata_cantanti": [{"serata_id": 1, "cantante_id": c["id"], "ordine": i} for i, c in enumerate(cantanti)],
        "voti": [], "voti_giuria": [], "giudici": [], "bonus": [],
    }
    d.update(extra or {})
    return d


def leggi(pg):
    return pg.inner_text("body")


# ======================= Configurazione =======================

def test_senza_configurazione_mostra_avviso(apri):
    pg = apri("index.html", config="window.FESTIVAL_CONFIG={SUPABASE_URL:'https://IL-TUO-PROGETTO.supabase.co',SUPABASE_ANON_KEY:'LA-TUA'}")
    assert "Configurazione mancante" in leggi(pg)
    assert not any("createClient" in c for c in chiamate(pg))


def test_il_client_usa_url_e_chiave_della_config(apri):
    pg = apri("index.html", {"db": db()})
    assert {"createClient": ["https://test.supabase.co", "sb_publishable_test"]} in chiamate(pg)


# ======================= Pagina di voto =======================

def test_televoto_chiuso(apri):
    pg = apri("index.html", {"db": db(televoto=False)})
    assert "Televoto chiuso" in leggi(pg)


def test_ospite_vede_i_cantanti_ma_non_puo_votare(apri):
    pg = apri("index.html", {"db": db(televoto=True)})
    assert "Accedi con Discord per votare" in leggi(pg)
    assert pg.locator(".cantante").count() == 2
    assert pg.locator(".cantante[disabled]").count() == 2


def test_login_con_discord_torna_sulla_stessa_pagina(apri):
    pg = apri("index.html", {"db": db(televoto=True)})
    pg.click("[data-login]")
    pg.wait_for_timeout(200)
    login = [c["login"] for c in chiamate(pg) if "login" in c][0]
    assert login["provider"] == "discord"
    assert login["options"]["redirectTo"].endswith("/index.html")


def test_utente_vota_con_conferma(apri):
    pg = apri("index.html", {"user": UTENTE, "db": db(televoto=True)})
    pg.click(".cantante[data-id='2']")
    assert "Voti Bruno?" in leggi(pg)
    pg.click("[data-vota]")
    pg.wait_for_timeout(300)
    s = scritture(pg, "voti")
    assert s == [{"tabella": "voti", "tipo": "insert", "valori": {"serata_id": 1, "cantante_id": 2}, "filtri": {}}]


def test_annulla_non_vota(apri):
    pg = apri("index.html", {"user": UTENTE, "db": db(televoto=True)})
    pg.click(".cantante[data-id='1']")
    pg.click("[data-annulla]")
    assert scritture(pg, "voti") == []


def test_chi_ha_gia_votato_vede_il_suo_voto_e_non_rivota(apri):
    d = db(televoto=True, extra={"voti": [{"serata_id": 1, "user_id": "u-1", "cantante_id": 2}]})
    pg = apri("index.html", {"user": UTENTE, "db": d})
    assert "Hai votato Bruno" in leggi(pg)
    assert pg.locator(".cantante[disabled]").count() == 2
    assert "Il tuo voto" in pg.inner_text(".cantante[data-id='2']")


@pytest.mark.parametrize("codice,messaggio", [
    ("23505", "Hai già votato"),
    ("42501", "Il televoto è stato chiuso"),
])
def test_errori_del_voto_mostrati_in_italiano(apri, codice, messaggio):
    stato = {"user": UTENTE, "db": db(televoto=True), "errori": {"voti:insert": {"code": codice, "message": "x"}}}
    pg = apri("index.html", stato)
    pg.click(".cantante[data-id='1']")
    pg.click("[data-vota]")
    pg.wait_for_selector("#toast.mostra")
    assert messaggio in pg.inner_text("#toast")


def test_nomi_con_html_non_vengono_eseguiti(apri):
    cattivi = [{"id": 9, "nome": '<img src=x onerror="window.__XSS=1">', "brano": "<b>x</b>", "foto_url": "javascript:alert(1)"}]
    pg = apri("index.html", {"db": db(televoto=True, cantanti=cattivi)})
    pg.wait_for_timeout(300)
    assert pg.evaluate("window.__XSS") is None
    assert pg.locator(".cantante img").count() == 0
    assert '<img src=x onerror="window.__XSS=1">' in leggi(pg)


# ======================= Anteprima (Vedi come) =======================

def test_admin_in_anteprima_partecipante_non_salva_il_voto(apri):
    pg = apri("index.html?vista=partecipante", {"user": ADMIN, "admin": True, "db": db(televoto=True)})
    assert "Anteprima" in pg.inner_text(".barra-anteprima")
    pg.click(".cantante[data-id='1']")
    pg.click("[data-vota]")
    pg.wait_for_selector("#toast.mostra")
    assert "non è stato salvato" in pg.inner_text("#toast")
    assert scritture(pg, "voti") == []


def test_admin_in_anteprima_ospite_vede_il_login(apri):
    pg = apri("index.html?vista=ospite", {"user": ADMIN, "admin": True, "db": db(televoto=True)})
    assert "Accedi con Discord per votare" in leggi(pg)


def test_chi_non_e_admin_non_vede_la_barra_ne_entra_in_anteprima(apri):
    pg = apri("index.html?vista=ospite", {"user": UTENTE, "admin": False, "db": db(televoto=True)})
    pg.wait_for_timeout(300)
    assert pg.locator(".barra-anteprima").count() == 0
    assert "Scegli il tuo cantante" in leggi(pg)


@pytest.mark.parametrize("pagina", ["index.html", "giudici.html", "live.html", "admin.html"])
def test_la_barra_admin_ce_su_ogni_pagina(apri, pagina):
    pg = apri(pagina, {"user": ADMIN, "admin": True, "db": db()})
    pg.wait_for_selector(".barra-anteprima")
    assert pg.locator(".barra-anteprima").count() == 1
    assert pg.locator(".barra-anteprima a[href='admin.html']").count() == 1


# ======================= Pagina giudici =======================

def test_giudici_senza_login(apri):
    pg = apri("giudici.html", {"db": db(giuria=True)})
    assert "Area giuria" in leggi(pg)


def test_utente_non_giudice_vede_il_codice_da_mandare(apri):
    pg = apri("giudici.html", {"user": UTENTE, "db": db(giuria=True)})
    assert "Non sei ancora nella giuria" in leggi(pg)
    assert pg.inner_text("pre.codice") == "u-1"


def test_giudice_a_giuria_chiusa(apri):
    d = db(giuria=False, extra={"giudici": [{"user_id": "u-1", "nome": "Faya"}]})
    pg = apri("giudici.html", {"user": UTENTE, "db": d})
    assert "Ciao Faya" in leggi(pg)
    assert "chiusa" in leggi(pg)


def test_giudice_vota_da_1_a_10(apri):
    d = db(giuria=True, extra={"giudici": [{"user_id": "u-1", "nome": "Faya"}]})
    pg = apri("giudici.html", {"user": UTENTE, "db": d})
    assert pg.locator("[data-c='1'][data-p]").count() == 10
    pg.click("[data-c='2'][data-p='7']")
    pg.wait_for_timeout(300)
    s = scritture(pg, "voti_giuria")
    assert len(s) == 1
    v = s[0]
    assert v["tipo"] == "upsert"
    assert v["opzioni"] == {"onConflict": "serata_id,cantante_id,giudice_id"}
    assert (v["valori"]["serata_id"], v["valori"]["cantante_id"], v["valori"]["giudice_id"], v["valori"]["punteggio"]) == (1, 2, "u-1", 7)
    assert "1/2" in leggi(pg)


def test_giudice_vede_i_voti_gia_dati(apri):
    d = db(giuria=True, extra={"giudici": [{"user_id": "u-1", "nome": "Faya"}],
                              "voti_giuria": [{"serata_id": 1, "giudice_id": "u-1", "cantante_id": 1, "punteggio": 8}]})
    pg = apri("giudici.html", {"user": UTENTE, "db": d})
    assert pg.locator("[data-c='1'][data-p='8'].scelto").count() == 1
    assert "1/2" in leggi(pg)


def test_giudice_voto_rifiutato_se_la_giuria_chiude(apri):
    d = db(giuria=True, extra={"giudici": [{"user_id": "u-1", "nome": "Faya"}]})
    pg = apri("giudici.html", {"user": UTENTE, "db": d, "errori": {"voti_giuria:upsert": {"code": "42501", "message": "rls"}}})
    pg.click("[data-c='1'][data-p='9']")
    pg.wait_for_selector("#toast.mostra")
    assert "giuria è stata chiusa" in pg.inner_text("#toast")


def test_admin_in_anteprima_giudice_non_salva(apri):
    pg = apri("giudici.html?vista=giudice", {"user": ADMIN, "admin": True, "db": db(giuria=True)})
    pg.click("[data-c='1'][data-p='5']")
    pg.wait_for_selector("#toast.mostra")
    assert scritture(pg, "voti_giuria") == []
    assert pg.locator("[data-c='1'][data-p='5'].scelto").count() == 1


# ======================= Classifica live =======================

CLASSIFICA = [
    {"cantante_id": 2, "nome": "Bruno", "brano": "Due", "foto_url": None, "voti_televoto": 10, "perc_televoto": 50,
     "media_giuria": 8, "giudici_votanti": 2, "punti_bonus": 5, "motivi_bonus": "Testo migliore (+5)", "punteggio": 73},
    {"cantante_id": 1, "nome": "Anna", "brano": "Uno", "foto_url": None, "voti_televoto": 8, "perc_televoto": 40,
     "media_giuria": 7, "giudici_votanti": 2, "punti_bonus": 0, "motivi_bonus": None, "punteggio": 58},
    {"cantante_id": 3, "nome": "Carla", "brano": "Tre", "foto_url": None, "voti_televoto": 2, "perc_televoto": 10,
     "media_giuria": None, "giudici_votanti": 0, "punti_bonus": 0, "motivi_bonus": None, "punteggio": 4},
]


def nomi_in_ordine(pg):
    return pg.evaluate("""[...document.querySelectorAll('.riga-live')]
        .sort((a,b) => parseFloat(a.style.top) - parseFloat(b.style.top))
        .map(r => r.querySelector('.nome').textContent)""")


def test_live_mostra_la_classifica_in_ordine(apri):
    pg = apri("live.html?serata=1", {"user": ADMIN, "admin": True, "db": db(), "classifica": CLASSIFICA})
    pg.wait_for_selector(".riga-live")
    pg.wait_for_timeout(900)
    assert nomi_in_ordine(pg) == ["Bruno", "Anna", "Carla"]
    assert "73.0 pt" in leggi(pg)
    assert "Bonus +5" in leggi(pg)
    assert "Giuria –" in leggi(pg)
    assert rpc(pg, "classifica")[0]["args"] == {"p_serata": 1}


def test_live_top_e_punteggi_nascosti(apri):
    pg = apri("live.html?serata=1&top=2&punti=0&dettagli=0", {"user": ADMIN, "admin": True, "db": db(), "classifica": CLASSIFICA})
    pg.wait_for_selector(".riga-live")
    assert pg.locator(".riga-live").count() == 2
    assert " pt" not in leggi(pg)
    assert "Televoto 50" not in leggi(pg)


def test_live_non_visibile_senza_permessi(apri):
    pg = apri("live.html?serata=1", {"db": db(), "rpcErrori": {"classifica": {"message": "Risultati non disponibili"}}})
    pg.wait_for_selector("text=Classifica non visibile")


# ======================= Pannello admin =======================

def test_admin_non_autorizzato_vede_come_diventarlo(apri):
    pg = apri("admin.html", {"user": UTENTE, "admin": False, "db": db()})
    assert "Non sei ancora admin" in leggi(pg)
    assert "insert into public.admins (user_id) values ('u-1');" in pg.inner_text("#sql")


def test_admin_apre_e_chiude_televoto_e_giuria(apri):
    pg = apri("admin.html", {"user": ADMIN, "admin": True, "db": db()})
    pg.click("[data-apri='2']")
    pg.click("[data-apri-giuria='1']")
    pg.wait_for_timeout(300)
    assert rpc(pg, "apri_televoto")[0]["args"] == {"p_serata": 2}
    assert rpc(pg, "apri_giuria")[0]["args"] == {"p_serata": 1}


def test_admin_cambia_il_peso_della_giuria(apri):
    pg = apri("admin.html", {"user": ADMIN, "admin": True, "db": db()})
    pg.fill("[data-peso='1']", "70")
    pg.dispatch_event("[data-peso='1']", "change")
    pg.wait_for_timeout(300)
    s = scritture(pg, "serate")
    assert s[-1]["valori"] == {"peso_giuria": 70} and s[-1]["filtri"] == {"id": 1}


def test_admin_aggiunge_un_cantante(apri):
    pg = apri("admin.html", {"user": ADMIN, "admin": True, "db": db()})
    pg.click("[data-scheda='cantanti']")
    pg.fill("#nuovo-cantante [name=nome]", "  Lisa  ")
    pg.fill("#nuovo-cantante [name=brano]", "Money")
    pg.click("#nuovo-cantante button[type=submit]")
    pg.wait_for_timeout(300)
    assert scritture(pg, "cantanti")[0]["valori"] == {"nome": "Lisa", "brano": "Money", "foto_url": None}


def test_admin_assegna_un_bonus(apri):
    pg = apri("admin.html", {"user": ADMIN, "admin": True, "db": db()})
    pg.click("[data-scheda='bonus']")
    pg.select_option("#nuovo-bonus [name=cantante]", "2")
    pg.fill("#nuovo-bonus [name=punti]", "-2.5")
    pg.click("[data-motivo='Miglior duetto']")
    pg.click("#nuovo-bonus button[type=submit]")
    pg.wait_for_timeout(300)
    assert scritture(pg, "bonus")[0]["valori"] == {"serata_id": 1, "cantante_id": 2, "punti": -2.5, "motivo": "Miglior duetto"}


def test_admin_aggiunge_un_giudice_e_controlla_il_codice(apri):
    pg = apri("admin.html", {"user": ADMIN, "admin": True, "db": db()})
    pg.click("[data-scheda='giudici']")
    pg.fill("#nuovo-giudice [name=nome]", "Leo")
    pg.fill("#nuovo-giudice [name=codice]", "non-valido")
    pg.click("#nuovo-giudice button[type=submit]")
    pg.wait_for_selector("#toast.mostra")
    assert scritture(pg, "giudici") == []
    codice = "7cd7f6d9-c3bd-4b61-9913-f8a53d1b6078"
    pg.fill("#nuovo-giudice [name=codice]", codice)
    pg.click("#nuovo-giudice button[type=submit]")
    pg.wait_for_timeout(300)
    assert scritture(pg, "giudici")[0]["valori"] == {"user_id": codice, "nome": "Leo"}


def test_admin_azzera_voti_di_televoto_e_giuria(apri):
    pg = apri("admin.html", {"user": ADMIN, "admin": True, "db": db()})
    pg.on("dialog", lambda d: d.accept())
    pg.click("[data-azzera='1']")
    pg.wait_for_timeout(400)
    tabelle = [(s["tabella"], s["tipo"], s["filtri"]) for s in scritture(pg) if s["tipo"] == "delete"]
    assert ("voti_giuria", "delete", {"serata_id": 1}) in tabelle
    assert ("voti", "delete", {"serata_id": 1}) in tabelle


def test_admin_classifica_tabella(apri):
    pg = apri("admin.html", {"user": ADMIN, "admin": True, "db": db(), "classifica": CLASSIFICA})
    pg.click("[data-scheda='risultati']")
    pg.wait_for_selector("#righe tr")
    righe = pg.locator("#righe tr").all_inner_texts()
    assert righe[0].startswith("1") and "Bruno" in righe[0] and "73.00" in righe[0]
    assert "20 voti del pubblico" in leggi(pg)


@pytest.mark.parametrize("pagina", ["index.html", "giudici.html", "live.html", "admin.html"])
def test_nessun_errore_javascript(apri, pagina):
    pg = apri(pagina, {"user": ADMIN, "admin": True, "db": db(televoto=True, giuria=True,
                       extra={"giudici": [{"user_id": "a-1", "nome": "Mareeo"}]}), "classifica": CLASSIFICA})
    pg.wait_for_timeout(500)
    assert pg.errori == []


# ======================= Mini-classifica =======================

def test_mini_classifica_visibile_quando_la_classifica_e_leggibile(apri):
    pg = apri("index.html", {"db": db(televoto=True), "classifica": CLASSIFICA})
    pg.wait_for_selector(".mini-classifica:not([hidden])")
    righe = pg.locator(".mini-lista li").all_inner_texts()
    assert righe[0].startswith("Bruno") and "73.0" in righe[0]
    assert pg.locator(".mini-link").get_attribute("href") == "live.html?serata=1"


def test_mini_classifica_nascosta_se_i_risultati_non_sono_pubblici(apri):
    pg = apri("index.html", {"db": db(televoto=True), "rpcErrori": {"classifica": {"message": "Risultati non disponibili"}}})
    pg.wait_for_timeout(800)
    assert pg.locator(".mini-classifica").is_hidden()


def test_mini_classifica_si_chiude_e_ricorda_la_scelta(apri):
    pg = apri("giudici.html", {"db": db(), "classifica": CLASSIFICA})
    pg.wait_for_selector(".mini-classifica:not([hidden])")
    pg.click(".mini-testa")
    pg.wait_for_timeout(300)
    assert pg.locator(".mini-lista").is_hidden()
    pg.reload(); pg.wait_for_selector(".mini-classifica:not([hidden])")
    assert pg.locator(".mini-lista").is_hidden()


def test_mini_classifica_non_compare_nella_pagina_live(apri):
    pg = apri("live.html?serata=1", {"db": db(), "classifica": CLASSIFICA})
    pg.wait_for_selector(".riga-live")
    assert pg.locator(".mini-classifica").count() == 0


def test_mini_classifica_salta_le_serate_senza_cantanti(apri):
    # Tutto chiuso: la Duetti (numero piu' alto) non ha classifica, si ripiega sulla Serata 1
    pg = apri("index.html", {"db": db(), "classificaPerSerata": {"1": CLASSIFICA, "2": []}})
    pg.wait_for_selector(".mini-classifica:not([hidden])")
    assert "Serata 1" in pg.inner_text(".mini-testa")
    assert [c["args"]["p_serata"] for c in rpc(pg, "classifica")][:2] == [2, 1]


def test_mini_classifica_preferisce_la_serata_aperta(apri):
    d = db()
    d["serate"][1]["televoto_aperto"] = True
    pg = apri("index.html", {"db": d, "classificaPerSerata": {"1": CLASSIFICA, "2": CLASSIFICA[:1]}})
    pg.wait_for_selector(".mini-classifica:not([hidden])")
    assert "Serata 2" in pg.inner_text(".mini-testa")
