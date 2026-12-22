# FestivalBPL – Televoto

Sito per il televoto del FestivalBPL. Si vota con il proprio account Discord, un voto per serata.

- `index.html` – la pagina dove vota il pubblico
- `giudici.html` – la pagina dove i giudici danno un voto da 1 a 10 a ogni cantante
- `admin.html` – il pannello admin: televoto, giuria, cantanti, serate, giudici, punti bonus e classifica in diretta
- `live.html` – la classifica a schermo intero da mostrare in stream

## Come si calcola la classifica

Ogni serata ha una classifica su 100 punti, più gli eventuali bonus:

- **Televoto**: la percentuale di voti del pubblico presa da ogni cantante
- **Giuria**: la media dei voti dei giudici (da 1 a 10) moltiplicata per 10
- **Peso**: di base la giuria conta il 60% e il televoto il 40%. Si cambia serata per serata dal pannello.
- **Bonus**: punti extra assegnati dall'admin (es. "Canzone con testo migliore"). Si sommano solo alla serata in cui li assegni. Con un numero negativo diventano una penalità.

Esempio con giuria al 60%: un cantante con il 40% del televoto e media giuria 8 fa 40 × 0,4 + 80 × 0,6 = 64 punti. Con un bonus di +5 arriva a 69.

Il sito sta su **GitHub Pages** (gratis). I voti sono salvati su **Supabase** (gratis), perché GitHub Pages da solo non può salvare dati.

---

## 1. Crea il database su Supabase

1. Vai su [supabase.com](https://supabase.com), registrati e crea un **New project**. Annota la password del database, anche se qui non serve.
2. Quando il progetto è pronto apri **SQL Editor** → **New query**.
3. Copia tutto il contenuto di `schema.sql`, incollalo e premi **Run**. Deve comparire "Success".
   Vengono create le tabelle, le regole di sicurezza e le 3 serate (Presentazione e audizioni, Duetti, Finale).

   Se avevi già lanciato una versione precedente di `schema.sql`, rilancia questa: aggiunge giudici e bonus senza cancellare i dati.

## 2. Collega il login con Discord

1. Su Supabase vai in **Authentication** → **Sign In / Providers** → **Discord**. Copia il **Callback URL**: è tipo `https://xxxx.supabase.co/auth/v1/callback`.
2. Vai sul [Discord Developer Portal](https://discord.com/developers/applications) → **New Application** e chiamala "FestivalBPL".
3. Nella sezione **OAuth2**:
   - copia il **Client ID**;
   - premi **Reset Secret** e copia il **Client Secret**;
   - in **Redirects** aggiungi il Callback URL copiato al punto 1 e salva.
4. Torna su Supabase, nella schermata Discord: attiva **Enable**, incolla Client ID e Client Secret e premi **Save**.

## 3. Metti il sito su GitHub

1. Su GitHub crea un nuovo repository **pubblico**, per esempio `festivalbpl-televoto`.
2. Carica tutti i file di questa cartella: **Add file** → **Upload files**.
3. Apri `config.js` direttamente su GitHub (icona della matita) e inserisci i tuoi dati, che trovi su Supabase in **Project Settings** → **API**:
   - `SUPABASE_URL` → il **Project URL**
   - `SUPABASE_ANON_KEY` → la chiave **anon public** (o **publishable**)

   ⚠️ Non usare **mai** la chiave `service_role` / `secret`: quella dà accesso totale al database.
4. Nel repository vai in **Settings** → **Pages**. In *Source* scegli **Deploy from a branch**, branch `main`, cartella `/ (root)`, poi **Save**.
5. Dopo un paio di minuti il sito è online a un indirizzo tipo `https://tuonome.github.io/festivalbpl-televoto/`.

## 4. Dì a Supabase dove si trova il sito

Su Supabase vai in **Authentication** → **URL Configuration**:

- **Site URL**: `https://tuonome.github.io/festivalbpl-televoto/`
- **Redirect URLs**: aggiungi `https://tuonome.github.io/festivalbpl-televoto/**`

Senza questo passaggio, dopo il login con Discord si viene rimandati alla pagina sbagliata.

## 5. Diventa admin

1. Apri `https://tuonome.github.io/festivalbpl-televoto/admin.html` e accedi con Discord.
2. La pagina ti dice che non sei ancora admin e ti mostra una riga SQL con il tuo ID. Premi **Copia**.
3. Su Supabase apri **SQL Editor**, incolla la riga e premi **Run**.
4. Ricarica il pannello admin.

Per aggiungere altri admin (per esempio chi ti aiuta a condurre), fagli fare lo stesso e lancia la loro riga SQL.

## 6. Aggiungi i giudici

1. Manda a ogni giudice il link `https://tuonome.github.io/festivalbpl-televoto/giudici.html`.
2. Il giudice accede con Discord: la pagina gli mostra un codice da mandarti.
3. Nel pannello admin, scheda **Giudici**, inserisci il suo nome e il codice, poi premi **Aggiungi giudice**.
4. Il giudice ricarica la pagina ed è dentro.

Se rimuovi un giudice vengono cancellati anche i suoi voti.

---

## Come si usa durante l'evento

**Prima delle serate**

1. Nel pannello admin, scheda **Cantanti**, aggiungi tutti i cantanti. Il brano e la foto sono opzionali; per la foto serve un link diretto a un'immagine, per esempio quello di un'immagine caricata su Discord.
2. Nella scheda **Serate** apri "Cantanti in gara" di ogni serata e spunta chi partecipa. In finale spunti solo i finalisti.

**Durante la serata**

1. Quando parte il televoto premi **Apri televoto** sulla serata. Si può aprire una sola serata alla volta.
   Per far votare i giudici premi **Apri giuria**. Giuria e televoto si aprono e chiudono separatamente: per esempio puoi far votare i giudici dopo ogni esibizione e il pubblico solo alla fine. Finché la giuria è aperta i giudici possono cambiare i loro voti.
2. Manda nel server il link `https://tuonome.github.io/festivalbpl-televoto/`. La pagina si aggiorna da sola: chi la apre prima vede "Televoto chiuso" e poi i cantanti appena apri.
3. Assegna i premi speciali nella scheda **Bonus**: scegli la serata, il cantante, i punti e il motivo. Ci sono dei motivi già pronti da cliccare, come "Canzone con testo migliore".
4. Segui la classifica nella scheda **Classifica live**: per ogni cantante vedi televoto, media della giuria, bonus e totale.
5. Quando vuoi chiudere premi **Chiudi televoto** e **Chiudi giuria**.

**Classifica in stream**

Il pulsante **Classifica live ↗** apre `live.html?serata=ID`, da condividere a schermo. Mostra punteggio totale, televoto, giuria e bonus di ogni cantante. Si aggiorna ogni 3 secondi e i cantanti scorrono quando cambiano posizione.

Puoi aggiungere opzioni in fondo al link:

- `&top=3` mostra solo i primi 3, utile per creare suspense
- `&punti=0` nasconde i punteggi e lascia solo posizioni e barre
- `&dettagli=0` nasconde la riga con televoto, giuria e bonus

Esempio: `live.html?serata=3&top=3&punti=0&dettagli=0`

La classifica la vede solo chi è admin. Se vuoi che chiunque possa aprirla, per esempio una seconda persona che fa lo stream, attiva **Risultati pubblici** su quella serata. Attenzione: così anche il pubblico potrebbe vedere i risultati se conosce il link.

**Altre funzioni**

- **Azzera voti**: cancella tutti i voti di una serata, sia del televoto che della giuria, utile per fare una prova prima dell'evento. I bonus restano: si eliminano dalla scheda Bonus.
- Se togli un cantante da una serata, vengono cancellati anche i suoi voti e bonus in quella serata.

---

## Domande frequenti

**Si può votare due volte?**
No. Il database accetta un solo voto per account Discord per serata, anche se qualcuno prova a forzare il sito. Chi ha più account Discord però potrebbe votare con ognuno.

**Chiunque su Discord può votare, anche chi non è nel server?**
Sì, chiunque abbia il link e un account Discord. Per tenerlo riservato, condividi il link solo nel server.

**Quanto costa?**
Niente: il piano gratuito di Supabase e GitHub Pages bastano ampiamente per un evento su Discord. I progetti Supabase gratuiti vanno in pausa dopo una settimana senza attività: se succede, riattivalo dalla dashboard qualche giorno prima dell'evento.

**Posso cambiare colori e testi?**
Sì. I colori sono all'inizio di `style.css` (`--oro`, `--rosa`, `--blu`…). I testi sono nei file `.html` e `.js`.

## Mini-classifica

In basso a sinistra di ogni pagina (tranne la classifica live) c'è un riquadro con i primi 5 della serata in corso, aggiornato ogni 5 secondi.

- Gli **admin** lo vedono sempre.
- Il **pubblico** e i **giudici** lo vedono solo se nel pannello admin hai attivato **Risultati pubblici** su quella serata. Spegnendolo, il riquadro sparisce per tutti entro pochi secondi.
- Si chiude e si riapre cliccando sul titolo; il browser ricorda la scelta.

## FantaFestivalBPL

Pagina per gli amici: `fanta.html` (link "FantaFestivalBPL" in alto nella pagina del televoto).

- **Squadra:** ognuno sceglie 5 cantanti con 100 calici di birra (ogni cantante ha un prezzo) e un capitano, che prende punti doppi, anche i malus.
- **Leghe:** chiunque crea una lega e riceve un codice di 6 caratteri da girare agli amici. Ogni lega ha la sua classifica; c'è anche quella generale.
- **Punti:** vengono dai bonus/malus che l'admin assegna durante le serate, scelti dal regolamento.

Nel pannello admin, scheda **Fanta**: budget e numero di cantanti, prezzi dei cantanti, regolamento (bonus/malus), assegnazione in diretta e pulsante **Chiudi le squadre** da premere prima della Serata 1.

### Ruolo Fanta

Chi ha il ruolo **Fanta** scrive, modifica ed elimina le regole dei bonus/malus da `fanta.html#regolamento`. Non assegna punti ai cantanti e non accede al pannello admin.

1. L'amico apre `fanta.html#regolamento`, accede con Discord e preme **Chiedi il ruolo Fanta**.
2. Tu premi **Approva** nel pannello admin, scheda **Fanta**. Da lì puoi anche togliere il ruolo.

Per dare il ruolo a chi non è ancora entrato, nello stesso riquadro scrivi il suo **nome utente** Discord e premi **Invita**: diventa attivo appena apre il Fanta e accede.
