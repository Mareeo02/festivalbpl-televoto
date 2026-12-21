# System test – report

**Data:** 21 dicembre 2026 · **Ambiente:** sito su GitHub Pages (`mareeo02.github.io/festivalbpl-televoto`), Supabase vero (`rryqqkqbuxywwuxnaafr`), login Discord vero · **Utente:** Mareeo (admin + giudice)

**Risultato: 41 controlli automatici superati su 41, più 4 controlli a mano.**

I test girano su una serata di prova (numero 99) con un cantante di prova, creati all'inizio e cancellati alla fine. Televoto e giuria delle serate vere vengono rimessi com'erano: l'ultimo controllo lo verifica.

## Controlli automatici (`tests/system/system.js`)

| Area | Cosa è stato verificato | Esito |
| --- | --- | --- |
| S1 Pubblicazione | Le 4 pagine e i file rispondono 200; i file hanno il numero di versione; `config.js` contiene solo la chiave pubblicabile | 12/12 |
| S2 Ospite | Legge serate; non vede voti né bonus; non vota, non aggiunge cantanti, non apre il televoto | 6/6 |
| S3 Login e ruoli | Sessione Discord attiva; admin e giudice riconosciuti; il login passa da Supabase e torna sul sito | 4/4 |
| S4 Admin | Crea serata e cantante, mette il cantante in gara | 2/2 |
| S5 Televoto | Rifiutato a televoto chiuso; una sola serata aperta; voto registrato; secondo voto rifiutato | 4/4 |
| S6 Giuria | Voto registrato, cambiato, voto 11 rifiutato | 3/3 |
| S7 Bonus e classifica | Bonus assegnato; punteggio calcolato da Supabase = 97 (100%·0,4 + 90·0,6 + 3); classifica nascosta agli ospiti e visibile con "Risultati pubblici" | 4/4 |
| S8 Pagine vere | La pagina live mostra 97.0 pt; la pagina voto riconosce il voto dato; l'anteprima Partecipante funziona | 3/3 |
| S9 Chiusura | A giuria chiusa il voto non cambia; a televoto chiuso niente voti | 2/2 |
| Pulizia | Dati di prova cancellati, stato delle serate identico a prima | 1/1 |

## Controlli a mano

| Controllo | Esito |
| --- | --- |
| Login Discord completo dal pannello admin (autorizzazione app, ritorno sul sito, ingresso come admin) | Superato |
| Errore di configurazione: chiave segreta Discord sbagliata → log Supabase `invalid_client` → corretta la chiave → login riuscito | Trovato e risolto |
| Account Discord con email non verificata | Discord blocca l'autorizzazione ("Devi verificare il tuo account"). Limite di Discord, non del sito: da scrivere nell'annuncio |
| Barra "Vedi come": uscita dall'anteprima Giudice verso Admin | Trovato un difetto (cache del browser), corretto, riverificato |

## Come rieseguirli

Apri il sito, collegati con l'account admin che è anche giudice, apri la console del browser (F12) e incolla:

```js
await (0, eval)(await fetch('tests/system/system.js', { cache: 'no-store' }).then(r => r.text()))
```

Il risultato compare come tabella nella console.
