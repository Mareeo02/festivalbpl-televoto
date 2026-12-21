// =============================================================
//  System test del televoto FestivalBPL (sito vero + Supabase vero)
//  Da eseguire nella console del browser su una pagina del sito,
//  collegati con Discord come admin E giudice.
//  Lavora su una serata di prova (numero 99) che crea e poi cancella,
//  e alla fine rimette televoto e giuria come li ha trovati.
// =============================================================
(async () => {
  const sb = FB.sb;
  const cfg = window.FESTIVAL_CONFIG;
  const R = [];
  const ok = (nome, cond, info) => R.push({ ok: !!cond, nome, info: info === undefined ? "" : JSON.stringify(info) });
  const attendi = (ms) => new Promise((r) => setTimeout(r, ms));
  const base = location.href.replace(/[^/]*$/, "");

  // Chiamate REST senza sessione: come un ospite qualsiasi
  const ospite = (path, opt = {}) => fetch(`${cfg.SUPABASE_URL}/rest/v1/${path}`, {
    ...opt, headers: { apikey: cfg.SUPABASE_ANON_KEY, "Content-Type": "application/json", ...(opt.headers || {}) },
  });

  // ---------- S1 Pubblicazione ----------
  for (const p of ["index.html", "giudici.html", "live.html", "admin.html", "config.js", "common.js", "style.css"]) {
    const r = await fetch(base + p, { cache: "no-store" });
    ok(`S1 pubblicazione: ${p} risponde 200`, r.status === 200, r.status);
  }
  for (const p of ["index.html", "giudici.html", "live.html", "admin.html"]) {
    const h = await fetch(base + p, { cache: "no-store" }).then((r) => r.text());
    ok(`S1 pubblicazione: ${p} carica i file con la versione (anti-cache)`, /common\.js\?v=\d+/.test(h));
  }
  const conf = await fetch(base + "config.js", { cache: "no-store" }).then((r) => r.text());
  ok("S1 sicurezza: config.js contiene solo la chiave pubblicabile", conf.includes("sb_publishable_") && !/sb_secret_|service_role/.test(conf));

  // ---------- S2 Accesso da ospite (senza login) ----------
  let r = await ospite("serate?select=id,numero");
  ok("S2 ospite: legge le serate", r.status === 200 && (await r.json()).length >= 3, r.status);
  r = await ospite("voti?select=id");
  ok("S2 ospite: non vede i voti", r.status === 200 && (await r.json()).length === 0);
  r = await ospite("bonus?select=id");
  ok("S2 ospite: non vede i bonus", r.status === 200 && (await r.json()).length === 0);
  r = await ospite("voti", { method: "POST", body: JSON.stringify({ serata_id: 1, cantante_id: 1 }) });
  ok("S2 ospite: non può votare", r.status === 401 || r.status === 403, r.status);
  r = await ospite("cantanti", { method: "POST", body: JSON.stringify({ nome: "Intruso" }) });
  ok("S2 ospite: non aggiunge cantanti", r.status === 401 || r.status === 403, r.status);
  r = await ospite("rpc/apri_televoto", { method: "POST", body: JSON.stringify({ p_serata: 1 }) });
  ok("S2 ospite: non apre il televoto", r.status >= 400, r.status);

  // ---------- S3 Login Discord e ruoli ----------
  const { data: sess } = await sb.auth.getSession();
  const user = sess.session && sess.session.user;
  ok("S3 login: sessione Discord attiva", !!user && (user.app_metadata || {}).provider === "discord", user && user.app_metadata);
  if (!user) return console.table(R);
  ok("S3 ruoli: l'utente è admin", (await sb.rpc("is_admin")).data === true);
  ok("S3 ruoli: l'utente è giudice", (await sb.rpc("is_giudice")).data === true);
  const o = await sb.auth.signInWithOAuth({ provider: "discord", options: { redirectTo: base + "index.html", skipBrowserRedirect: true } });
  const u = new URL(o.data.url);
  ok("S3 login: il link Discord passa da Supabase e torna sul sito",
    u.origin === cfg.SUPABASE_URL && u.searchParams.get("provider") === "discord" && u.searchParams.get("redirect_to").startsWith(base), o.data.url.split("?")[0]);

  // ---------- Stato iniziale da ripristinare ----------
  const prima = (await sb.from("serate").select("id,televoto_aperto,giuria_aperta")).data;
  const tvPrima = prima.find((s) => s.televoto_aperto);
  const grPrima = prima.find((s) => s.giuria_aperta);
  let serata, cantante;

  try {
    // ---------- S4 Preparazione serata di prova ----------
    const vecchie = (await sb.from("serate").select("id").eq("numero", 99)).data || [];
    for (const v of vecchie) await sb.from("serate").delete().eq("id", v.id);
    serata = (await sb.from("serate").insert({ numero: 99, nome: "Test di sistema" }).select().single()).data;
    cantante = (await sb.from("cantanti").insert({ nome: "Cantante test di sistema", brano: "Prova" }).select().single()).data;
    ok("S4 admin: crea serata e cantante di prova", !!serata && !!cantante);
    let e = (await sb.from("serata_cantanti").insert({ serata_id: serata.id, cantante_id: cantante.id, ordine: 1 })).error;
    ok("S4 admin: mette il cantante in gara", !e, e);

    // ---------- S5 Televoto ----------
    e = (await sb.from("voti").insert({ serata_id: serata.id, cantante_id: cantante.id })).error;
    ok("S5 televoto: rifiutato a televoto chiuso", e && e.code === "42501", e && e.code);
    await sb.rpc("apri_televoto", { p_serata: serata.id });
    const aperte = (await sb.from("serate").select("id").eq("televoto_aperto", true)).data;
    ok("S5 televoto: aprirlo lascia aperta solo la serata di prova", aperte.length === 1 && aperte[0].id === serata.id, aperte);
    e = (await sb.from("voti").insert({ serata_id: serata.id, cantante_id: cantante.id })).error;
    ok("S5 televoto: il voto viene registrato", !e, e);
    e = (await sb.from("voti").insert({ serata_id: serata.id, cantante_id: cantante.id })).error;
    ok("S5 televoto: secondo voto rifiutato", e && e.code === "23505", e && e.code);

    // ---------- S6 Giuria ----------
    await sb.rpc("apri_giuria", { p_serata: serata.id });
    const giuria = (k) => sb.from("voti_giuria").upsert({ serata_id: serata.id, cantante_id: cantante.id, giudice_id: user.id, punteggio: k, updated_at: new Date().toISOString() }, { onConflict: "serata_id,cantante_id,giudice_id" });
    e = (await giuria(7)).error; ok("S6 giuria: voto del giudice registrato", !e, e);
    e = (await giuria(9)).error; ok("S6 giuria: il giudice cambia voto", !e, e);
    e = (await giuria(11)).error; ok("S6 giuria: voto 11 rifiutato", e && e.code === "23514", e && e.code);

    // ---------- S7 Bonus e classifica ----------
    e = (await sb.from("bonus").insert({ serata_id: serata.id, cantante_id: cantante.id, punti: 3, motivo: "Test di sistema" })).error;
    ok("S7 bonus: assegnato", !e, e);
    const cl = (await sb.rpc("classifica", { p_serata: serata.id })).data;
    const riga = cl && cl[0];
    // 100% televoto * 40% + 9*10 * 60% + 3 = 40 + 54 + 3 = 97
    ok("S7 classifica: calcolo su Supabase vero (100%·0,4 + 90·0,6 + 3 = 97)", riga && Number(riga.punteggio) === 97, riga);
    let ro = await ospite("rpc/classifica", { method: "POST", body: JSON.stringify({ p_serata: serata.id }) });
    ok("S7 classifica: nascosta agli ospiti", ro.status >= 400, ro.status);
    await sb.from("serate").update({ risultati_pubblici: true }).eq("id", serata.id);
    ro = await ospite("rpc/classifica", { method: "POST", body: JSON.stringify({ p_serata: serata.id }) });
    ok("S7 classifica: visibile agli ospiti con Risultati pubblici", ro.status === 200 && (await ro.json()).length === 1, ro.status);

    // ---------- S8 Pagine vere sui dati veri ----------
    const frame = (url) => new Promise((res) => {
      const f = document.createElement("iframe");
      f.style.cssText = "position:fixed;left:-3000px;width:1280px;height:800px";
      f.src = url; f.onload = () => setTimeout(() => res(f), 3500);
      document.body.appendChild(f);
    });
    let f = await frame(base + "live.html?serata=" + serata.id + "&_=" + Date.now());
    const tl = f.contentDocument.body.innerText;
    ok("S8 pagina live: mostra il cantante con 97.0 pt", tl.includes("Cantante test di sistema") && tl.includes("97.0 pt"), tl.slice(0, 120));
    f.remove();
    f = await frame(base + "index.html?_=" + Date.now());
    const ti = f.contentDocument.body.innerText;
    ok("S8 pagina voto: riconosce il voto già dato", ti.includes("Hai votato") && ti.includes("Cantante test di sistema"), ti.slice(0, 160));
    f.remove();
    f = await frame(base + "index.html?vista=partecipante&_=" + Date.now());
    ok("S8 anteprima partecipante: barra presente e voto non ancora dato", f.contentDocument.querySelector(".barra-anteprima") && f.contentDocument.body.innerText.includes("Scegli il tuo cantante"));
    f.remove();

    // ---------- S9 Chiusura ----------
    await sb.from("serate").update({ giuria_aperta: false, televoto_aperto: false }).eq("id", serata.id);
    await giuria(1);
    const g = (await sb.from("voti_giuria").select("punteggio").eq("serata_id", serata.id).eq("giudice_id", user.id).single()).data;
    ok("S9 chiusura: a giuria chiusa il voto resta 9", g && g.punteggio === 9, g);
    e = (await sb.from("voti").insert({ serata_id: serata.id, cantante_id: cantante.id })).error;
    ok("S9 chiusura: niente voti a televoto chiuso", !!e, e && e.code);
  } catch (err) {
    ok("Errore imprevisto durante i test", false, String(err));
  } finally {
    // ---------- Pulizia e ripristino ----------
    if (serata) await sb.from("serate").delete().eq("id", serata.id);
    if (cantante) await sb.from("cantanti").delete().eq("id", cantante.id);
    await sb.from("serate").update({ televoto_aperto: false, giuria_aperta: false }).neq("id", 0);
    if (tvPrima) await sb.rpc("apri_televoto", { p_serata: tvPrima.id });
    if (grPrima) await sb.rpc("apri_giuria", { p_serata: grPrima.id });
    const dopo = (await sb.from("serate").select("id,televoto_aperto,giuria_aperta")).data;
    const uguale = JSON.stringify(prima.sort((a, b) => a.id - b.id)) === JSON.stringify(dopo.sort((a, b) => a.id - b.id));
    const rimasti = (await sb.from("cantanti").select("id").like("nome", "%test di sistema%")).data;
    ok("Pulizia: dati di prova cancellati e stato delle serate ripristinato", uguale && rimasti.length === 0, { prima, dopo });
  }
  window.__SYSTEM_REPORT = R;
  console.table(R);
  return { totali: R.length, falliti: R.filter((x) => !x.ok).length };
})();
