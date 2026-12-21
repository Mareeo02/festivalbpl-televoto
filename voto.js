// Pagina pubblica di televoto
(async function () {
  const app = document.getElementById("app");
  const boxUtente = document.getElementById("utente");
  if (!FB.configurato) { FB.avvisoConfig(app); return; }

  const sb = FB.sb;
  const esc = FB.esc;
  const anteprima = await FB.anteprima(); // "", "ospite" o "partecipante"
  let user = anteprima === "ospite" ? null : await FB.utente();
  FB.barraAdmin(anteprima || "pubblico");
  let stato = { serata: null, cantanti: [], mioVoto: null };
  let firma = "";
  let occupato = false;

  sb.auth.onAuthStateChange((_evento, session) => {
    if (anteprima === "ospite") return;
    const nuovo = (session && session.user) || null;
    if ((nuovo && nuovo.id) !== (user && user.id)) {
      user = nuovo;
      firma = "";
      aggiorna();
    }
  });

  async function carica() {
    const s = await sb
      .from("serate")
      .select("id, numero, nome, televoto_aperto")
      .eq("televoto_aperto", true)
      .order("numero")
      .limit(1);
    if (s.error) throw s.error;
    const serata = (s.data && s.data[0]) || null;

    let cantanti = [];
    let mioVoto = null;
    if (serata) {
      const r = await sb
        .from("serata_cantanti")
        .select("ordine, cantanti(id, nome, brano, foto_url)")
        .eq("serata_id", serata.id)
        .order("ordine");
      if (r.error) throw r.error;
      cantanti = r.data.map((x) => x.cantanti).filter(Boolean);

      if (user) {
        const v = await sb
          .from("voti")
          .select("cantante_id")
          .eq("serata_id", serata.id)
          .eq("user_id", user.id)
          .maybeSingle();
        if (v.error) throw v.error;
        mioVoto = anteprima === "partecipante" ? null : (v.data ? v.data.cantante_id : null);
      }
    }
    return { serata, cantanti, mioVoto };
  }

  async function aggiorna() {
    if (occupato) return;
    try {
      const nuovo = await carica();
      const f = JSON.stringify([nuovo, user && user.id]);
      if (f === firma) return;
      firma = f;
      stato = nuovo;
      render();
    } catch (e) {
      console.error(e);
      if (!firma) {
        app.innerHTML = `<div class="card centro"><h2>Errore di connessione</h2>
          <p>${esc(e.message || e)}</p></div>`;
      }
    }
  }

  function render() {
    FB.chipUtente(boxUtente, user);
    const { serata, cantanti, mioVoto } = stato;

    if (!serata) {
      app.innerHTML = `
        <div class="card centro">
          <div class="icona">🎤</div>
          <h2>Televoto chiuso</h2>
          <p>Il televoto si apre durante la serata. Questa pagina si aggiorna da sola.</p>
          ${user ? "" : FB.bottoneLogin("Accedi con Discord in anticipo")}
        </div>`;
      FB.collegaLogin(app);
      return;
    }

    const votato = cantanti.find((c) => c.id === mioVoto);
    let messaggio;
    if (!user) {
      messaggio = `<p>Accedi con Discord per votare. Hai un voto per serata.</p>${FB.bottoneLogin()}`;
    } else if (mioVoto) {
      messaggio = `<p class="grazie">Hai votato <strong>${esc(votato ? votato.nome : "")}</strong>. Grazie!</p>`;
    } else {
      messaggio = `<p>Scegli il tuo cantante preferito. Hai <strong>un solo voto</strong> per questa serata.</p>`;
    }

    const disabilita = !user || !!mioVoto;
    const griglia = cantanti
      .map((c) => `
        <button class="cantante ${mioVoto === c.id ? "votato" : ""}" type="button"
                data-id="${c.id}" ${disabilita ? "disabled" : ""}>
          ${FB.fotoHtml(c, "foto")}
          <span class="nome">${esc(c.nome)}</span>
          ${c.brano ? `<span class="brano">${esc(c.brano)}</span>` : ""}
          ${mioVoto === c.id ? `<span class="spunta">✓ Il tuo voto</span>` : ""}
        </button>`)
      .join("");

    app.innerHTML = `
      <section class="testa-serata">
        <span class="badge live">● Televoto aperto</span>
        <h1>Serata ${serata.numero} · ${esc(serata.nome)}</h1>
        ${messaggio}
      </section>
      <section class="griglia">
        ${griglia || `<p class="vuoto">Nessun cantante in gara per questa serata.</p>`}
      </section>`;

    FB.collegaLogin(app);
    app.querySelectorAll(".cantante:not([disabled])").forEach((b) => {
      b.onclick = () => {
        const c = cantanti.find((x) => x.id === Number(b.dataset.id));
        if (c) conferma(c);
      };
    });
  }

  function conferma(c) {
    const ov = document.createElement("div");
    ov.className = "overlay";
    ov.innerHTML = `
      <div class="modale">
        ${FB.fotoHtml(c, "foto grande")}
        <h2>Voti ${esc(c.nome)}?</h2>
        <p>Il voto non si può cambiare.</p>
        <div class="azioni">
          <button class="btn ghost" type="button" data-annulla>Annulla</button>
          <button class="btn oro" type="button" data-vota>Conferma voto</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const chiudi = () => ov.remove();
    ov.onclick = (e) => { if (e.target === ov) chiudi(); };
    ov.querySelector("[data-annulla]").onclick = chiudi;
    ov.querySelector("[data-vota]").onclick = async (e) => {
      e.target.disabled = true;
      await vota(c);
      chiudi();
    };
  }

  async function vota(c) {
    if (anteprima) {
      FB.toast(`Anteprima: il voto a ${c.nome} non è stato salvato.`, "ok");
      return;
    }
    occupato = true;
    const { error } = await sb
      .from("voti")
      .insert({ serata_id: stato.serata.id, cantante_id: c.id });
    occupato = false;
    if (!error) FB.toast("Voto registrato!", "ok");
    else if (error.code === "23505") FB.toast("Hai già votato in questa serata.");
    else if (error.code === "42501") FB.toast("Il televoto è stato chiuso.");
    else FB.toast("Errore: " + error.message);
    firma = "";
    await aggiorna();
  }

  await aggiorna();
  setInterval(aggiorna, 5000);
})();
