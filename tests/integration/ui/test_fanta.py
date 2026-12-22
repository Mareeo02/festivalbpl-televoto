"""Integration test della pagina FantaFestivalBPL e della scheda Fanta dell'admin."""
from conftest import scritture, rpc, chiamate

UTENTE = {"id": "u-1", "user_metadata": {"full_name": "Mario"}}
ADMIN = {"id": "a-1", "user_metadata": {"full_name": "Mareeo"}}
CANTANTI = [
    {"id": 1, "nome": "Anna", "prezzo": 30}, {"id": 2, "nome": "Bruno", "prezzo": 25},
    {"id": 3, "nome": "Carla", "prezzo": 20}, {"id": 4, "nome": "Dario", "prezzo": 15},
    {"id": 5, "nome": "Elio", "prezzo": 10}, {"id": 6, "nome": "Fabio", "prezzo": 40},
]
REGOLE = [{"id": 1, "descrizione": "Nomina Lossy", "punti": 10}, {"id": 2, "descrizione": "Stona", "punti": -10}]


def db(aperte=True, extra=None):
    d = {
        "fanta_impostazioni": [{"id": 1, "budget": 100, "dimensione": 5, "squadre_aperte": aperte}],
        "cantanti": CANTANTI, "fanta_regole": REGOLE, "fanta_eventi": [],
        "fanta_squadre": [], "fanta_squadra_cantanti": [], "fanta_leghe": [],
        "serate": [{"id": 1, "numero": 1, "nome": "Audizioni", "televoto_aperto": False, "giuria_aperta": False, "peso_giuria": 60, "risultati_pubblici": False}],
        "serata_cantanti": [{"serata_id": 1, "cantante_id": c["id"], "ordine": c["id"]} for c in CANTANTI],
        "giudici": [], "bonus": [],
    }
    d.update(extra or {})
    return d


def leggi(pg):
    return pg.inner_text("body")


def scegli(pg, *ids):
    for i in ids:
        pg.click(f".scegli[data-c='{i}']")


def test_senza_login_chiede_di_accedere_ma_mostra_il_regolamento(apri):
    pg = apri("fanta.html", {"db": db()})
    assert "Accedi per creare la tua squadra" in leggi(pg)
    pg.click("[data-scheda='regolamento']")
    t = " ".join(leggi(pg).split())
    assert "+10 Nomina Lossy" in t and "-10 Stona" in t


def test_crea_la_squadra_con_budget_e_capitano(apri):
    pg = apri("fanta.html", {"user": UTENTE, "db": db()})
    assert pg.is_disabled("#salva")
    scegli(pg, 1, 2, 3, 4, 5)                       # 100 calici esatti
    assert "0 calici rimasti" in leggi(pg)
    assert pg.is_disabled("#salva")                  # manca nome e capitano
    pg.click("[data-cap='2']")
    pg.fill("#nome-squadra", "I Cucchiai")
    assert not pg.is_disabled("#salva")
    pg.click("#salva")
    pg.wait_for_timeout(300)
    args = rpc(pg, "fanta_salva_squadra")[0]["args"]
    assert sorted(args["p_cantanti"]) == [1, 2, 3, 4, 5]
    assert args["p_capitano"] == 2 and args["p_nome"] == "I Cucchiai" and args["p_allenatore"] == "Mario"


def test_cantanti_troppo_cari_non_si_possono_scegliere(apri):
    pg = apri("fanta.html", {"user": UTENTE, "db": db()})
    scegli(pg, 6, 1, 2)                              # 95 spesi, 5 rimasti
    assert "5 calici rimasti" in leggi(pg)
    for i in (3, 4, 5):
        assert pg.is_disabled(f".scegli[data-c='{i}']")


def test_togliere_il_capitano_dalla_squadra_lo_toglie_anche_da_capitano(apri):
    pg = apri("fanta.html", {"user": UTENTE, "db": db()})
    scegli(pg, 1, 2, 3, 4, 5)
    pg.click("[data-cap='1']")
    scegli(pg, 1)
    assert pg.locator(".capitano.si").count() == 0


def test_errore_del_database_mostrato(apri):
    pg = apri("fanta.html", {"user": UTENTE, "db": db(), "rpcErrori": {"fanta_salva_squadra": {"message": "Le squadre sono chiuse"}}})
    scegli(pg, 1, 2, 3, 4, 5); pg.click("[data-cap='1']"); pg.fill("#nome-squadra", "X")
    pg.click("#salva")
    pg.wait_for_selector("#toast.mostra")
    assert "Le squadre sono chiuse" in pg.inner_text("#toast")


def test_squadre_chiuse_bloccano_la_formazione(apri):
    pg = apri("fanta.html", {"user": UTENTE, "db": db(aperte=False)})
    assert "Le squadre sono chiuse" in leggi(pg)
    assert pg.locator("#salva").count() == 0
    assert pg.is_disabled(".scegli[data-c='1']")


def test_la_squadra_salvata_viene_ricaricata(apri):
    d = db(extra={"fanta_squadre": [{"id": 9, "user_id": "u-1", "nome": "Bari Boys", "capitano_id": 3}],
                  "fanta_squadra_cantanti": [{"squadra_id": 9, "cantante_id": i} for i in (1, 2, 3, 4, 5)]})
    pg = apri("fanta.html", {"user": UTENTE, "db": d})
    assert "Bari Boys" in leggi(pg)
    assert pg.input_value("#nome-squadra") == "Bari Boys"
    assert pg.locator(".cantante.fanta.votato").count() == 5
    assert pg.locator(".capitano.si[data-cap='3']").count() == 1


def test_classifica_con_capitano_doppio_e_squadra_mia_evidenziata(apri):
    d = db(extra={
        "fanta_squadre": [{"id": 9, "user_id": "u-1", "nome": "Bari Boys", "capitano_id": 1}],
        "fanta_squadra_cantanti": [{"squadra_id": 9, "cantante_id": i} for i in (1, 2, 3, 4, 5)],
        "fanta_eventi": [{"id": 1, "cantante_id": 1, "descrizione": "Nomina Lossy", "punti": 10, "created_at": "2026-12-22"}],
    })
    cl = [{"squadra_id": 9, "nome": "Bari Boys", "allenatore": "Mario", "capitano_id": 1, "cantanti": [1, 2, 3, 4, 5], "punti": 20},
          {"squadra_id": 8, "nome": "Altri", "allenatore": "Luca", "capitano_id": 2, "cantanti": [1, 2, 3, 4, 5], "punti": 10}]
    pg = apri("fanta.html#classifica", {"user": UTENTE, "db": d, "rpcRisposte": {"fanta_classifica": cl}})
    pg.wait_for_selector(".riga-fanta")
    righe = pg.locator(".riga-fanta summary").all_inner_texts()
    assert righe[0].startswith("1") and "Bari Boys" in righe[0] and "20 pt" in righe[0]
    assert pg.locator(".riga-fanta.mia").count() == 1
    pg.click(".riga-fanta.mia summary")
    assert "👑 Anna\n+20" in pg.inner_text(".riga-fanta.mia .formazione")
    assert rpc(pg, "fanta_classifica")[0]["args"] == {"p_lega": None}


def test_crea_ed_entra_in_una_lega(apri):
    d = db(extra={"fanta_leghe": [{"id": 3, "nome": "Amici del Bar", "codice": "3F9A1C", "creatore": "u-1"}]})
    pg = apri("fanta.html#leghe", {"user": UTENTE, "db": d, "rpcRisposte": {"fanta_crea_lega": "ABC123", "fanta_unisciti_lega": 4}})
    assert "3F9A1C" in leggi(pg)
    pg.fill("#crea-lega [name=nome]", "Lega del Lunedì")
    pg.click("#crea-lega button")
    pg.wait_for_selector("#toast.mostra")
    assert "ABC123" in pg.inner_text("#toast")
    pg.fill("#entra-lega [name=codice]", "xyz789")
    pg.click("#entra-lega button")
    pg.wait_for_timeout(300)
    assert rpc(pg, "fanta_crea_lega")[0]["args"] == {"p_nome": "Lega del Lunedì"}
    assert rpc(pg, "fanta_unisciti_lega")[0]["args"] == {"p_codice": "xyz789"}


def test_classifica_di_lega_dal_pulsante(apri):
    d = db(extra={"fanta_leghe": [{"id": 3, "nome": "Amici", "codice": "3F9A1C", "creatore": "u-1"}]})
    pg = apri("fanta.html#leghe", {"user": UTENTE, "db": d, "rpcRisposte": {"fanta_classifica": []}})
    pg.click("[data-vedi='3']")
    pg.wait_for_timeout(300)
    assert rpc(pg, "fanta_classifica")[-1]["args"] == {"p_lega": 3}
    assert "Nessuna squadra iscritta in questa lega" in leggi(pg)


def test_nessun_errore_javascript_nella_pagina_fanta(apri):
    for h in ("", "#classifica", "#leghe", "#regolamento"):
        pg = apri("fanta.html" + h, {"user": UTENTE, "db": db(), "rpcRisposte": {"fanta_classifica": []}})
        pg.wait_for_timeout(300)
        assert pg.errori == [], h


# ======================= Admin =======================

def apri_admin(apri, d=None):
    pg = apri("admin.html", {"user": ADMIN, "admin": True, "db": d or db()})
    pg.click("[data-scheda='fanta']")
    pg.wait_for_selector("#f-regola")
    return pg


def test_admin_chiude_le_squadre(apri):
    pg = apri_admin(apri)
    pg.on("dialog", lambda x: x.accept())
    pg.click("#f-chiudi")
    pg.wait_for_timeout(300)
    s = scritture(pg, "fanta_impostazioni")[0]
    assert s["valori"] == {"squadre_aperte": False} and s["filtri"] == {"id": 1}


def test_admin_assegna_un_bonus_del_regolamento(apri):
    pg = apri_admin(apri)
    pg.select_option("#f-evento [name=cantante]", "3")
    pg.select_option("#f-evento [name=regola]", "2")
    pg.click("#f-evento button[type=submit]")
    pg.wait_for_timeout(300)
    assert scritture(pg, "fanta_eventi")[0]["valori"] == {"serata_id": 1, "cantante_id": 3, "regola_id": 2}


def test_admin_aggiunge_regola_e_cambia_prezzo(apri):
    pg = apri_admin(apri)
    pg.fill("#f-regola [name=descrizione]", "Cita il Capitano")
    pg.fill("#f-regola [name=punti]", "20")
    pg.click("#f-regola button")
    pg.wait_for_timeout(300)
    assert scritture(pg, "fanta_regole")[0]["valori"] == {"descrizione": "Cita il Capitano", "punti": 20}
    pg.fill("[data-prezzo='6']", "35")
    pg.dispatch_event("[data-prezzo='6']", "change")
    pg.wait_for_timeout(300)
    s = [x for x in scritture(pg, "cantanti") if x["tipo"] == "update"][0]
    assert s["valori"] == {"prezzo": 35} and s["filtri"] == {"id": 6}


def test_admin_regola_a_zero_punti_rifiutata(apri):
    pg = apri_admin(apri)
    pg.fill("#f-regola [name=descrizione]", "Niente")
    pg.fill("#f-regola [name=punti]", "0")
    pg.click("#f-regola button")
    pg.wait_for_selector("#toast.mostra")
    assert scritture(pg, "fanta_regole") == []


def modifica_regola(pg, campo, valore):
    sel = f"[data-regola='1'] [name={campo}]"
    pg.fill(sel, valore)
    pg.press(sel, "Tab")
    pg.wait_for_selector("#toast.mostra")


def test_admin_modifica_una_regola(apri):
    pg = apri_admin(apri)
    modifica_regola(pg, "punti", "25")
    s = scritture(pg, "fanta_regole")
    assert len(s) == 1
    assert s[0]["valori"] == {"descrizione": "Nomina Lossy", "punti": 25} and s[0]["filtri"] == {"id": 1}
    assert scritture(pg, "fanta_eventi") == []


def test_admin_modifica_non_valida_rifiutata(apri):
    for campo, valore in (("punti", "0"), ("punti", "101"), ("punti", "2.5"), ("descrizione", "  ")):
        pg = apri_admin(apri)
        modifica_regola(pg, campo, valore)
        assert scritture(pg, "fanta_regole") == [], (campo, valore)


def test_admin_sceglie_se_aggiornare_i_bonus_gia_assegnati(apri):
    ev = [{"id": 1, "cantante_id": 1, "regola_id": 1, "descrizione": "Nomina Lossy", "punti": 10, "created_at": "x"}]
    for accetta in (True, False):
        pg = apri_admin(apri, db(extra={"fanta_eventi": ev}))
        pg.on("dialog", lambda x: x.accept() if accetta else x.dismiss())
        modifica_regola(pg, "punti", "25")
        s = scritture(pg, "fanta_eventi")
        assert len(scritture(pg, "fanta_regole")) == 1
        if accetta:
            assert s[0]["valori"] == {"descrizione": "Nomina Lossy", "punti": 25} and s[0]["filtri"] == {"regola_id": 1}
        else:
            assert s == []


# ======================= Ruolo Fanta =======================

def test_utente_chiede_il_ruolo_e_non_puo_ancora_scrivere(apri):
    pg = apri("fanta.html#regolamento", {"user": UTENTE, "db": db()})
    assert pg.locator("#nuova-regola").count() == 0
    pg.click("#chiedi-ruolo")
    pg.wait_for_selector("text=Richiesta inviata")
    assert len(rpc(pg, "fanta_chiedi_ruolo")) == 1


def test_richiesta_in_attesa_dopo_il_ricaricamento(apri):
    d = db(extra={"fanta_autori": [{"user_id": "u-1", "nome": "Mario", "approvato": False}]})
    pg = apri("fanta.html#regolamento", {"user": UTENTE, "db": d})
    assert "Richiesta inviata" in leggi(pg)


def test_ruolo_fanta_scrive_modifica_ed_elimina(apri):
    pg = apri("fanta.html#regolamento", {"user": UTENTE, "db": db(), "rpcRisposte": {"is_fanta": True}})
    pg.on("dialog", lambda x: x.accept())
    pg.select_option("#nuova-regola [name=tipo]", "-1")
    pg.fill("#nuova-regola [name=punti]", "15")
    pg.fill("#nuova-regola [name=descrizione]", "Cade dal palco")
    pg.click("#nuova-regola button")
    pg.wait_for_timeout(300)
    pg.fill("[data-regola='1'] [name=punti]", "30")
    pg.press("[data-regola='1'] [name=punti]", "Tab")
    pg.wait_for_timeout(300)
    pg.click("[data-via='2']")
    pg.wait_for_timeout(300)
    s = scritture(pg, "fanta_regole")
    assert [x["tipo"] for x in s] == ["insert", "update", "delete"]
    assert s[0]["valori"] == {"descrizione": "Cade dal palco", "punti": -15}
    assert s[1]["valori"] == {"descrizione": "Nomina Lossy", "punti": 30} and s[1]["filtri"] == {"id": 1}
    assert s[2]["filtri"] == {"id": 2}
    assert pg.errori == []


def test_admin_approva_e_toglie_il_ruolo(apri):
    d = db(extra={"fanta_autori": [{"user_id": "u-1", "nome": "Mario", "approvato": False}, {"user_id": "u-2", "nome": "Luca", "approvato": True}]})
    pg = apri_admin(apri, d)
    pg.click("[data-approva='u-1']")
    pg.wait_for_timeout(300)
    pg.click("[data-togli-ruolo='u-2']")
    pg.wait_for_timeout(300)
    s = scritture(pg, "fanta_autori")
    assert s[0]["valori"] == {"approvato": True} and s[0]["filtri"] == {"user_id": "u-1"}
    assert s[1]["tipo"] == "delete" and s[1]["filtri"] == {"user_id": "u-2"}


def test_il_pulsante_del_ruolo_compare_una_volta_in_ogni_scheda(apri):
    for h in ("", "#classifica", "#leghe", "#regolamento"):
        pg = apri("fanta.html" + h, {"user": UTENTE, "db": db(), "rpcRisposte": {"fanta_classifica": []}})
        assert pg.locator("#chiedi-ruolo").count() == 1, h
    pg = apri("fanta.html", {"user": UTENTE, "db": db()})
    pg.click("#chiedi-ruolo")
    pg.wait_for_selector("text=Richiesta inviata")
    pg.evaluate("location.hash = 'regolamento'")
    pg.wait_for_selector("text=Come funziona")


def test_con_il_ruolo_il_pulsante_sparisce(apri):
    pg = apri("fanta.html", {"user": UTENTE, "db": db(), "rpcRisposte": {"is_fanta": True}})
    assert pg.locator("#chiedi-ruolo").count() == 0
    pg.click("[data-scheda='regolamento']")
    assert pg.locator("#nuova-regola").count() == 1


def test_admin_invita_per_nome_utente_discord(apri):
    pg = apri_admin(apri)
    pg.fill("#f-invito [name=username]", "Cannetta 🥂")
    pg.click("#f-invito button")
    pg.wait_for_selector("#toast.mostra")
    assert scritture(pg, "fanta_inviti") == []
    pg.fill("#f-invito [name=username]", " @Mario.99 ")
    pg.click("#f-invito button")
    pg.wait_for_selector("[data-via-invito='mario.99']")
    assert scritture(pg, "fanta_inviti")[0]["valori"] == {"username": "mario.99"}
    pg.click("[data-via-invito='mario.99']")
    pg.wait_for_timeout(300)
    assert scritture(pg, "fanta_inviti")[1]["filtri"] == {"username": "mario.99"}


def test_la_pagina_fanta_riscatta_l_invito_all_ingresso(apri):
    pg = apri("fanta.html", {"user": UTENTE, "db": db()})
    assert len(rpc(pg, "fanta_usa_invito")) == 1
    assert rpc(apri("fanta.html", {"db": db()}), "fanta_usa_invito") == []
