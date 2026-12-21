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
