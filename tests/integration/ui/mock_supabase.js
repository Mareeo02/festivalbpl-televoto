// Supabase finto per gli integration test delle pagine.
// Lo stato si imposta in window.__MOCK prima del caricamento; ogni scrittura
// viene registrata in window.__CALLS per poterla controllare dal test.
(function () {
  const M = (window.__MOCK = Object.assign(
    { user: null, admin: false, db: {}, classifica: [], errori: {}, rpcErrori: {} },
    window.__MOCK || {}
  ));
  const CALLS = (window.__CALLS = []);
  const copia = (x) => JSON.parse(JSON.stringify(x));

  function query(tabella) {
    let righe = copia(M.db[tabella] || []);
    let scrittura = null;
    const b = {
      select(colonne) {
        if (tabella === "serata_cantanti" && /cantanti\(/.test(colonne || "")) {
          righe = righe.map((r) => ({ ...r, cantanti: (M.db.cantanti || []).find((c) => c.id === r.cantante_id) || null }));
        }
        return b;
      },
      eq(col, val) { if (!scrittura || scrittura.tipo !== "insert") righe = righe.filter((r) => r[col] === undefined || r[col] === val); (scrittura && (scrittura.filtri[col] = val)); return b; },
      order() { return b; },
      limit(n) { righe = righe.slice(0, n); return b; },
      insert(valori) { scrittura = { tipo: "insert", valori, filtri: {} }; return b; },
      update(valori) { scrittura = { tipo: "update", valori, filtri: {} }; return b; },
      delete() { scrittura = { tipo: "delete", filtri: {} }; return b; },
      upsert(valori, opzioni) { scrittura = { tipo: "upsert", valori, opzioni, filtri: {} }; return b; },
      maybeSingle() { return Promise.resolve({ data: righe[0] || null, error: null }); },
      single() { return Promise.resolve({ data: righe[0] || null, error: righe[0] ? null : { message: "no rows" } }); },
      then(ok, ko) {
        if (scrittura) {
          CALLS.push({ tabella, ...copia(scrittura) });
          const e = M.errori[tabella + ":" + scrittura.tipo];
          if (e) return Promise.resolve({ data: null, error: e }).then(ok, ko);
          if (scrittura.tipo === "insert") {
            const nuove = [].concat(scrittura.valori);
            M.db[tabella] = (M.db[tabella] || []).concat(nuove);
          }
          return Promise.resolve({ data: null, error: null }).then(ok, ko);
        }
        return Promise.resolve({ data: righe, error: null }).then(ok, ko);
      },
    };
    return b;
  }

  window.supabase = {
    createClient(url, key) {
      CALLS.push({ createClient: [url, key] });
      return {
        auth: {
          getSession: async () => ({ data: { session: M.user ? { user: M.user } : null } }),
          onAuthStateChange() {},
          signInWithOAuth: async (o) => { CALLS.push({ login: o }); return { error: null }; },
          signOut: async () => { CALLS.push({ logout: true }); return {}; },
        },
        from: query,
        rpc: async (nome, args) => {
          if (nome === "is_admin") return { data: !!M.admin, error: null };
          CALLS.push({ rpc: nome, args });
          if (M.rpcErrori[nome]) return { data: null, error: M.rpcErrori[nome] };
          if (nome === "classifica") return { data: copia(M.classifica), error: null };
          return { data: null, error: null };
        },
      };
    },
  };
})();
