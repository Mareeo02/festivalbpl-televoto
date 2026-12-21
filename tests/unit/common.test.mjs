import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { caricaCommon } from "./carica-common.mjs";

const CONFIG_OK = { SUPABASE_URL: "https://abc.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_xyz" };

describe("configurazione", () => {
  test("senza config il sito risulta non configurato e non crea il client", () => {
    const { FB, chiamate } = caricaCommon({ config: undefined });
    assert.equal(FB.configurato, false);
    assert.equal(FB.sb, null);
    assert.equal(chiamate.length, 0);
  });

  test("i valori segnaposto del README non contano come configurazione", () => {
    const { FB } = caricaCommon({ config: { SUPABASE_URL: "https://IL-TUO-PROGETTO.supabase.co", SUPABASE_ANON_KEY: "LA-TUA-CHIAVE-ANON" } });
    assert.equal(FB.configurato, false);
  });

  test("con URL e chiave veri crea il client Supabase con quei valori", () => {
    const { FB, chiamate } = caricaCommon({ config: CONFIG_OK });
    assert.equal(FB.configurato, true);
    assert.deepEqual(chiamate, [["createClient", CONFIG_OK.SUPABASE_URL, CONFIG_OK.SUPABASE_ANON_KEY]]);
  });

  test("la barra admin viene agganciata al caricamento solo se Supabase è configurato", () => {
    assert.equal(caricaCommon({ config: CONFIG_OK }).ascoltatori.some(([e]) => e === "DOMContentLoaded"), true);
    assert.equal(caricaCommon({ config: undefined }).ascoltatori.length, 0);
  });
});

describe("esc (protezione da HTML iniettato)", () => {
  const { FB } = caricaCommon({ config: undefined });
  test("trasforma i caratteri speciali", () => {
    assert.equal(FB.esc(`<script>alert("x")</script> & 'y'`),
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;");
  });
  test("null e undefined diventano stringa vuota", () => {
    assert.equal(FB.esc(null), "");
    assert.equal(FB.esc(undefined), "");
  });
  test("i numeri vengono convertiti", () => assert.equal(FB.esc(42), "42"));
});

describe("iniziali", () => {
  const { FB } = caricaCommon({ config: undefined });
  test("una parola", () => assert.equal(FB.iniziali("lossy"), "L"));
  test("massimo due iniziali", () => assert.equal(FB.iniziali("Big Time Rush"), "BT"));
  test("spazi in eccesso", () => assert.equal(FB.iniziali("  Zio   Danilo "), "ZD"));
  test("nome vuoto", () => assert.equal(FB.iniziali(""), "?"));
});

describe("urlSicuro", () => {
  const { FB } = caricaCommon({ config: undefined });
  test("accetta http e https", () => {
    assert.equal(FB.urlSicuro("https://cdn.discordapp.com/a.png"), "https://cdn.discordapp.com/a.png");
    assert.equal(FB.urlSicuro("HTTP://x.it/b.jpg"), "HTTP://x.it/b.jpg");
  });
  test("rifiuta javascript:, data: e percorsi relativi", () => {
    for (const u of ["javascript:alert(1)", "data:image/png;base64,AAA", "/foto.png", "", null]) {
      assert.equal(FB.urlSicuro(u), "", String(u));
    }
  });
});

describe("fotoHtml", () => {
  const { FB } = caricaCommon({ config: undefined });
  test("con un link valido mostra l'immagine", () => {
    const h = FB.fotoHtml({ nome: "Kesha", foto_url: "https://x.it/k.png" }, "foto");
    assert.match(h, /^<img class="foto" src="https:\/\/x\.it\/k\.png"/);
  });
  test("senza foto mostra le iniziali", () => {
    assert.equal(FB.fotoHtml({ nome: "The Kolors" }, "foto"), '<div class="foto segnaposto">TK</div>');
  });
  test("un link pericoloso diventa segnaposto", () => {
    assert.match(FB.fotoHtml({ nome: "X", foto_url: "javascript:alert(1)" }, "foto"), /segnaposto/);
  });
  test("le virgolette nel link non rompono l'attributo", () => {
    const h = FB.fotoHtml({ nome: "X", foto_url: 'https://x.it/a.png" onerror="alert(1)' }, "foto");
    assert.doesNotMatch(h, /" onerror="/);
  });
});

describe("nomeUtente e avatar (dati Discord)", () => {
  const { FB } = caricaCommon({ config: undefined });
  test("preferisce il nome globale di Discord", () => {
    assert.equal(FB.nomeUtente({ user_metadata: { custom_claims: { global_name: "Mareeo" }, full_name: "mareeo.", name: "m" } }), "Mareeo");
  });
  test("poi full_name, poi name", () => {
    assert.equal(FB.nomeUtente({ user_metadata: { full_name: "mareeo." } }), "mareeo.");
    assert.equal(FB.nomeUtente({ user_metadata: { name: "m" } }), "m");
  });
  test("senza dati usa 'Utente'", () => {
    assert.equal(FB.nomeUtente({}), "Utente");
    assert.equal(FB.nomeUtente(null), "Utente");
  });
  test("avatar solo se è un link http(s)", () => {
    assert.equal(FB.avatar({ user_metadata: { avatar_url: "https://cdn.discordapp.com/a.png" } }), "https://cdn.discordapp.com/a.png");
    assert.equal(FB.avatar({ user_metadata: { avatar_url: "javascript:x" } }), "");
  });
});

describe("anteprima (Vedi come)", () => {
  test("legge la vista dall'indirizzo", () => {
    assert.equal(caricaCommon({ config: undefined, search: "?vista=giudice" }).FB.vista, "giudice");
    assert.equal(caricaCommon({ config: undefined }).FB.vista, "");
  });
  test("chi non è admin non entra in anteprima anche se mette ?vista= nell'indirizzo", async () => {
    const { FB } = caricaCommon({ config: undefined, search: "?vista=partecipante" });
    assert.equal(await FB.anteprima(), "");
  });
  test("un admin entra in anteprima", async () => {
    const supabase = { createClient: () => ({
      auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) },
      rpc: async (n) => ({ data: n === "is_admin" }),
    }) };
    const { FB } = caricaCommon({ config: CONFIG_OK, search: "?vista=partecipante", supabase });
    assert.equal(await FB.anteprima(), "partecipante");
  });
  test("un utente collegato ma non admin non entra in anteprima", async () => {
    const supabase = { createClient: () => ({
      auth: { getSession: async () => ({ data: { session: { user: { id: "u2" } } } }) },
      rpc: async () => ({ data: false }),
    }) };
    const { FB } = caricaCommon({ config: CONFIG_OK, search: "?vista=giudice", supabase });
    assert.equal(await FB.anteprima(), "");
  });
});
