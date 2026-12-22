// Pannello admin: serate, cantanti, risultati
(async function () {
  const app = document.getElementById("app");
  const boxUtente = document.getElementById("utente");
  if (!FB.configurato) { FB.avvisoConfig(app); return; }

  const sb = FB.sb;
  const esc = FB.esc;
  const user = await FB.utente();
  FB.chipUtente(boxUtente, user);

  if (!user) {
    app.innerHTML = `
      <div class="card centro">
        <h2>Pannello admin</h2>
        <p>Accedi con l'account Discord da admin.</p>
        ${FB.bottoneLogin()}
      </div>`;
    FB.collegaLogin(app);
    return;
  }

  const chk = await sb.rpc("is_admin");
  if (chk.error || !chk.data) {
    const sql = `insert into public.admins (user_id) values ('${user.id}');`;
    app.innerHTML = `
      <div class="card">
        <h2>Non sei ancora admin</h2>
        <p>Per diventarlo, apri Supabase → <strong>SQL Editor</strong>, incolla questa riga e premi Run.
        Poi ricarica questa pagina.</p>
        <pre class="codice" id="sql">${esc(sql)}</pre>
        <button class="btn oro" type="button" id="copia">Copia</button>
      </div>`;
    document.getElementById("copia").onclick = async () => {
      try { await navigator.clipboard.writeText(sql); FB.toast("Copiato!", "ok"); }
      catch { FB.toast("Copia a mano il testo sopra."); }
    };
    return;
  }

  FB.barraAdmin("admin");

  // ---------- Stato ----------
  let serate = [];
  let cantanti = [];
  let abbinamenti = [];
  let giudici = [];
  let bonus = [];
  let scheda = "serate";
  let serataRisultati = null;
  let timerRisultati = null;

  async function caricaTutto() {
    const [s, c, a, g, b] = await Promise.all([
      sb.from("serate").select("*").order("numero"),
      sb.from("cantanti").select("*").order("nome"),
      sb.from("serata_cantanti").select("*").order("ordine"),
      sb.from("giudici").select("*").order("nome"),
      sb.from("bonus").select("*").order("id"),
    ]);
    const err = s.error || c.error || a.error || g.error || b.error;
    if (err) { FB.toast("Errore: " + err.message); return; }
    serate = s.data;
    cantanti = c.data;
    abbinamenti = a.data;
    giudici = g.data;
    bonus = b.data;
    if (!serataRisultati || !serate.some((x) => x.id === serataRisultati)) {
      const aperta = serate.find((x) => x.televoto_aperto);
      serataRisultati = aperta ? aperta.id : serate[0] ? serate[0].id : null;
    }
  }

  async function esegui(promessa, ok) {
    const { error } = await promessa;
    if (error) { FB.toast("Errore: " + error.message); return false; }
    if (ok) FB.toast(ok, "ok");
    await caricaTutto();
    render();
    return true;
  }

  // ---------- Render ----------
  function render() {
    clearInterval(timerRisultati);
    app.innerHTML = `
      <nav class="schede">
        <button type="button" data-scheda="serate" class="${scheda === "serate" ? "attiva" : ""}">Serate</button>
        <button type="button" data-scheda="cantanti" class="${scheda === "cantanti" ? "attiva" : ""}">Cantanti</button>
        <button type="button" data-scheda="giudici" class="${scheda === "giudici" ? "attiva" : ""}">Giudici</button>
        <button type="button" data-scheda="bonus" class="${scheda === "bonus" ? "attiva" : ""}">Bonus</button>
        <button type="button" data-scheda="risultati" class="${scheda === "risultati" ? "attiva" : ""}">Classifica live</button>
        <button type="button" data-scheda="fanta" class="${scheda === "fanta" ? "attiva" : ""}">Fanta</button>
      </nav>
      <div id="corpo"></div>`;
    app.querySelectorAll("[data-scheda]").forEach((b) => {
      b.onclick = () => { scheda = b.dataset.scheda; render(); };
    });
    const corpo = document.getElementById("corpo");
    if (scheda === "serate") renderSerate(corpo);
    else if (scheda === "cantanti") renderCantanti(corpo);
    else if (scheda === "giudici") renderGiudici(corpo);
    else if (scheda === "bonus") renderBonus(corpo);
    else if (scheda === "fanta") renderFanta(corpo);
    else renderRisultati(corpo);
  }

  function selettoreSerata(id) {
    return `<select id="${id}">
      ${serate.map((s) => `<option value="${s.id}" ${s.id === serataRisultati ? "selected" : ""}>
        Serata ${s.numero} · ${esc(s.nome)}</option>`).join("")}
    </select>`;
  }

  function collegaSelettore(id) {
    const el = document.getElementById(id);
    if (el) el.onchange = (e) => { serataRisultati = Number(e.target.value); render(); };
  }

  // ---------- Serate ----------
  function renderSerate(el) {
    const blocchi = serate.map((s) => {
      const inGara = new Set(abbinamenti.filter((a) => a.serata_id === s.id).map((a) => a.cantante_id));
      const lista = cantanti.length
        ? cantanti.map((c) => `
            <label class="spunta-cantante">
              <input type="checkbox" data-abbina="${s.id}:${c.id}" ${inGara.has(c.id) ? "checked" : ""}>
              ${esc(c.nome)}
            </label>`).join("")
        : `<p class="vuoto">Aggiungi prima i cantanti nella scheda "Cantanti".</p>`;
      return `
        <article class="card serata ${s.televoto_aperto ? "aperta" : ""}">
          <div class="riga-titolo">
            <h2>Serata ${s.numero} · ${esc(s.nome)}</h2>
            <span class="badge-gruppo">
              <span class="badge ${s.televoto_aperto ? "live" : "spento"}">
                ${s.televoto_aperto ? "● Televoto aperto" : "Televoto chiuso"}</span>
              <span class="badge ${s.giuria_aperta ? "live" : "spento"}">
                ${s.giuria_aperta ? "● Giuria aperta" : "Giuria chiusa"}</span>
            </span>
          </div>
          <div class="azioni">
            ${s.televoto_aperto
              ? `<button class="btn rosso" type="button" data-chiudi="${s.id}">Chiudi televoto</button>`
              : `<button class="btn oro" type="button" data-apri="${s.id}">Apri televoto</button>`}
            ${s.giuria_aperta
              ? `<button class="btn rosso" type="button" data-chiudi-giuria="${s.id}">Chiudi giuria</button>`
              : `<button class="btn oro" type="button" data-apri-giuria="${s.id}">Apri giuria</button>`}
            <a class="btn ghost" href="live.html?serata=${s.id}" target="_blank" rel="noopener">Classifica live ↗</a>
          </div>
          <div class="azioni impostazioni">
            <label class="peso">
              Peso giuria
              <input type="number" min="0" max="100" step="5" value="${s.peso_giuria}" data-peso="${s.id}">%
              <span class="tenue">· televoto ${100 - s.peso_giuria}%</span>
            </label>
            <label class="interruttore">
              <input type="checkbox" data-pubblici="${s.id}" ${s.risultati_pubblici ? "checked" : ""}>
              Risultati pubblici
            </label>
          </div>
          <details>
            <summary>Cantanti in gara (${inGara.size})</summary>
            <div class="lista-spunte">${lista}</div>
          </details>
          <div class="azioni secondarie">
            <button class="btn piccolo ghost" type="button" data-modifica="${s.id}">Rinomina</button>
            <button class="btn piccolo ghost" type="button" data-azzera="${s.id}">Azzera voti</button>
            <button class="btn piccolo ghost pericolo" type="button" data-elimina="${s.id}">Elimina serata</button>
          </div>
        </article>`;
    }).join("");

    el.innerHTML = `
      <p class="nota">Televoto e giuria si aprono una serata alla volta: aprirne una chiude le altre.
      Il peso decide quanto conta la giuria nella classifica: il resto è televoto, i bonus si sommano sopra.
      "Risultati pubblici" rende visibile la classifica a chiunque apra la pagina live.</p>
      ${blocchi || `<p class="vuoto">Nessuna serata.</p>`}
      <form class="card form-riga" id="nuova-serata">
        <h3>Nuova serata</h3>
        <input type="number" name="numero" placeholder="N°" min="1" required>
        <input type="text" name="nome" placeholder="Nome serata" required>
        <button class="btn oro" type="submit">Aggiungi</button>
      </form>`;

    el.querySelectorAll("[data-apri]").forEach((b) => (b.onclick = () =>
      esegui(sb.rpc("apri_televoto", { p_serata: Number(b.dataset.apri) }), "Televoto aperto")));
    el.querySelectorAll("[data-chiudi]").forEach((b) => (b.onclick = () =>
      esegui(sb.from("serate").update({ televoto_aperto: false }).eq("id", Number(b.dataset.chiudi)), "Televoto chiuso")));
    el.querySelectorAll("[data-apri-giuria]").forEach((b) => (b.onclick = () =>
      esegui(sb.rpc("apri_giuria", { p_serata: Number(b.dataset.apriGiuria) }), "Giuria aperta")));
    el.querySelectorAll("[data-chiudi-giuria]").forEach((b) => (b.onclick = () =>
      esegui(sb.from("serate").update({ giuria_aperta: false }).eq("id", Number(b.dataset.chiudiGiuria)), "Giuria chiusa")));
    el.querySelectorAll("[data-peso]").forEach((i) => (i.onchange = () => {
      const v = Math.round(Number(i.value));
      if (!(v >= 0 && v <= 100)) { FB.toast("Il peso va da 0 a 100."); return; }
      esegui(sb.from("serate").update({ peso_giuria: v }).eq("id", Number(i.dataset.peso)), "Peso salvato");
    }));
    el.querySelectorAll("[data-pubblici]").forEach((i) => (i.onchange = () =>
      esegui(sb.from("serate").update({ risultati_pubblici: i.checked }).eq("id", Number(i.dataset.pubblici)))));

    el.querySelectorAll("[data-abbina]").forEach((i) => (i.onchange = () => {
      const [sid, cid] = i.dataset.abbina.split(":").map(Number);
      if (i.checked) {
        const ordine = abbinamenti.filter((a) => a.serata_id === sid).length + 1;
        esegui(sb.from("serata_cantanti").insert({ serata_id: sid, cantante_id: cid, ordine }));
      } else {
        if (!confirm("Togliere il cantante da questa serata? I suoi voti in questa serata verranno cancellati.")) {
          i.checked = true; return;
        }
        esegui(sb.from("serata_cantanti").delete().eq("serata_id", sid).eq("cantante_id", cid));
      }
    }));

    el.querySelectorAll("[data-modifica]").forEach((b) => (b.onclick = () => {
      const s = serate.find((x) => x.id === Number(b.dataset.modifica));
      const nome = prompt("Nuovo nome della serata:", s.nome);
      if (nome && nome.trim()) esegui(sb.from("serate").update({ nome: nome.trim() }).eq("id", s.id), "Salvato");
    }));
    el.querySelectorAll("[data-azzera]").forEach((b) => (b.onclick = () => {
      const id = Number(b.dataset.azzera);
      if (confirm("Cancellare TUTTI i voti di questa serata (televoto e giuria)? I bonus restano. Non si può annullare."))
        sb.from("voti_giuria").delete().eq("serata_id", id).then(({ error }) => {
          if (error) { FB.toast("Errore: " + error.message); return; }
          esegui(sb.from("voti").delete().eq("serata_id", id), "Voti azzerati");
        });
    }));
    el.querySelectorAll("[data-elimina]").forEach((b) => (b.onclick = () => {
      if (confirm("Eliminare la serata e tutti i suoi voti? Non si può annullare."))
        esegui(sb.from("serate").delete().eq("id", Number(b.dataset.elimina)), "Serata eliminata");
    }));

    document.getElementById("nuova-serata").onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      esegui(sb.from("serate").insert({ numero: Number(f.get("numero")), nome: String(f.get("nome")).trim() }), "Serata aggiunta");
    };
  }

  // ---------- Cantanti ----------
  function renderCantanti(el) {
    const righe = cantanti.map((c) => `
      <div class="card riga-cantante" data-riga="${c.id}">
        ${FB.fotoHtml(c, "foto piccola")}
        <input type="text" name="nome" value="${esc(c.nome)}" placeholder="Nome">
        <input type="text" name="brano" value="${esc(c.brano)}" placeholder="Brano">
        <input type="url" name="foto_url" value="${esc(c.foto_url)}" placeholder="Link immagine (opzionale)">
        <button class="btn piccolo oro" type="button" data-salva="${c.id}">Salva</button>
        <button class="btn piccolo ghost pericolo" type="button" data-cancella="${c.id}">Elimina</button>
      </div>`).join("");

    el.innerHTML = `
      <form class="card form-riga" id="nuovo-cantante">
        <h3>Nuovo cantante</h3>
        <input type="text" name="nome" placeholder="Nome" required>
        <input type="text" name="brano" placeholder="Brano">
        <input type="url" name="foto_url" placeholder="Link immagine (opzionale)">
        <button class="btn oro" type="submit">Aggiungi</button>
      </form>
      <p class="nota">Dopo averli aggiunti, scegli in quali serate gareggiano dalla scheda "Serate".</p>
      ${righe || `<p class="vuoto">Nessun cantante ancora.</p>`}`;

    document.getElementById("nuovo-cantante").onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      esegui(sb.from("cantanti").insert({
        nome: String(f.get("nome")).trim(),
        brano: String(f.get("brano")).trim() || null,
        foto_url: String(f.get("foto_url")).trim() || null,
      }), "Cantante aggiunto");
    };
    el.querySelectorAll("[data-salva]").forEach((b) => (b.onclick = () => {
      const riga = el.querySelector(`[data-riga="${b.dataset.salva}"]`);
      const val = (n) => riga.querySelector(`[name="${n}"]`).value.trim();
      if (!val("nome")) { FB.toast("Il nome non può essere vuoto."); return; }
      esegui(sb.from("cantanti").update({
        nome: val("nome"), brano: val("brano") || null, foto_url: val("foto_url") || null,
      }).eq("id", Number(b.dataset.salva)), "Salvato");
    }));
    el.querySelectorAll("[data-cancella]").forEach((b) => (b.onclick = () => {
      if (confirm("Eliminare il cantante e tutti i suoi voti?"))
        esegui(sb.from("cantanti").delete().eq("id", Number(b.dataset.cancella)), "Cantante eliminato");
    }));
  }

  // ---------- Giudici ----------
  function renderGiudici(el) {
    const link = location.href.replace(/admin\.html.*$/, "giudici.html");
    el.innerHTML = `
      <div class="card">
        <h3>Come aggiungere un giudice</h3>
        <p>1. Manda al giudice questo link: <code>${esc(link)}</code></p>
        <p>2. Lui accede con Discord e la pagina gli mostra un codice. Te lo manda.</p>
        <p>3. Incolla il codice qui sotto con il suo nome.</p>
        <form class="form-riga" id="nuovo-giudice">
          <input type="text" name="nome" placeholder="Nome (es. Faya)" required>
          <input type="text" name="codice" placeholder="Codice del giudice" required>
          <button class="btn oro" type="submit">Aggiungi giudice</button>
        </form>
      </div>
      ${giudici.length ? giudici.map((g) => `
        <div class="card riga-cantante">
          <span class="nome-giudice">⚖️ ${esc(g.nome)}</span>
          <code class="tenue codice-corto">${esc(g.user_id)}</code>
          <button class="btn piccolo ghost pericolo" type="button" data-togli="${g.user_id}">Rimuovi</button>
        </div>`).join("") : `<p class="vuoto">Nessun giudice ancora.</p>`}`;

    document.getElementById("nuovo-giudice").onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const codice = String(f.get("codice")).trim();
      if (!/^[0-9a-f-]{36}$/i.test(codice)) { FB.toast("Il codice non è valido: copialo per intero."); return; }
      esegui(sb.from("giudici").insert({ user_id: codice, nome: String(f.get("nome")).trim() }), "Giudice aggiunto")
        .then((ok) => { if (!ok) FB.toast("Controlla il codice: il giudice deve aver fatto almeno un accesso."); });
    };
    el.querySelectorAll("[data-togli]").forEach((b) => (b.onclick = () => {
      if (confirm("Rimuovere il giudice? Verranno cancellati anche tutti i suoi voti."))
        esegui(sb.from("giudici").delete().eq("user_id", b.dataset.togli), "Giudice rimosso");
    }));
  }

  // ---------- Bonus ----------
  function renderBonus(el) {
    if (!serate.length) { el.innerHTML = `<p class="vuoto">Nessuna serata.</p>`; return; }
    const inGara = abbinamenti
      .filter((a) => a.serata_id === serataRisultati)
      .map((a) => cantanti.find((c) => c.id === a.cantante_id))
      .filter(Boolean);
    const nomeDi = (id) => (cantanti.find((c) => c.id === id) || {}).nome || "?";
    const lista = bonus.filter((b) => b.serata_id === serataRisultati);
    const suggeriti = ["Canzone con testo migliore", "Miglior esibizione", "Miglior duetto", "Premio della critica", "Miglior outfit", "Premio del pubblico in sala"];

    el.innerHTML = `
      <div class="card">
        <div class="riga-titolo">${selettoreSerata("serata-bonus")}</div>
        <p class="nota">I bonus si sommano al punteggio della serata (la classifica è su 100 punti).
        Usa un numero negativo per una penalità.</p>
        ${inGara.length ? `
        <form class="form-riga" id="nuovo-bonus">
          <select name="cantante" required>
            ${inGara.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join("")}
          </select>
          <input type="number" name="punti" step="0.5" value="5" required style="width:90px">
          <input type="text" name="motivo" list="motivi" placeholder="Motivo (es. Canzone con testo migliore)" required>
          <datalist id="motivi">${suggeriti.map((m) => `<option value="${esc(m)}">`).join("")}</datalist>
          <button class="btn oro" type="submit">Assegna</button>
        </form>
        <div class="chips">${suggeriti.map((m) => `<button type="button" class="chip" data-motivo="${esc(m)}">${esc(m)}</button>`).join("")}</div>`
        : `<p class="vuoto">Nessun cantante in gara in questa serata.</p>`}
      </div>
      ${lista.length ? lista.map((b) => `
        <div class="card riga-cantante">
          <span class="punti-bonus ${Number(b.punti) < 0 ? "negativo" : ""}">${Number(b.punti) > 0 ? "+" : ""}${Number(b.punti)}</span>
          <strong>${esc(nomeDi(b.cantante_id))}</strong>
          <span class="tenue">${esc(b.motivo)}</span>
          <button class="btn piccolo ghost pericolo" type="button" data-via="${b.id}">Elimina</button>
        </div>`).join("") : `<p class="vuoto">Nessun bonus assegnato in questa serata.</p>`}`;

    collegaSelettore("serata-bonus");
    const form = document.getElementById("nuovo-bonus");
    if (form) {
      form.onsubmit = (e) => {
        e.preventDefault();
        const f = new FormData(form);
        const punti = Number(f.get("punti"));
        if (!punti) { FB.toast("Inserisci un numero di punti diverso da zero."); return; }
        esegui(sb.from("bonus").insert({
          serata_id: serataRisultati,
          cantante_id: Number(f.get("cantante")),
          punti,
          motivo: String(f.get("motivo")).trim(),
        }), "Bonus assegnato");
      };
      el.querySelectorAll("[data-motivo]").forEach((c) => (c.onclick = () => {
        form.querySelector('[name="motivo"]').value = c.dataset.motivo;
      }));
    }
    el.querySelectorAll("[data-via]").forEach((b) => (b.onclick = () => {
      if (confirm("Eliminare questo bonus?"))
        esegui(sb.from("bonus").delete().eq("id", Number(b.dataset.via)), "Bonus eliminato");
    }));
  }


  // ---------- FantaFestivalBPL ----------
  async function renderFanta(el) {
    el.innerHTML = `<p class="vuoto">Caricamento...</p>`;
    const [i, r, e, q, a, inv] = await Promise.all([
      sb.from("fanta_impostazioni").select("*").eq("id", 1).maybeSingle(),
      sb.from("fanta_regole").select("*").order("punti", { ascending: false }),
      sb.from("fanta_eventi").select("*").order("created_at", { ascending: false }).limit(50),
      sb.from("fanta_squadre").select("id"),
      sb.from("fanta_autori").select("*").order("approvato").order("nome"),
      sb.from("fanta_inviti").select("username").order("username"),
    ]);
    const err = i.error || r.error || e.error || q.error || a.error || inv.error;
    if (err) { el.innerHTML = `<p class="vuoto">${esc(err.message)}</p>`; return; }
    const imp = i.data || { budget: 100, dimensione: 5, squadre_aperte: true };
    const regole = r.data, eventi = e.data, nSquadre = q.data.length;
    const nomeDi = (id) => (cantanti.find((c) => c.id === id) || {}).nome || "?";
    const segno = (n) => (n > 0 ? "+" : "") + n;
    const inGara = abbinamenti.filter((a) => a.serata_id === serataRisultati).map((a) => a.cantante_id);
    const elenco = inGara.length ? cantanti.filter((c) => inGara.includes(c.id)) : cantanti;
    const linkFanta = location.href.replace(/admin\.html.*$/, "fanta.html");

    el.innerHTML = `
      <div class="card">
        <div class="riga-titolo"><h3>Impostazioni</h3><span class="tenue">${nSquadre} squadr${nSquadre === 1 ? "a" : "e"} iscritt${nSquadre === 1 ? "a" : "e"}</span></div>
        <p class="nota">Link per gli amici: <code>${esc(linkFanta)}</code></p>
        <div class="azioni impostazioni">
          <label class="peso">Budget <input type="number" min="1" max="1000" id="f-budget" value="${imp.budget}"> calici di birra</label>
          <label class="peso">Cantanti per squadra <input type="number" min="1" max="20" id="f-dim" value="${imp.dimensione}"></label>
          ${imp.squadre_aperte
            ? `<button class="btn rosso" type="button" id="f-chiudi">Chiudi le squadre</button>`
            : `<button class="btn oro" type="button" id="f-apri">Riapri le squadre</button>`}
        </div>
      </div>

      <div class="card">
        <div class="riga-titolo"><h3>Ruolo Fanta</h3><button class="btn piccolo ghost" type="button" id="f-aggiorna">Aggiorna</button></div>
        <p class="nota">Chi ha il ruolo scrive, modifica ed elimina le regole dei bonus/malus. Non assegna punti e non tocca il resto.
        Gli amici lo chiedono da <code>${esc(linkFanta)}#regolamento</code></p>
        ${a.data.map((u) => `<div class="riga-cantante evento">
          <strong>${esc(u.nome)}</strong><span class="tenue">${u.approvato ? "Ruolo attivo" : "In attesa"}</span>
          ${u.approvato ? "" : `<button class="btn piccolo oro" type="button" data-approva="${esc(u.user_id)}">Approva</button>`}
          <button class="btn piccolo ghost pericolo" type="button" data-togli-ruolo="${esc(u.user_id)}">${u.approvato ? "Togli ruolo" : "Rifiuta"}</button>
        </div>`).join("") || `<p class="vuoto">Nessuna richiesta.</p>`}
        <h3>Invita chi non è ancora entrato</h3>
        <p class="nota">Scrivi il <strong>nome utente</strong> Discord (minuscolo, senza spazi, es. mareeo.), non il nome visualizzato né il soprannome nel server.
        Avrà il ruolo appena apre il Fanta e accede.</p>
        <form class="form-riga" id="f-invito">
          <input type="text" name="username" maxlength="33" placeholder="Nome utente Discord" autocapitalize="none" autocomplete="off" required>
          <button class="btn oro" type="submit">Invita</button>
        </form>
        ${inv.data.map((x) => `<div class="riga-cantante evento"><strong>${esc(x.username)}</strong><span class="tenue">Invitato, non ancora entrato</span>
          <button class="btn piccolo ghost pericolo" type="button" data-via-invito="${esc(x.username)}">Annulla invito</button></div>`).join("")}
      </div>

      <div class="card">
        <h3>Assegna bonus/malus</h3>
        <p class="nota">Scegli serata, cantante e regola: i punti arrivano subito nella classifica del Fanta.</p>
        ${elenco.length && regole.length ? `
        <form class="form-riga" id="f-evento">
          ${selettoreSerata("f-serata")}
          <select name="cantante" required>${elenco.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join("")}</select>
          <select name="regola" required>${regole.map((g) => `<option value="${g.id}">${segno(g.punti)} · ${esc(g.descrizione)}</option>`).join("")}</select>
          <button class="btn oro" type="submit">Assegna</button>
        </form>` : `<p class="vuoto">Servono almeno un cantante e una regola.</p>`}
        ${eventi.length ? eventi.map((v) => `
          <div class="riga-cantante evento">
            <span class="punti-bonus ${v.punti < 0 ? "negativo" : ""}">${segno(v.punti)}</span>
            <strong>${esc(nomeDi(v.cantante_id))}</strong>
            <span class="tenue">${esc(v.descrizione)}</span>
            <button class="btn piccolo ghost pericolo" type="button" data-via-evento="${v.id}">Annulla</button>
          </div>`).join("") : `<p class="vuoto">Nessun bonus/malus assegnato.</p>`}
      </div>

      <div class="due-colonne">
        <div class="card">
          <h3>Regolamento</h3>
          <form class="form-riga" id="f-regola">
            <input type="text" name="descrizione" maxlength="120" placeholder="Es. Cita il Capitano" required>
            <input type="number" name="punti" step="1" value="10" required style="width:90px">
            <button class="btn oro" type="submit">Aggiungi</button>
          </form>
          <p class="nota">Per modificare una regola cambia testo o punti: si salva da sola.</p>
          <ul class="regole">${regole.map((g) => `<li class="regola-edit" data-regola="${g.id}">
            <input type="number" step="1" min="-100" max="100" name="punti" value="${g.punti}" aria-label="Punti" class="${g.punti < 0 ? "rosso-testo" : "oro"}">
            <input type="text" maxlength="120" name="descrizione" value="${esc(g.descrizione)}" aria-label="Descrizione">
            <button class="btn piccolo ghost pericolo" type="button" data-via-regola="${g.id}">✕</button></li>`).join("")}</ul>
        </div>
        <div class="card">
          <h3>Prezzi dei cantanti</h3>
          <p class="nota">In calici di birra. Si salvano appena cambi il numero.</p>
          ${cantanti.map((c) => `<label class="riga-prezzo">${esc(c.nome)}
            <input type="number" min="1" max="100" value="${c.prezzo ?? 15}" data-prezzo="${c.id}"></label>`).join("") || `<p class="vuoto">Nessun cantante.</p>`}
        </div>
      </div>`;

    document.getElementById("f-aggiorna").onclick = () => renderFanta(el);
    const cambiaRuolo = async (query, ok) => {
      const { error } = await query;
      if (error) return FB.toast("Errore: " + error.message);
      FB.toast(ok, "ok"); renderFanta(el);
    };
    el.querySelectorAll("[data-approva]").forEach((b) => (b.onclick = () =>
      cambiaRuolo(sb.from("fanta_autori").update({ approvato: true }).eq("user_id", b.dataset.approva), "Ruolo Fanta assegnato")));
    el.querySelectorAll("[data-togli-ruolo]").forEach((b) => (b.onclick = () =>
      cambiaRuolo(sb.from("fanta_autori").delete().eq("user_id", b.dataset.togliRuolo), "Fatto")));

    document.getElementById("f-invito").onsubmit = (x) => {
      x.preventDefault();
      const username = String(new FormData(x.target).get("username")).trim().replace(/^@/, "").toLowerCase();
      if (!/^[a-z0-9._]{2,32}$/.test(username)) return FB.toast("Non è un nome utente Discord: solo lettere, numeri, punti e _.");
      if (inv.data.some((k) => k.username === username)) return FB.toast("Già invitato.");
      cambiaRuolo(sb.from("fanta_inviti").insert({ username }), "Invito salvato");
    };
    el.querySelectorAll("[data-via-invito]").forEach((b) => (b.onclick = () =>
      cambiaRuolo(sb.from("fanta_inviti").delete().eq("username", b.dataset.viaInvito), "Invito annullato")));

    const salvaImp = (v, ok) => sb.from("fanta_impostazioni").update(v).eq("id", 1)
      .then(({ error }) => { if (error) FB.toast("Errore: " + error.message); else { FB.toast(ok, "ok"); renderFanta(el); } });
    document.getElementById("f-budget").onchange = (x) => salvaImp({ budget: Number(x.target.value) }, "Budget salvato");
    document.getElementById("f-dim").onchange = (x) => salvaImp({ dimensione: Number(x.target.value) }, "Dimensione salvata");
    const chiudi = document.getElementById("f-chiudi");
    if (chiudi) chiudi.onclick = () => { if (confirm("Chiudere le squadre? Nessuno potrà più cambiarle.")) salvaImp({ squadre_aperte: false }, "Squadre chiuse"); };
    const apri = document.getElementById("f-apri");
    if (apri) apri.onclick = () => salvaImp({ squadre_aperte: true }, "Squadre riaperte");

    const fe = document.getElementById("f-evento");
    if (fe) {
      document.getElementById("f-serata").onchange = (x) => { serataRisultati = Number(x.target.value); renderFanta(el); };
      fe.onsubmit = async (x) => {
        x.preventDefault();
        const f = new FormData(fe);
        const { error } = await sb.from("fanta_eventi").insert({
          serata_id: serataRisultati, cantante_id: Number(f.get("cantante")), regola_id: Number(f.get("regola")),
        });
        if (error) return FB.toast("Errore: " + error.message);
        FB.toast("Assegnato", "ok"); renderFanta(el);
      };
    }
    el.querySelectorAll("[data-via-evento]").forEach((b) => (b.onclick = async () => {
      const { error } = await sb.from("fanta_eventi").delete().eq("id", Number(b.dataset.viaEvento));
      if (error) return FB.toast("Errore: " + error.message);
      renderFanta(el);
    }));
    document.getElementById("f-regola").onsubmit = async (x) => {
      x.preventDefault();
      const f = new FormData(x.target);
      const punti = Math.round(Number(f.get("punti")));
      if (!punti) return FB.toast("I punti non possono essere zero.");
      const { error } = await sb.from("fanta_regole").insert({ descrizione: String(f.get("descrizione")).trim(), punti });
      if (error) return FB.toast("Errore: " + error.message);
      renderFanta(el);
    };
    el.querySelectorAll("[data-regola]").forEach((li) => (li.onchange = async () => {
      const id = Number(li.dataset.regola);
      const punti = Number(li.querySelector('[name="punti"]').value);
      const descrizione = li.querySelector('[name="descrizione"]').value.trim();
      if (!descrizione) return FB.toast("La descrizione non può essere vuota.");
      if (!Number.isInteger(punti) || !punti || Math.abs(punti) > 100) return FB.toast("I punti vanno da -100 a 100, zero escluso.");
      const { error } = await sb.from("fanta_regole").update({ descrizione, punti }).eq("id", id);
      if (error) return FB.toast("Errore: " + error.message);
      const usati = await sb.from("fanta_eventi").select("id").eq("regola_id", id);
      if (usati.error) return FB.toast("Regola salvata, ma non riesco a leggere quelli già assegnati: " + usati.error.message);
      const n = usati.data.length;
      if (n && confirm(`Regola salvata. È già stata assegnata ${n} volt${n === 1 ? "a" : "e"}: aggiornare anche quei punti in classifica?\n\nAnnulla = valgono come prima.`)) {
        const agg = await sb.from("fanta_eventi").update({ descrizione, punti }).eq("regola_id", id);
        if (agg.error) return FB.toast("Errore: " + agg.error.message);
      }
      FB.toast("Regola salvata", "ok");
      renderFanta(el);
    }));
    el.querySelectorAll("[data-via-regola]").forEach((b) => (b.onclick = async () => {
      if (!confirm("Eliminare la regola? I bonus già assegnati restano.")) return;
      const { error } = await sb.from("fanta_regole").delete().eq("id", Number(b.dataset.viaRegola));
      if (error) return FB.toast("Errore: " + error.message);
      renderFanta(el);
    }));
    el.querySelectorAll("[data-prezzo]").forEach((inp) => (inp.onchange = async () => {
      const v = Math.round(Number(inp.value));
      if (!(v >= 1 && v <= 100)) return FB.toast("Il prezzo va da 1 a 100.");
      const { error } = await sb.from("cantanti").update({ prezzo: v }).eq("id", Number(inp.dataset.prezzo));
      if (error) return FB.toast("Errore: " + error.message);
      const c = cantanti.find((k) => k.id === Number(inp.dataset.prezzo)); if (c) c.prezzo = v;
      FB.toast("Prezzo salvato", "ok");
    }));
  }

  // ---------- Classifica ----------
  function renderRisultati(el) {
    if (!serate.length) { el.innerHTML = `<p class="vuoto">Nessuna serata.</p>`; return; }
    const serata = serate.find((s) => s.id === serataRisultati);
    el.innerHTML = `
      <div class="card">
        <div class="riga-titolo">
          ${selettoreSerata("scelta-serata")}
          <a class="btn ghost" href="live.html?serata=${serataRisultati}" target="_blank" rel="noopener">Classifica live ↗</a>
        </div>
        <p class="totale" id="totale"></p>
        <div class="tabella-scorre">
          <table class="tabella-classifica">
            <thead><tr>
              <th>#</th><th>Cantante</th>
              <th>Televoto</th>
              <th>Giuria (media 1-10)</th>
              <th>Bonus</th>
              <th>Totale</th>
            </tr></thead>
            <tbody id="righe"></tbody>
          </table>
        </div>
        <p class="nota">Totale = televoto% × ${100 - serata.peso_giuria}% + giuria×10 × ${serata.peso_giuria}% + bonus.</p>
      </div>`;
    collegaSelettore("scelta-serata");

    const aggiornaTabella = async () => {
      const { data, error } = await sb.rpc("classifica", { p_serata: serataRisultati });
      const corpo = document.getElementById("righe");
      if (!corpo) return;
      if (error) { corpo.innerHTML = `<tr><td colspan="6">${esc(error.message)}</td></tr>`; return; }
      const totVoti = data.reduce((t, r) => t + Number(r.voti_televoto), 0);
      document.getElementById("totale").textContent =
        `${totVoti} vot${totVoti === 1 ? "o" : "i"} del pubblico · ${giudici.length} giudic${giudici.length === 1 ? "e" : "i"} in giuria · aggiornamento automatico`;
      const max = Math.max(1, ...data.map((r) => Number(r.punteggio)));
      corpo.innerHTML = data.length ? data.map((r, i) => `
        <tr>
          <td class="pos">${i + 1}</td>
          <td><strong>${esc(r.nome)}</strong></td>
          <td>${r.voti_televoto} <span class="tenue">(${Number(r.perc_televoto).toFixed(1)}%)</span></td>
          <td>${r.media_giuria == null ? "–" : Number(r.media_giuria).toFixed(2)}
              <span class="tenue">(${r.giudici_votanti}/${giudici.length})</span></td>
          <td title="${esc(r.motivi_bonus || "")}">${Number(r.punti_bonus) ? (Number(r.punti_bonus) > 0 ? "+" : "") + Number(r.punti_bonus) : "–"}</td>
          <td class="tot">
            <span class="traccia"><span class="riempi" style="width:${Math.max(0, (Number(r.punteggio) / max) * 100).toFixed(1)}%"></span></span>
            <strong>${Number(r.punteggio).toFixed(2)}</strong>
          </td>
        </tr>`).join("") : `<tr><td colspan="6">Nessun cantante in gara.</td></tr>`;
    };
    aggiornaTabella();
    timerRisultati = setInterval(aggiornaTabella, 3000);
  }

  await caricaTutto();
  render();
})();
