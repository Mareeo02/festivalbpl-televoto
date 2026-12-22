// FantaFestivalBPL: squadra, classifica, leghe e regolamento
(async function () {
  const app = document.getElementById("app");
  const boxUtente = document.getElementById("utente");
  if (!FB.configurato) { FB.avvisoConfig(app); return; }

  const sb = FB.sb;
  const esc = FB.esc;
  const user = await FB.utente();
  FB.chipUtente(boxUtente, user);

  const SCHEDE = [
    ["squadra", "La mia squadra"],
    ["classifica", "Classifica"],
    ["leghe", "Leghe"],
    ["regolamento", "Regolamento"],
  ];
  let scheda = SCHEDE.some(([id]) => id === location.hash.slice(1)) ? location.hash.slice(1) : "squadra";

  let imp = { budget: 100, dimensione: 5, squadre_aperte: true };
  let cantanti = [];
  let regole = [];
  let eventi = [];
  let mia = null;          // { id, nome, capitano_id, cantanti: [] }
  let leghe = [];          // le mie leghe
  let scelta = new Set();  // bozza della squadra
  let capitano = null;
  let nomeBozza = "";
  let bozzaToccata = false;
  let legaScelta = "";
  let timer = null;
  let timerRuolo = null;
  let ruolo = "nessuno";   // ruolo Fanta: "nessuno" | "attesa" | "si"

  // ---------- Dati ----------
  async function caricaBase() {
    const [i, c, r, e] = await Promise.all([
      sb.from("fanta_impostazioni").select("*").eq("id", 1).maybeSingle(),
      sb.from("cantanti").select("id, nome, brano, foto_url, prezzo").order("nome"),
      sb.from("fanta_regole").select("*").order("punti", { ascending: false }),
      sb.from("fanta_eventi").select("id, serata_id, cantante_id, descrizione, punti, created_at").order("created_at", { ascending: false }),
    ]);
    const err = i.error || c.error || r.error || e.error;
    if (err) throw err;
    if (i.data) imp = i.data;
    cantanti = c.data;
    regole = r.data;
    eventi = e.data;
  }

  async function caricaRuolo() {
    if (!user) return;
    await sb.rpc("fanta_usa_invito"); // se l'admin ha invitato questo nome utente, attiva il ruolo
    const [si, richiesta] = await Promise.all([
      sb.rpc("is_fanta"),
      sb.from("fanta_autori").select("approvato").eq("user_id", user.id).maybeSingle(),
    ]);
    ruolo = si.data ? "si" : richiesta.data ? "attesa" : "nessuno";
  }

  async function caricaMia() {
    mia = null;
    leghe = [];
    if (!user) return;
    const s = await sb.from("fanta_squadre").select("id, nome, capitano_id").eq("user_id", user.id).maybeSingle();
    if (s.data) {
      const m = await sb.from("fanta_squadra_cantanti").select("cantante_id").eq("squadra_id", s.data.id);
      mia = { ...s.data, cantanti: (m.data || []).map((x) => x.cantante_id) };
    }
    const l = await sb.from("fanta_leghe").select("id, nome, codice, creatore").order("nome");
    leghe = l.data || [];
    if (!bozzaToccata) {
      scelta = new Set(mia ? mia.cantanti : []);
      capitano = mia ? mia.capitano_id : null;
      nomeBozza = mia ? mia.nome : "";
    }
  }

  const cantante = (id) => cantanti.find((c) => c.id === id) || { nome: "?", prezzo: 0 };
  const puntiCantante = (id) => eventi.filter((e) => e.cantante_id === id).reduce((t, e) => t + e.punti, 0);
  const spesa = () => [...scelta].reduce((t, id) => t + cantante(id).prezzo, 0);
  const segno = (n) => (n > 0 ? "+" : "") + n;

  // ---------- Render ----------
  function render() {
    clearInterval(timer);
    clearInterval(timerRuolo);
    app.innerHTML = `
      <section class="testa-serata">
        <h1>FantaFestivalBPL</h1>
        <p>Scegli ${imp.dimensione} cantanti con ${imp.budget} calici di birra, nomina il capitano (punti doppi)
        e sfida i tuoi amici nelle leghe.</p>
        ${imp.squadre_aperte ? `<span class="badge live">● Squadre aperte</span>` : `<span class="badge spento">Squadre chiuse</span>`}
      </section>
      <nav class="schede">${SCHEDE.map(([id, nome]) =>
        `<button type="button" data-scheda="${id}" class="${id === scheda ? "attiva" : ""}">${nome}</button>`).join("")}</nav>
      ${user && ruolo !== "si" ? pannelloRuolo() : ""}
      <div id="corpo"></div>`;
    app.querySelectorAll("[data-scheda]").forEach((b) => (b.onclick = () => {
      scheda = b.dataset.scheda;
      history.replaceState(null, "", "#" + scheda);
      render();
    }));
    const corpo = document.getElementById("corpo");
    if (scheda === "squadra") renderSquadra(corpo);
    else if (scheda === "classifica") renderClassifica(corpo);
    else if (scheda === "leghe") renderLeghe(corpo);
    else renderRegolamento(corpo);
    collegaRuolo(app);
  }

  function serveLogin(el, cosa) {
    el.innerHTML = `<div class="card centro"><h2>Accedi per ${cosa}</h2>
      <p>Si entra con Discord, come per il televoto.</p>${FB.bottoneLogin()}</div>`;
    FB.collegaLogin(el);
  }

  // ---------- La mia squadra ----------
  function renderSquadra(el) {
    if (!user) return serveLogin(el, "creare la tua squadra");
    if (!cantanti.length) { el.innerHTML = `<p class="vuoto">I cantanti non sono ancora stati annunciati.</p>`; return; }
    const aperte = imp.squadre_aperte;
    const speso = spesa();
    const resto = imp.budget - speso;
    const piena = scelta.size >= imp.dimensione;
    const pronta = scelta.size === imp.dimensione && resto >= 0 && capitano && scelta.has(capitano) && nomeBozza.trim();
    const pct = Math.min(100, (speso / imp.budget) * 100);

    el.innerHTML = `
      ${!aperte ? `<div class="card avviso">Le squadre sono chiuse: la formazione non si può più cambiare.</div>` : ""}
      ${mia && !bozzaToccata ? `<div class="card avviso ok">La tua squadra <strong>${esc(mia.nome)}</strong> è iscritta.</div>` : ""}
      <div class="card budget">
        <div class="riga-titolo">
          <label class="nome-squadra">Nome squadra
            <input type="text" id="nome-squadra" maxlength="40" value="${esc(nomeBozza)}" placeholder="Es. I Cucchiai di Totti" ${aperte ? "" : "disabled"}>
          </label>
          <div class="contatori">
            <span><strong>${scelta.size}/${imp.dimensione}</strong> cantanti</span>
            <span class="${resto < 0 ? "rosso-testo" : ""}"><strong>${resto}</strong> calici rimasti</span>
          </div>
        </div>
        <span class="traccia"><span class="riempi" style="width:${pct}%"></span></span>
        <p class="nota">Clicca un cantante per metterlo in squadra, poi 👑 per farlo capitano: i suoi punti valgono doppio.</p>
      </div>
      <section class="griglia">
        ${cantanti.map((c) => {
          const dentro = scelta.has(c.id);
          const bloccato = !aperte || (!dentro && (piena || c.prezzo > resto));
          return `
          <div class="cantante fanta ${dentro ? "votato" : ""} ${bloccato && !dentro ? "spento" : ""}">
            <button type="button" class="scegli" data-c="${c.id}" ${bloccato && !dentro ? "disabled" : ""} ${aperte ? "" : "disabled"}>
              ${FB.fotoHtml(c, "foto")}
              <span class="nome">${esc(c.nome)}</span>
              <span class="prezzo">${c.prezzo} 🍺</span>
            </button>
            ${dentro ? `<button type="button" class="capitano ${capitano === c.id ? "si" : ""}" data-cap="${c.id}" ${aperte ? "" : "disabled"}>
              👑 ${capitano === c.id ? "Capitano" : "Fai capitano"}</button>` : ""}
          </div>`;
        }).join("")}
      </section>
      ${aperte ? `<div class="azioni centro-azioni">
        <button type="button" class="btn oro" id="salva" ${pronta ? "" : "disabled"}>${mia ? "Salva modifiche" : "Iscrivi la squadra"}</button>
        ${!pronta ? `<span class="nota">${!nomeBozza.trim() ? "Manca il nome. " : ""}${scelta.size !== imp.dimensione ? `Servono ${imp.dimensione} cantanti. ` : ""}${!capitano || !scelta.has(capitano) ? "Manca il capitano." : ""}</span>` : ""}
      </div>` : ""}`;

    const nome = document.getElementById("nome-squadra");
    nome.oninput = () => { nomeBozza = nome.value; bozzaToccata = true; aggiornaSalva(); };
    el.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => {
      const id = Number(b.dataset.c);
      if (scelta.has(id)) { scelta.delete(id); if (capitano === id) capitano = null; } else scelta.add(id);
      bozzaToccata = true;
      render();
    }));
    el.querySelectorAll("[data-cap]").forEach((b) => (b.onclick = () => {
      capitano = Number(b.dataset.cap); bozzaToccata = true; render();
    }));
    const salva = document.getElementById("salva");
    if (salva) salva.onclick = salvaSquadra;

    function aggiornaSalva() {
      const s = document.getElementById("salva");
      if (s) s.disabled = !(scelta.size === imp.dimensione && spesa() <= imp.budget && capitano && scelta.has(capitano) && nomeBozza.trim());
    }
  }

  async function salvaSquadra() {
    const b = document.getElementById("salva");
    b.disabled = true;
    const { error } = await sb.rpc("fanta_salva_squadra", {
      p_nome: nomeBozza.trim(),
      p_cantanti: [...scelta],
      p_capitano: capitano,
      p_allenatore: FB.nomeUtente(user),
    });
    if (error) { FB.toast(error.message); b.disabled = false; return; }
    FB.toast("Squadra salvata!", "ok");
    bozzaToccata = false;
    await caricaMia();
    render();
  }

  // ---------- Classifica ----------
  function renderClassifica(el) {
    el.innerHTML = `
      <div class="card">
        <div class="riga-titolo">
          <select id="scelta-lega">
            <option value="">Classifica generale</option>
            ${leghe.map((l) => `<option value="${l.id}" ${String(l.id) === legaScelta ? "selected" : ""}>Lega: ${esc(l.nome)}</option>`).join("")}
          </select>
          <span class="nota">Si aggiorna da sola</span>
        </div>
        <div id="righe-fanta"><p class="vuoto">Caricamento...</p></div>
      </div>`;
    document.getElementById("scelta-lega").onchange = (e) => { legaScelta = e.target.value; render(); };
    const disegna = async () => {
      const [cl, ev] = await Promise.all([
        sb.rpc("fanta_classifica", { p_lega: legaScelta ? Number(legaScelta) : null }),
        sb.from("fanta_eventi").select("id, serata_id, cantante_id, descrizione, punti, created_at").order("created_at", { ascending: false }),
      ]);
      if (!ev.error) eventi = ev.data;
      const box = document.getElementById("righe-fanta");
      if (!box) return;
      if (cl.error) { box.innerHTML = `<p class="vuoto">${esc(cl.error.message)}</p>`; return; }
      if (!cl.data.length) { box.innerHTML = `<p class="vuoto">Nessuna squadra iscritta${legaScelta ? " in questa lega" : ""}.</p>`; return; }
      box.innerHTML = cl.data.map((s, i) => `
        <details class="riga-fanta ${mia && mia.id === s.squadra_id ? "mia" : ""}">
          <summary>
            <span class="pos">${i + 1}</span>
            <span class="chi"><strong>${esc(s.nome)}</strong><span class="tenue"> · ${esc(s.allenatore || "")}</span></span>
            <span class="punti-fanta">${Number(s.punti)} pt</span>
          </summary>
          <ul class="formazione">
            ${s.cantanti.map((id) => {
              const p = puntiCantante(id) * (id === s.capitano_id ? 2 : 1);
              return `<li>${id === s.capitano_id ? "👑 " : ""}${esc(cantante(id).nome)}
                <span class="${p < 0 ? "rosso-testo" : "oro"}">${segno(p)}</span></li>`;
            }).join("")}
          </ul>
        </details>`).join("");
    };
    disegna();
    timer = setInterval(disegna, 10000);
  }

  // ---------- Leghe ----------
  function renderLeghe(el) {
    if (!user) return serveLogin(el, "creare o entrare in una lega");
    el.innerHTML = `
      <div class="due-colonne">
        <form class="card" id="crea-lega">
          <h3>Crea una lega</h3>
          <p class="nota">Ti diamo un codice da girare agli amici.</p>
          <div class="form-riga">
            <input type="text" name="nome" maxlength="40" placeholder="Nome della lega" required>
            <button class="btn oro" type="submit">Crea</button>
          </div>
        </form>
        <form class="card" id="entra-lega">
          <h3>Entra in una lega</h3>
          <p class="nota">Inserisci il codice di 6 caratteri.</p>
          <div class="form-riga">
            <input type="text" name="codice" maxlength="6" placeholder="Es. 3F9A1C" required style="text-transform:uppercase">
            <button class="btn oro" type="submit">Entra</button>
          </div>
        </form>
      </div>
      <h3>Le mie leghe</h3>
      ${leghe.length ? leghe.map((l) => `
        <div class="card riga-cantante">
          <strong>${esc(l.nome)}</strong>
          <span class="tenue">Codice</span><code class="codice-lega">${esc(l.codice)}</code>
          <button class="btn piccolo ghost" type="button" data-copia="${esc(l.codice)}">Copia codice</button>
          <button class="btn piccolo ghost" type="button" data-vedi="${l.id}">Classifica</button>
          <button class="btn piccolo ghost pericolo" type="button" data-esci-lega="${l.id}">Esci</button>
        </div>`).join("") : `<p class="vuoto">Non sei ancora in nessuna lega.</p>`}`;

    document.getElementById("crea-lega").onsubmit = async (e) => {
      e.preventDefault();
      const { data, error } = await sb.rpc("fanta_crea_lega", { p_nome: new FormData(e.target).get("nome") });
      if (error) return FB.toast(error.message);
      FB.toast(`Lega creata! Codice: ${data}`, "ok");
      await caricaMia(); render();
    };
    document.getElementById("entra-lega").onsubmit = async (e) => {
      e.preventDefault();
      const { error } = await sb.rpc("fanta_unisciti_lega", { p_codice: new FormData(e.target).get("codice") });
      if (error) return FB.toast(error.message);
      FB.toast("Sei dentro!", "ok");
      await caricaMia(); render();
    };
    el.querySelectorAll("[data-copia]").forEach((b) => (b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copia); FB.toast("Codice copiato", "ok"); }
      catch { FB.toast("Copia a mano: " + b.dataset.copia); }
    }));
    el.querySelectorAll("[data-vedi]").forEach((b) => (b.onclick = () => {
      legaScelta = b.dataset.vedi; scheda = "classifica"; history.replaceState(null, "", "#classifica"); render();
    }));
    el.querySelectorAll("[data-esci-lega]").forEach((b) => (b.onclick = async () => {
      if (!confirm("Uscire dalla lega?")) return;
      const { error } = await sb.rpc("fanta_esci_lega", { p_lega: Number(b.dataset.esciLega) });
      if (error) return FB.toast(error.message);
      if (legaScelta === b.dataset.esciLega) legaScelta = "";
      await caricaMia(); render();
    }));
  }

  // ---------- Regolamento ----------
  function renderRegolamento(el) {
    const bonus = regole.filter((r) => r.punti > 0);
    const malus = regole.filter((r) => r.punti < 0);
    const lista = (rr) => rr.map((r) => `<li><span class="${r.punti < 0 ? "rosso-testo" : "oro"}">${segno(r.punti)}</span> ${esc(r.descrizione)}</li>`).join("");
    el.innerHTML = `
      ${!user || ruolo === "si" ? pannelloRuolo() : ""}
      <div class="card">
        <h3>Come funziona</h3>
        <p>Ogni squadra ha <strong>${imp.dimensione} cantanti</strong> e un budget di <strong>${imp.budget} calici di birra</strong>: ogni cantante ha un prezzo.
        Il <strong>capitano</strong> prende punti doppi, anche i malus. Durante le serate l'admin assegna bonus e malus ai cantanti:
        la tua squadra somma i punti dei suoi cantanti.</p>
      </div>
      <div class="due-colonne">
        <div class="card"><h3>Bonus</h3><ul class="regole">${lista(bonus) || "<li>Nessuno</li>"}</ul></div>
        <div class="card"><h3>Malus</h3><ul class="regole">${lista(malus) || "<li>Nessuno</li>"}</ul></div>
      </div>
      <div class="card">
        <h3>Ultimi bonus e malus assegnati</h3>
        <ul class="regole">${eventi.slice(0, 30).map((e) => `<li><span class="${e.punti < 0 ? "rosso-testo" : "oro"}">${segno(e.punti)}</span>
          <strong>${esc(cantante(e.cantante_id).nome)}</strong> · ${esc(e.descrizione)}</li>`).join("") || "<li class='tenue'>Ancora nessuno.</li>"}</ul>
      </div>`;
  }

  // ---------- Ruolo Fanta: scrivere il regolamento ----------
  function campiRegola(r) {
    return `
      <select name="tipo" aria-label="Tipo"><option value="1">Bonus +</option>
        <option value="-1" ${r && r.punti < 0 ? "selected" : ""}>Malus −</option></select>
      <input type="number" name="punti" min="1" max="100" step="1" value="${r ? Math.abs(r.punti) : 10}" aria-label="Punti" required>
      <input type="text" name="descrizione" maxlength="120" value="${r ? esc(r.descrizione) : ""}" placeholder="Es. Cita il Capitano" aria-label="Descrizione" required>`;
  }

  function pannelloRuolo() {
    if (!user) return `<div class="card"><h3>Vuoi scrivere bonus e malus?</h3>
      <p>Accedi con Discord e chiedi il ruolo Fanta.</p>${FB.bottoneLogin()}</div>`;
    if (ruolo === "nessuno") return `<div class="card"><h3>Vuoi scrivere bonus e malus?</h3>
      <p>Serve il ruolo Fanta: chiedilo qui, l'admin lo approva.</p>
      <button class="btn oro" type="button" id="chiedi-ruolo">Chiedi il ruolo Fanta</button></div>`;
    if (ruolo === "attesa") return `<div class="card avviso">Richiesta inviata: appena l'admin la approva potrai scrivere bonus e malus nella scheda Regolamento.</div>`;
    return `<div class="card">
      <h3>Scrivi bonus e malus</h3>
      <form class="riga-regola" id="nuova-regola">${campiRegola()}<button class="btn oro piccolo" type="submit">Aggiungi</button></form>
      <p class="nota">Per modificarne uno cambia il campo: si salva da solo.</p>
      ${regole.map((r) => `<div class="riga-regola" data-regola="${r.id}">${campiRegola(r)}
        <button class="btn piccolo ghost pericolo" type="button" data-via="${r.id}" aria-label="Elimina">✕</button></div>`).join("")}
    </div>`;
  }

  function leggiRegola(box) {
    const v = (n) => box.querySelector(`[name="${n}"]`).value;
    const punti = Number(v("punti"));
    const descrizione = v("descrizione").trim();
    if (!descrizione) { FB.toast("Scrivi la descrizione."); return null; }
    if (!Number.isInteger(punti) || punti < 1 || punti > 100) { FB.toast("I punti vanno da 1 a 100."); return null; }
    return { descrizione, punti: punti * Number(v("tipo")) };
  }

  async function salvaRegola(query, messaggio) {
    const { error } = await query;
    if (error) {
      FB.toast(error.code === "42501" ? "Non hai più il ruolo Fanta." : "Errore: " + error.message);
      return;
    }
    FB.toast(messaggio, "ok");
    await caricaBase();
    render();
  }

  function collegaRuolo(el) {
    FB.collegaLogin(el);
    const chiedi = document.getElementById("chiedi-ruolo");
    if (chiedi) chiedi.onclick = async () => {
      chiedi.disabled = true;
      const { error } = await sb.rpc("fanta_chiedi_ruolo");
      if (error) { FB.toast(error.message); chiedi.disabled = false; return; }
      ruolo = "attesa";
      render();
    };
    if (ruolo === "attesa") timerRuolo = setInterval(async () => {
      await caricaRuolo();
      if (ruolo !== "attesa") render();
    }, 10000);
    const nuova = document.getElementById("nuova-regola");
    if (nuova) nuova.onsubmit = (e) => {
      e.preventDefault();
      const r = leggiRegola(nuova);
      if (r) salvaRegola(sb.from("fanta_regole").insert(r), "Aggiunto!");
    };
    el.querySelectorAll("[data-regola]").forEach((box) => (box.onchange = () => {
      const r = leggiRegola(box);
      if (r) salvaRegola(sb.from("fanta_regole").update(r).eq("id", Number(box.dataset.regola)), "Salvato");
    }));
    el.querySelectorAll("[data-via]").forEach((b) => (b.onclick = () => {
      if (confirm("Eliminare questa voce dal regolamento?"))
        salvaRegola(sb.from("fanta_regole").delete().eq("id", Number(b.dataset.via)), "Eliminato");
    }));
  }

  // Link con #regolamento aperto quando la pagina e' gia' aperta
  window.addEventListener("hashchange", () => {
    const id = location.hash.slice(1);
    if (id !== scheda && SCHEDE.some(([x]) => x === id)) { scheda = id; render(); }
  });

  try {
    await caricaBase();
    await Promise.all([caricaMia(), caricaRuolo()]);
    render();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="card centro"><h2>Errore di connessione</h2><p>${esc(e.message || e)}</p></div>`;
  }
})();
