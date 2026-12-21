# Test del televoto FestivalBPL

| Livello | Cosa controlla | Dove | Comando |
| --- | --- | --- | --- |
| Unit | Funzioni di `common.js`: protezione HTML, link sicuri, nomi Discord, configurazione, permessi dell'anteprima | `tests/unit/` | `npm run test:unit` |
| Integration – database | `schema.sql` su un Postgres vero: permessi (RLS) per ospite, utente, giudice e admin, un voto per serata, voti 1–10, calcolo della classifica con pesi e bonus, cancellazioni a cascata, schema rilanciabile; FantaFestivalBPL: budget, capitano doppio, leghe private, bonus/malus, squadre bloccate | `tests/integration/db/` | `npm run test:db` |
| Integration – pagine | Le 5 pagine (compresa la Fanta) nel browser con un Supabase finto: cosa mostrano a ogni ruolo e quali chiamate fanno a Supabase | `tests/integration/ui/` | `npm run test:ui` |
| System | Sito vero su GitHub Pages + Supabase vero + login Discord | `tests/system/` | eseguiti a mano, vedi `tests/system/REPORT.md` |

Tutti insieme: `npm test`.

## Requisiti in locale

- Node 22 (unit test, nessuna dipendenza)
- PostgreSQL con `createdb`/`psql` nel PATH (test database; usa `PGHOST`, `PGPORT`, `PGUSER`)
- Python 3 con `pip install -r tests/requirements.txt` e `python -m playwright install chromium` (test delle pagine)

Su GitHub i test partono da soli a ogni push (`.github/workflows/test.yml`).
