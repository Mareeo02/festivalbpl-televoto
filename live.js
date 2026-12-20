// Classifica live da mostrare a schermo durante la diretta.
// Parametri URL opzionali:
//   ?serata=ID     serata da mostrare (default: quella con televoto o giuria aperti)
//   &top=3         mostra solo i primi N
//   &punti=0       nasconde i punteggi (mostra solo posizioni e barre)
//   &dettagli=0    nasconde la riga con televoto / giuria / bonus
(async function () {
  const box = document.getElementById("classifica");
  const titolo = document.getElementById("titolo");
  const stato = document.getElementById("stato");
  const totaleEl = document.getElementById("totale");
  if (!FB.configurato) { FB.avvisoConfig(box); return; }

  const sb = FB.sb;
  const params = new URLSearchParams(location.search);
  const top = Number(params.get("top")) || 0;
  const mostraPunti = params.get("punti") !== "0";
  const mostraDettagli = params.get("dettagli") !== "0";
  const ALTEZZA = 104;
  const righe = new Map();

  async function trovaSerata() {
    const id = Number(params.get("serata"));
    let q = sb.from("serate").select("id, numero, nome, televoto_aperto, giuria_aperta, peso_giuria");
    if (id) q = q.eq("id", id);
    else q = q
      .order("televoto_aperto", { ascending: false })
      .order("giuria_aperta", { ascending: false })
      .order("numero", { ascending: false });
    const { data, error } = await q.limit(1);
    if (error) throw error;
    return (data && data[0]) || null;
  }

  function messaggio(html) {
    righe.clear();
    box.style.height = "auto";
    box.innerHTML = `<div class="card centro">${html}</div>`;
    FB.collegaLogin(box);
  }

  function dettaglio(r) {
    const parti = [`Televoto ${Number(r.perc_televoto).toFixed(1)}%`];
    parti.push(r.media_giuria == null ? "Giuria –" : `Giuria ${Number(r.media_giuria).toFixed(1)}`);
    if (Number(r.punti_bonus)) {
      const p = Number(r.punti_bonus);
      parti.push(`<span class="oro">Bonus ${p > 0 ? "+" : ""}${p}</span>`);
    }
    return parti.join(" · ");
  }

  function disegna(dati) {
    if (!box.querySelector(".riga-live")) box.innerHTML = "";
    const totaleVoti = dati.reduce((t, r) => t + Number(r.voti_televoto), 0);
    const max = Math.max(1, ...dati.map((r) => Number(r.punteggio)));
    const visibili = top ? dati.slice(0, top) : dati;
    const ids = new Set(visibili.map((r) => r.cantante_id));

    for (const [id, el] of righe) {
      if (!ids.has(id)) { el.remove(); righe.delete(id); }
    }

    visibili.forEach((r, i) => {
      let el = righe.get(r.cantante_id);
      if (!el) {
        el = document.createElement("div");
        el.className = "riga-live";
        el.innerHTML = `
          <span class="pos"></span>
          ${FB.fotoHtml(r, "foto")}
          <span class="info">
            <span class="nome"></span>
            <span class="brano"></span>
            <span class="dettagli"></span>
          </span>
          <span class="traccia"><span class="riempi"></span></span>
          <span class="num"></span>`;
        el.style.top = visibili.length * ALTEZZA + "px";
        box.appendChild(el);
        righe.set(r.cantante_id, el);
      }
      const punti = Number(r.punteggio);
      el.classList.toggle("primo", i === 0 && punti > 0);
      el.querySelector(".pos").textContent = i + 1;
      el.querySelector(".nome").textContent = r.nome;
      el.querySelector(".brano").textContent = r.brano || "";
      const det = el.querySelector(".dettagli");
      det.innerHTML = mostraDettagli ? dettaglio(r) : "";
      det.title = r.motivi_bonus || "";
      el.querySelector(".riempi").style.width = Math.max(0, (punti / max) * 100).toFixed(1) + "%";
      el.querySelector(".num").textContent = mostraPunti ? `${punti.toFixed(1)} pt` : "";
      requestAnimationFrame(() => (el.style.top = i * ALTEZZA + "px"));
    });

    box.style.height = visibili.length * ALTEZZA + "px";
    totaleEl.textContent = mostraDettagli
      ? `${totaleVoti} vot${totaleVoti === 1 ? "o" : "i"} del pubblico`
      : "";
  }

  async function aggiorna() {
    try {
      const serata = await trovaSerata();
      if (!serata) { messaggio("<h2>Nessuna serata trovata</h2>"); return; }
      titolo.textContent = `Serata ${serata.numero} · ${serata.nome}`;
      stato.innerHTML = `
        <span class="badge ${serata.televoto_aperto ? "live" : "spento"}">
          ${serata.televoto_aperto ? "● Televoto aperto" : "Televoto chiuso"}</span>
        <span class="badge ${serata.giuria_aperta ? "live" : "spento"}">
          ${serata.giuria_aperta ? "● Giuria al voto" : "Giuria chiusa"}</span>
        ${mostraDettagli ? `<span class="peso-live">Giuria ${serata.peso_giuria}% · Televoto ${100 - serata.peso_giuria}%</span>` : ""}`;

      const { data, error } = await sb.rpc("classifica", { p_serata: serata.id });
      if (error) {
        const user = await FB.utente();
        messaggio(`
          <h2>Classifica non visibile</h2>
          <p>Accedi come admin, oppure attiva "Risultati pubblici" per questa serata dal pannello.</p>
          ${user ? "" : FB.bottoneLogin()}`);
        return;
      }
      if (!data.length) { messaggio("<p>Nessun cantante in gara in questa serata.</p>"); return; }
      disegna(data);
    } catch (e) {
      console.error(e);
    }
  }

  await aggiorna();
  setInterval(aggiorna, 3000);
})();
