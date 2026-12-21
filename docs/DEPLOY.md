# Messa in produzione

Questa guida mette online AI Master GDR. Alla fine:

- **la web app** è su GitHub Pages, all'indirizzo `https://sonofgillas.github.io/AI_Master_GDR/`. È gratuita e si aggiorna da sola a ogni push su `main`.
- **l'API** è un Worker Cloudflare con i Durable Objects, all'indirizzo `https://ai-master-gdr-api.sonofgillas-gdr.workers.dev`. Si aggiorna con un comando.

I segreti restano solo su Cloudflare, con `wrangler secret put`: non finiscono mai nel repository né su GitHub. Il repository diventa pubblico. Il controllo della cronologia (21/12/2026) ha trovato solo segnaposto e nessun testo di gioco.

Tutti i comandi partono dalla cartella del progetto. Se `npx` non si trova, prima esegui:

```bash
export PATH=$HOME/.nvm/versions/node/v22.24.0/bin:$PATH
```

---

## 1. Una volta sola: prerequisiti

| Cosa | Dove | Note |
| --- | --- | --- |
| Account Cloudflare (ce l'hai già) e sottodominio `workers.dev` | dash.cloudflare.com → Workers & Pages | È `sonofgillas-gdr`. |
| Token Cloudflare | `~/.config/ai-master-gdr/cloudflare.env`, fuori dal repository | Va bene lo stesso token dello sviluppo: `deploy.sh` e `vapid-prod.sh` leggono lo stesso file di `dev.sh`. Il 21/12/2026 il token risultava già in grado di leggere script Worker, sottodominio e Workers AI. Il permesso di **scrittura** si scopre solo alla prima pubblicazione. Se `wrangler secret put` o `npm run deploy` rispondono con un errore di autenticazione (codice 10000), apri dash.cloudflare.com → My Profile → API Tokens, modifica il token e aggiungi i permessi del modello «Edit Cloudflare Workers» (Account → Workers Scripts → Edit). |
| Crediti Hugging Face | huggingface.co/settings/billing | Paghi solo il modello LLM. Un turno costa circa mezzo centesimo di dollaro. |
| Account GitHub `SonOfGillas` | github.com | Il repository va creato (passo 3). |

## 2. Pubblicare l'API su Cloudflare

### 2.1 I segreti (una volta sola)

Ogni comando chiede il valore. Incollalo nel terminale, non in chat.

```bash
cd apps/api
```

**Chiave admin di produzione.** Usane una nuova, diversa da quella locale. Generala e salvala subito nel tuo password manager, perché ti serve per entrare come admin:

```bash
openssl rand -base64 32
```

Poi impostala sul Worker, incollando il valore che hai appena salvato:

```bash
npx wrangler secret put ADMIN_KEY --env prod
```

**Token Hugging Face.** Puoi usare lo stesso di `.dev.vars`, oppure crearne uno a grana fine con il solo permesso «Make calls to Inference Providers»:

```bash
npx wrangler secret put HF_TOKEN --env prod
```

**Chiavi delle notifiche push.** Lo script genera una coppia nuova e la mette sul Worker senza mostrarla:

```bash
./scripts/vapid-prod.sh
```

Se lo rilanci, le chiavi cambiano e ogni telefono deve riattivare le notifiche.

La prima volta, `wrangler secret put` può chiedere se creare il Worker: rispondi sì.

### 2.2 Pubblicare

```bash
npm run deploy
```

`npm run deploy` esegue `scripts/deploy.sh`, che fa tre cose:

1. il controllo dei tipi;
2. i 167 test;
3. `wrangler deploy --env prod`.

Alla fine stampa l'indirizzo del Worker, `https://ai-master-gdr-api.sonofgillas-gdr.workers.dev`. Prova che risponda:

```bash
curl https://ai-master-gdr-api.sonofgillas-gdr.workers.dev/health
```

Deve rispondere `{"status":"ok","environment":"prod"}`.

Le tabelle dei database si creano da sole alla prima richiesta, con le stesse migrazioni del locale.

## 3. Pubblicare la web app su GitHub Pages

### 3.1 Creare il repository e caricare il codice (una volta sola)

1. Su github.com crea un repository **pubblico** chiamato `AI_Master_GDR`, vuoto: senza README né licenza.
2. Collega la cartella e carica il codice:

```bash
git remote add origin https://github.com/SonOfGillas/AI_Master_GDR.git
```

```bash
git push -u origin main
```

Se dai al repository un altro nome, cambia due cose:

- in `apps/api/wrangler.jsonc`, `VAPID_SUBJECT` (l'indirizzo del sito);
- l'URL del sito qui sotto.

`ALLOWED_ORIGIN` invece resta `https://sonofgillas.github.io`, perché non contiene il nome del repository.

### 3.2 Impostazioni del repository (una volta sola)

1. **Settings → Pages → Build and deployment → Source: «GitHub Actions»**.
2. **Settings → Secrets and variables → Actions → scheda «Variables» → New repository variable**:
   - nome `VITE_API_URL`;
   - valore l'indirizzo del Worker del passo 2.2, senza `/` finale.

   È una variabile, non un segreto: l'indirizzo dell'API è comunque visibile nel sito.
3. **Actions → «Web app su GitHub Pages» → Run workflow**.

Dopo un paio di minuti il sito è su `https://sonofgillas.github.io/AI_Master_GDR/`.

Da qui in poi ogni push su `main` che tocca `apps/web` ripubblica il sito da solo.

### 3.3 Il workflow dell'API (facoltativo)

Ogni push che tocca `apps/api` esegue anche i test su GitHub (workflow «API Worker»), senza bisogno di segreti.

Per pubblicare l'API da GitHub invece che dal PC:

1. aggiungi due **segreti** del repository (Secrets and variables → Actions → scheda «Secrets»):
   - `CLOUDFLARE_API_TOKEN`, lo stesso token di `cloudflare.env`;
   - `CLOUDFLARE_ACCOUNT_ID`;
2. lancia Actions → «API Worker» → Run workflow, con «Pubblica su Cloudflare» spuntato.

GitHub non vede mai `ADMIN_KEY`, `HF_TOKEN` né le chiavi VAPID: restano su Cloudflare.

## 4. Primo avvio in produzione

La produzione parte **vuota**. Campagne, manuali, scenari, pregenerati e immagini del PC restano nel database locale, in `apps/api/.wrangler/`. Si copiano con uno strumento apposito.

1. **Entra come admin.** Apri il sito e inserisci la chiave admin di produzione nel campo «Chiave admin» del menu laterale.
2. **Copia la campagna dal PC alla produzione.** Avvia l'API locale con `npm run dev:api`, poi da un altro terminale:

   ```bash
   cd tools/ingest && .venv/bin/python copy_campaign.py --campaign Ligd38qyIsBw --to https://ai-master-gdr-api.sonofgillas-gdr.workers.dev
   ```

   Lo strumento chiede la chiave admin di produzione senza mostrarla; quella locale la legge da `.dev.vars`. Crea in produzione una campagna con lo stesso titolo e ci copia, tabella per tabella:

   - manuali con indice di ricerca ed embedding;
   - riassunto delle regole e glossario;
   - scenari già preparati;
   - immagini con le approvazioni;
   - pregenerati e impostazioni.

   Non rifà nessuna chiamata LLM e non consuma quota di Workers AI.

   **Non copia** partite, giocatori, inviti e consumi: in produzione si creano partite e inviti nuovi. Insieme alla campagna nasce anche una «Prima partita» vuota, che puoi usare o archiviare.

   Prova del 21/12/2026 tra due server locali: 7225 righe e 200 immagini (43 MB) copiate in 4 secondi. Il contesto del Master in arrivo era identico a quello di partenza.

   Se si interrompe, rilancialo con `--into ID`, usando l'ID che ha stampato all'inizio: ricopia tutto senza fare danni. Copia solo in una campagna vuota, e solo se i due server hanno la stessa versione del codice: pubblica prima con `npm run deploy`.
3. **Controlla in «Contenuti»** che scenari, immagini e pregenerati ci siano.

**Alternativa**, per caricare in produzione materiale nuovo che non hai in locale. Ricarica il materiale con gli stessi comandi di `tools/ingest/README.md`, aggiungendo `--api`. La chiave si passa con una variabile d'ambiente, così non resta nella cronologia della shell:

```bash
cd tools/ingest
```

```bash
read -rs AIMASTER_ADMIN_KEY && export AIMASTER_ADMIN_KEY
```

(incolla la chiave admin di produzione e premi Invio: non si vede)

```bash
.venv/bin/python ingest.py --api https://ai-master-gdr-api.sonofgillas-gdr.workers.dev rules ~/gdr-materiale/…/manuale.pdf --campaign ID --title "…" --lang en
```

Fai lo stesso per gli scenari (con `--prepare`), i pregenerati (`pregens`) e le immagini (`images`, poi approvale in «Contenuti»). Gli ID di scenari e immagini in produzione sono nuovi: rileggili dalla pagina Contenuti.

Se carichi molto materiale in un giorno solo, gli embedding possono finire la quota gratuita giornaliera di Workers AI. Il caricamento si interrompe: basta rilanciare lo stesso comando il giorno dopo, perché riprende da dove si era fermato.

Poi, in tutti e due i casi:

4. **Crea la partita e l'invito**, poi manda il link d'invito agli amici, in privato.
5. **Ognuno sul telefono**:
   - apre il link e sceglie il nome;
   - installa l'app: su Android con «Installa l'app», su iPhone con Condividi → Aggiungi a Home;
   - attiva le notifiche (🔕) nel menu laterale.

## 5. Aggiornare

- **Web app**: fai push su `main`, e il sito si ripubblica da solo. I telefoni prendono la versione nuova alla riapertura successiva: il service worker chiede prima la rete.
- **API**: `cd apps/api && npm run deploy`, oppure il workflow del passo 3.3. Le migrazioni del database girano da sole. Pubblica quando nessuno sta aspettando il Master: un turno in corso proprio in quel momento può interrompersi, e in quel caso si ritenta dalla chat.

## 6. Costi e limiti

- **GitHub Pages**: gratuito, per un repository pubblico.
- **Cloudflare Workers Free**:
  - 100.000 richieste al giorno;
  - Durable Objects con SQLite, fino a 5 GB in tutto e 100.000 righe scritte al giorno;
  - Workers AI, 10.000 «neuroni» al giorno.

  Per un gruppo di amici basta. Il caricamento di un manuale intero, se ci sta, è la cosa che pesa di più.

  Se nei log compaiono errori di limite superato (`exceeded`, `limit`), il piano Workers Paid costa 5 $ al mese e alza tutti i limiti.

  Controlla i limiti aggiornati su developers.cloudflare.com/durable-objects/platform/limits/.
- **Hugging Face**: a consumo. Nella prova del 21/12/2026 un turno (planner, narratore e archivista) è costato circa 0,005 $.

## 7. Se qualcosa non va

| Sintomo | Causa probabile | Rimedio |
| --- | --- | --- |
| Il sito si apre ma dice «errore di rete» o «Failed to fetch» | `VITE_API_URL` sbagliata o mancante, oppure CORS | Controlla la variabile del repository e ripubblica il sito. `ALLOWED_ORIGIN` nel `wrangler.jsonc` deve essere `https://sonofgillas.github.io`. |
| «Serve la chiave admin» con la chiave giusta | Usi la chiave locale | In produzione vale quella di `wrangler secret put ADMIN_KEY --env prod`. |
| Il Master non risponde | `HF_TOKEN` mancante o crediti finiti | Leggi i log in diretta con `cd apps/api && npm run tail` e ritenta il turno dalla chat. |
| Le notifiche non arrivano | Chiavi VAPID non impostate, o sull'iPhone l'app non è installata dalla Home | Esegui `./scripts/vapid-prod.sh`, poi riattiva le notifiche sul telefono. |
| La ricerca nel manuale è debole | Quota di Workers AI finita, o token Cloudflare senza Workers AI | Aspetta il giorno dopo o aggiungi il permesso al token. |
| Pagina bianca dopo un aggiornamento | Cache vecchia del service worker | Ricarica la pagina due volte, oppure chiudi e riapri l'app. |

Per i log in diretta del Worker di produzione:

```bash
cd apps/api && npm run tail
```
