# Avanzamento

## Fase 0: stato attuale e spike Cloudflare

**Stato:** **completa per la `versione_dev`.** Lo spike funziona in locale su tutti e quattro i punti, compresi embedding e streaming. Le misure CPU su Cloudflare sono rinviate alla Fase 7 (prod), come da sezione 16.3 del piano. In attesa dell'ok di Riccardo.

### Fatto

- Il repository git è inizializzato. Il commit di partenza `5fa29d7` contiene il codice esistente e il piano. Il `.gitignore` di radice esclude segreti (`.env`, `.dev.vars`), dati di gioco (`web/data/`, `*.pdf`) e build.
- `docs/STATO_ATTUALE.md`: analisi del codice attuale, con misure dei prompt fatte con i builder veri. In sintesi:
  - circa 115.000 token di soli documenti per turno, circa 125.000–140.000 in tutto;
  - `MAX_DOC_CHARS` non viene mai usato;
  - nessun lock sui file, e il messaggio del giocatore va perso se l'LLM fallisce;
  - l'archivista vede solo gli ultimi 40.000 caratteri del log e lo riscrive per intero con `max_tokens` = 4.096;
  - la perdita di storia inizia già con un log di **circa 14.000 caratteri** (output troncato e salvato), non solo oltre i 40.000.
- `spike/`: un Worker TypeScript con un Durable Object SQLite e un endpoint per ogni misura (FTS5, bge-m3, scansione coseno int8 in versione A e B, streaming LLM → 2 WebSocket con la Hibernation API). Ci sono anche lo script `run-spike.sh`, che esegue la sequenza completa, e `summarize-tail.sh`, che riassume il tempo CPU per endpoint. Gli endpoint sono protetti da `ADMIN_KEY`, così il Worker pubblico non consuma crediti HF a chiunque.

### Verificato in locale (`npm run dev:offline`, wrangler 4.176, Node 22.24)

| Prova | Risultato |
| --- | --- |
| `tsc --noEmit` | nessun errore |
| Richiesta senza chiave admin | 401 |
| FTS5: 2.000 frammenti sintetici (circa 1.520 caratteri l'uno) in 4 lotti da 500 | ok, DB circa 7,4 MB |
| FTS5: query `bm25` con JOIN, primi 50 | ok |
| 2.000 vettori int8 × 1.024 in 4 lotti | ok, +2,9 MB (circa 1,45 KB a vettore) |
| Scansione completa (A) | ok, 2.000 vettori letti, top 10 |
| Scansione a due stadi (B) | ok, 50 vettori letti |
| 2 client WebSocket (Hibernation API), `hello` → `presence` | ok, il DO vede 2 socket |
| Embedding bge-m3 (`npm run dev`, Workers AI remoto) | ok: 1.024 dimensioni, vettori già normalizzati (norma ≈ 1,0003); 50 testi (circa 21.800 token) in circa 2,1 s di tempo reale |
| 200 frammenti con embedding veri + query con embedding vero | ok. La scansione completa (A) e quella a due stadi (B) hanno 7 risultati su 10 in comune nei primi 10 (dati sintetici, molto simili tra loro) |
| Streaming LLM → 2 WebSocket | ok: primo delta dopo circa 0,5 s, 300 token in circa 2,7 s, testo identico sui due client; costo dichiarato dal router 0,000067 $ |

### Scoperte che cambiano il codice delle fasi successive

1. **DeepSeek V4.1 Flash ragiona per impostazione predefinita.** Senza parametri, tutti i `max_tokens` finiscono in token di ragionamento nascosti e la risposta resta **vuota** (`reasoning_tokens` = 300 su 300, `content` = ""). Ho provato le varianti:

   | Parametro | Ragionamento | Testo |
   | --- | --- | --- |
   | nessuno | 200/200 | vuoto |
   | `reasoning_effort: "none"` | 0 | ok |
   | `reasoning_effort: "low"` | 200/200 | vuoto |
   | `reasoning: {enabled: false}` | 0 | ok |
   | `chat_template_kwargs: {thinking: false}` | 200/200 | vuoto |
   | `thinking: {type: "disabled"}` | 138 | ok ma parziale |

   **Decisione:** `reasoning_effort: "none"` (il parametro standard OpenAI) per narratore, pianificatore, archivista e Fuori gioco, salvo prove contrarie nel banco di prova della Fase 5. Funziona con tutti e sei i provider (DeepInfra, CoreWeave, Fireworks, Reka, Cohere, DigitalOcean) scelti con il suffisso `:provider`. Il client LLM deve anche segnalare `finish_reason = "length"` con testo vuoto come errore, non come risposta valida.
2. L'intestazione `x-inference-provider` vale sempre `openrouter`, anche quando si forza il provider con `:deepinfra`. **Non serve a sapere chi ha risposto**, quindi in `usage_log.provider` va salvato il provider richiesto (se c'è il suffisso) o "auto".
3. Il router restituisce già `usage.cost` in dollari e `prompt_tokens_details.cached_tokens`. `usage_log` può salvare il costo vero al posto della stima, che resta come ripiego.
4. Workers AI da `wrangler dev` richiede `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` nell'ambiente: si caricano da `~/.config/ai-master-gdr/cloudflare.env`.

### Tempi CPU su Cloudflare (rinviati alla Fase 7)

| Operazione | CPU media (ms) | CPU max (ms) | Note |
| --- | --- | --- | --- |
| FTS5: inserimento 500 righe | — | — | da misurare |
| FTS5: query bm25 su 2.000 righe | — | — | da misurare |
| bge-m3: 1 testo / 50 testi | — | — | da misurare |
| Scansione int8 completa, 2.000 × 1.024 (A) | — | — | da misurare |
| Scansione a due stadi, 50 candidati (B) | — | — | da misurare |
| Streaming LLM → 2 WebSocket | — | — | da misurare |

**Raccomandazione A/B:** da scrivere dopo le misure. Mi aspetto che la versione A stia intorno a 2–3 milioni di moltiplicazioni intere per scansione (pochi ms) più la lettura di 2.000 BLOB da SQLite. Va però verificato, soprattutto il costo di lettura delle righe e il limite CPU effettivo dei DO nel piano gratuito.

### Aperto / bloccanti

1. **`progetto.md` non esiste.** Il piano chiede di confrontarlo con il codice. Per ora `STATO_ATTUALE.md` confronta il codice con le ipotesi del piano.
2. ~~Node.js mancante~~: installato Node 22.24 con nvm (`~/.nvm`).
3. ~~Account HF e Cloudflare~~: creati e verificati il 19/12/2026. Token HF fine-grained, token Cloudflare attivo con Workers AI Edit, sottodominio `sonofgillas-gdr.workers.dev`.
4. `web/data/` è vuota: non ci sono campagne vecchie da importare (9.6). Va confermato che i dati non stiano altrove.
5. Piano aggiornato con la sezione 16: selettore dello scenario, solo pregenerati, prima la `versione_dev` locale. È stato aggiunto anche l'ambiente `offline` di wrangler per lo spike, senza Workers AI.

---

## Fase 1: scheletro (`versione_dev`)

**Stato:** completata in locale. In attesa dell'ok di Riccardo, dopo la sua prova nel browser.

### Fatto

- **Monorepo**:
  - `web/frontend` → `apps/web`;
  - `web/backend` → `legacy/backend`;
  - i vecchi componenti React v1 → `legacy/frontend-v1`.

  Tutto con `git mv`, quindi la storia resta. Nulla è stato cancellato. `package.json` di radice con `dev:api`, `dev:web`, `test`. `README.md` con le istruzioni di avvio.
- **`apps/api`** (Worker TypeScript):
  - `wrangler.jsonc` con `DirectoryDO`, `CampaignDO`, `MatchDO` (SQLite). Il binding AI arriva nella Fase 2;
  - **runner delle migrazioni** per tipo di DO (`meta('schema_version')`, una transazione);
  - **autenticazione**: `X-Admin-Key` confrontata in tempo costante, `X-Player-Key` da 128 bit conservata solo come SHA-256, inviti con token da 256 bit conservato come hash e revocabile;
  - **CORS** con l'elenco di `ALLOWED_ORIGIN`;
  - "Nuovo gioco" (campagna + prima partita), nuove partite, membri;
  - **isolamento**: il MatchDO salva il suo `campaign_id` alla creazione, non accetta altri ID e rifiuta di essere ricollegato a un'altra campagna.
- **`apps/web`**: client API (`VITE_API_URL`), router a hash, pagine Home / Join / Gioco / Partita, sblocco admin con chiave in sessionStorage, "Nuovo gioco", nuove partite, creazione e revoca degli inviti con link da copiare.
- **Documentazione**: `docs/API.md`.

### Differenze rispetto al piano (piccole, documentate)

- `invites` ha una colonna `id`, che serve a revocare un invito senza conoscere il token.
- C'è una nuova tabella `members (campaign_id, player_key_hash, joined_at)` nella DirectoryDO: il piano non diceva dove registrare chi è entrato con `POST /join`.
- `GET /whoami` serve al frontend per verificare la chiave admin.
- Non ci sono workflow GitHub Actions né deploy: per la sezione 16.3 vanno nella Fase 7.
- Il test usa `@cloudflare/vitest-plugin`: `@cloudflare/vitest-pool-workers`, citato nel piano, è deprecato e rinominato.

### Test di accettazione

| Verifica | Risultato |
| --- | --- |
| `tsc --noEmit` | pulito |
| `vitest run`, 15 test nel runtime Workers (Miniflare) | **15/15 verdi** |
| Rotte admin senza chiave, con chiave sbagliata, con chiave giocatore | 401 su tutte e 5 |
| Due giocatori entrano con lo stesso link; un estraneo riceve 403; un token di A non apre B; un invito revocato non funziona più | ok |
| Un membro di A non legge la campagna né le partite di B; il MatchDO legge solo la propria campagna e rifiuta di essere ricollegato | ok (test "isolation between campaigns") |
| Prova end-to-end su `wrangler dev` + Vite, via HTTP con `Origin` del frontend | ok |
| Prova nel browser (due browser, o una finestra normale e una in incognito) | **da fare con Riccardo**: l'estensione Chrome non era collegata |

### Ambiente

- npm aggiornato a 11 (`npm install -g npm@11`): npm 10.9 andava in crash (`edgesOut`) installando vitest 4.
- npm 11 blocca gli script di installazione per impostazione predefinita: `workerd` ed `esbuild` sono stati approvati con `npm install-scripts approve`.
