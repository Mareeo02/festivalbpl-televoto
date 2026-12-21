// Funzioni condivise da tutte le pagine
(function () {
  const cfg = window.FESTIVAL_CONFIG || {};
  const configurato =
    !!cfg.SUPABASE_URL &&
    !!cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes("IL-TUO-PROGETTO") &&
    !cfg.SUPABASE_ANON_KEY.includes("LA-TUA");

  const sb = configurato
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
    : null;

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function iniziali(nome) {
    return String(nome || "?")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || "")
      .join("")
      .toUpperCase();
  }

  function urlSicuro(u) {
    return /^https?:\/\//i.test(String(u || "")) ? u : "";
  }

  function fotoHtml(c, classe) {
    const url = urlSicuro(c.foto_url);
    return url
      ? `<img class="${classe}" src="${esc(url)}" alt="" loading="lazy">`
      : `<div class="${classe} segnaposto">${esc(iniziali(c.nome))}</div>`;
  }

  function nomeUtente(user) {
    const m = (user && user.user_metadata) || {};
    return (m.custom_claims && m.custom_claims.global_name) || m.full_name || m.name || "Utente";
  }

  function avatar(user) {
    return urlSicuro(user && user.user_metadata && user.user_metadata.avatar_url);
  }

  async function utente() {
    const { data } = await sb.auth.getSession();
    return (data.session && data.session.user) || null;
  }

  async function login() {
    const redirectTo = location.origin + location.pathname + location.search;
    const { error } = await sb.auth.signInWithOAuth({
      provider: "discord",
      options: { redirectTo },
    });
    if (error) toast("Errore di accesso: " + error.message);
  }

  async function logout() {
    await sb.auth.signOut();
    location.reload();
  }

  function chipUtente(el, user) {
    if (!el) return;
    if (!user) { el.innerHTML = ""; return; }
    const img = avatar(user);
    el.innerHTML = `
      ${img ? `<img class="avatar" src="${esc(img)}" alt="">` : ""}
      <span class="nome-utente">${esc(nomeUtente(user))}</span>
      <button class="btn piccolo ghost" type="button" data-esci>Esci</button>`;
    el.querySelector("[data-esci]").onclick = logout;
  }

  function bottoneLogin(testo) {
    return `<button class="btn discord" type="button" data-login>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.4 18.4 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.9-9.7-3.6-13.7ZM8 15.4c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.6 8 10.6s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>
      ${esc(testo || "Accedi con Discord")}
    </button>`;
  }

  function collegaLogin(root) {
    (root || document).querySelectorAll("[data-login]").forEach((b) => (b.onclick = login));
  }

  function avvisoConfig(el) {
    el.innerHTML = `
      <div class="card centro">
        <h2>Configurazione mancante</h2>
        <p>Apri <code>config.js</code> e inserisci l'URL e la chiave anon del tuo progetto Supabase.
        Trovi tutti i passaggi nel file <code>README.md</code>.</p>
      </div>`;
  }

  let toastTimer;
  function toast(msg, tipo) {
    let t = document.getElementById("toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = "mostra " + (tipo || "errore");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = ""), 3500);
  }

  // ---------- Anteprima per gli admin ("Vedi come") ----------
  // ?vista=ospite | partecipante | giudice  -> solo visualizzazione, niente viene salvato
  const vista = new URLSearchParams(location.search).get("vista") || "";

  async function isAdmin() {
    if (!sb) return false;
    const u = await utente();
    if (!u) return false;
    const { data } = await sb.rpc("is_admin");
    return !!data;
  }

  // Controlla se l'anteprima richiesta e' consentita (solo admin)
  let anteprimaOk = null;
  async function anteprima() {
    if (!vista) return "";
    if (anteprimaOk === null) anteprimaOk = await isAdmin();
    return anteprimaOk ? vista : "";
  }

  const VISTE = [
    { id: "ospite", nome: "Ospite", url: "index.html?vista=ospite" },
    { id: "partecipante", nome: "Partecipante", url: "index.html?vista=partecipante" },
    { id: "giudice", nome: "Giudice", url: "giudici.html?vista=giudice" },
    { id: "live", nome: "Classifica live", url: "live.html" },
    { id: "fanta", nome: "Fanta", url: "fanta.html" },
    { id: "admin", nome: "Admin", url: "admin.html" },
  ];

  let barraMontata = false;
  async function barraAdmin(attiva) {
    if (barraMontata) return;
    if (!(await isAdmin())) return;
    if (barraMontata || document.querySelector(".barra-anteprima")) return;
    barraMontata = true;
    const b = document.createElement("div");
    b.className = "barra-anteprima";
    const v = await anteprima();
    b.innerHTML = `
      <span class="etichetta">${v ? "Anteprima: niente viene salvato" : "Vedi come"}</span>
      ${VISTE.map((x) => `<a href="${x.url}" class="${x.id === attiva ? "attiva" : ""}"
        ${x.id === "live" ? 'target="_blank" rel="noopener"' : ""}>${x.nome}</a>`).join("")}`;
    document.body.prepend(b);
  }

  // ---------- Mini-classifica sempre visibile ----------
  // Compare a tutti se la serata ha "Risultati pubblici", agli admin sempre.
  // Se la classifica non e' visibile (errore dal database) il riquadro resta nascosto.
  async function miniClassifica() {
    if (pagina === "live") return;
    const box = document.createElement("aside");
    box.className = "mini-classifica";
    box.hidden = true;
    document.body.appendChild(box);
    let chiusa = false;
    try { chiusa = localStorage.getItem("mini-classifica-chiusa") === "1"; } catch (e) {}

    async function aggiorna() {
      try {
        // Serata aperta se c'e', altrimenti l'ultima che ha gia' una classifica
        const s = await sb.from("serate").select("id, numero, nome")
          .order("televoto_aperto", { ascending: false })
          .order("giuria_aperta", { ascending: false })
          .order("numero", { ascending: false });
        let serata = null, data = null;
        for (const x of s.data || []) {
          const r = await sb.rpc("classifica", { p_serata: x.id });
          if (!r.error && r.data && r.data.length) { serata = x; data = r.data; break; }
        }
        if (!serata) { box.hidden = true; return; }
        box.hidden = false;
        box.classList.toggle("chiusa", chiusa);
        box.innerHTML = `
          <button type="button" class="mini-testa" aria-expanded="${!chiusa}">
            <span>🏆 Serata ${serata.numero}</span><span class="mini-freccia">${chiusa ? "▴" : "▾"}</span>
          </button>
          <ol class="mini-lista">
            ${data.slice(0, 5).map((r) => `<li><span class="mini-nome">${esc(r.nome)}</span>
              <span class="mini-punti">${Number(r.punteggio).toFixed(1)}</span></li>`).join("")}
          </ol>
          <a class="mini-link" href="live.html?serata=${serata.id}" target="_blank" rel="noopener">Classifica completa ↗</a>`;
        box.querySelector(".mini-testa").onclick = () => {
          chiusa = !chiusa;
          try { localStorage.setItem("mini-classifica-chiusa", chiusa ? "1" : "0"); } catch (e) {}
          aggiorna();
        };
      } catch (e) {
        box.hidden = true;
      }
    }
    await aggiorna();
    setInterval(aggiorna, 5000);
  }

  // Monta la barra su ogni pagina, anche se lo script della pagina non la chiama
  const pagina = (location.pathname.split("/").pop() || "index.html").replace(".html", "");
  const attivaDefault = vista || ({ index: "", giudici: "", live: "live", admin: "admin" }[pagina] ?? "");
  if (sb) document.addEventListener("DOMContentLoaded", () => { barraAdmin(attivaDefault); miniClassifica(); });

  window.FB = {
    cfg, configurato, sb, esc, fotoHtml, nomeUtente, avatar, utente,
    login, logout, chipUtente, bottoneLogin, collegaLogin, avvisoConfig, toast,
    vista, anteprima, barraAdmin, isAdmin, iniziali, urlSicuro,
  };
})();
