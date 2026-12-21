// Pagina della giuria: ogni giudice da' un voto da 1 a 10 a ogni cantante
(async function () {
  const app = document.getElementById("app");
  const boxUtente = document.getElementById("utente");
  if (!FB.configurato) { FB.avvisoConfig(app); return; }

  const sb = FB.sb;
  const esc = FB.esc;
  const user = await FB.utente();
  FB.chipUtente(boxUtente, user);
  const anteprima = await FB.anteprima(); // "giudice" se un admin guarda in anteprima
  FB.barraAdmin(anteprima ? "giudice" : "");

  if (!user) {
    app.innerHTML = `
      <div class="card centro">
        <div class="icona">⚖️</div>
        <h2>Area giuria</h2>
        <p>Accedi con il tuo account Discord da giudice.</p>
        ${FB.bottoneLogin()}
      </div>`;
    FB.collegaLogin(app);
    return;
  }

  const io = anteprima
    ? { data: { nome: "Giudice (anteprima)" } }
    : await sb.from("giudici").select("nome").eq("user_id", user.id).maybeSingle();
  if (io.error || !io.data) {
    app.innerHTML = `
      <div class="card">
        <h2>Non sei ancora nella giuria</h2>
        <p>Manda questo codice all'admin del festival: lo inserirà nel pannello, nella scheda "Giudici".
        Poi ricarica questa pagina.</p>
        <pre class="codice">${esc(user.id)}</pre>
        <button class="btn oro" type="button" id="copia">Copia codice</button>
      </div>`;
    document.getElementById("copia").onclick = async () => {
      try { await navigator.clipboard.writeText(user.id); FB.toast("Copiato!", "ok"); }
      catch { FB.toast("Copia a mano il codice sopra."); }
    };
    return;
  }
  const nomeGiudice = io.data.nome;

  let stato = { serata: null, cantanti: [], miei: {} };
  let firma = "";
  let occupato = 0;

  async function carica() {
    const s = await sb
      .from("serate")
      .select("id, numero, nome")
      .eq("giuria_aperta", true)
      .order("numero")
      .limit(1);
    if (s.error) throw s.error;
    const serata = (s.data && s.data[0]) || null;
    let cantanti = [];
    const miei = {};
    if (serata) {
      const r = await sb
        .from("serata_cantanti")
        .select("ordine, cantanti(id, nome, brano, foto_url)")
        .eq("serata_id", serata.id)
        .order("ordine");
      if (r.error) throw r.error;
      cantanti = r.data.map((x) => x.cantanti).filter(Boolean);
      const v = await sb
        .from("voti_giuria")
        .select("cantante_id, punteggio")
        .eq("serata_id", serata.id)
        .eq("giudice_id", user.id);
      if (v.error) throw v.error;
      v.data.forEach((x) => (miei[x.cantante_id] = x.punteggio));
    }
    return { serata, cantanti, miei };
  }

  async function aggiorna() {
    if (occupato) return;
    try {
      const nuovo = await carica();
      const f = JSON.stringify(nuovo);
      if (f === firma) return;
      firma = f;
      stato = nuovo;
      render();
    } catch (e) {
      console.error(e);
      if (!firma) app.innerHTML = `<div class="card centro"><h2>Errore di connessione</h2><p>${esc(e.message || e)}</p></div>`;
    }
  }

  function render() {
    const { serata, cantanti, miei } = stato;
    if (!serata) {
      app.innerHTML = `
        <div class="card centro">
          <div class="icona">⚖️</div>
          <h2>Ciao ${esc(nomeGiudice)}</h2>
          <p>La votazione della giuria è chiusa. Si apre quando lo decide l'admin: questa pagina si aggiorna da sola.</p>
        </div>`;
      return;
    }
    const fatti = cantanti.filter((c) => miei[c.id]).length;
    app.innerHTML = `
      <section class="testa-serata">
        <span class="badge live">● Giuria aperta</span>
        <h1>Serata ${serata.numero} · ${esc(serata.nome)}</h1>
        <p>Dai un voto da 1 a 10 a ogni cantante. Puoi cambiarlo finché la giuria resta aperta.</p>
        <p class="progresso"><strong>${fatti}/${cantanti.length}</strong> cantanti votati</p>
      </section>
      <section class="lista-giuria">
        ${cantanti.map((c) => `
          <article class="card voto-giuria ${miei[c.id] ? "fatto" : ""}">
            <div class="chi-giuria">
              ${FB.fotoHtml(c, "foto piccola")}
              <div>
                <div class="nome">${esc(c.nome)}</div>
                ${c.brano ? `<div class="brano">${esc(c.brano)}</div>` : ""}
              </div>
              <div class="punteggio-attuale">${miei[c.id] || "–"}</div>
            </div>
            <div class="pulsantiera">
              ${Array.from({ length: 10 }, (_, i) => i + 1).map((n) => `
                <button type="button" class="${miei[c.id] === n ? "scelto" : ""}"
                        data-c="${c.id}" data-p="${n}">${n}</button>`).join("")}
            </div>
          </article>`).join("") || `<p class="vuoto">Nessun cantante in gara.</p>`}
      </section>`;
    app.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => vota(Number(b.dataset.c), Number(b.dataset.p))));
  }

  async function vota(cantanteId, punteggio) {
    if (anteprima) {
      stato.miei[cantanteId] = punteggio;
      render();
      FB.toast("Anteprima: il voto non è stato salvato.", "ok");
      return;
    }
    const prima = stato.miei[cantanteId];
    stato.miei[cantanteId] = punteggio;
    render();
    occupato++;
    const { error } = await sb.from("voti_giuria").upsert(
      {
        serata_id: stato.serata.id,
        cantante_id: cantanteId,
        giudice_id: user.id,
        punteggio,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "serata_id,cantante_id,giudice_id" }
    );
    occupato--;
    if (error) {
      if (prima) stato.miei[cantanteId] = prima; else delete stato.miei[cantanteId];
      render();
      FB.toast(error.code === "42501" ? "La giuria è stata chiusa." : "Errore: " + error.message);
      firma = "";
      aggiorna();
    }
  }

  await aggiorna();
  setInterval(aggiorna, 5000);
})();
