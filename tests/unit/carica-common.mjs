// Carica common.js in un ambiente "browser" finto, senza dipendenze esterne.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const SORGENTE = readFileSync(fileURLToPath(new URL("../../common.js", import.meta.url)), "utf8");

export function caricaCommon({ config, search = "", pathname = "/festivalbpl-televoto/index.html", supabase } = {}) {
  const chiamate = [];
  const ascoltatori = [];
  const ctx = {
    console,
    URLSearchParams,
    location: { search, pathname, origin: "https://esempio.test", href: "https://esempio.test" + pathname + search },
    document: {
      addEventListener: (ev, fn) => ascoltatori.push([ev, fn]),
      getElementById: () => null,
      createElement: () => ({ style: {}, set textContent(v) { this._t = v; } }),
      body: { appendChild() {}, prepend() {} },
      querySelector: () => null,
    },
    setTimeout, clearTimeout,
    FESTIVAL_CONFIG: config,
    supabase: supabase || {
      createClient: (url, key) => { chiamate.push(["createClient", url, key]); return { auth: {}, rpc: async () => ({ data: false }) }; },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SORGENTE, ctx);
  return { FB: ctx.FB, chiamate, ascoltatori };
}
