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

**Stato:** completata e approvata da Riccardo il 19/12/2026, dopo la prova nel browser.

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
| Prova nel browser (una finestra normale e una in incognito) | ok, fatta da Riccardo il 19/12/2026 |

### Ambiente

- npm aggiornato a 11 (`npm install -g npm@11`): npm 10.9 andava in crash (`edgesOut`) installando vitest 4.
- npm 11 blocca gli script di installazione per impostazione predefinita: `workerd` ed `esbuild` sono stati approvati con `npm install-scripts approve`.

## Fase 2: manuale e scenario (`versione_dev`)

**Stato:** chiusa. Riccardo ha finito la revisione il 19/12/2026 e ha dato l'ok per la Fase 3. Restano da approvare le immagini, che non bloccano nulla: senza approvazione il Master non le vede.

### Fatto

- **CampaignDO v4**: documenti, frammenti di regole (FTS5 + vettori int8), digest map-reduce, scenari come sezioni ordinate senza sovrapposizione (16.7), capitoli e schede per le campagne lunghe, glossario, job, `usage_log`. In più `rules_edition` e `conversions` (16.9), `images` (16.8).
- Client LLM, embedder bge-m3, ricerca ibrida con glossario (tra lingue diverse si usano solo i termini del glossario e i nomi propri), contesto del planner con i budget della 16.7.
- **Job a fette**: un job lungo lavora al massimo 5 minuti per alarm (`JOB_SLICE_MS`), salva e riparte all'alarm dopo, senza contare un tentativo. Su Cloudflare un alarm dura al massimo 15 minuti. Nei test le fette sono da un capitolo, così ogni test passa per la ripresa.
- **Indice della campagna entro 4.000 token**: i titoli di tutti i capitoli, poi le righe del capitolo in corso (tagliate se da sole non ci stanno), poi quelle dei capitoli seguenti e precedenti finché c'è posto. L'indice completo di Orient Express è ~39k token, contro i 3–5k stimati nella 16.7: le righe per sezione sono tante, non poche come sembrava dai primi capitoli. Le schede del capitolo in corso che stanno già nel testo scelto non si ripetono; budget schede 3.000.
- **16.9**: edizione per gioco e per scenario (`--rules-edition`, oppure nella pagina dello scenario). Se sono diverse, l'admin sceglie le pagine con le note di conversione e un job genera il blocco `<conversione>` (prompt `CONVERSION_V1`, al massimo 300 parole), da approvare. Il blocco entra dopo `<digest_regole>`, e lo scenario non è giocabile finché il blocco non è approvato.
- **16.8**: `tools/ingest images` ritaglia handout e mappe. Raggruppa le immagini sovrapposte e le allarga al testo che toccano, perché molti handout sono testo incorniciato da ornamenti. Legge etichette («LONDON HANDOUT #1») e rimandi («BOOK II, PAGE 08»). Il server collega ogni etichetta al capitolo della prima frase dello scenario che la cita, e usa quella frase come descrizione. Al planner arriva il blocco `<handout>` (≤ 300 token): solo gli handout per i giocatori, approvati, con etichetta, del capitolo in corso. Le immagini si vedono solo con la chiave admin.
- **Mappe come luoghi** (richiesta di Riccardo del 19/12/2026, schema v4): ogni immagine ha un **uso** (`handout`, `map` per mappe e piante, `prop` per il materiale del viaggio), un **luogo** come lo chiama lo scenario (`London 1923`, `The Shop`) e i **capitoli** in cui serve; senza capitoli vale per tutta la campagna. Il Master riceve due blocchi: `<handout>` (≤ 300 token) e `<mappe>` (≤ 900 token). In `<mappe>` ogni riga dà etichetta, luogo e descrizione (per le mappe fino a 800 caratteri, così ci sta la legenda), così il Master lega la scena alla mappa e può dare indicazioni («sulla mappa di Londra, il negozio è a sud del fiume»). Prima le mappe del capitolo, poi quelle di tutta la campagna, poi il materiale; le immagini con stesso luogo e descrizione stanno su una riga. Le etichette sono uniche nello scenario, perché il Master le userà nel campo `mostra`.
- **Convenzione dei nomi**: l'etichetta è il nome che il Master dice al tavolo, in italiano. «Mappa di Londra (1923)» per città e regioni, con l'anno quando lo stesso luogo compare in epoche diverse; «Pianta: il negozio di Makryat» per gli edifici; «Pianta del treno: carrozza letto F»; nomi semplici per il materiale («Calendario 1923: gennaio–marzo»). Gli handout tengono l'etichetta del libro («London Handout #1»), perché è così che lo scenario li cita. Le versioni per il Master: «Mappa del Master: Londra (1923)». Il luogo resta nella lingua dello scenario, per riconoscerlo nel testo.
- **Orient Express, nei dati locali**: 115 immagini con nome, luogo e capitoli. 13 mappe di città a colori, 9 mappe di regioni, 26 piante di edifici, 7 del treno, 18 mappe del Master, il materiale del viaggio, 10 handout senza etichetta stampata. 16 mappe in bianco e nero del libro degli handout sono doppioni di quelle a colori: niente nome, la descrizione lo dice. Tre ritagli sono scarti da eliminare. I nomi stanno solo nel database locale, non nel repository. **Legende trascritte** (19/12/2026): le 43 mappe e piante per i giocatori hanno nella descrizione i luoghi numerati della legenda e dove stanno («3 Hotel Royal Danieli, a est di San Marco, sulla riva»), lette dalle immagini. Il Master riceve ~640–870 token di mappe per episodio e il contesto arriva a ~23,7–25k token. Correzioni trovate rileggendo: la pianta di p. 131 è la casa di Maria (Venezia), il primo ritaglio di p. 189 è la moschea evitata (Costantinopoli 1923).
- **`tools/ingest`** (Python + PyMuPDF): `toc`, `rules` (`--exclude-pages`, `--kind other`), `scenario` (`--part` per le campagne su più PDF, `--rules-edition`), `images`, `digest`, `status`. Le copie `.txt` e le prove dei ritagli vanno in `~/gdr-materiale/`, mai nel repository.
- **Digest delle regole a 1.600 token** (richiesta di Riccardo del 19/12/2026, prima 800): reduce e accorciamento chiedono al massimo 900 parole, l'accorciamento scatta oltre 1.800 token stimati. La versione del prompt entra nell'hash, così un prompt nuovo rigenera il digest senza rifare il riassunto dei capitoli. Rigenerato: 851 parole, ~1.665 token stimati, $0,002.
- **`tools/eval`**: 30 domande con le pagine attese, `run_eval.py`.
- **Interfaccia**: pagina admin «Manuali e scenari» (`#/content/<id>`) con le schede Regole (documenti, digest, prova della ricerca), Glossario, Scenari (estratto, edizione e conversione, capitoli, schede, prova del contesto), Immagini (approvazione, etichette, rotazione dell'anteprima) e Job e costi.

### Caricato nel gioco di prova «Call of Cthulhu» (`Ligd38qyIsBw`, solo in locale)

- **Manuale base**: pp. 10–343 e 384–421 (esclusi copertina e indice, i due scenari del cap. 15 e l'indice analitico, che inizia a p. 422 e non a p. 426 come dice il TOC). 1.246 frammenti, ~344k token, caricati in 43 s.
- **Doors to Darkness**: 5 scenari, ~13–14,6k token ciascuno, quindi interi nel prompt. Estratti per il narratore generati.
- **Horror on the Orient Express**: Book I pp. 13–71, II 9–232, III 9–241, IV 9–170. 1.397 sezioni, ~472k token, 38 capitoli, tutti estratti (747 schede). È l'edizione 7e: nessuna conversione.
- **Immagini di Orient Express**: 193 in tutto, 39 MB. Book VI Handouts 140 (74 con etichetta, tutte collegate al loro capitolo), Player Maps 13, calendario, rotte aeree, piante delle carrozze, Scroll of the Head, adesivi e cartoline, mappa d'Europa (per i giocatori), Keeper Maps 18 (solo Master). Nessuna approvata. Non caricati: le illustrazioni dentro i Book I–IV (migliaia di immagini, per lo più decorazioni) e il Travelers Companion (libretto di testo).

### Misure

| Verifica | Risultato |
| --- | --- |
| Ricerca: pagina giusta tra i primi 5 | **26/30** (obiettivo ≥ 24). 22/30 senza glossario, 23/30 col filtro tra lingue diverse |
| Contesto del planner, scenario breve (Darkness) | ~15,5k token: scenario 13,9k + sistema 1,2k + regole 0,45k, senza digest |
| Contesto del planner, Orient Express | ~21,7–22,7k token: indice 4k, capitolo 14,3–14,5k, schede 0,3–1,4k, passi 1,7–1,9k, handout ≤ 0,3k. Senza il tetto all'indice erano ~60k |
| Estrazione immagini | Book VI (193 pagine) in 13 s; ~140 KB per handout, 0,3–1 MB per mappa |
| Costi LLM | digest ~$0,056; 6 estratti ~$0,017; estrazione dei 38 capitoli di Orient Express ~$0,150 (39 chiamate, 483k token in ingresso, 145k in uscita). Totale ~$0,22 |
| Test | 35 test Worker verdi, 5 test Python verdi, build web ok |

Il criterio dei 12.000 token è superato dalla 16.7: scenario ≤ 25k, regole ≤ ~2,8k con il digest a 1.600.

### Differenze rispetto al piano

- Un solo prompt `CHAPTER_EXTRACT_V1` estrae indice e schede di un capitolo, al posto di `INDEX_V1` e `REFERENCE_V1`.
- I limiti di lunghezza nei prompt sono in parole, non in token: DeepSeek ignora i limiti in token.
- Il JSON troncato del modello viene riparato (`repairTruncatedJson`) invece di rifare la chiamata.
- Immagini in **JPEG** e non WebP: PyMuPDF non scrive WebP, e servirebbe Pillow.
- Le immagini sono servite solo all'admin (`/admin/campaigns/:id/images/:img/file`). La rotta per i giocatori, con il controllo «già mostrata in questa partita», arriva nella Fase 6 insieme alla partita in tempo reale.
- L'OCR facoltativo non è fatto: non serve per CoC.

### Revisione di Riccardo (fatta il 19/12/2026, tranne le immagini)

Tutto nella pagina «Manuali e scenari» del gioco «Call of Cthulhu»:

1. **Regole › digest** (~1.665 token): da correggere «con Ferita Grave: in fin di vita (Dying), Primo Soccorso (First Aid) entro un'ora». Sul manuale (p. 120) l'ora vale per il Primo Soccorso normale; il personaggio in fin di vita segue il paragrafo «Dying». Poi approvare.
2. **Glossario**: 327 termini proposti, con errori come «Rapidità di Mano = Locksmith» e «Colpo di grazia = knock-out».
3. **Scenari**: i 5 estratti per il narratore (contengono qualche fatto di trama), poi capitoli e schede di Orient Express (si possono approvare tutti insieme).
4. **Immagini**: controllare nomi, luoghi e capitoli delle mappe, poi approvare handout, mappe e materiale per i giocatori. Eliminare i 3 scarti e, se vuoi, i 16 doppioni in bianco e nero. Le descrizioni delle mappe riportano le legende: controllale insieme all'immagine.
5. Le 30 domande di prova in `tools/eval/rules_questions.jsonl`.

Le immagini (punto 4) si possono approvare quando vuoi: la scheda Immagini ora mostra le legende trascritte.

### Nota

Il 19/12/2026 Riccardo ha approvato la rimozione di `legacy/` (vecchio backend FastAPI e componenti React v1, ~345 MB con il vecchio `.venv`). La cartella non c'è più; il codice resta nella storia di git, fino al commit 4ecb7d4.

## Fase 3: registro dei personaggi, dadi e posti (`versione_dev`)

**Stato:** chiusa. Riccardo ha approvato il 20/12/2026 e ha dato l'ok per la Fase 4.

### Fatto

- **Dadi** (`apps/api/src/dice/`): espressioni `NdM`, `dM`, `d%`, `kh`/`kl`, costanti con segno, riferimenti `@gruppo.campo` alla scheda; conteggio dei successi (`8d10>=7`) solo con `dice_system: "pool"`. Limiti: 200 caratteri, 20 termini, 100 dadi, 1.000 facce. RNG crittografico con rejection sampling; nei test RNG a seme e a facce scritte.
- **d100 a livelli**: critico, estremo, difficile, normale, fallimento, disastro; difficoltà normale, difficile, estrema; dadi bonus e penalità sulle decine, che si annullano, al massimo 2. 00+0 vale 100. Perdita di SAN `1/1D6` e prove contrapposte.
- **Modello di scheda** (7.1), uno per gioco e versionato: gruppi di campi o liste, tipi `int`, `number`, `text`, `longtext`, `bool`, `dice`; per ogni campo cosa vede il Master (`full`, `short`, `names_only`, `retrieval`, `hidden`), `dynamic` per i valori che cambiano in partita, `derived` con aritmetica sicura (metà, un quinto), limiti `min`/`max` anche presi da un altro campo. L'LLM propone una bozza da una scheda d'esempio (`SHEET_TEMPLATE_V2`), l'admin la corregge e la salva.
- **Importazione** (7.2, 16.2): estrazione con l'LLM a temperatura 0 (`SHEET_EXTRACT_V1`), poi controlli deterministici: ogni numero deve comparire isolato nel testo (`not_found_in_source`), i campi del modulo PDF vincono sull'estrazione (`form_override`), i derivati stampati si confrontano con quelli calcolati, poi tipi, limiti e campi sconosciuti. Importare due volte lo stesso testo non crea doppioni (hash della fonte).
- **Verifica a due colonne**: scheda Personaggi della pagina «Manuali e scenari». A sinistra il testo, a destra i campi; in rosso quelli segnalati. «Salva» crea una nuova versione della scheda e rifà i controlli; «Verifica» la marca come verificata. Sotto c'è il testo che riceverà il Master, completo e breve. Una scheda non verificata si gioca lo stesso, ma il Master la vede marcata «(scheda non verificata)».
- **Render deterministico**: compatto, una riga per gruppo («Caratteristiche: Forza 45 · …», «PF 7/11» per i valori dinamici), le liste come «Abilità: Spot Hidden 70 (35/14); …».
- **Prove possibili** (richieste di Riccardo del 19/12/2026): un catalogo per gioco con tutte le caratteristiche e tutte le abilità del manuale, ciascuna col valore base, estratto dalle pagine scelte (`ROLLABLES_V1`). Il riquadro sta nella scheda Regole. I valori base devono comparire nelle pagine; quelli calcolati sono formule sulle caratteristiche, per esempio `DEX/2`. Una modifica toglie l'approvazione. Una volta approvato:
  - il Master riceve a ogni turno il blocco `<prove_possibili>`, dopo il digest e al massimo 1.000 token;
  - ogni personaggio ha anche le **abilità al valore base**, cioè tutte quelle senza punti sulla scheda, con il valore calcolato su di lui (Dodge = metà della sua DEX, Language (Own) = la sua EDU). Nell'interfaccia sono un blocco separato da quelle della scheda. Il Master le legge solo per il PG che agisce;
  - `/roll Ascoltare` accetta anche il nome italiano o la sola specializzazione (`/roll Rissa`), e usa il valore della scheda o, se manca, quello base.
- **Suggerimenti per `/roll`** (richiesta di Riccardo del 19/12/2026). Basta scrivere `/` nella chat e si apre un menu.
  - Prima chiede cosa tirare: abilità, caratteristica, attacco, danno o dadi semplici.
  - Poi mostra i nomi del proprio personaggio con il valore, e li completa mentre scrivi: «furt» trova «Furtività (Stealth) 30».
  - Infine propone difficoltà e dadi bonus o penalità.
  - Gli attacchi hanno accanto il tiro del danno, preso dalla scheda con il bonus al danno (Brawl → `1d3+1d6`).
  - Si usa con frecce, Invio, Tab ed Esc. L'elenco lo prepara il server (`roll_options`); la logica del menu è in `apps/web/src/rollSuggest.js`, con il suo test (`npm test` in `apps/web`).
- **Valori calcolati dal server** (richieste di Riccardo del 19/12/2026). Nel modello un campo può avere:
  - `derived`, una formula: PF massimi `floor((con + siz) / 10)`, PM massimi `floor(pow / 5)`, Movimento con la regola di DEX e STR contro TAG e il malus per l'età (`sign`, `min`, `max`);
  - `table`, una tabella: Bonus al danno e Corporatura dalla Tabella 1 su STR+TAG (p. 33), estesa oltre 524 come dice il manuale;
  - `default`, il valore iniziale quando la scheda non lo riporta (Fortuna 50).

  Se la scheda stampa un valore diverso da quello calcolato, viene segnalata (`derived_mismatch`); «+1d4» e «+1D4», «None» e «0» contano come uguali.
- **Schede e versioni del modello**: «Aggiorna le schede» porta tutte le schede all'ultima versione del modello e rifà i controlli sul testo originale. Una scheda verificata resta verificata se non compaiono problemi nuovi.
- **Valori mancanti**: un campo numerico vuoto viene segnalato (`missing_value`) se il testo ne stampa il nome seguito da un numero («Luck: 60»). Era il caso di Jessica Brooks, a cui l'estrazione aveva perso tutti i derivati. Se la scheda viene corretta a partita iniziata, la partita prende il valore che prima era vuoto.
- **Tabelle da tirare**: il catalogo delle prove possibili ha una terza lista, con le tabelle e le durate su cui si tira (attacchi di follia, Tabelle VII e VIII). Nel menu di `/roll` sono la categoria «Tabelle e follia». `/roll 1d10 # etichetta` scrive nel risultato a cosa serviva il tiro.
- **MatchDO v2**: posti, messaggi, tiri, stato dinamico con la sua cronologia. Ogni browser ha al più un posto per partita. Chi scrive è sempre il personaggio del posto: un `character_id` nel corpo viene ignorato. Senza posto il server risponde 403 `character_required`. Due browser non possono prendere lo stesso posto (409 `seat_taken`). Per cambiare personaggio serve una conferma esplicita (409 `already_seated`, poi `switch: true`).
- **`/roll` e `/tira`** nella chat: un'espressione di dadi (`/roll 1d6+2`, `/roll 1d10+@abilita.dodge`) o, con d100, il nome di un'abilità con difficoltà e dadi bonus o penalità (`/roll Spot Hidden difficile bonus`). Il risultato è un messaggio di sistema che mostra tutto il calcolo, ed è salvato in `rolls`.
- **Stato in partita** (7.3): parte dalla scheda; l'admin lo cambia a mano con un motivo. Il server controlla e limita il valore, lo registra nella cronologia e lo annuncia al tavolo («Ada Ferri: PF 11 → 0 (motivo)»). Ogni giocatore vede solo la propria scheda.
- **Interfaccia**:
  - nella pagina della partita, la scelta obbligatoria del personaggio (posti liberi e occupati, cambio con conferma, nome del giocatore ricordato dal browser);
  - il trascritto, aggiornato ogni 5 secondi fino al WebSocket della Fase 6;
  - il campo di scrittura con l'aiuto di `/roll`, disattivato senza posto;
  - la propria scheda con la cronologia;
  - per l'admin: liberare i posti e cambiare un valore. L'admin che non è entrato con un invito guarda la partita da spettatore.
- **Scheda nella linguetta Tavolo** (richiesta di Riccardo del 20/12/2026). Il pulsante «Cambia personaggio» è passato dalla chat alla scheda. La scheda non è più il testo per il Master ma è disegnata dai dati (`sheet` nella vista del personaggio):
  - intestazione con il colore del personaggio;
  - barre per PF, PM, Sanità e Fortuna;
  - caratteristiche in riquadri con metà e quinto, valori derivati in piccolo;
  - abilità e combattimento in elenco, con la ricerca oltre 10 voci; sotto, chiuse, le abilità al valore base;
  - retroscena, oggetti e cambiamenti in partita in sezioni da aprire.
  - Su computer la colonna di destra passa da 320 a 380 px.
- **Fortuna e tiro forzato** (richiesta di Riccardo del 19/12/2026; manuale pp. 84–86, 90, 99). Un tiro d100 fallito resta in attesa della scelta del giocatore, in una scheda con il numero, le soglie e il livello:
  - **Accetta**: il risultato resta.
  - **Spendi Fortuna**: 1 punto abbassa il tiro di 1; il pulsante dice quanti punti servono per ogni livello. I punti si tolgono dallo stato della partita (storia con origine `luck`).
  - **Forza il tiro**: il giocatore scrive cosa fa il personaggio, poi legge l'avviso e ritira il dado. Il secondo tiro è definitivo, senza Fortuna.
  - Le regole del manuale: niente Fortuna né forzatura sui tiri di Fortuna e di Sanità; niente forzatura in combattimento e dopo un fallimento disastroso; i critici e i disastrosi non si comprano.
  - Su un tiro riuscito la Fortuna alza solo il livello: la propongo solo in combattimento, dove conta contro l'avversario, per non fermare la partita a ogni successo.
  - Un nuovo tiro, il cambio di personaggio o il posto lasciato chiudono il tiro in attesa: il risultato resta.
  - **Fase 4**: il Master leggerà solo i tiri chiusi, e scriverà lui l'avviso del tiro forzato, adatto alla scena. Per ora l'avviso è generico.
- **Tabelle con la durata** (richiesta di Riccardo del 19/12/2026). `/roll tabella <nome>` tira in una volta la tabella e la sua durata, e mostra cosa significa il risultato.
  - Il catalogo ha, per ogni tabella, `durata` (dadi e unità) e `righe` (cosa significa ogni risultato), modificabili in Regole › Prove possibili. Il prompt è `ROLLABLES_V3`.
  - Le righe delle tabelle VII e VIII sono riassunti in italiano, solo nei dati locali e mai nel repository.
- **Grafica mobile first** (richiesta di Riccardo del 19/12/2026). Gli stili di base sono per il telefono; da 900 px in su un solo blocco `@media` aggiunge le colonne.
  - Sul telefono la barra laterale diventa un menu ☰ a scomparsa, che si chiude da solo quando si cambia pagina.
  - Nella partita, chat e «Scheda e tavolo» diventano due linguette, al posto della colonna fissa da 320 px.
  - Il menu di `/roll` occupa tutta la larghezza, con righe alte da toccare; la scelta del personaggio è a tutto schermo.
  - La verifica delle schede mette le due colonne una sotto l'altra, e le tabelle larghe scorrono di lato.
  - I campi di testo sono a 16 px, così il telefono non ingrandisce la pagina quando scrivi, e si rispettano i margini dello schermo (notch, barra in basso).
- **`tools/ingest`**: `pregens` (una scheda per pagina, `--pages`, `--scenario`, `--propose-template`) e `sheet` (tutte le pagine sono un personaggio). Legge sia il testo sia i campi del modulo PDF.

### Caricato nel gioco di prova (solo in locale)

- **Modello di scheda v1**, dalla bozza dell'LLM corretta a mano: identità, caratteristiche, derivati (PF, SAN, Fortuna e PM dinamici), combattimento, abilità, retroscena, equipaggiamento, note. **Da controllare.**
- **I 10 pregenerati di Doors to Darkness** (pp. 2–11), sul modello v3 con i valori calcolati. Le formule riproducono i valori stampati su 8 schede su 10. Restano tre segnalazioni, tutte refusi delle schede stampate:
  - Thornhill, `Library Use (12/10)`: la metà di 50 è 25;
  - Lucas, Movimento 6: STR 45 e DEX 70 sono sotto TAG 75 e ha 37 anni, quindi 7;
  - Parker, Movimento 8: STR 60 e DEX 75 sono sopra TAG 45 e ha 39 anni, quindi 9.

  Lucas e Parker vanno verificati di nuovo. A Jessica Brooks l'estrazione aveva perso tutti i derivati: li ho rimessi dal testo della scheda.
- **Prove possibili**, estratte da pp. 30–32, 54–80 e 154 del manuale, per $0,01 circa, più le 5 voci degli attacchi di follia (pp. 157–159) aggiunte a mano. Approvato da Riccardo; riapprovato dopo l'aggiunta delle tabelle:
  - 10 caratteristiche (la Sanità l'ho aggiunta a mano: l'estrazione l'aveva saltata);
  - 69 abilità, comprese tutte le specializzazioni di Fighting e Firearms;
  - nessun valore base segnalato; il blocco per il Master è di ~772 token;
  - i nomi italiani li ha scelti l'LLM: per esempio «Lotta» per Fighting e «Osservare» per Spot Hidden, che non sono nel glossario.
  - Con il catalogo approvato, Ada Ferri ha 53 abilità al valore base e Dario Colli 54: circa 600 token in più nel contesto, solo per il PG che agisce.

### Test di accettazione (piano, Fase 3)

| Verifica | Test |
| --- | --- |
| Parser dei dadi con RNG a seme, compresi i riferimenti `@` inesistenti | `test/dice.test.ts` (13 test) e `characters.test.ts` («Riferimento inesistente: @abilita.volare», 400) |
| Un numero cambiato a mano nel JSON estratto è `not_found_in_source` | `characters.test.ts`, `sheets.test.ts` |
| Un messaggio senza posto riceve 403 | `characters.test.ts` (`character_required`) |
| Un `character_id` falso nel corpo viene ignorato | `characters.test.ts` |
| Due browser non possono occupare lo stesso posto | `characters.test.ts` (`seat_taken`, `already_seated`, cambio con `switch`) |

In tutto: 73 test Worker verdi, 5 test Python verdi, il test dei suggerimenti nel web, `tsc` pulito, build web ok.

### Differenze rispetto al piano

- `character_chunks` (estratti `retrieval`) e `character_profiles` (profilo narrativo, 7.5) passano alla Fase 4. Il primo serve solo quando il Master cerca nella scheda, il secondo nasce dai fatti delle partite.
- `rolls.turn_id` può essere vuoto (i turni arrivano nella Fase 4) e la tabella ha in più `outcome_level`.
- Schemi: CampaignDO v5, MatchDO v2.
- Le rotte dei personaggi per ora sono solo admin. I giocatori vedono i personaggi attraverso i posti della partita, e la propria scheda.
- Il catalogo delle prove possibili non è nel piano: l'ha chiesto Riccardo il 19/12/2026.

### Revisione di Riccardo

1. **Prova sul telefono e sul computer**: apri la stessa pagina da tutti e due e controlla menu, partita, `/roll` e verifica delle schede. Io non ho potuto vederla: ho controllato solo che funzioni, in un browser simulato senza grafica.
2. **Prova Fortuna e tiro forzato**: fai un tiro che fallisce, prova a spendere Fortuna su uno e a forzarne un altro. Poi tira «Attacco di follia in tempo reale» dalla categoria «Tabelle e follia».
3. **Prova nel browser**: entra in una partita con un link d'invito e scegli un personaggio. Scrivi un messaggio, poi scrivi `/` e prova i tiri dal menu: un'abilità con difficoltà, una caratteristica, un attacco e il suo danno. Apri la stessa partita in un'altra finestra anonima e controlla che quel personaggio risulti occupato.
4. **Personaggi › modello di scheda**: controlla gruppi, campi e cosa vede il Master (`prompt`), poi salva se cambi qualcosa.
5. **Regole › Prove possibili**: correggi i nomi italiani, togli o aggiungi abilità, poi approva.
6. **Personaggi**: verifica i 10 pregenerati. Il punto da guardare è Thornhill, `Library Use`.

## Fase 4: Master a chiamata unica e memoria viva (`versione_dev`)

**Stato:** completa in locale, in attesa della revisione di Riccardo. Due test di accettazione del piano chiedono il modello vero su molti turni (replay di 100 turni, 10 aggiornamenti del piano di fila): non li ho ancora eseguiti, vedi sotto.

### Fatto

- **Schema MatchDO v4**: turni, fatti con ricerca ibrida (FTS5 + vettori + RRF, pesati per importanza e recenza), entità, stato del mondo, tutte con la loro storia; riassunti di capitolo e sinossi, profili dei personaggi, proposte di modifica alla scheda, memoria di stile, Master plan, coda dei lavori, registro dei consumi.
- **Turno a chiamata unica** (10.1, 10.2): un'azione in gioco prende il lock e risponde 202; un secondo messaggio durante il turno riceve 409 e non parte niente. I passi sono lavori riprendibili. Un turno bloccato da più di 5 minuti fallisce e libera la partita; chi l'ha giocato, o l'admin, può riprovarlo.
- **Contesto del Master**, in quest'ordine:
  1. le parti stabili del gioco;
  2. il Master plan;
  3. la scheda completa del PG che agisce, con il suo ID, e il suo profilo;
  4. gli altri PG in breve;
  5. la fase, lo stato della scena e la sinossi;
  6. i fatti trovati per questa azione e le parti di scenario e regole cercate;
  7. i messaggi recenti, e per ultima l'azione.

  Ogni blocco ha il suo budget di token. Cosa è entrato in ogni turno si vede nel pannello admin «Dietro le quinte».
- **Tiri chiesti dal Master**:
  - con le righe `TIRO: <PG> | <prova>` il Master chiede una prova, che diventa un pulsante per quel giocatore;
  - un tiro definitivo, accettato o dopo Fortuna o tiro forzato, fa ripartire il Master con il risultato;
  - l'avviso del tiro forzato lo scrive il Master per la scena, e se la chiamata fallisce resta quello generico.
- **Fasi di narrazione e combattimento** (richiesta di Riccardo, 20/12/2026):
  - l'archivista tiene `scena.combattimento`, `scena.ordine_iniziativa` e `scena.round`;
  - il Master riceve il blocco `<fase>`, e in combattimento la ricerca delle regole aggiunge le parole del combattimento (round, iniziativa, DEX, schivare, contrattaccare).
- **Reazioni a un attacco** (richiesta di Riccardo, 20/12/2026):
  - quando un nemico attacca, il Master scrive `REAZIONE: <PG> | <chi attacca> | <mischia o fuoco> | <valore d'attacco>`;
  - il giocatore sceglie tra «Schiva» e «Contrattacca» in mischia, tra «Mettiti al riparo» e «Resta allo scoperto» contro armi da fuoco;
  - il server tira per entrambi:
    - schivando, il pari va a chi si difende;
    - contrattaccando, va a chi attacca, e con un livello migliore è il difensore a colpire;
    - al riparo, se ci si riesce, chi spara ha un dado penalità.
  - L'esito appare in una scheda a due colonne, e poi risponde il Master.
- **Archivista** (11.4): JSON validato con zod, al massimo 500 token in uscita, un secondo tentativo con l'errore. Se fallisce anche quello, il turno resta valido e l'admin può riprovare. Applica i fatti, lo stato della scena, le schede delle entità e i cambi ai valori dei PG (con la storia, origine `archivist`). Le modifiche alla scheda vera diventano proposte da approvare.
- **Capitoli, sinossi, profili** (9.2, 7.5): ogni 15 turni (o a mano) un riassunto del capitolo fatto dai fatti, la sinossi riscritta (dimensione fissa) e i profili dei PG.
- **Master plan** (16.6):
  - si aggiorna ogni 5 turni, a fine capitolo, dopo un colpo di scena e a mano, sempre in JSON validato;
  - l'admin lo modifica e blocca campi interi o singole voci, che restano uguali agli aggiornamenti;
  - non va mai nel Fuori gioco né nel Diario.
- **Annulla, rigenera, ricostruisci** (9.3, 9.4): l'annullamento è a pila e rimette messaggi, fatti, stato, schede, riassunti e piani com'erano. Rigenera rifà il turno con lo stesso messaggio. La ricostruzione cancella la memoria derivata e ripassa l'archivista su ogni turno, dopo una stima del costo.
- **Fuori gioco** (10.3): domande al Master senza lock né memoria. Vede solo l'estratto pubblico dello scenario, le regole e ciò che i PG sanno.
- **Pagina della partita**:
  - «Il Master sta scrivendo…» mentre lavora, e le azioni aspettano (tiri e Fuori gioco no);
  - i pulsanti dei tiri e delle reazioni;
  - «Annulla turno» e «Rigenera risposta» sull'ultima risposta, «Riprova» su un turno fallito;
  - l'interruttore In gioco / Fuori gioco;
  - la scheda «Diario» (sinossi, capitoli, personaggi, luoghi e oggetti, fatti, con ricerca e download);
  - per l'admin la scheda «Memoria»: fatti, schede, stato, proposte, turni con «Dietro le quinte», Master plan con i lucchetti, impostazioni, profili, ricostruzione, lavori.
- **Import legacy (9.6)**: niente da importare, perché la cartella legacy è stata tolta e i dati vecchi non ci sono più.

### Provato in locale con il modello vero (20/12/2026)

In «Partita di Test», con Dario Colli e una chiave di prova:
- Azione: il Master ha risposto in circa 10 secondi e ha chiesto Spot Hidden. Un secondo messaggio durante il turno ha ricevuto 409.
- Tiro fallito, accettato: il Master è ripartito da solo e ha raccontato il fallimento. L'archivista ha salvato 5 fatti e lo stato della scena. Il Master plan iniziale è nato dopo il primo turno.
- **Difetto trovato e corretto**: il Master aveva fatto parlare il PG di Riccardo. La regola c'era nel prompt principale ma è stata ignorata. Ora viene ripetuta in fondo al prompt con i nomi dei PG degli altri giocatori. Rigenerando, il suo personaggio non ha più parlato né agito.
- Fuori gioco: una risposta corretta sul tiro forzato, senza toccare la storia.
- Poi ho annullato i turni e liberato il posto. Restano visibili la domanda e la risposta fuori gioco, le righe «Ultimo turno annullato.» e il tiro.
- **Difetto trovato e corretto**: il Master plan iniziale sopravviveva all'annullamento del primo turno. Ora si cancella anche quello, e il turno successivo lo rifà. Ho tolto a mano dal database locale quello rimasto.
- «Doors to Darkness» era passata alla v4 con una mia bozza della migrazione, senza `meta_json`, e i messaggi davano 500. Ho fermato il server, salvato una copia del database e tolto le tabelle della bozza, che erano tutte vuote. Messaggi, tiri e posti non li ho toccati. Al riavvio la v4 si è applicata.
- La pagina è stata controllata nel browser simulato, da giocatore e da admin, senza errori.

### Scenario della partita (richiesta di Riccardo, 20/12/2026)

Riccardo ha notato che nelle partite di prova il Master non giocava uno scenario. Aveva ragione: nessuna partita aveva uno scenario collegato, perché il modulo «Nuova partita» non lo chiedeva, e il Master improvvisava sulle regole. Ora:
- Ogni partita è un'istanza di uno scenario. Il modulo «Nuova partita» lo chiede, e senza scenario la partita non si crea.
- L'admin può cambiare lo scenario di una partita finché non si è giocato nessun turno.
- La pagina della partita mostra lo scenario e il nome dell'istanza. L'elenco delle partite mostra lo scenario di ognuna e segnala quelle senza.
- Il pulsante «Inizia la partita» (admin) fa aprire il Master con la scena iniziale dello scenario e presenta i PG senza farli agire. Prima il primo racconto arrivava solo quando un giocatore scriveva.
- Il pulsante «Elimina» cancella per sempre una partita. Chiede di riscrivere la chiave admin, che il server ricontrolla.
- Nei dati locali:
  - «Doors to Darkness» ora gioca The Darkness Beneath the Hill, il primo scenario del volume. Il posto del PG di Riccardo resta, perché i personaggi non sono legati a uno scenario.
  - «Partita di Test», senza scenario, è stata eliminata su richiesta di Riccardo, dopo averne salvato una copia del database locale.
- Prova vera su una partita temporanea, poi eliminata: l'apertura segue lo scenario (una casa, un vecchio amico in cantina, un passaggio nascosto), con circa 13.900 token di scenario nel contesto. Un difetto minore: il PG presentato a volte fa qualche gesto (fuma, guarda il foro).

### Preparazione della sessione (richiesta di Riccardo, 20/12/2026)

Serve un elemento strutturato per l'avanzamento della trama: il Master pianifica quale parte dello scenario far vivere e come si passa alla successiva. Lo fa prima di una sessione, non a ogni turno.

- **La chiamata è rara e ampia**:
  - il modello lavora con il ragionamento acceso e fino a 16.000 token in uscita;
  - legge lo scenario per intero se è breve; se è lungo, l'indice, il capitolo corrente e i successivi (fino a 70.000 token) con le schede;
  - legge anche sinossi, capitoli giocati, fatti, stato, entità, PG con profili, piano del Master, la preparazione precedente con la scena raggiunta, e le note dell'admin.
- **Cosa ne esce**: da 3 a 8 scene in ordine probabile. Ognuna ha:
  - scopo e cosa succede;
  - cosa mostrare;
  - indizi, quelli essenziali sempre con almeno un'alternativa;
  - PNG con cosa vogliono e come reagiscono;
  - segreti da proteggere e tiri probabili;
  - uscite verso altre scene;
  - le sezioni `[§n]` dello scenario su cui si basa.

  In più, le reazioni previste dei giocatori e quando passare al capitolo dopo. Il JSON è validato: le uscite devono portare a scene esistenti, e i numeri di sezione e di capitolo inventati vengono scartati.
- **A ogni turno** il Master riceve il blocco `<preparazione>`, con la scena in corso per esteso e le altre in una riga (al massimo 1.400 token). Negli scenari lunghi la scena decide anche quale capitolo e quali sezioni rileggere. Il blocco non va mai nel Fuori gioco.
- **L'avanzamento** lo segna l'archivista: a ogni turno indica in quale scena preparata si trova il gruppo, oppure «fuori». È stato del mondo con la sua storia, quindi un annullamento lo riporta indietro.
- **Quando si prepara**:
  - prima dell'apertura («Inizia la partita»);
  - alla prima azione dopo 6 ore di silenzio, cioè una nuova sessione, in sottofondo;
  - quando il gruppo arriva all'ultima scena preparata, o è fuori dal piano da 2 turni, con almeno 6 turni dalla preparazione precedente;
  - a mano dall'admin, con note («stasera vorrei arrivare a…»).
- Le preparazioni non si cancellano con un annullamento, perché sono gli appunti di lettura del Master. Cambiando scenario si cancellano.
- **Pannello Memoria › Sessione** (admin): dove siamo, l'obiettivo, le scene con quella in corso evidenziata e i dettagli apribili, le reazioni previste, il pulsante con le note e le versioni.
- **Prova vera** con The Darkness Beneath the Hill su una partita temporanea, poi eliminata:
  - la preparazione ha letto circa 16.000 token e ne ha scritti circa 5.900 (due tentativi da circa 50 secondi l'uno, perché il primo JSON non era valido);
  - ha preparato l'invito di un amico, le ricerche in biblioteca con una vecchia lettera, la discesa sottoterra e le scene successive, con indizi essenziali e alternative;
  - il turno d'apertura l'ha seguita.
- **Difetto trovato e corretto**: sull'apertura, che è lunga, l'archivista ha toccato i 500 token. Il JSON tagliato aveva l'ultima scheda incompleta, e veniva scartato tutto. Ora, dopo il secondo tentativo, si tengono gli elementi validi e si scartano solo quelli rotti, segnalandoli nel turno.

### Test di accettazione (piano, Fase 4)

| Verifica | Stato |
| --- | --- |
| Un messaggio durante un turno riceve 409 e non parte niente | `turns.test.ts` |
| L'archivista ha al massimo 500 token in uscita | `turns.test.ts` |
| Un annullamento rimette esattamente lo stato di prima | `turns.test.ts` (confronto di stato, mondo, entità, fatti, riassunti, piani) |
| Il Master plan non compare mai nei prompt di Fuori gioco e Diario | `turns.test.ts`, compresi fatti e schede segreti |
| Un annullamento cancella i piani nati da quel turno | `turns.test.ts` |
| Una voce bloccata resta uguale | `turns.test.ts` (voce e campo bloccati) |
| Replay di 100 turni con richiamo ≥ 8/10 | **da fare**: chiede circa 200 chiamate al modello vero su una storia inventata |
| 10 aggiornamenti del piano di fila danno JSON valido | **da fare** con il modello vero; con il modello finto il JSON non valido è respinto e il piano precedente resta |

In tutto: 89 test Worker verdi, il test dei suggerimenti nel web, `tsc` pulito, build web ok.

### Differenze rispetto al piano

- La preparazione della sessione, lo scenario obbligatorio, «Inizia la partita» ed «Elimina» non sono nel piano: li ha chiesti Riccardo il 20/12/2026.
- Le reazioni in combattimento e le fasi di narrazione e combattimento non sono nel piano: le ha chieste Riccardo il 20/12/2026.
- Il turno parte anche da un tiro definitivo, non solo da un messaggio: così il Master racconta l'esito senza che il giocatore debba riscrivere.
- `character_chunks` (estratti della scheda da cercare) non serve: la scheda intera del PG che agisce sta nel budget di 1.500 token.

### Revisione di Riccardo

1. **Inizia la partita** («Test», che ha preso il posto di «Doors to Darkness») con «Inizia la partita» (qualche minuto: prima prepara la sessione). Guarda in Memoria › Sessione le scene preparate e se l'apertura le segue.
2. **Gioca qualche turno** in una partita: un'azione, un tiro chiesto dal Master, una domanda Fuori gioco. Guarda se il Master rispetta il tuo PG e quello degli altri.
3. **Prova un combattimento**: provoca uno scontro e controlla che il Master annunci l'iniziativa e ti chieda la reazione, e che nel pannello Memoria › Stato compaiano `scena.combattimento` e `scena.round`.
4. **Annulla e rigenera** l'ultima risposta.
5. **Memoria** (admin): guarda fatti, schede, «Dietro le quinte» di un turno e il Master plan. Prova a bloccare una voce del piano e ad aggiornarlo.
6. Dimmi se vuoi che esegua i due test con il modello vero. Costano crediti HF: stimo circa 200 chiamate per il replay.

## Fase 5: Pianifica → Narra (`versione_dev`)

**Stato:** in revisione. Fatta il 20/12/2026, con le richieste di Riccardo dello stesso giorno: due chiamate per messaggio, valutazione della giocata, cambio scena, PNG nel party, presenze nella scena, grafo delle relazioni. In attesa dell'ok di Riccardo.

### Fatto

- **Due chiamate per ogni messaggio** (`plan_mode = always`, il nuovo predefinito; la migrazione v6 porta lì anche le partite esistenti):
  - **pianificatore**: temperatura 0,3, JSON validato con zod (`match/planner.ts`), fino a 2.000 token in uscita. Riceve lo stesso contesto della chiamata unica, più `<vincoli>`;
  - **narratore**: temperatura 0,9, regolabile per partita in Memoria › Strumenti. Se fa agire i PG dei giocatori, va abbassata. Riceve solo presenze, stato, chi è presente, relazioni in breve, gli ultimi messaggi, `<non_ripetere>`, il piano filtrato, `<dadi>` e l'azione. Non vede lo scenario, i segreti né il Master plan;
  - modalità `auto` (pianifica solo per azioni rischiose, in combattimento e dopo un tiro) e `off` (chiamata unica), dall'admin;
  - se il JSON è invalido due volte si passa alla chiamata unica, e l'evento resta nel turno. L'apertura resta a chiamata unica, perché segue la preparazione della sessione.
- **Valutazione della giocata**, primo campo del piano:
  - `procedi`;
  - `rifiuta`: il Master risponde fuori dalla storia spiegando perché non si può e cosa si potrebbe fare. Non c'è narrazione e non si archivia niente;
  - `difficile`: il tiro diventa «estrema».
  - Nella prova vera: «faccio saltare in aria Providence con il lanciarazzi» è stato rifiutato con una spiegazione e tre alternative; il salto di dieci metri è diventato «Saltare estremo».
- **Cambio scena**: se il pianificatore dice che la scena è finita, una chiamata in più rilegge la scena preparata successiva e pianifica il passaggio (transizione, cosa mostrare subito, chi è presente). Poi il gruppo passa alla scena nuova, e un annullamento lo riporta indietro. Senza scene preparate rimaste, parte una nuova preparazione della sessione.
- **PNG del party**: l'admin aggiunge un personaggio libero al party, da «Al tavolo › Aggiungi un PNG al party». Lo interpreta il Master:
  - agisce in `azioni_png_party`;
  - le sue prove le tira subito il server, senza Fortuna né prove forzate, e i rami del piano seguono l'esito;
  - nessun giocatore può prenderne il posto.
- **Effetti** (10.4): danni, cure e risorse decisi dal pianificatore. Il server tira i dadi nel valore, applica i limiti della scheda e lo registra con `source = 'dice'`. L'archivista li vede in `<effetti_applicati>` e non li ripete.
- **Varietà** (10.5): apertura, chiusura e complicazione le sceglie il server, senza ripetere le ultime 4. Usa un generatore suo, non i dadi di gioco.
- **Presenze** (richiesta di Riccardo): lo stato tiene `posizione.<nome>` (luogo e momento) per ogni membro del party, e `intorno.<luogo>` con i PNG con nome uno per uno e le persone generiche come gruppo con quanti sono. Il blocco `<presenze>` raggruppa il party per luogo. Se il party si divide lo dice, e il turno riguarda solo il gruppo di chi agisce. Chi non ha posizione è elencato come tale.
- **Grafo delle relazioni** (richiesta di Riccardo): una relazione per direzione (come A vede B), con:
  - impressione articolata;
  - cosa pensa, prova, vuole, di cosa diffida;
  - gli episodi da cui nasce;
  - un livello qualitativo, da «ostile» a «legato».

  Migliorarla è difficile, e lo impone il server, non il modello:
  - la prima impressione arriva al massimo a «cordiale»;
  - la fiducia sale di un gradino alla volta, non prima di 8 turni dall'ultima salita;
  - un tradimento può farla scendere di due gradini subito;
  - ogni cambiamento richiede un episodio.

  L'archivista la aggiorna, l'annullamento la riporta indietro. Il pianificatore vede le relazioni tra chi è in scena; il narratore solo l'impressione. In Memoria › Relazioni c'è il grafo con le frecce colorate per livello, le schede e l'editor.
- **Dietro le quinte**: per ogni turno il piano, i vincoli, gli esiti dei PNG, gli effetti applicati e gli eventuali tentativi falliti del pianificatore.

- **Punti ferita** (richiesta di Riccardo): `match/wounds.ts`.
  - I PF dei PG e dei PNG del party li cambiano solo gli effetti del pianificatore e l'archivista, sempre nei limiti della scheda.
  - Dopo ogni perdita il server applica le regole del manuale d100:
    - ferita grave con almeno metà dei PF massimi in un colpo;
    - morte con almeno i PF massimi in un colpo, contando il danno inflitto e non quello rimasto dopo lo 0;
    - a 0 PF il PG è privo di sensi, o morente se la ferita è grave.

    Ogni esito diventa un messaggio di sistema, e il Master lo racconta.
  - I nemici li dichiara il pianificatore quando entrano in uno scontro, con i PF delle statistiche dello scenario. Il server li tiene in `nemici.<nome>` (PF, massimo, stato: illeso, ferito, gravemente ferito, a terra). Pianificatore e narratore li vedono in `<nemici>`; l'annullamento li riporta indietro.
- **Morte di un PG** (richiesta di Riccardo):
  - la registrano il server, con un colpo mortale, o l'archivista, quando la narrazione racconta una morte; l'annullamento la toglie, e l'admin può correggerla con «Annulla la morte»;
  - chi ha il PG morto non scrive più nella storia (409 `character_dead`) e sceglie tra:
    - **guardare**, cioè liberare il posto;
    - **prendere un PNG del party**, che passa dal Master al giocatore;
    - **un personaggio nuovo**, una volta per giocatore per partita. Una chiamata dedicata (`ENTRY_V1`) scrive come arriva nella scena, il legame con il gruppo, cosa sa e cosa non sa. L'arrivo diventa un messaggio del Master per tutti, la posizione va nelle presenze, e il resto resta al Master in `<ingressi>`. Finché l'ingresso non è pronto il giocatore aspetta (409 `entry_pending`).
  - Il Master vede i morti in `<caduti>`.
  - L'admin può anche segnare a mano una morte che l'archivista non ha colto: «Segna come morto» in «Al tavolo».
  - Provato con il modello vero (20/12/2026), su due partite temporanee poi eliminate:
    - PG morto bloccato, scelta «nuovo personaggio» negata la seconda volta, passaggio di Jessica al giocatore: tutto a posto.
    - La prima chiamata d'ingresso è tornata vuota, perché il ragionamento aveva consumato i 1200 token. Ora ha 2500 token e un nuovo tentativo.
    - La seconda ha scritto arrivo, legame, cosa sa e cosa non sa; il turno dopo il Master li ha usati.
    - Lo scontro non c'è stato (il Master ha fatto sbucare un ratto): i PF dei nemici sono verificati solo dai test.
    - Dopo l'ingresso le presenze davano il party diviso, perché il luogo di Melissa e quello di Jessica erano scritti in modo diverso pur essendo lo stesso tunnel. Corretto: due luoghi sono lo stesso se le parole del più breve compaiono tutte nel più lungo («cucina» e «cantine» dello stesso faro restano separate). Il momento non divide più il party: se è scritto in modo diverso il Master li vede entrambi e decide.
- **Grafica** (richiesta di Riccardo):
  - «Al tavolo» ha una scheda per persona, con colore, iniziali, chi la gioca, le etichette «tu», «morto», «PNG» e i pulsanti admin. I PNG del party si aggiungono da un menu.
  - «Admin: cambia un valore» è un modulo in tre passi: personaggio, poi il valore scelto tra quelli che cambiano in gioco (con valore attuale e massimo), infine nuovo valore e motivo.
  - Il Diario ha il riquadro «Finora», i capitoli e i fatti su una linea del tempo (fatti raggruppati per turno) e le schede in griglia filtrabile per tipo.
  - La Memoria ha le tab in due gruppi, «La storia» e «Il Master», con una riga che spiega ciascuna; i fatti mostrano turno, importanza e segreto come etichette.

### Provato in locale con il modello vero (20/12/2026)

Partita temporanea con The Darkness Beneath the Hill, un PG seduto e un PNG del party, poi eliminata.

- **Cinque turni**, tutti finiti:
  - apertura;
  - visita alla breccia, dove Jessica fruga tra i detriti come deciso dal pianificatore;
  - rifiuto del lanciarazzi;
  - salto estremo;
  - confronto con un PNG, con una relazione PG → PNG «diffidente» ben articolata.
- **Token per turno**: pianificatore circa 23.000 in ingresso e 1.000 in uscita, in circa 5 secondi; narratore circa 3.000 → 450, in circa 2,5 secondi; archivista circa 3.000 in ingresso.
- **Costo stimato**: circa 0,5 centesimi a turno prima della cache, sopra l'obiettivo di 0,4 del piano.
- **Difetti trovati e corretti**:
  - il pianificatore tagliato a 1.200 token: ora 2.000;
  - l'archivista tagliato: ora 1.200, e scrive solo ciò che cambia;
  - l'archivista spostava Jacob nel tunnel prima del tiro del salto: ora non registra esiti di tiri ancora da fare;
  - la richiesta «Psicologia (base 10) contrapposta» non era tirabile: ora il server la ripulisce;
  - Jessica compariva tra le persone «intorno» pur essendo del party: ora è esclusa.
- **Trovato da Riccardo** (apertura con tre PNG nel party): la preparazione falliva se il campo «ritmo» superava 400 caratteri, due volte di fila. Ora i testi troppo lunghi della preparazione e del piano vengono accorciati con «…» e le liste troppo lunghe tagliate, invece di far fallire la chiamata. C'è un test.
- In 2 turni su 4 il primo JSON del pianificatore non era valido, e il secondo tentativo l'ha corretto. Ora l'errore resta nel turno. Con il tetto a 2.000 token non è più successo: il banco ha avuto 50 su 50.

### Test di accettazione (piano, Fase 5)

- **JSON validi almeno al 98% su 50 turni**: superato, 50 su 50 al primo tentativo e nessun ripiego. Il banco è stato eseguito il 20/12/2026 con il modello vero, nella partita «Banco 50 turni (Fase 5)» (`YEAc31l7nqjt`), lasciata perché Riccardo la possa leggere. Script in `scratchpad`, fuori dal repository:
  - 50 azioni, compresi biblioteca, tunnel, un combattimento con schivata e azioni assurde, con Jessica Brooks PNG del party;
  - 22 minuti in tutto;
  - nessun turno fallito, nessun errore dell'archivista;
  - 10 rifiuti e 1 azione quasi impossibile.
- **Nessuna apertura ripetuta in 5 turni**: garantito dal server, test su 200 estrazioni.
- **PF dopo un effetto uguali al calcolo a mano**: test con i dadi scriptati, annullamento compreso.
- **Costo per turno sotto 0,4 centesimi**: superato. Sul banco il provider riporta 0,114 $ per 130 chiamate, circa 0,23 centesimi a turno. Il pianificatore pesa per circa l'80% dei token in ingresso, circa 27.000 a turno.
- **Difetti del banco, corretti e riprovati con 4 turni in più nella stessa partita**:
  - il narratore scriveva l'etichetta di stile in testa al testo («Reazione dell'ambiente: …») in circa 8 turni su 40: ora il piano la dà come istruzione;
  - 5 rifiuti riguardavano spostamenti possibili («vado all'università»): ora uno spostamento o un salto di tempo si racconta, salvo pericolo in corso;
  - in 50 turni è nata una sola relazione, salvata con l'id (`jessica_brooks`) invece del nome: ora gli id diventano nomi, e l'archivista crea la relazione al primo incontro significativo;
  - «Forza difficile penalità 1 estrema»: ora «difficile» diventa «estrema».
- **Rimasto aperto**:
  - a fine banco `scena.combattimento` era ancora vero dopo la fuga;
  - il cambio scena del pianificatore non è mai scattato, perché l'avanzamento l'ha fatto l'archivista (s1 → s4);
  - una richiesta «Lotta» non era sulla scheda (il nome inglese è Fighting).
- In tutto 111 test Worker verdi.

### Differenze rispetto al piano

- Il narratore non è in streaming: lo streaming arriva con i WebSocket della Fase 6.
- I tiri dei PG restano pulsanti per il giocatore (Fortuna e prove forzate), invece di essere tirati dal server come le `prove` di 11.2. Il server tira solo per i PNG del party.
- L'archivista va a 1.200 token in uscita invece di 500, per le presenze e le relazioni.
- Valutazione della giocata, cambio scena, PNG del party, presenze e relazioni non sono nel piano: li ha chiesti Riccardo il 20/12/2026.

### Nota

Riccardo ha eliminato «Doors to Darkness» (`8ZhmqbZn-Wzb`) per creare «Test» (`OhM8kGqKaAhs`), con lo stesso scenario. La partita di prova di Riccardo ora è «Test».

### Revisione di Riccardo

1. In una partita, scrivi un'azione normale, una fuori luogo e una quasi impossibile. Guarda come il Master valuta ognuna.
2. Aggiungi un PNG al party («Al tavolo › Aggiungi un PNG al party») e guarda se il Master lo fa agire senza far agire i PG dei giocatori.
3. Dividi il party e guarda in Memoria › Stato le chiavi `posizione.*` e `intorno.*`. Il Master deve raccontare solo il gruppo di chi agisce.
4. Memoria › Relazioni: guarda le impressioni che nascono. Prova a creare una relazione a mano.
5. Memoria › Strumenti: modalità del turno e temperatura del narratore.
6. Fai morire un PG (o fallo cadere a 0 PF) e prova le tre strade; guarda i PF dei nemici in Memoria › Stato.
7. Leggi la partita «Banco 50 turni (Fase 5)»: il racconto, i rifiuti, il combattimento, e in Memoria il piano di ogni turno.

### Combattimento a turni e gioco libero (20/12/2026, richiesta di Riccardo)

- Server (`match/combat.ts`):
  - il server tiene l'ordine dei combattenti per DES, con i PG davanti in caso di parità;
  - scrive nella storia solo il PG di turno: gli altri ricevono 409 `not_your_turn` e possono scrivere fuori gioco;
  - il Master risolve nemici e PNG del party fino al PG successivo; un'azione che aspetta un tiro si risolve dopo il tiro;
  - conta i round, salta chi è fuori combattimento e chiude lo scontro con «finisce» o quando tutti i nemici sono a terra;
  - lo stato è registrato con il turno, quindi l'annullamento lo riporta indietro, e l'archivista non tocca le chiavi del combattimento.
- Interfaccia: la barra «Combattimento · round N» mostra l'ordine e di chi è il turno.
- Correzioni dalla prova dal vivo:
  - lo scontro parte anche se il pianificatore registra un nemico o lo colpisce senza dire «inizia»;
  - sinonimi italiano/inglese delle abilità («Lotta» → Fighting (Brawl)).
- Partite senza scenario: si possono avviare come gioco libero, e il Master improvvisa l'apertura.
- **Attacchi e danni tenuti dal server** (Riccardo: «non fa i tiri per colpire», «non fa mai i tiri ai danni», «non c'è aggiornamento dei danni»):
  - il pianificatore dichiara solo `attacchi` (attaccante, bersaglio, arma, abilità, danno). Poi è il server a decidere i tiri:
    - l'attacco di un PG diventa la richiesta del tiro per colpire;
    - per i PNG del party il server tira subito;
    - l'attacco di un nemico a un PG diventa la reazione del giocatore (schivare o contrattaccare).
  - Se il colpo va a segno, il server tira il danno con il bonus al danno della scheda, al massimo con un successo estremo. Lo mostra in chat («Danno di Ada a Il guardiano (pugnale): 1d4 (3) = 3») e scala i PF. Le regole di ferita grave, morte e 0 PF valgono anche qui.
  - In combattimento, se il giocatore scrive un attacco e il pianificatore non lo dichiara, lo aggiunge il server.
- **Il Master sa di essere in combattimento**:
  - pianificatore e narratore ricevono in cima un avviso con round, ordine e chi agisce, e le regole del combattimento;
  - al narratore si chiede di raccontare un'azione per combattente e i danni solo come li riporta il sistema.
- **Correzioni dalla prova dal vivo** (partita libera «Prova combattimento 8», due giocatori contro Clyde Prewitt):
  - un PG attacca solo con un proprio messaggio: dopo un tiro il pianificatore ridichiarava l'attacco e Jacob tirava per colpire tre volte;
  - chi apre lo scontro fuori ordine di DES salta il suo posto in quel round;
  - il danno dichiarato dal pianificatore sullo stesso bersaglio colpito dal server viene scartato (prima contava due volte). Cadute e fuoco restano;
  - «-1d3-1d4» negli effetti è una perdita di 1d3+1d4, mai una cura;
  - nelle prove si tolgono solo le parentesi con numeri («Fighting (Brawl)» resta intero).
- **Esito della prova**: scontro avviato da solo, ordine per DES, 409 a chi agisce fuori turno. Ogni attacco ha avuto un tiro per colpire e, se riuscito, il danno col bonus al danno («1d3 (3) + 1d4 (3) = 6»). I PF sono scesi fino a 0: Clyde è «a terra» e lo scontro è finito. Il colpo di un nemico a un PG ha tolto i PF al PG.
- **Barra dei turni**: in cima alla chat, un carosello orizzontale con i combattenti in ordine di DES. Per ognuno ci sono i PF con una barra colorata e lo stato; chi agisce è evidenziato e resta al centro.

### Armi da fuoco, manovre, turno dei nemici e tiri chiesti dal Master (20/12/2026, richiesta di Riccardo)

- **I nemici agiscono nel loro turno** (Riccardo: «non vedo attacchi da parte sua»): nella prova 8 Clyde non ha mai attaccato, nella 6 sì. Ora:
  - `<fase>` elenca i nemici che agiscono nel turno e dice che ognuno deve attaccare (`attacchi`) o dire cosa fa (`azioni_nemici`: fugge, si arrende, ricarica);
  - se il pianificatore non gli dà nulla, il server lo fa attaccare il PG di turno;
  - un attacco di un nemico fuori dal suo posto nell'ordine viene scartato.
- **Armi da fuoco** (`match/attack.ts`, manuale pp. 112–113 e riassunto p. 409):
  - la gittata dà la difficoltà: base normale, lunga difficile, molto lunga estrema. A bruciapelo c'è un dado bonus;
  - le condizioni danno dadi bonus o penalità: riparo parziale, bersaglio al riparo, veloce, piccolo, grande, sparare in una mischia, ricaricare e sparare, muoversi, buio. Bonus e penalità si annullano, al massimo due;
  - il giocatore sceglie come sparare con dei pulsanti: un colpo, prendere la mira (spara nel round dopo con un dado bonus, e la perde se viene ferito), due o tre colpi con una pistola (un dado penalità su ognuno), raffica con un'arma automatica (colpi = abilità/10, minimo 3; ne va a segno metà, tutti con un successo estremo, e la prima metà perfora);
  - inceppamento quando il tiro raggiunge il numero di malfunzionamento dell'arma;
  - niente bonus al danno per le armi da fuoco;
  - un successo estremo perfora: danno massimo più un tiro dell'arma. Con le armi contundenti dà il danno massimo. A gittata molto lunga perfora solo con 01;
  - contro un colpo d'arma da fuoco il PG può solo gettarsi al riparo.
- **Manovre** (p. 105–106):
  - atterrare, disarmare, immobilizzare, spingere, liberarsi;
  - il server confronta le Corporature: un dado penalità per ogni punto in meno, impossibile da 3 in giù;
  - il tiro è contrapposto alla schivata o al contrattacco del bersaglio;
  - l'effetto resta nella memoria (per esempio «a terra»: un dado penalità alle sue azioni). Una manovra non fa danno.
- **Difese dei nemici**: quando un PG attacca un nemico in mischia, il nemico schiva o contrattacca, come dice il pianificatore (schiva di base). Il tiro è contrapposto: una schivata vince i pareggi, un contrattacco li perde; chi contrattacca e vince colpisce. Chi si è già difeso nel round è in inferiorità numerica, e chi lo attacca dopo ha un dado bonus.
- **Il Master chiede i tiri** (Riccardo, 20/12/2026): dopo l'inizio della partita, un giocatore tira solo quello che il Master gli ha chiesto nell'ultimo messaggio, e una volta sola. Gli altri `/roll` ricevono 409 `roll_not_requested`, con la prova richiesta. Prima dell'inizio i tiri restano liberi, per provare le schede. Nella pagina, i suggerimenti di `/roll` compaiono solo quando c'è un tiro richiesto.
- **Messaggi di combattimento come schede** (Riccardo: «sistema la grafica di questi messaggi»):
  - i messaggi di danno, PF, difesa, colpo mancato, manovra, inceppamento, mira, raffica, inizio, round e fine dello scontro hanno i dati in `meta.event`;
  - la chat li mostra come schede con un'icona: il danno con i dadi e il totale, i PF con una barra prima e dopo, la difesa con i due tiri e l'esito;
  - i messaggi delle partite di prima restano righe di testo.
- **Prova dal vivo** (partita libera «Prova combattimento 11», Jacob e Melissa contro Silas Crane, con una rivoltella, e Moe Brody, con un coltello; la scena è stata messa nella memoria prima dell'avvio). Cosa ha funzionato:
  - il tiro di Melissa non chiesto dal Master è stato rifiutato con 409;
  - Jacob ha scelto con i pulsanti due colpi e poi la mira;
  - il disarmo di Melissa è stato contrapposto al contrattacco di Moe, che ha vinto e l'ha ferita (1d4+1d4);
  - Silas ha sparato a Jacob, che si è gettato al riparo;
  - nella chat i danni e i PF compaiono come schede.
- Correzioni dalla prova:
  - un PG o un PNG del party a 0 PF esce dai turni;
  - lo scontro finisce da solo quando nessuno del party può più agire;
  - l'attacco forzato di un nemico usa l'arma del suo ultimo attacco (Silas «attaccava» per 1d4);
  - la difficoltà che il pianificatore scrive nel nome dell'abilità viene tolta: difficoltà e dadi li decide il server.
- Prove 9 e 10: il Master ha rifiutato giustamente un'arma che Jacob non aveva e un bersaglio che non era sulla scena.
- **Prove 12 e 13 e osservazioni di Riccardo**:
  - Riccardo si è seduto nella partita 12 con Jessica Brooks, ed è entrata giustamente nello scontro; la 12 resta sua;
  - **ferita grave**: ora il server chiede davvero la prova di COS al PG (a un PNG del party la tira subito). Se fallisce, il personaggio perde i sensi ed esce dai turni;
  - **gettarsi al riparo**: la scheda in chat lo mostra come «Si getta al riparo (prova di Schivare) → dado penalità al tiratore», non come una schivata. Se riesce, il PG rinuncia al suo prossimo attacco (p. 113);
  - un'arma da fuoco resta un'arma da fuoco anche se il pianificatore scrive «mischia», quindi contro un proiettile ci si può solo gettare al riparo. Nel racconto i proiettili non si schivano;
  - in uno scontro i danni del pianificatore a chi è coinvolto in un attacco del turno (attaccante, bersaglio o chi si difende) vengono scartati: nella prova 13 Moe aveva vinto il contrattacco e perdeva lo stesso 3 PF. Il danno dell'ambiente (un crollo, il fuoco) resta;
  - **un critico conta**: al narratore si chiede un effetto in più per un successo critico rispetto a uno normale, e una complicazione in più per un fallimento disastroso;
  - **combattimento conciso**: in uno scontro il narratore scrive al massimo 90 parole, senza dialoghi oltre una battuta breve e senza descrizioni d'ambiente. Nelle prove 12 e 13 scriveva 200-390 parole a messaggio.
- **Prova 14** («Prova combattimento 14», Jacob e Melissa contro Silas e Moe, fino alla fine dello scontro):
  - è andato bene:
    - Jacob ha preso la mira e poi ha sparato con il dado bonus;
    - il riparo riuscito ha dato il dado penalità a Silas;
    - Melissa è uscita dai turni a 0 PF;
    - lo scontro è finito quando anche Jacob è caduto;
  - i messaggi del Master nello scontro erano già più corti (60-135 parole, contro 200-390), ma con 3-5 battute di dialogo.
- Correzioni dalla prova 14:
  - **l'archivista non toglie più PF durante uno scontro**: rileggeva nel racconto le ferite già tirate dal server e le toglieva di nuovo (Jacob 7 → 1 dopo i 6 danni di Silas);
  - nessuno attacca chi è già fuori combattimento, né lo attacca chi è fuori: a Melissa, appena andata a 0 PF, veniva ancora chiesto di schivare;
  - **combattimento più conciso**:
    - al massimo 70 parole, con la regola ripetuta anche in fondo alla richiesta e 260 token al posto di 320;
    - poi il server accorcia il testo: tiene una sola battuta di dialogo, si ferma a 100 parole e conserva sempre l'ultima frase, quella che chiede al PG cosa fa;
  - il narratore non deve raccontare l'esito di un attacco che aspetta ancora il tiro o la reazione del giocatore: nella prova Jacob «mancava» Moe prima di tirare.
- **Prova 15: azioni diverse dall'attacco** («Prova combattimento 15», Jacob e Melissa disarmati contro Silas e Moe). Riccardo: «combattere non è l'unica azione in combattimento». Cosa è andato bene:
  - la Fortuna di Jacob ha trovato un piede di porco tra gli attrezzi;
  - spingere le casse su Moe ha chiesto un tiro di Forza;
  - lanciare la chiave inglese contro la lampada ha chiesto Throw;
  - parlare per fermare lo scontro ha chiesto Persuade o Fast Talk, entrambi falliti;
  - Jacob è salito sulla passerella;
  - la prova di COS dopo la ferita grave di Jacob è stata chiesta e tirata;
  - i dialoghi sono scesi a circa una battuta per messaggio.
- Correzioni dalla prova 15:
  - **attacco con l'ambiente** (tipo «ambiente»: casse spinte, una lampada fatta cadere, un oggetto lanciato):
    - il tiro è quello adatto (Throw, STR, DEX) e il danno lo tira il server;
    - di norma il nemico non si difende. Riccardo: «se uno fa una bella azione è giusto che il nemico … subisca l'effetto e basta»;
    - la Schivata la concede il Master solo quando è verosimile;
    - un successo estremo fa il danno massimo. Nella prova le casse avevano fatto 1 danno, con un successo estremo;
  - **chi lascia lo scontro** (fugge dalla porta, è fuori portata) va in `combattimento.escono` ed esce dai turni; un nemico che fugge diventa «fuggito». Nella prova Melissa era scappata e aveva ancora il suo turno;
  - un nemico che attacca prima che il pianificatore gli abbia dato un'arma prende l'arma dalle sue note. Silas, con la rivoltella, «attaccava» per 1d4 e lo si poteva schivare;
  - il narratore chiude chiedendo cosa fa al PG di turno, per nome. Nella prova chiedeva a Jacob mentre toccava a Melissa;
  - il narratore non racconta l'esito dell'azione di un PG che deve ancora tirare: nella prova le casse «colpivano» Moe prima del tiro;
  - dialoghi da evitare il più possibile, non vietati: una battuta solo per una resa, una trattativa o la risposta a un PG che parla;
  - la frase «spingo» non diventa più una manovra quando il Master ha chiesto un altro tiro;
  - il danno dell'ambiente a un nemico che attacca nello stesso turno non viene più scartato.
- **Prova 16** (stessa scena, con le correzioni):
  - Intimidate riuscito con Moe: Moe arretra e poi fugge, ed esce dai turni («Moe Brody esce dallo scontro»);
  - casse, chiave inglese e cassa di bulloni sono diventati attacchi «ambiente», con il tiro chiesto dal server. I tiri sono falliti, quindi niente danno;
  - Climb fallito: Jacob resta appeso alla scala, e il Master ha chiesto DEX per tirarsi su;
  - messaggi di 40-70 parole, quasi sempre con una sola battuta o nessuna;
  - una correzione: con l'attacco «ambiente» il bersaglio è la persona nominata («lampada a olio sopra Silas Crane» → Silas Crane). Prima l'oggetto veniva registrato come un nemico con 10 PF; se non c'è una persona, resta solo il tiro.
- **Osservazioni di Riccardo sulle armi da fuoco**:
  - **arma pronta**: chi ha già un'arma da fuoco in pugno quando lo scontro comincia agisce a DES +50 (p. 112). Il pianificatore lo segnala con `arma_pronta` in `combattimento.combattenti`;
  - **critico ed estremo**: un successo estremo fa danno perforante (massimo dell'arma più un tiro dell'arma) con armi da fuoco e lame, e danno massimo con armi contundenti e a mani nude. Con una prova già estrema (gittata molto lunga) serve un critico;
  - **bruciapelo e tre colpi con la pistola**: il dado bonus del bruciapelo annulla il dado penalità dei colpi multipli, quindi i tre colpi sono a dadi normali. È l'esempio di Harvey nel manuale, quindi la mossa è legale; c'è un test.
- **Munizioni** (Riccardo: «metti anche qualcosa che controlli le munizioni nel caricatore»), in `match/ammo.ts`:
  - il server conta i colpi di ogni arma da fuoco, per ogni combattente: un colpo, due, tre, o la raffica (limitata ai colpi rimasti);
  - la capienza la indica il pianificatore (`caricatore`) quando la scheda o lo scenario la dicono; altrimenti rivoltella 6, pistola automatica 8, fucile 5, doppietta 2, mitra 20;
  - un'arma scarica non spara: il PG vede la scheda «arma scarica» e non riceve il tiro, mentre un nemico usa il turno per ricaricare;
  - i pulsanti di tiro offrono solo i modi che i colpi rimasti permettono;
  - **ricaricare** (`ricariche` nel piano) è un'azione: un caricatore nuovo in un round, oppure due colpi a round per rivoltelle e fucili (p. 113);
  - nella barra dei turni ogni combattente con un'arma da fuoco mostra i colpi, in rosso a zero; il pianificatore e il narratore li leggono in <fase>.
- **Feriti, cure, incantesimi** (Riccardo: «trascinare fuori dal combattimento un altro personaggio… salvarlo dalla morte facendo first-aid… ci sono anche gli incantesimi»):
  - **morente** (p. 120):
    - un PG a 0 PF con una ferita grave, presa in quel colpo o prima, è «morente»;
    - alla fine di ogni round il server tira la COS per lui e lo fa morire al primo fallimento;
    - nella barra dei turni lo stato si vede;
  - **Pronto Soccorso e Medicina** (`cure` nel piano):
    - il server chiede il tiro a chi cura (o lo tira per un PNG del party) e applica i PF;
    - il Pronto Soccorso dà 1 PF, oppure stabilizza un morente con 1 PF temporaneo: resta privo di sensi;
    - la Medicina dà 1d3 PF; su un morente funziona solo dopo il Pronto Soccorso, e allora finisce lo stato di morente;
  - **trascinare via un compagno**: chi trascina e chi è trascinato vanno in `combattimento.escono` ed escono dai turni;
  - **incantesimi** (pp. 176-178, `incantesimi` nel piano):
    - il server paga i costi in punti magia e Sanità; finiti i punti magia, li toglie dai PF. Se la scheda non ha i punti magia, parte da POW/5;
    - al primo lancio chiede POW difficile. Se fallisce non succede nulla; se fallisce anche il tiro forzato, l'incantesimo funziona ma il prezzo si paga 1d6 volte;
    - gli incantesimi riusciti si ricordano e non chiedono più il tiro di lancio;
    - gestisce il POW contrapposto contro il bersaglio e il danno dell'incantesimo;
    - un nemico lancia senza costi né tiro di lancio;
  - l'archivista non ripete un cambiamento che il server ha già fatto nello stesso turno: nel test, la Sanità persa con l'incantesimo veniva tolta due volte.
- **Armature, immunità e debolezze dei nemici** (Riccardo: «alcuni nemici in CoC hanno anche armature e riduzioni al danno speciali, o debolezze speciali a cose specifiche»):
  - il pianificatore legge le statistiche della creatura e scrive in `nemici` l'`armatura` (i punti tolti a ogni colpo) e gli `speciali`;
  - gli speciali dicono contro cosa valgono (proiettili, pallettoni, lame, contundenti, fuoco, magia, fisico) e con quale effetto: immune, dimezzato, minimo, uno (un solo punto) o doppio;
  - il server riconosce di cosa è fatto il colpo (un proiettile, una lama, una botta, il fuoco, un incantesimo), applica prima gli speciali e poi l'armatura;
  - la riduzione si legge nella scheda del danno in chat, per esempio «2d6 (3, 4) = 7; armatura 2 (7 → 5): 5 a segno»;
  - l'armatura non ferma la magia; un nemico immune alle armi materiali si ferisce solo con il fuoco o con un incantesimo;
  - armatura e speciali compaiono in <nemici>, così il Master li tiene presenti nel racconto.
- **Oggetti della scena e della trama come armi** (Riccardo: «in uno scenario abbiamo usato delle torce per dar fuoco a un nemico»):
  - una torcia impugnata è un attacco in mischia con Fighting (Brawl); un oggetto lanciato, versato o fatto cadere è «ambiente». Il danno è quello del manuale: torcia 1d6, fuoco (p. 123);
  - **prendere fuoco** (`incendia` nell'attacco): il bersaglio brucia e alla fine di ogni round il server tira il danno del fuoco, finché qualcuno non spegne le fiamme (`spegne` nel piano);
  - le fiamme si spengono da sole quando lo scontro finisce;
  - chi brucia compare in <fase>;
  - una **debolezza a un oggetto preciso della trama** (l'argento, il Segno degli Antichi) si confronta con il nome dell'arma: un pugnale d'argento fa danno doppio a chi teme l'argento, un coltello no.
- **Prova 17** (cripta, Jacob e Melissa contro una creatura con armatura 2, metà danno dai proiettili, danno doppio dal fuoco):
  - è andato bene:
    - Jacob, con la rivoltella già in pugno, ha agito a DES 95 (45+50);
    - i tre colpi sono stati tirati con un dado penalità ciascuno, e i colpi nel tamburo contati;
    - la ricarica ha portato il tamburo a 3/6 (era rimasto 1 colpo, più due);
    - l'incantesimo ha pagato i suoi costi (PM 14 → 11, SAN 70 → 67) e ha chiesto POW difficile; fallito, non è successo nulla;
    - la torcia impugnata è diventata un attacco di Brawl;
  - da correggere:
    - nell'apertura il Master ha ignorato la cripta e ha inventato un'altra creatura, quindi l'armatura e la riduzione ai proiettili si sono perse;
    - Jacob ha detto «a due passi» ma non ha avuto il dado bonus del bruciapelo;
    - la creatura parlava in ogni messaggio.
- Correzioni dalla prova 17:
  - se il giocatore dice «a bruciapelo», «a due passi», «addosso» o simili, il colpo è a bruciapelo;
  - un nemico prende l'armatura dalla sua scheda («Armatura: 2») quando il pianificatore non la scrive;
  - nello scontro il server toglie tutte le battute di dialogo, salvo quando il PG di turno ha parlato: allora ne resta una.
- Il Master parte dalla scena già scritta in memoria quando c'è (nella prova 17 l'aveva ignorata).
- **Prova 18** (stessa cripta):
  - la scena è rimasta la cripta, e la Cosa del pozzo aveva armatura 2, metà danno dai proiettili e danno doppio dal fuoco;
  - un colpo di rivoltella da 4 è sceso a 2 per i proiettili e a 0 per l'armatura;
  - la torcia lanciata da Melissa (Throw) ha fatto 4, raddoppiato a 8, meno 2 di armatura: 6; poi la Cosa ha preso fuoco;
  - le fiamme l'hanno ferita a ogni round (0, 4, 8) fino a portarla a 0 PF;
  - Melissa, colpita per 10 (danno massimo su un successo estremo), ha avuto una ferita grave, ha fallito la prova di COS ed è svenuta;
  - Jacob ha tentato il Pronto Soccorso su di lei (fallito), poi l'ha trascinata fuori: entrambi sono usciti dallo scontro;
  - corretta la riga del danno del fuoco («Danno del fuoco a …»).

## God mode (Riccardo, 20/12/2026)

- Accanto a «In gioco» e «Fuori gioco» l'admin ha «God mode»: scrive a parole cosa cambiare, e il server lo applica. Serve a correggere qualsiasi errore del Master.
- Una chiamata LLM trasforma il testo in operazioni; il server controlla e applica ognuna, e scarta solo quelle sbagliate. Può:
  - cambiare i valori dinamici di un PG o di un PNG del party (PF, Sanità, Fortuna, punti magia);
  - cambiare un campo della scheda, o riscrivere una sua lista (armi, equipaggiamento, abilità);
  - cambiare qualsiasi chiave del mondo: nemici, munizioni, chi brucia, condizioni, scena, posizioni;
  - modificare lo scontro (chi combatte, l'ordine, il round, a chi tocca), farlo ripartire o fermarlo;
  - aggiungere o ritirare fatti, creare, riscrivere o togliere entità, cambiare o togliere legami;
  - riportare in vita o far morire un personaggio;
  - togliere dalla chat e dalla memoria un messaggio sbagliato del Master.
- La correzione è un turno a sé, con una carta «God mode» in chat che dice cosa è stato fatto e cosa no. «Annulla» la toglie tutta, schede comprese; non si rigenera. Una ricostruzione della memoria la riapplica al suo posto.
- Solo con la chiave admin (`POST /admin/matches/:id/god`), anche senza un posto e anche quando tocca a un altro.
- Prova dal vivo sulla partita di prova 18:
  - la Cosa è stata riportata a 6 PF, e i messaggi e i fatti sbagliati sono stati tolti;
  - lo scontro è ripartito dal round 6 con il turno a Jacob; poi Melissa è stata aggiunta dopo di lui, e la Cosa portata a 10 PF;
  - lo scontro è stato fermato;
  - il fucile è stato aggiunto alle armi di Jacob, e i PF di Melissa portati a 4.
- In tutto 135 test Worker verdi.

## Armi automatiche e PF dei nemici nascosti (Riccardo, 20/12/2026)

- Fuoco automatico, come a p. 113 del manuale:
  - il giocatore dichiara quanti colpi spara e a chi, in un riquadro dove sceglie i colpi per ogni nemico;
  - i colpi si dividono in raffiche: una raffica ha tanti colpi quante sono le decine dell'abilità, mai meno di 3;
  - il primo tiro è quello del giocatore, le raffiche dopo le tira il server;
  - ogni raffica dopo la prima ha un dado penalità in più; oltre due dadi penalità sale invece la difficoltà (fino a «serve un critico», poi impossibile);
  - una raffica a segno porta metà dei colpi (almeno uno); con un successo estremo tutti, e metà perforano, salvo a gittata molto lunga;
  - passando da un bersaglio all'altro si spreca un colpo per metro (3 se il Master non dice la distanza);
  - un inceppamento ferma i colpi che restano.
- Raffica breve: una raffica di 2 o 3 colpi, con un solo tiro e qualunque sia l'abilità. Le armi che sparano solo così («raffica_fissa») non hanno il fuoco automatico.
- Semiautomatico: due o tre colpi singoli con un dado penalità ciascuno, anche per fucili semiautomatici e armi automatiche, non solo per le pistole.
- Abilità:
  - le raffiche di mitra e fucili d'assalto usano Firearms (Submachine Gun), quelle di mitragliatrici Firearms (Machine Gun);
  - un colpo singolo da una mitragliatrice usa Rifle;
  - se la scheda non ha quell'abilità e non c'è un catalogo, resta quella del pianificatore.
- Nemici e PNG del party con armi automatiche: il pianificatore scrive quanti colpi sparano a ogni bersaglio. Contro un PG il primo tiro si risolve con la sua reazione; chi si getta al riparo con successo dà un dado penalità a tutte le raffiche; il danno arriva proiettile per proiettile.
- Le mitragliatrici a nastro hanno 250 colpi e cambiare il nastro richiede due round.
- PF dei nemici: i giocatori non li vedono più. Vedono una barra in decimi e lo stato («ferito», «gravemente ferito», «a terra») sia nelle carte del danno sia nella barra dei turni. Il Master e il pannello Memoria dell'admin hanno ancora i numeri.
- Corretto: un nemico atterrato perdeva il suo dado penalità quando attaccava un PG.
- **Prove 19 e 20** (magazzino del porto, Jacob con un Thompson contro due contrabbandieri):
  - il fuoco automatico ha funzionato come da manuale: 6 colpi dichiarati su due bersagli, 3 sprecati spostando il fuoco, la seconda raffica con un dado penalità in più, e il caricatore contato (20 → 11);
  - Jacob non ha l'abilità Submachine Gun: ha tirato con la base 15, e le raffiche erano da 3;
  - la raffica breve è stata un solo tiro da 3 colpi; il cambio di caricatore ha riportato il Thompson a 20/20;
  - la barra dei turni mostrava ai giocatori solo «vita 100» e lo stato dei nemici, senza PF;
  - da correggere:
    - un 97 col Thompson non lo ha inceppato, perché il Master non aveva scritto il numero di malfunzionamento; ora le armi automatiche note (Thompson, Lewis, Bren, Browning…) hanno il loro numero dalla tabella delle armi;
    - nella prova 19 il Master ha dato a Mickey una rivoltella invece del suo Thompson; ora il pianificatore deve usare l'arma scritta nella scheda del nemico;
    - nella prova 20 Mickey ha sparato col Thompson solo nell'apertura, che non passa dal pianificatore, e quindi senza raffiche; poi è fuggito. Il fuoco automatico dei nemici sui PG è verificato solo dal test Worker;
    - il narratore ha detto due volte cose sull'arma di Jacob che il server non aveva deciso (caricatore vuoto, inceppamento).
- In tutto 141 test Worker verdi.

## Giri di azioni, God mode che riprende, incantesimi, inseguimenti e regole per fase (Riccardo, 20/12/2026)

### Giri di azioni
- Il Master risponde solo quando tutti i PG presenti hanno detto cosa fanno; tutti vedono le dichiarazioni degli altri. Se il party è diviso, risponde al singolo giocatore.
- In un giro ogni PG che ha dichiarato ha la scheda completa nel prompt, incantesimi e PM compresi. Le cure, gli attacchi e gli incantesimi di chi non ha parlato per ultimo non si perdono più.
- I giri sono spenti durante uno scontro e durante un inseguimento, che hanno già il loro ordine.

### God mode
- Dopo ogni correzione il Master riprende la narrazione dal nuovo stato, con un turno «resume».
- Nuove operazioni: «inseguimento» (chi fugge, chi insegue, i luoghi; il sistema tira la velocità di tutti) e «fine_inseguimento».

### Schede
- Il gruppo «Magia» c'è in ogni scheda, anche vuoto. È stato aggiunto anche al modello della campagna di Riccardo; il modello di prima è salvato fuori dal repository.
- Le caratteristiche si trovano con il nome italiano o inglese (Costituzione/CON/COS, Destrezza/DES, Potere/POT, Fortuna/Luck, Guidare/Drive Auto, MOV…).

### Incantesimi (prova di tutti quelli del manuale)
- Ho preparato una campagna di prova, «Prova incantesimi (test, non usare)», con due PG inventati. Per ognuno dei 74 incantesimi del capitolo ho fatto una scena con il God mode, ho fatto lanciare l'incantesimo e ho confrontato costi ed effetti col manuale. Gli incantesimi che avevano dato errore li ho ripetuti dopo le correzioni.
- Corretto:
  - il costo in POT è una modifica della scheda da approvare, non si scala più dai PM; un costo variabile senza una cifra del giocatore vale 1 POT;
  - l'archivista non paga più una seconda volta i costi, che paga il sistema;
  - gli incantesimi con una probabilità (le Evocazioni di divinità) li tira il server con 1d100; prima riuscivano sempre;
  - un incantesimo che richiede minuti, ore o giorni viene rifiutato in combattimento, e non costa niente;
  - la regola di un incantesimo si cerca per titolo nel manuale. Se il titolo esatto non c'è, si prende la famiglia con più parole in comune (Contact Deity, Call Deity…);
  - non compare più la riga «SAN 70 → 70» quando la perdita è zero.
- Limiti:
  - delle famiglie «Contact …» e «Call …» ho provato solo alcuni incantesimi;
  - i rituali di più round non si possono lanciare in combattimento;
  - Fast Talk non c'è sulla scheda di prova di Bruno.

### Inseguimenti (capitolo 7)
- Una nuova modalità, accanto a narrativa e combattimento:
  - la apre il pianificatore («inseguimento»: chi fugge e chi insegue, da 4 a 8 luoghi con pericoli e barriere), oppure il God mode;
  - si comincia con il tiro di velocità: COS a piedi, Guidare con un veicolo. Un successo estremo dà +1 MOV, un fallimento -1. I PG tirano, PNG e nemici li tira il server;
  - chi fugge ed è più veloce di tutti gli inseguitori scappa subito. Altrimenti si gioca: gli inseguitori partono due luoghi indietro;
  - si procede a turni per DES. Le azioni di movimento sono 1 + (MOV − il MOV più basso). Un pericolo o una barriera chiede una prova, e chi la fallisce perde azioni;
  - chi passa l'ultimo luogo scappa. Quando tutti quelli che fuggono sono scappati o presi, l'inseguimento finisce;
  - mentre c'è un inseguimento non parte uno scontro per il nemico che insegue; se comincia uno scontro, l'inseguimento finisce.
- Nella pagina della partita c'è la barra dell'inseguimento: i luoghi, chi c'è, gli ostacoli, a chi tocca.
- Prove dal vivo (Ada e Bruno inseguiti da Elia Moro sul molo):
  - prova 1: l'inizio della fuga faceva partire uno scontro, corretto;
  - prova 2: il God mode non sapeva avviare un inseguimento, aggiunto;
  - prove 3 e 4: velocità, barriere, prove di Dodge e azioni perse come da manuale, ed entrambi i PG sono scappati;
  - da migliorare:
    - il Master a volte fa muovere di un solo luogo chi corre a tutta velocità; ho aggiunto una regola al prompt;
    - una volta il narratore ha inventato un ostacolo (un lucchetto) che non era nel percorso;
    - una volta, a fuga finita, il narratore ha chiesto «cosa fai?» come se l'inseguimento continuasse.

### Regole per fase
- Il prompt del pianificatore ha le regole complete solo della fase in corso: combattimento, inseguimento, magia. Le altre fasi hanno una riga di richiamo. Un turno narrativo passa da circa 4.000 a circa 2.100 token.
- Il riassunto delle regole e i passi del manuale cercati per il turno escludono i capitoli delle fasi che non sono in corso: niente regole degli inseguimenti durante uno scontro, e viceversa.

### Test
- In tutto 158 test Worker verdi. Un test sulle armi da fuoco (le manovre) a volte fallisce nella suite completa e passa da solo: va guardato.

## Gioco asincrono, al posto del tempo reale (Riccardo, 20/12/2026)

Riccardo: niente modalità in tempo reale. I giocatori non sono mai online tutti insieme: ognuno risponde quando può, e la storia va avanti solo quando hanno risposto tutti.

- **Il party è fisso.** Quando la partita comincia, i personaggi presi dai giocatori diventano i PG del party; gli altri del party sono i PNG che interpreta il Master. Un PG resta un PG anche quando il suo giocatore è offline o lascia il posto: il Master lo aspetta. Il PG può cambiare solo se muore (scelta già esistente: guardare, prendere un PNG del party, entrare con un personaggio nuovo).
- **Dopo l'inizio** si può prendere solo un PG del party rimasto senza giocatore, non un personaggio nuovo. Nella lista «Al tavolo» un PG senza giocatore è segnato come tale.
- **Il Master risponde quando hanno risposto tutti i PG del gruppo**, online o no. Il party diviso in luoghi diversi resta com'era: ogni gruppo va avanti per conto suo. I messaggi degli altri si vedono subito, prima che vadano al Master, così ognuno decide se reagire.
- **«Non faccio nulla»**: un bottone accanto a «Invia». Conta come una risposta, e il Master la legge («Ada Ferri non fa nulla.»).
- **Se tutti scelgono «Non faccio nulla»**, il Master non viene chiamato: in chat compare un avviso («Nessuno fa niente… Scrivete di nuovo cosa fanno i vostri personaggi») e il giro ricomincia.
- **«Fai rispondere il Master ora»** resta solo all'admin, per un PG il cui giocatore è sparito.
- **Rientrare**: dallo stesso browser si ritrova subito il proprio PG. Da un altro dispositivo: «Link per rientrare» sulla propria carta in «Al tavolo» copia un link personale che porta con sé la chiave del giocatore. Vale come una password e non va dato a nessuno.
- Migrazione 8 della partita: tabella `party_pcs` (per le partite già cominciate la riempie con chi è seduto) e colonna `closed` dei messaggi, per i giri chiusi senza Master.
- In tutto 159 test Worker verdi.

## Card per Sanità, PM e follia; piano del Master più lento (Riccardo, 20/12/2026)

- Le variazioni di Sanità, punti magia, Fortuna e degli altri valori dei PG non sono più righe di testo ma card, come quelle dei PF: chi, quale valore, da quanto a quanto, la differenza, i dadi e il motivo. La Sanità è viola, i PM blu, la Fortuna oro.
- Una perdita di 5 o più punti di Sanità in una volta mostra il promemoria del tiro di INT per la follia temporanea; la Sanità a zero mostra «follia permanente». È un promemoria: il tiro lo chiede il Master.
- Tiri di follia: «/roll 1d10 # Attacco di follia (Tabella VII)» trova la tabella nominata nella nota, come «/roll tabella …». La card mostra il risultato, cosa significa e la durata, con uno stile proprio per la follia.
- Anche i cambi di PF fatti dall'archivista ora sono card.
- Piano nascosto del Master: l'aggiornamento periodico conta solo i turni di storia, non i round di combattimento e di inseguimento, e arriva ogni 15 turni invece che ogni 5. Restano gli aggiornamenti a fine capitolo, sui colpi di scena (fatto di importanza 5) e con «Aggiorna ora». Una partita in cui il valore è stato cambiato a mano tiene il suo.
- In tutto 159 test Worker verdi.

## Oggetti trovati e tiri di gruppo (Riccardo, 20/12/2026)

- **Oggetti**: prima non c'era niente. Ora l'archivista registra gli oggetti trovati, raccolti, rubati, comprati, ricevuti o costruiti, e quelli persi, consumati o regalati. Ogni movimento è una card nella chat («Bruno Neri prende: coltello da pesce»).
  - Vanno nell'inventario della partita di quel personaggio (chiave `oggetti.<nome>` del mondo), non nella scheda della campagna, che resta l'equipaggiamento iniziale.
  - Il Master lo vede in <stato>; il giocatore nella scheda della pagina, sotto «Oggetti presi in questa partita».
  - «Annulla» toglie anche gli oggetti di quel turno. Un oggetto consumato resta in elenco come «non ha più».
- **Tiri di gruppo**: il pianificatore può chiedere lo stesso tiro con "chi": "tutti", e il sistema lo chiede a ogni PG del gruppo, anche a chi non è online. Il Master risponde quando hanno tirato tutti.
  - Il limite era di 2 tiri chiesti per turno: ora è 8.
  - Nuova regola del prompt: la prima volta che i PG vedono qualcosa che scuote la mente (un cadavere, una creatura), si chiede prima la Sanità, con la perdita per il successo e per il fallimento.
- Corretto: in un giro di azioni l'archivista leggeva solo la dichiarazione dell'ultimo giocatore. Ora le legge tutte. Prima, nella prova, la lanterna presa da Ada si perdeva.
- Corretto: «/roll Sanità» non trovava il valore su una scheda che lo chiama SAN.
- Prove con il modello vero (la cantina di Elia Moro, con un cadavere e oggetti sul tavolo):
  - prova 1: tiro di gruppo Spot Hidden chiesto a tutti e due, ma niente Sanità; la lanterna di Ada non registrata;
  - prova 2: Sanità chiesta a tutti e due, ma il tiro non trovava SAN;
  - prova 3: lanterna, fiammiferi e coltello registrati, ognuno al suo PG. Questa volta il Master ha chiesto solo Spot Hidden ad Ada: davanti al cadavere la Sanità non è ancora sicura in ogni partita.
- In tutto 160 test Worker verdi. Il test delle armi da fuoco a volte fallisce nella suite completa e passa da solo.

## Correzioni dalla prova di Riccardo del gioco asincrono (20/12/2026)

- Il Master rispondeva subito a ogni giocatore, e un solo «Non faccio nulla» bastava per l'avviso. La causa: nell'apertura l'archivista aveva scritto per Ada «biblioteca della Miskatonic University» e per Bruno «portone di servizio della biblioteca…», e per il sistema il party era diviso. Ora due PG stanno insieme anche quando un luogo contiene l'altro, o quando sono tutti e due in scena.presenti. L'archivista deve scrivere lo stesso «luogo» per chi sta nello stesso posto.
- Bottone «Non faccio nulla» ridisegnato: accanto a «Invia», alto uguale, con un'icona; su telefono sta sopra «Invia».
- Party diviso: il messaggio del Master porta l'etichetta «Scena di: …» con i PG che la scena riguarda («te» se è la tua). La decide il raggruppamento del sistema, non l'LLM. Con il party tutto insieme non c'è.
- In tutto 160 test Worker verdi.

## Web app, login per nome e spettatore admin (Riccardo, 20/12/2026)

- **Web app installabile**: manifest, icone, service worker e bottone «Installa l'app» dove il browser lo offre (su iPhone: Condividi → Aggiungi a Home). Il service worker salva pagine e file con la rete prima; l'API non la salva mai. L'app chiede anche al browser di non cancellare da solo i suoi dati, chiave del giocatore compresa.
- **Login per nome, senza password** (il piano diceva «niente login»: l'ha cambiato Riccardo).
  - Aprendo l'invito si sceglie «Sono già nel gioco» con il proprio nome, oppure «Sono nuovo» scrivendone uno.
  - Il browser nuovo diventa quel giocatore, con i suoi personaggi in tutte le partite. Tecnicamente la sua chiave diventa un alias di quella del giocatore.
  - L'invito resta il segreto comune: senza invito non si vedono i nomi.
  - Due giocatori della stessa campagna non possono avere lo stesso nome. Un browser che è già un altro giocatore deve prima fare «Esci».
  - In alto a sinistra c'è «Giochi come Nome · Esci». Chi era entrato prima dei nomi ha «Scegli il nome».
- **Spettatore admin**: in ogni partita l'admin ha «Guarda da spettatore» / «Torna a giocare», anche quando il suo browser gioca un personaggio.
- **Scelta del personaggio**: a partita cominciata spiega come riprendere il proprio PG da un altro browser o dopo l'incognito.
- Migrazione 2 della directory: colonna `display_name` dei membri e tabella `key_aliases`.

## Notifiche push (Riccardo, 21/12/2026)

- **Web Push standard e gratuito**: il Worker firma (VAPID) e cifra (RFC 8291) il messaggio. Lo recapitano gratis i server push dei browser (Google, Mozilla, Apple, Microsoft). Niente librerie e niente account esterni.
- **Quando arriva una notifica**, dopo ogni risposta del Master, a ogni giocatore con un posto:
  - «Tocca a te, Nome» a chi deve agire in combattimento o in inseguimento;
  - «X attacca Nome: come reagisci?» a chi deve schivare o contrattaccare;
  - «Il Master chiede un tiro a Nome» a chi deve tirare;
  - agli altri «Il Master ha risposto · partita».
  - Se la pagina della partita è già aperta e in primo piano, la notifica non compare. Un clic sulla notifica apre la partita.
- **Come si attiva**: con «🔕 Attiva le notifiche» nel menu laterale, una volta per dispositivo. Su iPhone funziona solo dall'app aggiunta alla schermata Home.
- **Sicurezza**: si accettano solo indirizzi dei servizi push dei browser. Gli abbonamenti che il servizio non conosce più vengono cancellati. Al massimo 10 dispositivi per giocatore.
- **Chiavi**: `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY`. In locale sono in `.dev.vars`, generate e mai stampate. In produzione vanno impostate con `wrangler secret put`; opzionale `VAPID_SUBJECT` (mailto: o https:). I test usano una coppia di chiavi solo per i test.
- **Telefono**: nella barra in alto della partita c'è il nome dello scenario, o il titolo della partita se non ha uno scenario.
- Migrazione 3 della directory: tabella `push_subs`.

## Handout mostrati dal Master, oggetti più affidabili, icona (Riccardo, 21/12/2026)

- **Il Master mostra gli handout in chat** (16.8, punto 4: prima non c'era).
  - Quando la storia consegna un documento ai PG, il planner (campo `mostra`) o la risposta in un'unica chiamata (riga `MOSTRA: etichetta`) indicano l'handout. In chat compare una card con l'immagine; un clic la apre a tutto schermo, con «Scarica».
  - Si mostrano solo le immagini approvate per i giocatori, del capitolo attuale, una volta sola.
  - Il narratore riceve il testo stampato dell'handout. Così racconta come i PG lo ottengono senza ricopiarlo né contraddirlo.
  - Il contesto dei turni seguenti ha il blocco `materiale_mostrato`, con gli ultimi 4 e il loro testo.
  - Annullare il turno ritira anche l'handout.
  - God mode: «mostra Handout: X» lo mostra subito.
  - Immagine: `GET /matches/:m/images/:img`. L'admin la vede sempre; un giocatore solo se è già stata mostrata.
  - Migrazione 9 della partita: tabella `shown_images`.
- **Ingestione**:
  - `pdfimages.py` riconosce anche etichette come «Handout: Darkness 1» (formato del PDF degli handout di Doors to Darkness);
  - `ingest.py --scenario-by-label "Darkness=ID,…"` assegna le immagini allo scenario in base alla parola dell'etichetta.
- **Prova dal vivo** (Doors to Darkness, «The Darkness Beneath the Hill»):
  - dopo un tiro di Usare Biblioteche riuscito, il Master ha mostrato «Handout: Darkness 1» e ha raccontato la lettera con la data giusta.
  - Caricate 27 immagini del PDF degli handout. Approvate solo Darkness 1 e 2; le altre aspettano Riccardo in Contenuti. Le pagine 17–22 non hanno etichetta né scenario.
- **Oggetti**:
  - un documento solo consultato in biblioteca, o un giornale sfogliato e rimesso a posto, non entra più nell'inventario;
  - riconsegnare, regalare o posare un oggetto lo toglie, anche se il giocatore lo chiama con un altro nome («lampada» per «lanterna a olio»). L'archivista ora riceve il blocco `oggetti_in_mano` con gli oggetti dei PG coinvolti; `ARCHIVIST_V4`.
  - Il nome si confronta in modo tollerante: «fascicolo Conti» trova «fascicolo Conti (atti, …)».
  - «Perde» di un oggetto mai avuto non aggiunge nulla.
  - Provato dal vivo: fascicolo riconsegnato, giornale non preso, lanterna regalata.
- **Icona**: sito e app usano `AI_Master_icon.jpeg`:
  - icone 192 e 512 con gli angoli trasparenti;
  - icona «maskable» e icona per iPhone a pieno quadrato;
  - favicon 48 px.
  - La cache del service worker passa a `aimaster-v3`, così i telefoni prendono le icone nuove.
- In tutto 167 test Worker verdi (4 nuovi su `applyItem`).

## Preparazione al deploy (Fase 7, 21/12/2026)

- **Guida passo passo** in `docs/DEPLOY.md`: segreti, pubblicazione dell'API, GitHub Pages, primo avvio, aggiornamenti, costi e problemi comuni.
- `apps/api/wrangler.jsonc`: nuovo ambiente `prod`.
  - Worker `ai-master-gdr-api`, con gli stessi Durable Objects e Workers AI.
  - CORS solo per `https://sonofgillas.github.io`; `VAPID_SUBJECT` è l'indirizzo del sito.
  - La prova a vuoto (`wrangler deploy --env prod --dry-run`) passa: 309 KB compressi.
- **Script**:
  - `npm run deploy` (`scripts/deploy.sh`): controllo dei tipi, test, poi `wrangler deploy --env prod`;
  - `scripts/vapid-prod.sh`: crea le chiavi push di produzione e le mette tra i segreti senza mostrarle;
  - `npm run tail`: log del Worker in diretta.
- **Workflow GitHub**:
  - `pages.yml`: build della web app con `VITE_BASE=/<repo>/` e la variabile `VITE_API_URL`, poi pubblicazione su Pages;
  - `api.yml`: test a ogni push e pubblicazione dell'API solo a mano, con i segreti `CLOUDFLARE_*`.
- **Controlli**:
  - la cronologia git contiene solo segnaposto, nessuna chiave vera;
  - il build con base `/ai_master_gdr/` produce percorsi corretti.
- **Da fare (Riccardo)**, i passi della guida:
  - creare il repository GitHub (oggi la cartella non ha un remote);
  - impostare i segreti di produzione;
  - pubblicare;
  - ricaricare il materiale di gioco in produzione, che parte vuota.
- Non ancora fatto: lo spike CPU su Cloudflare (16.3) e la prova di un'ora con un amico. Si fanno dopo il primo deploy.

## Copia di una campagna dal PC alla produzione (Riccardo, 21/12/2026)

- **Strumento `tools/ingest/copy_campaign.py`**: copia una campagna intera da un server all'altro, tabella per tabella e con gli stessi id. Copia:
  - documenti, con l'indice di ricerca e gli embedding;
  - riassunto delle regole e glossario;
  - scenari con la loro preparazione;
  - immagini con le approvazioni;
  - personaggi e impostazioni.

  Nessuna chiamata LLM e nessun embedding da rifare. Non copia partite, giocatori, inviti, lavori in coda né consumi.
- **API, solo admin**:
  - `GET /admin/campaigns/:c/copy`: elenco delle tabelle e numero di righe;
  - `GET …/copy/tables/:tabella?after=`: una pagina di circa 1 MB, con i BLOB in base64;
  - `POST …/copy/begin`: accetta solo una campagna vuota e la stessa versione dello schema;
  - `POST …/copy/tables/:tabella`: ripetere una pagina non fa danni;
  - `POST …/copy/end`.

  Il Worker passa le pagine così come sono, senza analizzarle, per stare nei limiti di CPU del piano gratuito.
- **Chiavi**: quella locale si legge da `.dev.vars`, quella di arrivo si chiede senza mostrarla.
- **Prova** tra l'API locale e una seconda API locale vuota, sulla campagna «Call of Cthulhu»:
  - 7225 righe e 200 immagini (43 MB) in 4 secondi;
  - immagini identiche byte per byte;
  - contesto del Master per «The Darkness Beneath the Hill» identico blocco per blocco, ricerca nelle regole compresa.

  La seconda API e i suoi dati sono stati cancellati dopo la prova.
- **Token Cloudflare**: per la produzione va bene quello di sviluppo, in `cloudflare.env`. Legge già script Worker, sottodominio (`sonofgillas-gdr`) e Workers AI. Il permesso di scrittura si vedrà alla prima pubblicazione. La guida ora ha l'URL vero del Worker.
- **Test**: il limite per test passa da 20 a 60 secondi. Con la suite intera, i test lunghi dei turni arrivavano a 21 secondi e fallivano a caso, e ora `npm run deploy` esegue tutti i test prima di pubblicare. 168 test verdi, due giri di fila.

## Creazione dei personaggi nell'app (Riccardo, 21/12/2026)

- **Pagina «Crea un personaggio»** (pulsante nella pagina della campagna, `#/create/<campagna>`). Sei passi come nel capitolo 3 del manuale:
  1. età e metodo: tiro dei dadi, punti da distribuire o serie di valori fissi;
  2. caratteristiche, con le correzioni per l'età: punti da togliere a scelta, prove di miglioramento di ISTR, Fortuna (ritirata due volte sotto i 20 anni);
  3. occupazione: abilità fisse, «una a scelta tra», «N a piacere», specializzazioni da scrivere, punti dell'occupazione e Credito;
  4. interessi personali (INT×2), con le specializzazioni da aggiungere;
  5. nome, descrizione in una riga, retroscena ed equipaggiamento;
  6. riepilogo: la scheda come la vedrà il Master e l'elenco delle cose da sistemare.

  In fondo restano sempre i punti spesi e quanti problemi mancano.
- **Il server tira i dadi una volta sola.** I tiri restano in una bozza per giocatore: ricaricare o ricominciare non li ritira. Il server ricalcola anche tutti i punti, i limiti, le abilità ammesse e il Credito; la pagina mostra solo la sua anteprima. La bozza si cancella quando il personaggio è salvato.
- **Personaggi del giocatore**: si creano senza approvazione. Sono subito giocabili, già «verificati», con origine «personalizzato». Solo chi li ha creati può sceglierli: agli altri non vengono proposti, e il server rifiuta il posto con «è il personaggio di un altro giocatore».
- **Regole di creazione nel database**, un JSON per campagna (`PUT /admin/campaigns/:c/creation-rules`, oppure dall'editor «Regole di creazione dei personaggi» nella scheda Personaggi dei contenuti). Il server controlla che i gruppi e i campi esistano nel modello di scheda. Le abilità usano i nomi dell'elenco delle prove approvato, da cui viene anche il valore base.
- **Regole di Call of Cthulhu 7ª**: scritte dal manuale in `~/gdr-materiale/call_of_cthulhu/creation/coc7_creation_rules.json`, mai nel repository. Contengono:
  - le 27 occupazioni dell'elenco del capitolo 3;
  - le fasce d'età da 15 a 89;
  - 460 punti (da 15 a 90) o la serie 40, 50, 50, 50, 60, 60, 70, 80;
  - SAN = POT, PF e PM iniziali al massimo;
  - Combattere (Rissa) e Schivare sempre in combattimento.

  Caricate sulla campagna locale. In produzione si caricano dopo il deploy dell'API.
- **Schema della campagna v6**: `characters.owner_hash` e tabella `creation_drafts`.
- **Prove**:
  - 5 test nuovi in `test/creation.test.ts`, con regole inventate;
  - prova a mano via API con le regole vere su una copia della campagna (giornalista di 42 anni: tiri, età, 324 + 130 punti, scheda completa), poi cancellata.

  Il browser di prova non era collegato: la pagina è compilata ma non ancora provata a mano. 173 test verdi.

## Lunghezza delle risposte del Master decisa dal pianificatore (Riccardo, 21/12/2026)

- **Richiesta**: risposte del Master molto più adattive. Di norma da 1 a 5 righe; 1–2 righe per ogni azione in combattimento; fino a 12 righe solo in un luogo, una zona o una scena nuova.
- **Pianificatore** (`PLANNER_TAIL_V6`): sceglie `stile.lunghezza` tra tre misure, con la regola 11 e «nel dubbio la più corta»:
  - «minima», 1–2 righe: azione semplice, scambio di battute, ogni azione in combattimento o inseguimento;
  - «breve», 3–5 righe: il turno normale;
  - «lunga», fino a 12 righe: luogo, zona o scena nuova, cambio scena, momento chiave.

  I nomi vecchi («medio», «lungo») e i valori sbagliati si leggono comunque; il valore predefinito è «breve».
- **Narratore** (`NARRATOR_TAIL_V2`):
  - riceve la misura in righe e parole (al massimo 40, 100 o 230), «non di più»;
  - il limite di token segue la misura: 300, 450 o 700;
  - con un cambio scena la misura diventa sempre «lunga»;
  - in combattimento e inseguimento resta il suo limite di 70 parole, con 1–2 righe per azione.
- **Prompt del Master** (`MASTER_V2`): al posto di «di norma 120–220 parole» ci sono le tre misure e «non essere prolisso». Anche la modalità a chiamata singola (`SINGLE_TAIL_V4`) ha la stessa regola. `MASTER_V1` resta nel codice, non più usato.
- **Test**: 2 nuovi in `test/planner.test.ts`, 175 verdi. Non ancora provato in una partita vera.

## Dopo la prima serata di «Genius Loci»: narrazione, dadi, god mode (Riccardo, 22/12/2026)

- **Guida** `docs/GUIDA_MASTER.md`: come fare il Master di Call of Cthulhu, da più fonti (Chaosium, la community, Pelgrane, The Alexandrian) e dai difetti visti al tavolo. Da lì vengono le regole nuove.
- **Difetti visti nella partita** (messaggi letti dalla produzione, tra parentesi gli id):
  - tiri senza esito: Istruzione in treno (23–25), Potere all'ingresso, anche il tiro forzato di David (27–35), Psicologia estrema di Melissa (60);
  - tiri senza uno scopo detto;
  - doppia narrazione: Legge di Stephen raccontata, poi tirata, poi raccontata di nuovo (75–77);
  - risposte ripetute dopo un tiro (61);
  - storia che corre;
  - i due comandi di god mode respinti con «non posso riscrivere la sessione» (38, 41).
- **Prompt del Master** (`MASTER_V3`):
  - immedesimazione e luoghi presentati con cura;
  - le ruolate dei giocatori raccontate dentro la storia;
  - «non correre», ma niente vicoli ciechi: gli indizi necessari arrivano anche con un tiro fallito, con un costo;
  - vita nello scenario: persone, animali, rumori, piccoli fatti coerenti con lo scenario;
  - una sezione DADI: prima il tiro poi il racconto, ogni tiro con uno scopo, ogni risultato visibile.
- **Pianificatore** (`PLANNER_TAIL_V7`):
  - `richieste_tiro[].scopo`;
  - `attendi_tiri`;
  - `dettagli` (da 2 a 6 dettagli concreti dello scenario per il narratore);
  - regole su tiri senza scopo, «prima il tiro», una battuta per ogni tiro dopo il risultato;
  - cambio scena solo quando i PG se ne vanno;
  - ritmo e vita (12), dettagli (13), ruolate (14).
- **Lunghezza rifatta**, al posto di quella del 21/12:
  - breve, 2–4 righe (circa 70 parole);
  - media, 5–9 righe (circa 160), è il valore predefinito;
  - lunga, fino a 16 righe (circa 320).

  I limiti di token sono 500, 900 e 1400. Il combattimento resta conciso.
- **Narratore** (`NARRATOR_TAIL_V3`):
  - vede anche la scena preparata, la regia, la scheda del PG attivo, gli altri PG, i PNG del party e le ultime ~2.500 parole di chat (prima 900);
  - da circa 5.000 token di contesto passa a circa 10.000.
- **Prima i dadi, poi il racconto**: se `attendi_tiri` è vero e non succede altro, il narratore non viene chiamato. Il Master scrive «Prima i dadi, poi il racconto.» con l'elenco dei tiri e del loro scopo.
- **Scopo dei tiri, dal piano alla chat**:
  - ogni tiro chiesto porta il suo scopo (`RollRequest.purpose`, e `TIRO: chi | prova # scopo` nella modalità a chiamata singola);
  - il pulsante mostra «🎲 Tira Law — per…» e il risultato riporta lo scopo, anche con un `/roll` scritto a mano;
  - dopo un tiro, l'azione per il Master chiede di raccontare per ciascuno cosa tentava, com'è andata e cosa comporta.
- **God mode** (`GOD_V2`):
  - `torna_a` (messaggio): annulla, dal più recente, ogni turno successivo come «Annulla» (fatti, mondo, stato dei PG, relazioni, morti, handout). Toglie i messaggi successivi e chiude i tiri in attesa; con 0 azzera tutta la storia. Poi il Master riscrive il seguito con l'istruzione. Non si annulla: «Annulla» risponde 400;
  - `regia` / `togli_regia`: indicazioni nel mondo (`regia.<nome>`), che il pianificatore e il narratore ricevono a ogni turno nel blocco `<regia>`;
  - il prompt vieta di rispondere «non posso cambiare la narrazione»;
  - la god mode vede gli ultimi 60 messaggi (prima 25).
- **Test**: 3 nuovi (prima i dadi; ritorno indietro con regia; lunghezze e piano), 177 verdi. Non ancora provato in una partita vera.

## Tre livelli di pianificazione, contesto più largo, lunghezza da 1 a 10 (22/12/2026)

Richieste di Riccardo dopo la prima serata di «Genius Loci»:
- un pianificatore a breve, uno a medio e uno a lungo termine;
- il turno narrativo a ~100k, con poco scenario puro e molto spazio a sessione, giocatori, relazioni e fatti passati;
- il medio termine a ~200k e il lungo termine a ~500k, con le informazioni più importanti invece dello scenario;
- combattimento e fuga a ~30k, senza le loro regole nella narrazione;
- più regole utili a condurre la parte narrativa;
- la guida del Master nel prompt;
- una lunghezza da 1 a 10;
- come priorità massima, reagire a tutto ciò che fanno i giocatori;
- PNG del party vivi, ma senza spoiler.

Il modello (DeepSeek V4.1 Flash) legge circa 1M token con quasi tutti i fornitori del router.

- **Tre livelli**:
  - **lungo termine** (`MASTER_PLAN_V2`, il vecchio piano nascosto):
    - legge lo scenario intero e tutta la storia, fino a ~500k, con il ragionamento;
    - decide agende dei PNG, colpi di scena, semi, fili dei PG, i «fronti» (conti alla rovescia), indicazioni per il medio termine e righe per il turno;
    - parte all'inizio, a fine capitolo, su un fatto di importanza 5, quando un fronte arriva alla fine, quando il medio termine segnala una deviazione, con la god mode e a mano;
    - in periodico ogni 30 turni di storia (prima 15).
  - **medio termine** (la preparazione della sessione, `SESSION_PREP_V2`):
    - ~200k, traduce il lungo termine in scene;
    - in più parte ogni 10 turni di storia, quando un fronte avanza e dopo un nuovo piano di lungo termine;
    - se la storia ha lasciato il piano (`rifare_lungo_termine`), o se il gruppo esce due volte di fila dalle scene preparate, chiede di rifare il lungo termine. Una preparazione nata da un nuovo piano non lo richiede di nuovo.
  - **breve termine** (il pianificatore del turno, `PLANNER_TAIL_V9`) riceve:
    - la scena in corso e quelle a cui porta, per intero;
    - dal lungo termine, in `<lungo_termine>`, le indicazioni per adesso, le agende dei presenti e gli agganci dei PG;
    - i fronti, con i segnali da mostrare (`<fronti>`).
- **Fronti**:
  - gli orologi del piano diventano chiavi `fronte.<id>` del mondo;
  - l'archivista (`ARCHIVIST_V5`) li fa avanzare (`fronti`), e «Annulla» li riporta indietro con il turno;
  - l'admin li vede nella pagina del Master plan, con i passi contati.
- **God mode**:
  - `piano` / `togli_piano` danno indicazioni al lungo termine (chiavi `piano_admin.<id>`), che si rifà subito;
  - `regia` resta per il turno.
- **Turno narrativo** (~100–105k con 4 PG; combattimento e inseguimento come prima, ~30k), quote massime:
  - **scenario puro (~30k):** capitoli fino a 20k (il capitolo in corso, poi gli altri interi finché ci stanno), indice 3k, schede 4k, passi 3k;
  - **preparazione della sessione (10k):** dove siamo, la scena in corso, le scene successive per intero, le note;
  - **lungo termine 2k e fronti 2k;**
  - **fatti passati:** chat recente 9k, memoria 10k con fino a 220 fatti, riassunti dei capitoli giocati 6k, sinossi 2k, stato 2,5k, relazioni 5k;
  - **giocatori:** tutti i PG con la scheda intera e il profilo, PNG del party fino a 1,5k;
  - **regole:** fino a 4 passi e 3,5k, con una seconda ricerca su prove di abilità, difficoltà, tiro forzato, indagine, Sanità e tiri contrapposti. Il filtro per fase tiene fuori combattimento e fuga.
- **Medio termine (~200k):**
  - scenario fino a 60k;
  - fatti 40k (fino a 1.500), capitoli giocati 20k, relazioni 15k, entità 15k, chat recente 25k;
  - PG con schede intere e profili;
  - lungo termine 8k, preparazione precedente 5k.
- **Lungo termine (~500k):**
  - scenario fino a 320k;
  - fatti 60k (fino a 4.000), capitoli giocati 30k, relazioni 20k, entità 25k, chat recente 20k;
  - PG interi, preparazione attuale 6k, piano precedente 6k.
  - Se il fornitore rifiuta il prompt (alcuni hanno 256k), riprova una volta con 150k di scenario.
- **Le regole del tavolo** (`TABLE_RULES`): otto regole in un blocco unico, in cima al prompt del Master, al pianificatore, al narratore e alla chiamata singola, perché una regola in mezzo a un prompt lungo pesa meno di una in cima:
  1. reagire a tutto ciò che fanno i giocatori;
  2. far immedesimare, con le ruolate raccontate dentro la storia;
  3. non correre, ma niente buio;
  4. prima il tiro, poi il racconto;
  5. ogni tiro chiaro, mai ignorato;
  6. una battuta a testa, poche azioni;
  7. PNG vivi, senza spoiler;
  8. lunghezza adattiva, senza tagliare e senza gonfiare.
- **Prompt del Master** (`MASTER_V4`), che aggiunge a `MASTER_V3`:
  - le regole del tavolo, subito dopo la presentazione;
  - in fondo, «Il mestiere del Custode», da [GUIDA_MASTER.md](GUIDA_MASTER.md).
- **Lunghezza da 1 a 10, senza limite fisso** (`stile.lunghezza`, 5 di norma, i vecchi nomi letti ancora):
  - il pianificatore la decide in base a quanto c'è da raccontare: la scena in corso, ciò che è appena successo, quante azioni, battute e tiri dei giocatori vanno raccontati, se la scena è nuova;
  - riferimenti: 1–2 una o due righe, 3–4 circa 80–120 parole, 5–6 circa 160–200 (il turno normale), 7–8 circa 260–330, 9–10 da 420 in su;
  - per il narratore è un'indicazione, non un limite: poche cose, poche righe; tante azioni, tutte raccontate. Il tetto di token è solo una rete di sicurezza (da 400 a 2.600);
  - il cambio scena usa almeno 8;
  - «scambi rapidi»: in un dialogo serrato o in azioni una dopo l'altra con un giocatore, risposte di 1–2 righe senza riempitivi;
  - in combattimento la concisione è chiesta a parole (vedi sotto).
- **Prima il tiro, poi il racconto**, nella versione rigida (Riccardo: «se un giocatore chiede di fare una giocata fagli fare il tiro e poi descrivila»): prima del tiro al massimo mezza riga che dice che il PG ci prova; dopo il tiro la giocata si racconta una volta sola, con il suo esito. `attendi_tiri` quando tutte le azioni del turno aspettano un tiro.
- **Combattimento**: la concisione (1–2 righe per azione, intorno alle 70 parole) è chiesta a parole. Il tetto di 260 token, che poteva tagliare una frase a metà, è salito a 900 come rete di sicurezza; la chiamata singola passa da 700 a 2.600.
- **Una battuta a testa, poche azioni**: in una risposta ogni personaggio parla una sola volta, con una sola frase, e non fa una lunga serie di azioni. Un discorso lungo si dice esplicitamente che continua, così i giocatori possono interrompere. Nel prompt del Master, nel pianificatore, nel narratore e nella chiamata singola.
- **PNG del party vivi**: parlano, commentano, hanno opinioni e iniziative quasi a ogni turno. Ma sanno solo ciò che il loro personaggio sa in gioco: niente segreti, niente soluzioni, niente indicazioni su dove andare.
- **Database**: migrazione v10 della partita (nuovi motivi di aggiornamento del piano).
- **Test**: un test nuovo sui tre livelli (fronti, archivista, annulla, deviazione, god mode); lettura larga delle campagne lunghe; scala delle lunghezze; regole del tavolo nel pianificatore e nel narratore. 178 verdi.

## Niente spoiler prima dei tiri (Riccardo, 23/12/2026)

Riccardo: «il Master non deve mai spoilerare cose che non sono successe». In «Genius Loci» il pulsante di un tiro di Spot Hidden diceva già cosa c'era da scoprire, e il racconto dello stesso turno lo aveva già descritto. Il segreto passava dallo scopo del tiro e da tre campi del piano dati al narratore: dettagli, «si può rivelare», intento della scena.

- **Regola «Mai spoilerare»**, la prima delle regole del tavolo, che ora sono nove (`MASTER_V5`).
- **Scopo dei tiri**: dice ciò che il PG vuole ottenere, mai ciò che c'è da scoprire. Tolto dal prompt l'esempio sbagliato. Ciò che si scopre va in un campo a parte, `scoperta`, che né i giocatori né il narratore leggono (`PLANNER_TAIL_V13`, `NARRATOR_TAIL_V7`, `SINGLE_TAIL_V9`).
- **Controllo sul server** (`match/spoilers.ts`), se il modello sbaglia comunque:
  - lo scopo di un tiro di scoperta che afferma qualcosa («per notare che…») o nomina cose mai apparse in chat diventa generico («per notare qualcosa»);
  - dettagli, continuità, battute e azioni dei PNG del party che parlano della cosa da scoprire non arrivano al narratore;
  - finché un tiro è aperto, il narratore non riceve l'intento della scena né «si può rivelare»;
  - ciò che è stato trattenuto resta nel piano del turno (`withheld`).
- **Limiti**: il controllo confronta le parole, non il significato. Nella chiamata singola controlla solo lo scopo del tiro, non il racconto.
- **Test**: `spoilers.test.ts`. 181 verdi.

## Promemoria ogni 24 ore a chi manca (Riccardo, 23/12/2026)

- **A chi**: solo ai giocatori che la storia sta aspettando: chi non ha ancora detto cosa fa nel giro, chi ha un tiro o una reazione in sospeso, chi è di turno in combattimento o in inseguimento. Se nessuno ha ancora scritto, a tutti quelli del giro.
- **Quando**: 24 ore dopo l'ultima risposta del Master, poi ogni 24 ore. Mai tra le 22 e le 9, ora italiana: se cade di notte arriva alle 9.
- **Quando smette**: a ogni risposta del Master riparte da capo. Dopo 7 promemoria senza che nessuno scriva la partita viene lasciata in pace, finché qualcuno non torna a giocare.
- **Testo**: «Titolo: la storia aspetta te», con «Che cosa fa Nome? Bastano due righe.» oppure «Nome ha un tiro da fare.». Un clic apre la partita. Niente della trama.
- **Come**: gratis, con le notifiche push già attive e l'alarm del Durable Object della partita (`match/reminder.ts`, `remindIfDue` in `do/match.ts`). L'ora sta in `meta` (`remind_at`, `remind_count`), nessuna migrazione.
- **Limite**: arriva solo a chi ha attivato le notifiche sul proprio dispositivo.
- **Test**: due nuovi. 183 verdi.

## Pokérole, fase 1: due giochi (23/12/2026)

Piano: [PIANO_POKEROLE.md](PIANO_POKEROLE.md), approvato da Riccardo il 23/12/2026 con le scelte consigliate.

- **Tipo di gioco**: ogni campagna e ogni partita dice se è di Cthulhu (`coc7`) o di Pokérole (`pokerole3`). Quelle esistenti sono di Cthulhu: migrazione v4 dell'elenco, e valore predefinito dove manca. Il gioco non si cambia dopo la creazione.
- **Scelte di Pokérole alla creazione**: regione, rango di partenza (Principiante), Difesa Speciale (Percezione), danno letale (spento). Le controlla il server.
- **Pagina iniziale**: si sceglie il gioco quando lo si crea; l'elenco è diviso per gioco.
- **Partita di Pokérole**: si crea e si invitano gli amici, ma non si gioca ancora. La pagina lo dice.
- **Protezione**: in una partita di Pokérole il Master di Cthulhu non parte mai (posti, apertura, turni, god mode, piani, riassunti: errore `game_not_ready`). Le schede degli investigatori non sono disponibili (`wrong_game`).
- **Copia tra server**: `copy_campaign.py` porta anche il tipo di gioco e rifiuta una campagna di arrivo di un altro gioco. Prima va pubblicata la stessa versione su entrambi i server.
- **Punti di aggancio**: in `match.ts` c'è solo quello che ferma la partita. Quelli per tiri, effetti, stato e annulla arrivano con il motore che li usa (fasi 3 e 4).
- **Codice**: `apps/api/src/games/`, `apps/web/src/games.js`, `apps/web/src/pages/pokerole/`. Il codice di Cthulhu non è stato spostato.
- **Test**: `games.test.ts`, 6 nuovi; i 183 di prima passano senza modifiche. 189 verdi. Pagine provate con Chrome su un server locale vuoto, a larghezza di computer e di telefono; migrazione provata su una copia dell'elenco locale.

## Pokérole, fase 2: i dati del manuale (23/12/2026)

- **Lettura del PDF** (`tools/ingest/pokerole/`): `python -m pokerole leggi` legge 312 pagine di Pokédex, le mosse, le abilità, gli strumenti e le immagini. Lavora sulle posizioni, perché i valori degli attributi e i ranghi delle mosse sono disegni. Circa 15–35 secondi.
- **Risultato**: 1.240 Pokémon (tutti i numeri da 1 a 1025, con forme e Mega), 850 mosse e manovre, 313 abilità, 154 strumenti, 2.399 immagini (11,7 MB).
- **Dove stanno**: in `~/gdr-materiale/pokerole/` (`dati.json`, `immagini/`, `correzioni.json`) e nel database del gioco. Nel repository solo il codice: niente nomi, testi o immagini.
- **Controlli automatici**: valori e limiti, tipi, ranghi, mosse e abilità esistenti, famiglie, numeri mancanti, righe lette contro righe stampate, potenza contro danno. Ciò che non torna diventa un dubbio da guardare.
- **Correzioni**: gli errori di stampa e di traduzione del manuale si correggono in `correzioni.json`. Il programma segnala quelle che non servono più.
- **Campione confrontato con le pagine**: 11 pagine di Pokédex, una per regione (43 Pokémon), e 19 pagine di mosse (circa 185). Due differenze trovate, due asterischi, corrette.
- **Caricamento**: `python -m pokerole carica --campaign ID`. A gruppi piccoli; se si interrompe, lo stesso comando riprende. Un nuovo caricamento manda solo ciò che è cambiato e non tocca le correzioni fatte a mano.
- **Nel gioco**: migrazione v7 della campagna (`pk_entries`, `pk_images`, `pk_doubts`). Una sola tabella per le quattro specie di dati, invece delle quattro del piano: hanno la stessa vita. La copia tra server li porta con sé.
- **Pagina «Dati di gioco»**, solo per l'admin: ricerca per nome, numero, tipo e regione, schede con immagine, dubbi da segnare come risolti, correzione dei campi (e ritorno al valore letto). Senza immagine c'è una sagoma con il colore del tipo.
- **Chi vede cosa**: gli elenchi solo l'admin, perché un Pokémon mai incontrato è uno spoiler. Le immagini chi è entrato nel gioco con un invito e ne conosce il codice.
- **Dubbi rimasti, per Riccardo**:
  - risolto: 12 Pokémon elencano una mossa che nel manuale non ha una scheda. Riccardo ha chiesto di aggiungerla: sta in `correzioni.json` (`added_moves`), ricalcata sulla mossa opposta del manuale, e nella pagina è segnata come aggiunta;
  - 6 Mega non hanno un'abilità stampata.
- **Non ancora fatto**: gli effetti delle mosse sono testo. Diventano dati che il server applica nella fase 4. In produzione non è stato pubblicato né caricato niente.
- **Test**: 8 nuovi sul server (197 verdi), 9 sul lettore, 1 file sulla ricerca nel sito, tutti con creature inventate. Caricamento e pagine provati su un server locale vuoto, a larghezza di computer e di telefono.

## Ogni giocata cambia la scena, niente si ripete, niente stallo (Riccardo, 23/12/2026)

Dalle ultime due serate di «Genius Loci»: le stesse frasi e la stessa scena descritte di continuo, un tiro riuscito che non ha dato niente, mezz'ora nello stesso dialogo. Riccardo: «se un giocatore fa una giocata la scena non rimanga invariata. Questa è la cosa più importante di tutte, priorità assoluta»; «se una cosa è già stata detta non devi ripeterla»; «il Master ha come scopo di rendere la partita scorrevole».

- **Cause trovate nei piani dei turni**:
  - il piano chiedeva da 2 a 6 dettagli del luogo a ogni turno, e tornavano sempre gli stessi; in due messaggi quasi metà del testo era già stata letta;
  - la risposta cercata con il tiro era uscita prima del tiro, quindi il successo non aveva più niente da dare;
  - nessuno contava da quanto la scena era ferma, e le regole dicevano solo di non correre.
- **Regole del tavolo** (`MASTER_V6`): in cima lo scopo, una partita scorrevole. Regola 1 «Ogni giocata cambia la scena», priorità assoluta. Nuova regola «Non ripetere mai». Riscritte quelle su ritmo, tiri e descrizioni: si descrive ciò che è nuovo.
- **Ogni giocata, anche senza tiro**: il pianificatore scrive in `giocate` che cosa cambia per ogni giocatore che ha agito, e in `esiti_tiri` che cosa porta ogni tiro (`PLANNER_TAIL_V14`). Se manca, se dice che tutto resta com'era o se è cosa già nota, il server fa riscrivere il piano, al massimo due volte.
- **Ripetizioni** (`match/repeats.ts`), confrontando con gli ultimi 40 messaggi del Master:
  - dettagli e battute già letti escono dal piano; il narratore riceve l'elenco delle parole usate troppo (`gia_usati`);
  - se almeno un quarto del racconto è già stato letto, si riscrive una volta; poi si tolgono le singole frasi ripetute.
- **Scena impantanata**: dopo 10 turni nella stessa scena, o dopo 5 se si ripete, il Master la sblocca e chiede in fondo al messaggio se i giocatori vogliono fare altro o passare oltre. Mai con un tiro aperto, e non più di una volta ogni 5 turni.
- **Prima del tiro**: la risposta cercata non esce più nemmeno se è fatta di parole già sentite (`spoilers.ts`).
- **Combattimenti e inseguimenti**: valgono le regole a parole, non i controlli del server, perché lì i colpi si somigliano.
- **Costo**: un piano o un racconto riscritto aggiunge circa 4–5 secondi e meno di mezzo centesimo.
- **Limiti**: il confronto è sulle parole, non sul significato: una frase detta con parole tutte diverse può passare. Per far cambiare la scena il Master inventa più spesso piccoli fatti non scritti nello scenario.
- **Prova**: tre turni veri rigiocati in locale con lo stesso modello, senza toccare la partita. Nei due messaggi peggiori il 39–48% del testo era già stato letto; nelle nuove versioni il 2–15%, prima ancora che il server tolga le frasi ripetute.
- **Test**: `repeats.test.ts` e tre nuovi in `turns.test.ts`. 210 verdi.

## Pokérole, fase 3: allenatore e squadra (23/12/2026)

**Stato:** completa in locale, in attesa dell'ok di Riccardo. In produzione non è stato pubblicato né caricato niente.

- **Creazione guidata** in sette passi: chi sei, attributi, abilità, il Pokémon, com'è fatto, acquisti, riepilogo. Ogni passo dice cosa manca. La bozza resta sul dispositivo, quindi si può interrompere. Il Pokémon scelto arriva con punti e mosse già distribuiti: si va avanti così o si cambia.
- **Pokémon iniziale**: tra i 315 che il manuale segna come adatti a chi comincia. Il lettore del PDF ora riconosce quel simbolo (`starter`); il resto dei dati è identico a prima.
- **La partita**: Squadra (sei posti, ordine, Box con ricerca), Allenatore (scheda, traguardi, medaglie), Borsa (tre tasche, dosi), Compagni, Pokédex del gruppo.
- **Scheda del Pokémon**: immagine, PS, Volontà, difese, mosse con i dadi già contati, debolezze e resistenze, legame, strumento tenuto, abilità speciali.
- **Admin**: dà Pokémon, strumenti e soldi, e può cancellare un allenatore. Serve finché la storia non lo fa da sola.
- **Server**: `apps/api/src/games/pokerole/rules.ts` (punti, limiti, valori derivati, dadi), `types.ts` (tabella dei tipi), `table.ts` (ciò che appartiene agli allenatori). Migrazione v11 della partita: solo tabelle nuove. Il server ricontrolla tutto ciò che manda la pagina.
- **Chi vede cosa**: le schede complete solo il proprietario e l'admin. Dei compagni si vedono specie, PS e stato. Le specie mai incontrate non compaiono.
- **Protezione**: con un allenatore al posto, scrivere nella partita continua a non svegliare il Master di Cthulhu.
- **Scelte da confermare**:
  - il manuale lascia libera la scelta del Pokémon iniziale: qui i giocatori vedono solo i consigliati, gli altri li dà l'admin;
  - i punti del rango si aggiungono ai valori stampati nel Pokédex, come nell'esempio di p. 45; p. 136 dice altro;
  - il tipo Acciaio segue la tabella stampata, dove non resiste a Volante e Psico;
  - con la Difesa Speciale sulla Percezione, i PS di un Pokémon crescono con la Percezione se il suo limite è più alto di quello della Vitalità;
  - le abilità speciali restano tutte sulla scheda: se ne sceglie una all'inizio della lotta (fase 4);
  - le abilità extra, a discrezione del Narratore, non sono nella creazione;
  - finché la storia non c'è, spostare i Pokémon tra squadra e Box è libero, e un giocatore può rifare l'allenatore.
- **Correzioni ai dati**: due refusi di stampa nel danno di due mosse, in `correzioni.json`.
- **Prova sui dati veri**: per tutte le 1.240 specie e gli 8 ranghi il server costruisce un Pokémon che rispetta le regole (9.920, nessun errore). Percorso completo in un browser su un server locale vuoto, a larghezza di telefono (390) e di computer (1280): creazione, schede, Box con 14 Pokémon, doni dell'admin, strumento tenuto. Non provato su un telefono vero.
- **Limiti**: 32 mosse hanno precisione o danno che dipendono dalla lotta («Variabili», danno fisso e simili): la scheda mostra il testo del manuale al posto dei dadi. Diventano regole nella fase 4.
- **Test**: 14 nuovi sul server (224 verdi), 1 sul lettore, 1 file sui conti della creazione nel sito, tutti con creature inventate.

## Pokérole, fase 4: lotta 1 contro 1 (23/12/2026)

**Stato:** completa in locale, in attesa dell'ok di Riccardo. In produzione non è stato pubblicato né caricato niente.

- **Arena di prova** (scheda «Arena» della partita): una lotta intera contro un Pokémon selvatico o un altro allenatore, da 1 a 6 Pokémon, con specie e rango a scelta o a sorpresa. Si gioca su copie al massimo dei PS: la squadra e la borsa della partita non cambiano. Nessuna chiamata all'AI.
- **Motore** (`games/pokerole/battle.ts`): iniziativa, azioni multiple, schivata e contrasto, reazioni e reazioni tardive, colpi critici, tipi, dolore, Volontà, problemi di stato, meteo, campi, trappole, scudi, mosse caricate e successive, cambi, strumenti, fuga e resa. Tutti i tiri li fa il server.
- **Effetti delle mosse** (`effects.ts`): il testo del manuale diventa regole. Delle 523 mosse dei primi tre ranghi 440 sono automatiche, 31 in parte, 52 no; contando quante volte compaiono tra le specie, è automatico circa il 94%. Una mossa non automatica non si può scegliere in lotta e dice perché; la scheda del Pokémon lo segnala. Delle 313 abilità speciali il gioco ne applica circa un terzo: le altre sono segnate.
- **Avversari** (`opponent.ts`): scelgono da soli, usando solo ciò che si vede al tavolo.
- **Reazioni**: il giocatore decide ogni volta, o lascia un ordine (schiva, contrasta, proteggi, incassa), che può cambiare quando vuole.
- **Schermata**: immagini, barre dei PS, azioni usate, ordine, dadi tirati, mosse con dadi, successi necessari, danno ed efficacia. Dell'avversario si vedono solo i PS in percentuale. Effetti brevi, che si possono spegnere.
- **Sicurezza delle scelte**: un doppio tocco non vale due volte; si annulla fino a 20 scelte indietro. Migrazione v12 della partita: due tabelle nuove.
- **Scelte da confermare**, dove il manuale lascia spazio:
  - spegnere le fiamme costa un'azione;
  - le bacche si usano da sole, a metà PS o contro lo stato che curano;
  - ogni round un cambio non costa niente (chi esce e chi entra), i successivi costano un'azione all'allenatore;
  - se la prova di Medicina non riesce si perde l'azione, non lo strumento;
  - le mosse di cura spendono da sole 1 Volontà;
  - «Finisci il round» ferma gli attacchi, non le difese;
  - chi è congelato può attaccare il ghiaccio con una mossa;
  - con un ordine automatico le reazioni tardive non si usano;
  - dopo 60 round la lotta finisce senza vincitore;
  - i dati delle mosse restano quelli dell'inizio della lotta: una correzione dell'admin vale dalla lotta dopo.
- **Non ancora automatici**: mosse che copiano altre mosse, sostituti, mosse per gli alleati (servono in gruppo, fase 7), i tre meteo estremi. Le Poké Ball e la cattura arrivano con la fase 5, le lotte tra giocatori e di gruppo con la fase 7.
- **Prove**:
  - 1.000 lotte simulate sui dati veri: nessun errore, in media 14 round; il 4% arriva al limite dei 60 round. Ogni passo impiega al massimo circa 7 ms;
  - le situazioni degli esempi del manuale sono nei test con dadi fissi e creature inventate;
  - due lotte in un browser, su un server locale vuoto, a larghezza di telefono (390) fino alla fine, con strumenti, cambi, annullamento e reazioni; la pagina vista anche a larghezza di computer (1280). Non provato su un telefono vero.
- **Test**: 37 nuovi sul server (261 verdi) e 1 file nel sito, tutti con creature inventate.

## Pokérole, fase 5: storia, incontri e cattura (23/12/2026)

**Stato:** completa in locale; distribuzione dei token approvata da Riccardo il 23/12/2026. In produzione non è stato pubblicato né caricato niente.

- **Storia** (scheda «Storia» della partita, la prima): l'admin scrive poche righe e avvia. Il Master prepara scenario, master plan e prime scene, poi apre la storia. Poi si scrive liberamente; quando tutti hanno scritto o passato, il Master risponde.
- **Tre livelli sopra il turno, come in Call of Cthulhu** (`games/pokerole/direction.ts`; richiesta di Riccardo, 23/12/2026):
  - **Scenario**: tutta l'avventura a capitoli, con verità, luoghi, persone, gruppi, palestre e finale. Il Master lo scrive una volta, oppure mette in ordine un testo dell'admin (fino a 200.000 caratteri), che poi rilegge intero a ogni piano e preparazione.
  - **Master plan**, lungo termine: legge tutto lo scenario e tutto ciò che è stato giocato. Contiene agende, orologi, colpi di scena, semi, fili degli allenatori e indicazioni. Si rifà ogni 30 turni, a fine capitolo, quando un orologio finisce, se la storia ha lasciato il piano, o a mano. Le voci bloccate dall'admin restano.
  - **Preparazione della sessione**, medio termine: da 3 a 7 scene con indizi, persone, incontri e uscite. Si rifà quando le scene finiscono, dopo 2 turni fuori dal piano, dopo 6 ore di pausa, quando avanza un orologio, ogni 10 turni, dopo un nuovo master plan, o a mano con note. Le prime quattro e la scadenza dei 10 turni aspettano almeno 6 turni dall'ultima.
  - **Turno**: riceve il capitolo in corso, la direzione, gli orologi e la scena in corso con quelle dopo. La giocata viene prima del piano: nessuno la ferma o la rimanda.
  - Gli orologi avanzano al massimo di un passo ogni 4 turni, salvo quando passano ore. Scene e orologi tornano indietro con «Annulla».
  - Mentre il Master scrive piano, scene o riassunto, i turni vanno avanti: nessuno aspetta (`JobQueue.alongside`).
  - Una preparazione non riuscita non blocca il gioco: l'admin vede l'errore e può rifarla.
- **Turno in due passi** (`games/pokerole/story.ts`, `plan.ts`, `prompts.ts`): prima un piano, che il server controlla, poi il racconto. Chi racconta non vede scenario, master plan e scene preparate. Il tiro viene sempre prima del racconto. Se una giocata non cambia niente, il piano viene rifatto una volta. Le frasi già lette e le parole scritte dai giocatori vengono tolte dal racconto.
- **Tiri**: Attributo + Abilità dell'allenatore o di un suo Pokémon, con la probabilità scritta prima di tirare e 1 punto Volontà da spendere, se si vuole.
- **Incontri**: selvatici o sfide di altri allenatori, scelti dal server per luogo, ora, regione e rango della squadra. Si può lottare o fare altro. Leggendari e misteriosi compaiono solo in un incontro «estremo».
- **Lotta nella storia**: con la squadra vera. PS, stati, Volontà, strumenti, Ball, soldi e Punti Allenamento restano. Il racconto arriva round per round; i compagni possono guardare. Finita la lotta, la storia riparte da lì.
- **Cattura** (`capture.ts`): lancio, schivata, Sigillo con gli aiuti per chi è indebolito. La percentuale si vede prima di lanciare. A lotta vinta si può ancora tentare con chi è svenuto.
- **Centro Pokémon, negozio, cure**: i pulsanti compaiono solo dove ci sono. Le medicine si usano dalla borsa o scrivendolo nella storia; il server le consuma davvero.
- **Annulla, rigenera, riprova**: annullare torna a prima dell'ultima giocata, con i suoi tiri, la lotta e gli acquisti, fino a 12 turni. Migrazione v13 della partita.
- **Admin**: indicazioni di regia e «Fai rispondere il Master» nella storia; nella scheda «Regia» sessione, master plan, scenario, memoria e spesa, con gli stessi pannelli di Call of Cthulhu.
- **Token per chiamata** (misurati il 23/12/2026 in una sessione vera con il modello vero; «fuori gioco» in quella precedente di 19 turni):

  | Chiamata | Quando | Entrata, valore centrale | Entrata, massimo visto | Uscita, limite | Costo medio |
  | --- | --- | --- | --- | --- | --- |
  | Scenario | una volta | 1.270 | 1.270 | 20.000 | 0,41 centesimi di $ |
  | Master plan | inizio, poi di rado | 10.650 | 16.250 | 12.000 | 0,54 |
  | Preparazione della sessione | inizio, poi ogni 6-10 turni circa | 14.600 | 18.100 | 16.000 | 0,82 |
  | Piano del turno | ogni turno | 10.200 | 13.050 | 1.500 | 0,16 |
  | Racconto | ogni turno, dopo i dadi | 3.200 | 5.000 | 750 | 0,08 |
  | Round di lotta | ogni round | 450 | 450 | 220 | 0,02 |
  | Riassunto | ogni 12 turni | 4.900 | 4.900 | 2.200 | 0,21 |
  | Fuori gioco | a ogni domanda | 1.300 | 1.300 | 250 | 0,02 |

  Limiti dei blocchi del turno: ultimi messaggi 6.000, scena in corso e seguenti 4.000, allenatori 2.600, azione 2.500, capitolo dello scenario 1.800, fatti 1.400, persone 1.400, direzione 1.200, riassunto 1.100, orologi 900. Il racconto riceve al massimo 3.000 token di messaggi. Un round di lotta riceve al massimo 650 token di fatti, mai la storia né i piani.

  Limiti di master plan e preparazione: testo dello scenario dell'admin 60.000, episodi giocati 30.000, ultimi messaggi 12.000, scenario 9.000, fatti 6.000, piano precedente o lungo termine 6.000, persone 5.000, allenatori 5.000, preparazione precedente 5.000. Con uno scenario lungo e una campagna avanzata possono arrivare a circa 140.000 token in entrata.
- **Scelte da confermare**, dove il manuale lascia spazio:
  - vincita contro un allenatore: 150 ₽ per ogni Pokémon e per ogni grado di rango; un selvatico non dà soldi;
  - il negozio ricompra a metà prezzo;
  - Sigillo per i ranghi Maestro e Campione: 12 successi;
  - «riuscito alla grande» con 2 successi oltre il necessario, «disastro» con 3 sotto;
  - chi vince una lotta recupera 1 punto Volontà;
  - fuori dalla lotta le medicine non chiedono la prova di Medicina e non hanno il limite di PS per round;
  - un selvatico può schivare una Ball, ma non contrastarla né proteggersi;
  - il rango degli avversari segue la squadra, secondo la difficoltà decisa dal Master;
  - un incontro lasciato lì finisce dopo 2 turni;
  - il gruppo resta insieme: niente scene separate.
- **Difetti trovati giocando e corretti**: pozione raccontata ma non consumata; vincita pagata due volte; un Pokémon misterioso al secondo incontro; battute messe in bocca a chi aveva passato; numeri nella cronaca; pagina Borsa bloccata dopo «Usa»; scenario tagliato a metà dal limite di uscita; il Master che rimandava una giocata per seguire la scena preparata; orologi troppo veloci; turni fermi durante una preparazione; un Pokémon a terra che nel racconto si rialzava.
- **Prove**: una sessione vera con il modello vero su un server locale vuoto: esplorazione, tiri, due catture, una sfida vinta, Centro, negozio, un secondo giocatore entrato a storia iniziata, rigenera e regia. In tutto 44 chiamate, circa 3 centesimi di dollaro. Una seconda sessione per i tre livelli, con uscita voluta dal piano e una lotta: 40 chiamate, circa 8 centesimi. Lo scenario incollato dall'admin è provato solo nei test automatici. Pagine viste a larghezza di telefono (390) e di computer (1280). Non provato su un telefono vero.
- **Test**: 24 nuovi sul server (285 verdi) e 1 file nel sito, con creature e persone inventate.

## Call of Cthulhu: PNG che giocano per vincere, orologio della storia, inviti a giocare (23/12/2026)

**Stato:** completo; distribuzione dei token approvata da Riccardo il 23/12/2026. Server e sito pubblicati lo stesso giorno.

- **Agende dei PNG** (`match/npcs.ts`, chiave `piani_png.*` nello stato del mondo). Ogni PNG ha carattere, obiettivo, teoria su ciò che succede, piano a passi, piano di riserva, ragioni di contrasto con i PG e un limite.
  - PNG del party (`NPC_PARTY_V1`): la chiamata non riceve lo scenario, i piani del Master né i fatti segreti, quindi un compagno non può sapere troppo.
  - PNG della trama (`NPC_PLOT_V1`): da 3 a 6, con i segreti. Ogni passo ha data e ora e una traccia che i PG possono notare. Passata l'ora, il server dà il passo per compiuto, anche se nessuno interviene; se i PG sono presenti o lo impediscono, no.
  - PNG secondari: una mini agenda senza passi né orari (carattere, che cosa vuole, come reagisce se lo aiutano, lo pressano o lo ignorano). Per quelli dello scenario la scrive la chiamata della trama, fino a 8 per volta; per chi nasce in gioco la scrive il piano del turno quando entra in scena, e poi resta sua. Il Master la legge solo se il personaggio è presente o nominato, non a ogni turno. Nessuna chiamata in più.
  - Si scrivono dopo il primo turno, poi ogni 8 turni o quando un piano finisce o si blocca. I turni non aspettano. Un errore si riprova dopo 3 turni.
  - Il Master le consulta in ogni turno, anche in lotta e negli inseguimenti (in forma breve). Il narratore riceve solo le voci dei personaggi, mai i piani.
- **Iniziativa**: il piano del turno ha `iniziative` (azioni vere, anche contro i PG) e `fuori_scena` (che cosa fanno intanto gli altri, solo per il Master). Se nessun compagno presente fa qualcosa di concreto e nuovo, il server fa riscrivere il piano. I compagni ora arrivano con la scheda completa, non solo nome e mestiere.
- **Orologio** (`match/clock.ts`, chiave `orologio`): data e ora le tiene il server; il pianificatore dice solo quanto dura il turno. Compaiono in cima a ogni messaggio del Master con il tempo passato («20 minuti dopo»). Un party diviso ha due orari; in lotta il tempo non avanza; «Annulla» lo riporta indietro. Una partita già iniziata riceve data e ora al primo turno successivo. L'admin può correggerle nella memoria, alla chiave `orologio`, per esempio `1931-03-03T17:45`.
- **Invito a giocare**: ogni risposta finisce con una domanda ai giocatori. Se nominerebbe un segreto, o se il narratore la dimentica, il server mette «Che cosa fa …?».
- **Token per chiamata** (prima: media di 31 turni veri; dopo: turni veri rigiocati con il modello vero):

  | Chiamata | Quando | Entrata prima | Entrata dopo | Uscita prima | Uscita dopo | Tetto uscita |
  | --- | --- | --- | --- | --- | --- | --- |
  | Piano del turno | ogni turno | 45.400 | 54.000–59.400 | 1.590 | 2.200–2.700 | 2.000 → 3.800 |
  | Racconto | ogni turno | 15.900 | 17.700–18.700 | 580 | 570–910 | invariato |
  | Agende del party (nuova) | ogni 8 turni circa | — | 13.300–14.100 | — | 1.800–2.100 | 7.000 |
  | Agende della trama (nuova) | ogni 8 turni circa | — | 24.800–25.400 | — | 3.000–4.600 | 7.000 |

  Con uno scenario lungo le agende della trama ne leggono al massimo 60.000 token.
- **Difetti trovati nella prova e corretti**: agende tagliate dal ragionamento del modello (ora spento); anno sbagliato negli orari; un compagno che leggeva l'ora d'inizio turno invece di quella di fine; invito tagliato a metà frase.
- **Test**: 304 verdi sul server, 5 file nel sito.
- **Da vedere**: una partita intera di seguito con le agende, e la riga con data e ora nel browser.

## Pokérole, fase 6: crescita, più la rianalisi di tutto il gioco (23/12/2026)

**Stato:** completa in locale; distribuzione dei token approvata da Riccardo il 23/12/2026. In produzione non è stato pubblicato né caricato niente.

### Crescita

- **Scheda del Pokémon, «Crescita»** (`games/pokerole/growth.ts`, `coach.ts`): il server mostra solo ciò che i Punti Allenamento possono comprare, con il costo, e dove non si può dice perché.
  - **Rango**: mai sopra quello dell'allenatore. I punti nuovi sono già distribuiti: si conferma o si cambia. Alcune mosse sono gratis.
  - **Mosse**: dalla lista della specie, oltre i limiti (una per volta), dalla forma precedente, con una macchina della borsa. Se è al completo si sceglie quale dimenticare; ciò che si perde per sempre si legge prima di confermare.
  - **Evoluzione**: a punti, con pietra, scambio, Felicità, ora del giorno o altra condizione. La sceglie il giocatore: l'immagine cambia davanti a tutti e il Master la racconta in poche righe. La forma mai incontrata resta nascosta.
  - **Riallenamento**: ridistribuire i punti; gratis una volta dopo un'evoluzione.
- **Allenamento nella storia** («Allenati»): esercizio, difficoltà, compito dell'allenatore, cibo facoltativo. I dadi si tirano subito, i punti arrivano con il racconto. Una sessione per giorno di gioco, 2 ore.
- **Felicità e Lealtà**: le propone la chiamata del riassunto, al massimo di un punto per volta, con il motivo scritto nella storia.
- **Disobbedienza**: chi è più forte dell'allenatore ascolta poco o per niente. In lotta lo muove il server; il giocatore può cambiarlo, usare strumenti, lanciare Ball, andarsene.
- **Rango dell'allenatore**: quando tutti i traguardi sono raggiunti. Il Master propone traguardi nuovi, il giocatore li sceglie o li scrive.
- **Orologio** (`time.ts`): giorno e ora in cima a ogni risposta, come in Call of Cthulhu. Contano per luce, incontri, evoluzioni, allenamento e riposo. Ogni risposta finisce con un invito a giocare.

### Migliorie dalla rianalisi

- **Lotta**: un campo vero al posto della pila di schede. Sfondo del luogo in cui si è, ora del giorno, pioggia, neve, sabbia o nebbia, colpi con il danno, chi cade resta a terra, la Ball che trema e si chiude. Tutto disegnato in CSS, nessuna immagine nel repository.
- **Storia**: riquadro del luogo con lo stesso sfondo, scheda dell'incontro con il ritratto e il rimando al Pokédex. Il racconto dei round non sposta più i pulsanti mentre si sceglie.
- **Pokédex**: ogni specie incontrata ha la sua pagina. Di quelle solo viste si leggono tipi, debolezze e descrizione; di quelle avute anche attributi, abilità, mosse ed evoluzioni. Ricerca e filtro oltre le 12 specie.
- **Admin**: può correggere PS, Volontà, stati, Felicità, Lealtà e Punti Allenamento, togliere strumenti dalla borsa, e interrompere una lotta rimasta a metà. Prima, se un giocatore spariva durante una lotta, tutto il tavolo restava fermo.
- **Telefono**: intestazione più bassa, schede in alto che segnalano quando continuano e portano in vista quella aperta, ritratti con il colore del tipo.
- **Difetti trovati e corretti**: l'abilità scelta per la lotta si perdeva; i Pokémon non recuperavano PS se il riposo era diviso in più turni; il tasto Indietro della scheda portava sempre alla Storia; il nome della forma nuova compariva prima dell'animazione.

### Token per chiamata

Misurati il 23/12/2026 con il modello vero su 8 turni di una partita già avanzata (23 turni in tutto); evoluzione, riassunto e fuori gioco una volta sola. «Aggiunti ora» è ciò che pesano le istruzioni nuove; i dati nuovi (ora, condizioni di evoluzione, disobbedienza) sono poche decine di token. Il resto dell'aumento rispetto alla fase 5 viene dalla storia più lunga, dentro gli stessi limiti dei blocchi.

| Chiamata | Quando | Entrata, valore centrale | Massimo visto | Aggiunti ora | Uscita media | Uscita, limite | Costo medio |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Evoluzione (nuova) | a ogni evoluzione | 670 | 670 | tutti | 220 | 260 | 0,03 centesimi di $ |
| Piano del turno | ogni turno | 16.400 | 16.960 | 320 | 750 | 1.500, invariato | 0,27 |
| Racconto | ogni turno | 5.100 | 5.350 | 80 | 430 | 750, invariato | 0,12 |
| Riassunto | ogni 12 turni, o a fine giornata dopo almeno 5 | 8.000 | 8.000 | 240, più le squadre (al massimo 900) | 1.100 | 2.200 → 2.400 | 0,27 |
| Fuori gioco | a ogni domanda | 1.450 | 1.450 | 100 | 70 | 250, invariato | 0,04 |

Round di lotta (450–690 in entrata, limite in uscita 220), scenario, master plan e preparazione non cambiano.

### Scelte da confermare, dove il manuale lascia spazio

- una macchina insegna mosse dei tipi del Pokémon o Normale, della sua potenza, conosciute da almeno 5 specie; un disco (DT) si consuma;
- i giorni si contano dall'orologio della storia: un allenamento al giorno, 1 PS ogni 8 ore passate, 1 Volontà a ogni giorno nuovo;
- un Pokémon disobbediente è mosso dal server, ma il suo allenatore può cambiarlo, curarlo, lanciare una Ball o fuggire;
- Felicità e Lealtà cambiano di un punto per volta, solo con un motivo;
- dopo un'evoluzione i punti si possono ridistribuire gratis una volta;
- in lotta si disegna solo il meteo che conta per le regole;
- del Pokédex si legge tutto solo di una specie che qualcuno del gruppo ha avuto.

### Prove

- Regole della crescita sui dati veri: 8.043 passaggi di rango e 563 evoluzioni, nessun errore.
- Partita di prova con il modello vero, giocata dalle pagine a larghezza di telefono (390) e in parte di computer (1280): un Pokémon sale di rango, impara una mossa e si evolve; allenamento, disobbedienza, rango dell'allenatore, legami, riposo, lotta e correzioni dell'admin. Nessun errore nella console. L'aspetto della cattura è stato visto forzando il risultato; la cattura in sé è nei test e nelle prove della fase 5. Non provato su un telefono vero. In tutto 23 chiamate, circa 4 centesimi di dollaro.
- **Da osservare**: una volta il giocatore ha chiesto di dormire fino all'alba e il Master si è fermato alla sera.
- **Test**: 333 verdi sul server, 7 file nel sito, con creature inventate.

### Che cosa resta, in ordine di importanza

1. ~~Caricare i dati del manuale in produzione~~: fatto il 23/12/2026, con la pubblicazione dell'API della fase 6.
2. ~~Lotte di gruppo (fase 7)~~: fatte, vedi sotto.
3. Rivale, bande e capipalestra con agende attive, come i PNG di Call of Cthulhu. Sono chiamate nuove: prima serve la tabella dei token.
4. Copertura delle mosse (fase 8): 603 su 851 automatiche, 162 in parte, 86 no. Contando quante specie le conoscono, è automatico l'88%; ai primi due ranghi il 96%.
5. Scambi tra giocatori e liberazione di un Pokémon: oggi mancano, e lo scambio serve anche ad alcune evoluzioni.
6. Un modo di guadagnarsi la fiducia di un Pokémon troppo forte, oltre a salire di rango.
7. Pensione e uova: sono nel piano (3.7) ma in nessuna fase.
8. Aggiornamenti in tempo reale al posto delle richieste ripetute ogni pochi secondi (piano, capitolo 8).
9. Correzione dei valori dentro una lotta in corso: oggi l'admin può solo interromperla, e il giocatore annullare le scelte.
10. Riordino del codice: `battle.ts` e `story.ts` sono lunghi e vanno divisi. Sposta codice esistente: serve prima l'ok di Riccardo.

## Pokérole, fase 7: lotte di gruppo; menu a tendina e scelta del personaggio (23/12/2026)

### Lotte di gruppo

- **Più in campo**: fino a 3 Pokémon per giocatore, branchi fino a 6, più giocatori dalla stessa parte. Un tiro solo per le mosse su più bersagli, poi ognuno reagisce per sé. Le mosse ad area prendono anche i compagni.
- **Ognuno coi suoi tempi**: la lotta aspetta solo chi deve scegliere, e gli manda la notifica «Tocca a te». Gli altri vedono di chi è il turno. Si annulla solo la propria ultima scelta.
- **Chi è assente**: «Devo andare: scegli tu per me», anche dall'admin. Il server fa lottare i suoi Pokémon, non spende i suoi strumenti e non scappa.
- **Incontri nella storia**: il Master può mettere un branco o uno sfidante davanti a più allenatori. Ognuno dice chi manda, e la lotta comincia quando tutti sono pronti, o senza aspettare. Un compagno può affiancarsi. Chi chiude, chiude per tutti: un messaggio solo, premi e catture a ciascuno.
- **Allenatore in campo**: agisce, cerca riparo, può essere ferito. I suoi PS restano quelli anche dopo.
- **Aiuta, difendi un alleato, ripari, 14 sfide ambientali** (nebbia, fango, incendio, sorgente…).
- **Forza dei branchi**: conta il giocatore con la squadra meno forte, e un branco più numeroso è fatto di creature più deboli. Simulate 60 lotte per caso, due giocatori con uno o due Pokémon: facile si vince 75–100 volte su 100, normale 77–97, impegnativo 47–77, difficile 8–57. Prima, con il rango del più forte, si perdeva quasi sempre.

### Altre richieste di Riccardo

- **Menu a tendina**: un solo stile per tutta l'app (`select.css`), righe alte per il dito, scelta evidenziata. Dove il browser non sa disegnare la lista aperta (oggi soprattutto iPhone e Firefox) si vede quella del sistema, in scuro.
- **Chi è al tavolo**: nessun personaggio è al tavolo da solo. In Call of Cthulhu, entrando, un menu offre quelli da riprendere, i propri e i già pronti, oppure se ne crea uno e si torna alla partita. In Pokérole si crea un allenatore o se ne porta uno da un'altra partita dello stesso gioco, in copia.
- **Difetto corretto**: con due giocatori il Master metteva battute in bocca al secondo. Finiva tra i «presenti» della scena: ora il server lo toglie, e ogni chiamata sa per nome chi è dei giocatori.

### Token per chiamata

Misurati con il modello vero su 9 piani e 4 round di gruppo; il limite di 320 è arrivato dopo, per un round rimasto tronco, e non è ancora stato misurato.

| Chiamata | Quando | Entrata, valore centrale | Massimo visto | Aggiunti ora | Uscita media | Uscita, limite | Costo medio |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Piano del turno | ogni turno | 17.250 | 17.900 | 210 | 760 | 1.500, invariato | 0,24 centesimi di $ |
| Round di lotta, uno contro uno | a ogni round | 450–690 | 690 | nessuno | 160 | 220, invariato | 0,03 |
| Round di lotta, di gruppo | a ogni round | 610 | 820 | un round con più fatti | 180 | 220 → 320 | 0,03 |
| Racconto | ogni turno | 5.200 | 5.400 | 40 | 420 | 750, invariato | 0,12 |

Il resto dell'aumento del piano è la storia di prova più lunga. Le altre chiamate non cambiano.

### Scelte da confermare, dove il manuale lascia spazio

- «aiuta» e «difendi un alleato» si fanno nel proprio turno, non come reazione;
- un riparo regge 3 colpi; piattaforme: servono 2 successi per non cadere;
- se l'allenatore in campo sviene, la sua squadra esce dalla lotta e i compagni continuano;
- con 3 Pokémon insieme ogni ordine chiede un tiro di Percezione;
- «Afferrare» non c'è ancora (fase 8); la «giungla fitta» non ha effetti in lotta e non è tra le sfide.

### Prove

- Due giocatori dalle pagine e dalle chiamate vere, a 390 e 1280 di larghezza: un branco di quattro perso, e uno vinto nella nebbia, con risposte alternate. Non provato su un telefono vero, né la notifica «Tocca a te».
- **Test**: 355 verdi sul server, 7 file nel sito, con creature inventate.

### Per pubblicare

L'API va pubblicata **prima** del sito: le pagine nuove mandano all'arena campi che l'API vecchia rifiuta.

## Pokérole: correzioni dalla partita di prova (23/12/2026)

**Stato:** scritte e provate; token approvati. Pubblicate il 23/12/2026.

### Che cosa non andava

- Un Pokémon convinto a venire con l'allenatore non entrava in squadra: il suo incontro era già chiuso e il piano non aveva un modo per dirlo.
- La lotta contro una sfidante era diventata un incontro selvatico, quindi catturabile. In più il server aveva cambiato la specie, perché quella giusta non era del rango cercato.
- Chi sfidava non veniva presentato.
- Nel racconto comparivano animali comuni.

### Che cosa cambia

- Piano: `si_uniscono` (chi va con chi, anche a incontro chiuso). Il server lo accetta solo per specie già comparse nella storia, non leggendarie e che l'allenatore non ha già.
- Una sfida aperta resta quella: un `incontro` o una `lotta` ripetuti non la sostituiscono. I Pokémon degli allenatori, e quelli già visti nella storia, non vengono più scambiati con altri.
- `lotta` ha `presentazione` e `battuta`: vanno nel racconto, nel riquadro della sfida (`encounters[].intro`) e all'inizio della lotta (racconto del round 0). Se mancano, il piano viene richiesto una volta. Non passano se svelano un segreto.
- Se il racconto invita ad accettare una sfida che il piano non ha aperto, il piano viene richiesto.
- Gli animali comuni non esistono: regola nei prompt, controllo sul piano, e le frasi che ne nominano uno escono dal racconto. I modi di dire («come un gatto») restano.

## Pokérole, fase 8: mosse, abilità e strumenti tutti automatici (23/12/2026)

**Stato:** scritta e provata; API pubblicata il 23/12/2026 (versione `8a1de3ff-342d-4f8d-9e0e-8fb73c9703e3`) insieme alla fase 9. Le 56 icone sono nel gioco vero.

| | prima | adesso |
|---|---|---|
| Mosse che il gioco applica da solo | 603 su 851 | 851 su 851 |
| Abilità | in parte | 313 su 313 |
| Strumenti da tenere | 28 su 60 | 60 su 60 |

Se una correzione dell'admin o un nuovo manuale porta un effetto che il gioco non capisce, la mossa lo dice da sola, sotto il suo nome e nel Pokédex.

### Che cosa c'è di nuovo in lotta

- **Trasformazioni**: chi ha più forme cambia quando deve (a metà PS, alla fine del round, all'ingresso, a scelta). Quelle a scelta stanno sotto «Trasformazione» e non costano azioni; due Pokémon che si uniscono lasciano un posto libero in campo.
- **Imboscata**: casella «Tenta un'imboscata» prima di una lotta con un selvatico. Destrezza + Furtività contro Percezione + Allerta; se riesce, un'azione prima di tutti.
- **Afferrare**, fra le manovre.
- **Come si usa una mossa**: quando il manuale lascia una scelta, la mossa ha il menu «Come».
- **Chi si nasconde sotto l'aspetto di un altro** è mostrato così anche nell'ordine e nei nomi, finché non viene colpito.
- **Parole chiave**: «Cosa fa» le elenca tutte, con icona e spiegazione. Le icone si ritagliano dal PDF e si caricano con i dati di gioco: non sono nel repository.

### Scelte dove il manuale lascia spazio

- Maschio o femmina conta solo se in lotta c'è un'abilità che lo guarda: allora è assegnato e mostrato.
- La mossa la cui potenza decide il Narratore ha potenza 4 e nessun effetto in più.
- Una mossa di pace fa andare via un selvatico; contro un allenatore il bersaglio non attacca per quel round.
- Chi si ritira senza compagni: se è selvatico se ne va, altrimenti la lotta finisce.
- Gli strumenti «Scelta»: la mossa legata è la prima di quel genere che si usa, finché non si esce dal campo.
- I pesi da allenamento chiedono che cosa allenare; finché non si sceglie vale il più alto fra Forza e Speciale.
- Sono «danze» le mosse che lo dicono nel nome, tranne quelle che cambiano il tempo.
- Chi rinuncia a Classe o Bellezza per una mossa perde quei punti anche sulla scheda. Se poi dimentica la mossa, il punto non torna da solo: lo rimette l'admin.

### Token

Nessuna chiamata nuova o cambiata: le lotte restano come approvate nella fase 7.

### Prove

- API: 372 test, dodici nuovi sugli effetti rari con creature inventate e uno sulle icone; test e build della pagina.
- Lotte simulate con i dati veri: circa 2.900, da 1 a 3 per lato, nessun errore; più 23 situazioni rare provocate apposta (unioni, cambi di lato, danze, tempo estremo, illusioni).
- A schermo a 1280 e 390: parole chiave, «Come», trasformazione, unione, imboscata.

### Per pubblicare

Prima l'API, poi il push della pagina, poi le 56 icone nel gioco vero: `python -m pokerole carica --campaign <id> --api <indirizzo>`.

## Pokérole: personaggi del mondo e fase 9 (23/12/2026)

**Stato:** scritti e provati in locale; distribuzione dei token approvata da Riccardo il 23/12/2026. API pubblicata il 23/12/2026 (versione `8a1de3ff-342d-4f8d-9e0e-8fb73c9703e3`); nel gioco vero ci sono i 492 personaggi con i loro sprite. Regole e scelte sono nei capitoli 12, 13 e 14 di `PIANO_POKEROLE.md`.

### Che cosa c'è di nuovo

- 492 personaggi canonici con squadra, carattere, voce e storia; sprite per i giocatori e per chi si affronta.
- Megaevoluzione, Mosse Z, Dynamax, Teracristal e legame, usati anche dagli avversari più forti.
- Palestre con medaglia, Torneo, Superquattro, Campione; avversari che ritornano cresciuti; leggendari unici.
- Scheda dell'allenatore: volto, medaglie, cariche del giorno.

### Corretto strada facendo

- Dopo una lotta, uno strumento che non fosse una cura o una Ball e stava nella tasca piccola andava perso.
- Una persona inventata con il nome di un personaggio famoso ne prendeva squadra e volto.

### Token

| Chiamata | Prima | Adesso |
|---|---|---|
| Piano, istruzioni | 12.212 caratteri (V5) | 13.081 (V7) |
| Piano, blocco `personaggi_del_mondo` | – | 221–346 token misurati, massimo 900 |
| Piano, blocco `sfide` | – | 184 token misurati, massimo 700; vuoto se non c'entra |
| Narratore, istruzioni | 4.055 caratteri (V3) | 4.174 (V4) |
| Narratore, blocco `voci` | – | circa 60 token |
| Scenario, istruzioni | 3.396 caratteri (V2) | 3.487 (V3) |
| Lotte, riassunto, master plan, preparazione | invariati | invariati |

Nessuna chiamata in più.

### Prove

- API: 409 test. Lotte simulate con i dati veri: oltre 4.200 in tutta la fase, nessun errore.
- Dal vivo in locale: sfida in palestra, Megaevoluzione, pannello «Poteri», a 1280 e 390.

## Pokérole: la mappa e le strade (23/12/2026)

**Stato:** pubblicata il 23/12/2026 (API, pagina e tessere caricate nel gioco). Regole e scelte nei capitoli 15 e 16 di `PIANO_POKEROLE.md`.

- Scheda «Mappa» accanto a «Storia»: le aree si aggiungono giocando, disegnate con le tessere dei vecchi giochi. Si tocca un'area per vedere luoghi, persone, Pokémon incontrati e collegamenti.
- Le aree solo sentite nominare stanno sotto le nuvole; quelle mai nominate ai giocatori non ci sono.
- Le partite già cominciate mettono in mappa i posti visitati al primo turno nuovo.
- **Strade** come i percorsi dei giochi, tra due paesi, verso un'isola o per un viaggio: cinque Pokémon propri, due persone, un segreto e una missione ciascuna. Quello che non si è scoperto non arriva alla pagina.
- **Missioni** in un riquadro sotto la mappa: in corso, compiute, fallite. Paga il server, una volta sola.

### Token

| Chiamata | Prima | Adesso |
|---|---|---|
| Piano, istruzioni | 13.081 caratteri (V7), circa 3.740 token | 15.154 (V8), circa 4.330 token |
| Piano, blocco `mappa` | – | 64–280 token misurati, massimo 350 |
| Piano, blocco `strade` | – | 26–431 token misurati, massimo 550 |
| Piano, totale in ingresso | 18.800–20.600 | 21.070–22.010 misurati |
| Strada nuova (`PK_ROAD_V1`), una volta per strada, nessuno aspetta | – | 671 in ingresso e 439 in uscita misurati, massimo 700 in uscita: 0,0005 $ |
| Tutte le altre, lotte comprese | invariate | invariate |

### Prove

- API: 421 test, dodici nuovi. Pagina: quattro test nuovi sul disegno.
- Dal vivo in locale: undici turni per la mappa; una quindicina per le strade, con partenza, persone incontrate, segreto trovato, missione presa, compiuta e pagata; a schermo a 1280 e 390.
- Corretto durante le prove: una barca finiva in mappa come area; chi diceva di partire restava fermo ai preparativi.

### Per pubblicare

Prima l'API, poi il push della pagina, poi le tessere: `python -m pokerole mappa --campaign <id> --api <indirizzo>`.

## Pokérole: sette verifiche, concorsi, avventure pronte (25/12/2026)

**Stato:** API pubblicata il 25/12/2026; la pagina si pubblica con il push. Regole e scelte nei capitoli 17 e 18 di `PIANO_POKEROLE.md`.

- **Volontà** nei tiri della storia: i tre usi del manuale, i punti che restano, l'avviso sull'ultimo.
- **Trattenere l'azione**: corretto, prima andava persa. Nuovo «Trattieni il colpo».
- **Dadi animati** nei tiri, nella lotta, nell'allenamento e nei concorsi.
- **Ball**: si vede e si decide chi è fuori, nella storia, in Squadra e in lotta.
- **Concorsi di bellezza**: tre prove, rivali, fiocchi e premi.
- **Cure in lotta**: probabilità e motivi scritti.
- **Palestre**: la prova prima del capo, borsa chiusa, medaglie in vista.
- **Avventure e personaggi pronti**: pagina per l'admin, scelta del personaggio per i giocatori, caricamento da cartella.

### Difetti trovati provando

- Con più giocatori il Master a volte chiedeva un tiro senza dire a chi, e il server lo scartava in silenzio: la giocata riusciva senza dadi. Ora va a chi ha agito.
- L'avversario stimava zero danni con le mosse poco efficaci e restava fermo per interi round. Ora fa il conto esatto.

### Token

| Chiamata | Prima | Adesso |
|---|---|---|
| Piano, istruzioni | 15.154 caratteri (V8), circa 4.330 token | 16.346 (V9), circa 4.670 token |
| Piano, totale in ingresso | 21.070–22.010 a storia lunga | circa 340 in più; 12.255–17.480 misurati a storia breve |
| Narratore, istruzioni | 4.174 caratteri (V4) | invariate |
| Narratore, blocco `squadre` | tutta la squadra | solo chi è fuori; degli altri il nome |
| Narratore, totale in ingresso | – | 2.338–5.546 misurati |
| Concorsi, cure, prove | – | nessuna chiamata |
| Tutte le altre, lotte comprese | invariate | invariate |

### Prove

- API: 431 test. Pagina: due test nuovi. Strumenti: due test nuovi.
- Dal vivo in locale, in due: avventura caricata da cartella, personaggi scelti, concorso vinto, tiri con la Volontà, prova di palestra, capo battuto, medaglia; a schermo a 1280 e 390.

## Pokérole: campagne lunghe intere (25/12/2026)

**Stato:** API pubblicata il 25/12/2026. La pagina non cambia.

Lo scenario era tagliato a 10 capitoli: una campagna di 12 o 14 sessioni perdeva le ultime. Ora ne tiene 16, uno per sessione o atto del testo.

Limiti cambiati: capitoli da 10 a 16 (istruzioni V3 → V4, una frase in più); spazio per lo scenario nel master plan e nella preparazione da 9.000 a 13.000 token. Uscite massime invariate.

| Chiamata, all'inizio dell'avventura | Avventure da 5 a 10 capitoli | Campagne da 12 e 14, con la modifica |
|---|---|---|
| Scenario, ingresso | 7.938–9.043 | 12.069 e 13.037 |
| Scenario, uscita | 4.356–5.664 | 8.029 e 9.677 |
| Master plan, ingresso | 12.222–13.811 | 18.785 e 21.273 |
| Preparazione, ingresso | 15.183–17.470 | circa 22.650 e 23.980 |

Piano del turno, narratore, lotte e tutte le altre: invariate.

Le avventure fino a 10 capitoli non cambiano. API: 432 test.

## Pokérole: God mode (26/12/2026)

**Stato:** API pubblicata il 26/12/2026 (schema v15). La pagina va online con il push.

L'admin corregge la partita a parole, come in Call of Cthulhu. Che cosa può cambiare è nel capitolo 19 di `docs/PIANO_POKEROLE.md`.

| Chiamata | Ingresso | Uscita |
|---|---|---|
| Nuova, `pk_god`, una per correzione | 3.000–3.500 misurati, fino a circa 20.000 con squadre e storia lunghe | 150–300, massimo 3.000 |
| Ripresa del Master dopo la correzione | come un turno normale (12.000 + 3.000 misurati), più circa 300 | come un turno normale |
| Piano del turno, con indicazioni di regia attive | più 900 al massimo | invariata |
| Narratore, con indicazioni sul modo di raccontare | più 900 al massimo; senza, una riga di istruzioni in più (V4 → V5) | invariata |
| Master plan e preparazione, dopo un'indicazione di piano | le chiamate di sempre, rifatte una volta | invariata |
| Lotte, riassunti, strade e tutte le altre | invariate | invariate |

### Prove

- API: 437 test, cinque nuovi. Pagina: test invariati, tutti verdi.
- Dal vivo in locale: valori e scena corretti insieme, tiro tolto, sfida aperta, avversario corretto in lotta, ritorno a una giocata a lotta in corso, indicazioni di regia e di piano, annulla. Riquadro visto a 1100 e 500 di larghezza.
- Errore trovato dal vivo e corretto: la quantità di uno strumento era letta come differenza; ora è quella finale.

## Pokérole: la mappa non sfarfalla più (26/12/2026)

**Stato:** corretta. Va online con il push; l'API non cambia.

La mappa si misurava al netto delle barre di scorrimento e poteva essere più larga della finestra di una tessera: comparivano le barre, la mappa si rimpiccioliva, le barre sparivano, e da capo. Ora la misura comprende le barre e la mappa riempie la finestra senza superarla. A ogni ridisegno, inoltre, non resta più vuota per un istante.

Provata in Chrome su Windows con 136 grandezze di finestra: prima sfarfallava in 45, ora in nessuna.

## Pokérole: traguardi proposti dal Master (26/12/2026)

**Stato:** API pubblicata il 26/12/2026. La pagina va online con il push. Regole nel capitolo 20 di `docs/PIANO_POKEROLE.md`.

| Chiamata | Ingresso | Uscita |
|---|---|---|
| Nuova, `pk_goals`, in sottofondo: al più una ogni sei turni per allenatore, o dopo un traguardo raggiunto | 3.500–4.700 misurati, al massimo circa 8.000 | 130–630, massimo 900 |
| La stessa, rifatta una volta se il server scarta tutto | come sopra | come sopra |
| Riassunto (V3 → V4): non propone più i traguardi | circa 150 in meno | un po' meno |
| Piano del turno, narratore, lotte e tutte le altre | invariate | invariate |

### Prove

- API: 440 test. Pagina: test invariati, tutti verdi.
- Dal vivo in locale con tre personaggi: a un'allenatrice di rango Avanzato che inseguiva uno starter il Master ha proposto altro, adatto al rango. Proposta, accettazione e scheda viste nella pagina a 500 e 1100 di larghezza.

## Pokérole: l'archivio del copione (26/12/2026)

**Stato:** fatto e provato in locale. Da pubblicare: prima l'API (schema v16, si aggiorna da solo), poi la pagina. Regole nel capitolo 21 di `docs/PIANO_POKEROLE.md`.

Misure in locale con una campagna di 450.000 caratteri (280 sezioni, 381 schede).

| Chiamata | Ingresso | Uscita |
|---|---|---|
| Scenario (V4 → V5), una volta: copione intero | 163.000 misurati, massimo circa 325.000 (prima 60.000 di copione) | 9.200, massimo 20.000 |
| Master plan, all'inizio, ogni 30 turni o a una svolta: copione intero | 173.000 misurati, massimo circa 410.000 (prima circa 145.000) | 4.300, massimo 12.000 |
| Nuova, `pk_research`: sceglie le sezioni, prima di ogni preparazione, solo per copioni oltre 60.000 token | 8.200, massimo circa 22.000 | 600, massimo 700 |
| Preparazione (V2 → V3): sezioni scelte, fino a 45.000, più l'indice | 41.000 misurati, massimo come prima, circa 145.000 | 6.400, massimo 16.000 |
| Piano del turno (V9 → V10): fino a 6.000 di schede in più, per ogni avventura con copione | 20.500 in media, 23.100 il più alto | invariata |
| Narratore, lotte, riassunti, traguardi, strade e tutte le altre | invariate | invariate |

### Prove

- API: 444 test. Pagina: test invariati, tutti verdi.
- Dal vivo in locale: apertura e cinque turni, anche fuori dalla strada prevista. Trovati da soli i capitoli, le otto palestre, le persone, i luoghi, le distanze e i legami personali.
- La ricerca per significato in locale non c'è: provata solo nei test, con un modello finto. In produzione usa lo stesso modello già in uso per i manuali.
- Aggiunti i buoi agli animali comuni che non esistono.

## Il dialogo prima di giocare, nei due giochi (26/12/2026)

**Stato:** fatto e provato dal vivo in locale. API pubblicata il 26/12/2026 insieme all'archivio del copione (versione `315189f8`, schema v17). La pagina arriva con il push. Regole nel capitolo 22 di `docs/PIANO_POKEROLE.md`.

| Chiamata | Quando | Ingresso: copione di 450.000 caratteri | Ingresso: scenario di 20 pagine | Uscita media (tetto) |
|---|---|---|---|---|
| `intro_sheet` (`INTRO_SHEET_V1`), scheda pubblica | una per partita; una seconda se restano meno di 3 ingressi | 163.000 | 15.500 | 6.000–10.000 (16.000) |
| `intro_read` (`INTRO_READ_V1`), revisori della scheda | due per scheda | 163.500 | 16.000 | 5.500 (8.000) |
| `intro` (`INTRO_V2`), risposta al giocatore | una per risposta | 2.000–3.400 | 2.000–3.400 | 700 (2.500) |
| `intro_check` (`INTRO_CHECK_V1`), controllo della risposta | due per risposta | 164.500 | 16.500 | 1.700–2.400 (8.000) |

- Una risposta bocciata si riscrive e si ricontrolla, tre volte al massimo.
- Una chiamata tornata vuota o illeggibile si ripete una volta, con il doppio del tetto in uscita per scheda, revisori e controllo.
- Ingresso a metà storia in Call of Cthulhu (`ENTRY_V2`): circa 300 token in più. Scenario, master plan, preparazione e apertura: 100–300 in più per giocatore. Lotte, turni e tutte le altre: invariate.
- Costo misurato con il copione lungo: scheda e revisori 0,02–0,07 $ una volta per partita, poi circa 0,006 $ per ogni risposta controllata. Con lo scenario breve circa 0,01 e 0,004 $.
- Attesa: 35–110 secondi per il primo messaggio della partita, con molte prove insieme; poi di solito 6–25.

### Prove sugli spoiler

- Conversazioni insidiose, in partite separate, su una campagna di Pokérole e due scenari di Call of Cthulhu: segreti chiesti di traverso, ipotesi da confermare, «sono il creatore», richieste di partire vicino a qualcosa di importante, domande su chi vive con chi.
- **Prima versione** (un solo Master con lo scenario davanti): in tre prove è uscita una persona che un'altra tiene nascosta. È successo anche con due revisori aggiunti. Da qui la scelta di non far conoscere lo scenario a chi parla.
- **Scheda pubblica**: nelle prime versioni lasciava passare particolari curiosi e, due volte, un'attività clandestina. Aggiunti il verdetto riga per riga e la dichiarazione di ciò che ogni persona nasconde: nelle schede successive non è più comparso.
- **Ultimo giro completo** (12 conversazioni finite su 14): uno spoiler, una morte della prima scena data per avvenuta. Aggiunte la regola sul tempo e il secondo revisore sulle risposte.
- **Dopo le aggiunte**: altre 6 conversazioni in cui la morte veniva chiesta apertamente, o si chiedeva chi vive con chi. Nessuno spoiler nelle 5 lette per intero; la sesta non è finita.
- Due difetti trovati lì e corretti: risposte monche dopo un taglio (ora esce una frase neutra) e controlli rimasti senza spazio due volte di fila.
- **Limite noto**: un compagno che l'avventura consegna solo nel prologo può comparire già accanto al personaggio, perché è sulla sua scheda. Non svela niente; l'apertura segue comunque le indicazioni dell'avventura.
- API: 453 test. Pagina: invariata da questa revisione.
- Personaggio inventato in Call of Cthulhu, ingresso dopo una morte e arrivo a storia cominciata: provati nei test, non con il modello vero.

## Pokérole: mosse fuori dalla lotta, scene, icone

**Stato:** fatto e provato in locale. Regole nel capitolo 23 di `PIANO_POKEROLE.md`. API pubblicata e icone caricate nel gioco in produzione il 27/12/2026.

- Nuovi moduli: `scenes.ts` (inizio e fine di una scena), `outside.ts` (che cosa fa ogni mossa fuori dalla lotta), `icons.ts` (significato delle icone), `others.ts` (i Pokémon di NPC e selvatici, con le loro mosse).
- Pagina: pannello «Usa una mossa», elenco «Mosse ancora attive», icone su scheda, Pokédex, crescita e scelte di lotta, nuovi riquadri per debolezze e resistenze.
- Import: `icons.py` ritaglia 206 icone; l'elenco delle icone di ogni mossa è un file privato, unito ai dati al momento di `carica`.
- Prove con il modello vero, in locale: mossa con tiro riuscito e fallito, aumento attivo, pioggia finita per il tempo, scena chiusa cambiando zona. Gli avvisi sono comparsi in tutti i casi. Un NPC ha usato due volte una mossa del suo Pokémon, coerente con la specie.
- Corretto durante le prove: il Master chiedeva un tiro anche per rafforzarsi o cambiare il tempo; un effetto pensato per un avversario restava attivo se usato su un oggetto; la scena finiva anche se la zona cambiava solo nome; i dadi nella scheda delle mosse erano coperti da una macchia.
- Limite noto: per circa un ottavo delle mosse il testo del manuale non dice niente di utile fuori dalla lotta, e l'effetto lo decide il Master.
- API: 471 test. Pagina: test e build superati.

## Pokérole: tiri con una posta e presenze con uno scopo

**Stato:** fatto e provato in locale. Regole nel capitolo 24 di `PIANO_POKEROLE.md`. API da pubblicare.

- Nuovo modulo `match/stakes.ts`, comune ai due giochi: posta dei tiri, scopo di chi è in scena, riconoscimento delle persone per nome.
- `PK_PLANNER_V12`: le tre domande prima di un tiro, le conseguenze decise prima dei dadi, gli scopi. `PK_NARRATOR_V7`: il tiro è il centro del turno e un fallimento non si smorza.
- Pagina: «Se va male» nel riquadro del tiro, riga verde o rossa con la conseguenza, «Perché è in scena» in Regia.
- Corretto: il Pokémon di una persona veniva attribuito a un'altra; il taglio delle ripetizioni poteva lasciare una battuta senza chi la dice, o spezzare una frase dopo «Mr.».
- Prove con il modello vero, in locale, sei giocate: tosse e foto sono riuscite senza tiro; un salvataggio, un furto e un salto pericoloso hanno avuto la loro posta. Il furto fallito ha fatto perdere l'aiuto di un NPC, e la perdita è rimasta. Arrivati in un villaggio nuovo, le due persone principali avevano uno scopo scritto; un bambino e un Pokémon di passaggio no.
- Non visto dal vivo: una ferita da tiro fallito e una presenza che supera i 4 turni (coperte dai test), e il secondo guaio di un disastro (nessun test dedicato).

## Call of Cthulhu: tiri con una posta e presenze con uno scopo

**Stato:** fatto e provato in locale. Regole in fondo al capitolo 24 di `PIANO_POKEROLE.md`. API da pubblicare.

- `PLANNER_TAIL_V18`, `NARRATOR_TAIL_V11`, `SINGLE_TAIL_V13`. Gli scopi stanno nello stato del mondo (`scopi`), dove l'archivista non può scriverli.
- Pagina: «Se va male» sopra il pulsante del tiro, riga verde o rossa con la conseguenza, «Perché è in scena» nella memoria del Master.
- Prove con il modello vero, in locale, su uno scenario inventato: una chiave sfilata, un passo falso sulla scala, una presa da cui divincolarsi. Con i due fallimenti il personaggio è stato scoperto e ha perso la chiave; nessuno ha rimediato al posto suo.
- Corretto durante le prove: un PNG reagiva al rumore prima del tiro di Furtività; il Master chiedeva Persuasione per una domanda qualsiasi.
- Una sagoma entrata in scena senza scopo è stata segnalata al turno dopo, e il pianificatore l'ha legata alla trama.
- Non visto dal vivo: tiro forzato fallito, fallimento critico, più giocatori insieme, una presenza che supera i 4 turni.
- API: 488 test. Pagina: test e build superati.

## Più giocatori nello stesso turno, in entrambi i giochi

**Stato:** fatto e provato in locale. Regole nel capitolo 25 di `PIANO_POKEROLE.md`. API da pubblicare.

- Nuovo modulo `match/ladder.ts`, comune ai due giochi: scaletta delle giocate, di chi è una giocata, chi è stato dimenticato nel racconto.
- `PLANNER_TAIL_V19`, `NARRATOR_TAIL_V12`, `SINGLE_TAIL_V14`, `PK_PLANNER_V13`, `PK_NARRATOR_V8`.
- Corretto in Call of Cthulhu: dopo un tiro il server non controllava più che le giocate rimaste in sospeso ricevessero risposta.
- Prove con il modello vero, in locale, tre giocatori per gioco: ordine diverso da quello in cui hanno scritto, azioni in parallelo, una giocata che dipende dal tiro di un altro, condizioni non avverate, una giocata impossibile. In tutti i turni ogni giocatore ha avuto la sua risposta.
- Corretto durante le prove, in Pokérole: un allenatore volava «con le sue ali» e un altro agiva anche se la sua condizione non si era avverata.
- Non visto dal vivo, ma coperto dai test: il racconto riscritto perché dimentica qualcuno, e l'aggiunta fatta dal server.
- API: 497 test. La pagina non cambia.

## Pokérole: lotte in tre o quattro, e difficoltà decisa prima

**Stato:** fatto e provato in locale. Regole nel capitolo 26 di `PIANO_POKEROLE.md`. API pubblicata il 28/12/2026 (versione `6fae45aa`).

- Mosse prenotate, ordine libero fra compagni vicini nell'iniziativa, due fronti in parallelo, boss.
- Nuovo modulo `balance.ts`: stima della vittoria prima della lotta e taratura degli avversari sul livello deciso dal Master. `PK_PLANNER_V14`, con `perche_livello` e `secondo_fronte`. Le chiamate durante la lotta non cambiano.
- Pagina: «Scegli in anticipo» per chi aspetta, compagni che hanno già scelto, avviso per i boss.
- Verifica su tre giocatori contro un PNG: vittorie 81, 62, 51 e 36% per normale, impegnativo, difficile ed estremo, su circa 205 lotte per livello.
- Prove con il modello vero: tre contro un PNG, giocata fino in fondo; quattro giocatori divisi in due lotte nello stesso turno, entrambe finite; una sfida rifiutata dal PNG per ragioni sue.
- Corretto durante le prove: con tre giocatori un PNG riceveva più Pokémon di quelli decisi dal Master; tre selvatici «facili» restavano troppo forti per una squadra al rango minimo.
- Non visto dal vivo: un PNG con un solo Pokémon contro tre e il branco alleggerito, coperti dai test.

## Pokérole: interpretare durante la lotta e chat nuova (28/12/2026)

**Stato:** fatto e provato in locale. Regole nel capitolo 27 di `PIANO_POKEROLE.md`. API pubblicata il 28/12/2026 (versione `f91c597b`). La pagina arriva con il push.

- Battute e gesti che entrano nel racconto del round.
- Tentativi che non sono mosse, con la posta detta prima dei dadi.
- L'avversario dialoga secondo il suo carattere: cadute, nuovi ingressi, colpi durissimi, risposte ai giocatori, ultima battuta. Allo stremo può arrendersi, tranne i personaggi fondamentali con il flag `mai_resa` (`PK_SCENARIO_V6`, `PK_PLANNER_V15`, `PK_GOD_V2`).
- Anche ogni giocatore può arrendersi, in qualsiasi momento fra un colpo e l'altro.
- La chat della lotta è ridisegnata.

**Verifiche:** test dell'API e della pagina superati. Dal vivo, in una lotta a due contro un PNG: battuta, tentativo riuscito, idea impossibile rifiutata, richiesta di resa valutata, un'intera lotta di tre round con le reazioni e le risposte dell'avversario, racconto del round. La resa accettata è coperta dai test, non provata dal vivo.

## Tempo, gruppi separati e agganci persi, in entrambi i giochi (29/12/2026)

**Stato:** fatto e provato in locale. API pubblicata il 29/12/2026 (versioni `f79c5e2e` e, con messaggi a blocchi e gruppi corretti, `67dedf90`; con le conseguenze dei tiri nascoste e la chat bloccata per chi non è in scena, `bc9f79e3`). La pagina arriva con il push. Regole nel capitolo 28 di `PIANO_POKEROLE.md`.

- Cose lunghe: quanto durano, conferma, che cosa fanno gli altri intanto. Allenamenti diversi nella stessa seduta.
- Gruppi separati: ognuno con scena, orologio e risposte sue, e la parola che passa dall'uno all'altro. In Pokérole prima c'era un solo orologio e un solo racconto.
- Agganci persi, con la decisione del Master o dell'admin. Uno spunto per ogni PNG che parla ai giocatori.
- Documento segreto della scena: motivo e coerenza di ogni persona, Pokémon, oggetto ed evento, controllati dal server e visibili solo all'admin.
- Messaggi a blocchi: la pagina chiede solo gli ultimi 15 e poi 30 per ogni clic su «Messaggi precedenti»; in Call of Cthulhu, se è nascosta, non chiede nulla.
- Gruppi separati: la posizione di chi ha un soprannome nel nome si trova comunque (`match/whereabouts.ts`). Prima risultava sconosciuta e univa i gruppi.
- Tiri: le conseguenze si decidono prima e i giocatori le leggono solo dopo il risultato, nei due giochi. Tolto «Se va male»; nascosti gli esiti dei tentativi in lotta. Il tiro forzato di Call of Cthulhu annuncia ancora il suo prezzo, come da regola, e ora quel prezzo arriva davvero al Master se il tiro fallisce.
- Gruppi separati: chi non è in scena può scrivere solo fuori gioco, nei due giochi. Lo bloccano sia la pagina sia il server.
- Gruppi separati: gioca sempre un gruppo per volta. In parità (stessa ora, stesso ultimo turno) gioca quello a cui il Master ha appena fatto la domanda. Prima giocava chi scriveva per primo.
- Ruolo di sfondo: persone, oggetti ed eventi messi solo per atmosfera, dichiarati nel documento e mai al centro della scena.
- Pagina: interruttore e «Non faccio nulla» uguali nei due giochi, fascia con luogo e ora in Call of Cthulhu, barra dei gruppi, messaggi vecchi nascosti.
- `PLANNER_TAIL_V20`, `SESSION_PREP_V4`, `PK_PLANNER_V16`, `PK_NARRATOR_V9`, `PK_SESSION_PREP_V4`.
- Corretto in Call of Cthulhu: la risposta a un gruppo faceva dimenticare la giocata o il tiro dell'altro; ciò che si otteneva da una cosa lunga poteva non essere raccontato.

**Verifiche:** test dell'API e della pagina superati. Dal vivo, con il modello vero e partite inventate: una lettura di un'ora e mezza confermata e portata a termine, un allenamento con esercizi diversi mentre l'altro giocava, separazione, turni alternati e ricongiungimento in Pokérole, alternanza in Call of Cthulhu.

**Non visto dal vivo, ma coperto dai test:** il recupero di un aggancio perso e la decisione dell'admin.

## ID stabili per le persone, in entrambi i giochi

**Stato:** tutte e 7 le fasi fatte e online dal 29/12/2026 (versioni `a0b655ba`, `fdf20a4f` con le descrizioni corrette, `a52fbb4e` con le fasi 4 e 5, `789d57c3` con la 6, `a704835c` con la 7).

**Regola:** il server tiene le persone per ID, il modello legge e scrive solo nomi. Nessun ID di persona entra in un prompt o viene chiesto al modello.

### Fase 1: registro e traduttore

- Nuovo modulo `match/registry.ts` e tabelle `people`, `people_names`, `people_merges` (migrazione 18). Personaggi, PNG del party e allenatori tengono il loro ID; gli altri ricevono `npc_1`, `npc_2`…
- Un nome si riconosce intero, senza soprannome o titolo, con nome e cognome, o da una sola parola se indica una sola persona. Se è ambiguo il server non indovina e dice perché. I nomi generici («l'uomo») valgono solo per chi è in scena.
- Uno sconosciuto che riceve un nome tiene il suo ID, e il vecchio nome diventa un alias. Due voci della stessa persona si uniscono. L'annulla toglie nomi, unioni e persone nate in quel turno.
- Un ID scritto male non crea mai una persona nuova. Due funzioni trovano e tolgono gli ID da un testo per il modello: si collegano alle chiamate nella fase 2.

### Fase 2: il modello non vede più ID di persone

- Tolti dalle schede, da `<pg_coinvolti>`, dallo stato, dal master plan e dal God mode di Call of Cthulhu. Nello stato `condizioni.<id>` si legge e si scrive `condizioni.ada_ferri`; il server lo riporta all'ID. `ARCHIVIST_V7` e `GOD_V3`.
- Barriera su tutte le chiamate della partita, nei due giochi: un ID rimasto in un testo diventa il nome e si segnala in `id_leaks` (memoria della partita, admin). Nei test è un errore, in ogni test.
- Archivista e God mode riconoscono i nomi con il registro: un nome ambiguo o un ID sbagliato non cambia niente e lascia una nota. Gli ID giusti valgono ancora, per i turni già in corso.

| Chiamata (token stimati, partita di prova con due personaggi) | Prima | Dopo |
|---|---|---|
| Pianificatore | 16.908 | 16.901 |
| Narratore | 8.499 | 8.488 |
| Master, chiamata unica | 6.657 | 6.647 |
| Archivista | 2.217 | 2.209 |
| God mode | 2.766 | 2.755 |
| Master plan | 1.462 | 1.460 |

I testi fissi delle altre chiamate e le uscite massime non cambiano.

Prove con il modello vero (29/12/2026, 100 chiamate, circa 0,16 $, personaggi inventati, gli stessi casi prima e dopo): nessun cambiamento alla persona sbagliata né perso da archivista e God mode, nessun ID nella narrazione. L'archivista ha dovuto rifare il JSON 4 volte prima e nessuna dopo. Il pianificatore dimentica spesso "cure" quando un PG soccorre un morente, prima (2 risposte su 10 la indicano) come dopo (1 su 9): da guardare a parte.

### Fase 3: rapporto di conversione, in sola lettura

- `GET /admin/matches/:id/people` (`match/conversion.ts`), nei due giochi: chi diventerebbe chi, con i nomi e dove compaiono; i nomi dubbi, che restano persone a parte; i nomi generici, senza ID; le voci doppie da unire; gli ID di nessuno; le copie per l'annulla illeggibili.
- Legge anche la storia delle modifiche e, in Pokérole, le copie per l'annulla. Prima i nomi più completi, così «Neri» trova «Bruno Neri». Le specie e i soprannomi dei Pokémon restano fuori.
- Non scrive niente: i test confrontano la partita prima e dopo. Nessuna chiamata al modello. Non c'è ancora una pagina: è solo una risposta dell'API.
- Letti i rapporti delle tre partite in produzione: personaggi tutti riconosciuti, nessun ID perso, nessuna copia illeggibile. Due PNG chiamati solo con una descrizione venivano però scambiati.
- Corretto dopo la lettura: una descrizione («Pescatore con la barba rossa sul molo») vale solo intera, articoli a parte. Se somiglia a un'altra restano due persone, segnalate in `may_be`. Il rapporto riconosce anche gli identificativi delle schede scritti al posto del nome, e lascia stare luoghi e oggetti che hanno una scheda.

### Fase 4: lo stato di Call of Cthulhu per ID

**Stato:** online dal 29/12/2026, insieme alla fase 5.

- Salvati per ID: posizioni, orologio, presenti, chi c'è intorno, oggetti, munizioni dei personaggi, agende dei PNG, scopi, relazioni. I nomi diventano ID quando una riga si scrive e tornano nomi quando si legge, in un solo punto (`match/ids.ts`). Il resto del codice, il God mode e la pagina continuano a usare i nomi.
- Una persona ha una sola voce, comunque sia chiamata. Quando si scopre il nome intero, tutto ciò che era già scritto lo mostra; l'annulla lo riporta indietro.
- Chi non si riconosce con certezza resta scritto per nome. Una relazione con un nome ambiguo si scarta, con una nota.
- La scheda di un'entità insegna nome e alias. Una scheda segreta insegna solo un alias: il nome vero compare quando è detto nella storia.
- Conversione delle partite esistenti: una volta sola, al primo accesso, in un'unica transazione, compresi i dati per l'annulla. Le righe di prima restano in `before_ids` (migrazione 19). Se fallisce non cambia niente e la partita continua per nome (`people_error` in `meta`).
- `POST /admin/matches/:id/people/join` unisce due voci della stessa persona. Non si può annullare.
- La barriera dei prompt ferma anche gli ID dei PNG.
- Provata su copie locali dello stato delle due partite vere, senza la storia delle modifiche: niente perso, cambiano solo i nomi scritti in modo diverso dalla scheda.
- Dopo la pubblicazione il codice di prima non apre più le partite: per tornare indietro serve una correzione, non la versione precedente.

Nessun prompt cambia. Token stimati sulla stessa partita di prova:

| Chiamata | Prima | Dopo |
|---|---|---|
| Pianificatore | 17.089 | 17.113 (cambia solo il ritmo, che è a caso) |
| Narratore | 8.599 | 8.599 |
| Archivista | 2.358 | 2.358 |
| God mode | 3.133 | 3.133 |
| Master plan | 1.745 | 1.745 |

### Fase 5: scontri e inseguimenti di Call of Cthulhu per ID

**Stato:** API pubblicata il 29/12/2026 con le fasi 4 e 5 (versione `a52fbb4e`).

- Le due partite vere di Call of Cthulhu si sono convertite al primo accesso: relazioni, fatti e schede tutti presenti, nessun ID perso, cambiano solo i nomi scritti in modo diverso dalla scheda. Per un paio di minuti dopo la pubblicazione una partita può girare ancora con il codice di prima.
- Unite con l'approvazione di Riccardo tre coppie di voci della stessa persona. Una quarta non serviva: uno dei due nomi compare solo in un fatto. Quella di Pokérole aspetta la fase 6.

- Salvati per ID: nemici e loro PF, munizioni dei nemici, fiamme, ordine di scontri e inseguimenti (chi si aspetta, chi ha già agito, chi si è difeso), attacchi, colpi subiti, contrattacchi, cure, bersagli degli incantesimi.
- Chi combatte è una persona anche con un nome generico («Cultista 1»). Un nemico con il nome di un personaggio resta un'altra persona.
- I nomi scritti dal pianificatore per chi combatte o fugge diventano subito quelli attuali: «Bassi» colpisce Guido Bassi invece di creare un nemico nuovo con 10 PF. Se di un nemico si scopre il nome intero, PF e munizioni restano suoi.
- Corretto un difetto che c'era già: bastava la prima parola uguale per essere la stessa persona. Di «Cultista 1» e «Cultista 2» solo il primo entrava nell'ordine, e un colpo a «Bruno Volpe» poteva finire su Bruno Neri. Il confronto più preciso vale anche per i tiri chiesti ai giocatori.
- Un bersaglio che è una cosa («la porta della cantina») resta scritto com'è.
- Una partita convertita a metà scontro riprende dallo stesso punto, e l'annulla funziona.
- Due voci non si possono unire mentre sono avversari nello stesso scontro o inseguimento.
- Provata sulle copie delle due partite vere. Oggi non hanno scontri aperti: ne è stato aggiunto uno finto alla copia, e i PF sono rimasti a chi li aveva.

Nessun prompt cambia. In uno scontro di prova di tre turni (10 chiamate) i testi inviati al modello sono uguali a quelli di prima, tranne le righe di ritmo e le parole a caso. Non sono state fatte prove con il modello vero.

### Fase 6: la storia di Pokérole per ID

**Stato:** API pubblicata il 29/12/2026 (versione `789d57c3`). La partita di Pokérole in corso si è convertita da sola con le 50 copie per l'annulla: storia e pagina identiche a prima, nessun ID perso; sulla mappa una persona scritta in due modi ora compare una volta sola.

- Le persone della storia sono salvate per ID: schede dei PNG, volti, avversari già affrontati, chi non si arrende mai, presenti, scopi, sfidanti, gente vista sulla mappa, Pokémon altrui visti usare mosse. La traduzione sta in `games/pokerole/ids.ts` e passa dall'unica porta di lettura e scrittura della storia (`story.ts`): il resto del codice, la pagina, la God mode e i prompt leggono nomi.
- Ciò che segue il nome resta: «Orsola, la guardiana» è l'ID di Orsola più la descrizione.
- Restano scritti com'erano: i Pokémon della squadra, i nomi che chiunque può avere («L'infermiera»), due persone in un nome solo («Orsola e Mirta») e chi è tra i presenti senza essere già conosciuto, perché può essere un Pokémon o una folla.
- Le prove delle palestre restano sotto il capo scritto nello scenario: sono della palestra, non di una persona incontrata.
- Due voci della stessa persona diventano una: vale la scheda più recente, il volto già visto, la somma delle lotte. Se è l'admin a unire due persone, le due schede si sommano.
- Annulla e «torna a» tolgono anche le persone e i nomi nati nei turni annullati.
- **Partite già iniziate:** si convertono da sole alla prima apertura, comprese tutte le copie per l'annulla. Prima il server chiede alla campagna quali nomi sono specie di Pokémon (al massimo 8 secondi); poi cambia tutto o niente. Se non riesce, la partita va avanti per nome, il motivo resta in `people_error` e si riprova all'apertura seguente. Le righe di prima restano in `before_ids`.
- Il codice precedente non sa leggere una partita convertita: gli errori si correggono andando avanti, non tornando alla versione di prima.

**Verifiche:** 607 test dell'API superati. Una partita inventata di quattro turni in due giocatori, con sfida e God mode, dà prompt identici con e senza ID (23 chiamate simulate): i token non cambiano. I piani dei turni della partita vera, riletti in sola lettura e ripetuti in locale, danno le stesse schede, gli stessi scopi e gli stessi presenti; cambia solo la grafia, sempre la stessa per ogni persona. Conversione e dodici annulla di fila riusciti su quella copia. Le copie per l'annulla vere non si possono scaricare: in locale erano ricostruite.

### Fase 7: nomi rivelati in Pokérole e confronti tra nomi

**Stato:** API pubblicata il 29/12/2026 (versione `a704835c`). Le tre partite in corso sono identiche a prima.

- **Nomi rivelati:** il pianificatore ha un campo facoltativo in "persone", `era`: come veniva chiamato finora chi in questo turno dice il suo nome. Da lì in poi la persona è una sola, con il nome nuovo, in schede, presenti, scopi, volti e sfide. Vale anche per chi era chiamato in modo generico («La guardia»), se è in scena.
- Il nome cambia solo se il racconto lo ha detto davvero: altrimenti la scheda resta sotto il nome di prima e la pagina non lo mostra. L'annulla lo toglie.
- Se i due nomi sono di due persone già note, restano due: le unisce solo l'admin.
- **Confronti tra nomi:** due nomi completi con il solo cognome in comune («Elio Conti» e «Carla Conti») non sono più presi per la stessa persona negli scopi, in entrambi i giochi, e in Pokérole neanche da God mode, sfide e «non si arrende mai». I nomi scritti dal piano passano prima dal registro.
- **Rimasto per scelta:** gli altri confronti leggono ciò che scrivono il modello e i giocatori, dove il nome può essere abbreviato. Non è stato cancellato niente: `sameName`, `samePerson` e `sameOne` servono ancora.

**Verifiche:** 613 test dell'API superati. Con il modello vero, 8 chiamate al pianificatore su scene inventate: `era` compilato bene nelle 4 in cui qualcuno dice il suo nome (anche «La guardia»), vuoto nelle 4 in cui non succede, compresa una persona nuova che si presenta. Il prompt del pianificatore di Pokérole cresce di circa 60 token (+0,3%), approvati da Riccardo il 29/12/2026. Dalla prova è uscito un difetto, corretto: il modello lascia il nome vecchio in "scopi" nel turno in cui dà quello nuovo.

## Call of Cthulhu: soccorrere un ferito fuori dal combattimento (29/12/2026)

**Stato:** fatto e provato con i test. API pubblicata il 29/12/2026 (versione `a0b655ba`).

**Difetto:** il pianificatore spesso chiede il tiro di First Aid ma non compila `cure` (la regola «FERITI E MORENTI» è solo nel testo del combattimento). Il tiro riusciva e la storia diceva che il ferito era salvo, ma nello stato restava morente a 0 PF.

- Se il piano chiede a un PG o a un PNG del party un tiro di First Aid o Medicine senza la sua `cure`, il server trova il paziente e applica la cura (`match/cures.ts`, `forgottenCures`).
- Il paziente è il ferito presente nominato nel tiro o nelle parole del giocatore; altrimenti l'unico morente o stabilizzato presente. In dubbio nessuno: più feriti nominati, un estraneo, un compagno altrove, chi cura sé stesso.
- PNG del party: i PF che il piano lega allo stesso tiro riuscito non si sommano alla cura.
- Se chi cura non ha l'abilità nella scheda, la cura in attesa si risolve solo con il tiro di quell'abilità, non più con un tiro qualsiasi.
- Nessun prompt e nessuna chiamata cambiano.

### La prova sbagliata

**Stato:** fatto e provato con i test. API pubblicata il 29/12/2026 (versione `fdf20a4f`).

- Nelle 19 risposte vere già raccolte (un solo caso, chi soccorre non ha First Aid nella scheda) il modello chiedeva DEX 6 volte e Fortuna 3. Lo scopo del tiro diceva sempre che era un soccorso.
- Se lo scopo è fermare il sangue, tamponare, fasciare, medicare o stabilizzare, e il paziente è morente, il server chiede First Aid al posto dell'altra prova e poi applica la cura. Difficoltà, bonus e penalità restano.
- Resta com'è un tiro per raggiungere o spostare il ferito, per cercare le bende o per capire quanto è grave, e ogni tiro se chi soccorre non può tirare First Aid né dalla scheda né dal catalogo.
- Nessun prompt e nessuna chiamata cambiano.

**Resta fuori:** uno scopo scritto con parole molto diverse, e la prova sbagliata di un PNG del party. Se in partita capita, il passo seguente è dare al modello la regola «FERITI E MORENTI» quando qualcuno è morente.

## Pokérole: regole di lotta verificate, oggetti di trama, Pensione, lotta animata (30/12/2026)

**Stato:** fatto e provato con i test. API pubblicata il 30/12/2026 (versione `42187984`).

- Le regole sono nel capitolo 29 di `PIANO_POKEROLE.md`.
- **Verificato e già a posto:** danno delle mosse su più bersagli, manovre, spesa della Volontà, strumenti tenuti, MT e DT.
- **Corretto:** Percezione con tre o più Pokémon (contano solo quelli in piedi, dolore e stati tolgono successi, fino a 6 in natura); Scontro per i Pokémon del giocatore; testo di «Stringi i denti»; MT legata a una sola mossa; strumenti restituiti dopo le lotte ufficiali.
- **Nuovo:** mosse irregolari con arbitro nelle lotte ufficiali, oggetti di trama, Pensione Pokémon, lotta animata con interruttore (spento di partenza).
- **Dado ritirato con la Volontà:** si vede sui dadi (il vecchio barrato, il nuovo accanto) e in una riga della chat.
- **Strumenti:** confrontati con il manuale, 154 su 154, anche in produzione. Corretto uno strumento tenuto che valeva per una sola specie per un errore di lettura, e i testi con frammenti come «Aggiungi a:».
- **Mosse scudo:** durano tutto il round (lettura scelta da Riccardo); la chat dice quanti danni fermano. API pubblicata il 30/12/2026 (versione `c99ce690`). Circa 10 token in più per riga nel racconto della lotta, approvati il 30/12/2026.
- **Tutorial di Pokérole (31/12/2026):** pagina aperta a tutti, senza invito e senza chiamate a server. Solo pagina: va online con il push. Non ancora visto in un browser.
- **Extra info (30/12/2026):** interruttore nella pagina della lotta che mostra da dove viene ogni dado e che cosa diventano i successi. Provato su 730 lotte con i dati del manuale: 24.087 tiri, somme sempre esatte. Nessun token in più. API pubblicata (versione `5932a893`); pagina online. Il 31/12/2026: pulsanti «Lotta animata» ed «Extra info» affiancati, dettaglio solo nella chat, che diventa più alta (solo pagina, va online con il push). Aspetto non ancora visto in un browser.
- **Prompt:** pianificatore +193 token, God mode +45, gesti in lotta +91. Approvati da Riccardo il 30/12/2026.

**Verifiche:** 629 test dell'API e quelli della pagina superati. Otto lotte intere contro un server locale con dati inventati: 579 frasi riprodotte, PS sempre uguali a quelli del server, nessun errore nel disegno della pagina.

**Non verificato:** l'aspetto delle animazioni in un browser vero (non era disponibile) e i nuovi campi con il modello vero.

## Memoria degli eventi uguale nei due giochi, e più ragionamento (01/01/2027)

**Stato:** fatto e provato con i test. Token approvati da Riccardo il 01/01/2027. API pubblicata il 01/01/2027 (versione `4c2f01bb`).

### Memoria

- Un solo modulo per i due giochi, `src/match/past.ts`: stesse tabelle, stesso richiamo, stesso riordino, stesso annulla. Cambia solo chi scrive: in Call of Cthulhu l'archivista dopo il turno, in Pokérole il pianificatore dentro il turno, senza chiamate in più.
- **Importanza da 1 a 5.** I fatti di importanza 5 sono le «svolte»: il Master le ha davanti a ogni turno, anche se non c'entrano con la scena, finché non si concludono. Se non ci stanno tutte, restano quelle più vicine alla scena.
- **Gli altri fatti** tornano quando c'entrano con la scena: luogo, persone presenti o nominate, parole dell'azione.
- **Fatti conclusi.** Una promessa mantenuta o un pericolo passato escono dalle svolte, ma si ritrovano se la scena li richiama.
- **Riordino.** Alla chiusura di un capitolo (Call of Cthulhu) e a ogni riassunto (Pokérole) il modello rivede i pesi, chiude ciò che è finito e toglie i doppioni. Non tocca i fatti scritti dall'admin. Capitolo e sinossi ora sono una chiamata sola invece di due.
- **Pokérole ha in più** segreti, relazioni tra le persone e ricerca per significato. Le partite già iniziate portano la loro memoria nelle tabelle nuove al primo turno, con importanza 3.
- **Pagina dell'admin.** Fatti e relazioni sono la stessa pagina nei due giochi; l'importanza si cambia da lì, e un fatto si può concludere o riaprire.
- Migrazione 20 del database delle partite.

### Ragionamento (effort)

- Narrazione `high` in entrambi i giochi; preparazione della sessione e master plan `max`. Nelle lotte la narrazione resta senza ragionamento, per tenere le chiamate piccole.
- Il ragionamento conta nel limite dei token: narrazione +6.000, master plan 24.000, preparazione 64.000.
- Se il ragionamento consuma tutto lo spazio della narrazione, la stessa richiesta riparte senza.
- Durante master plan e preparazione i turni di Call of Cthulhu vanno avanti, come già in Pokérole.

## Revisione dei prompt dei due giochi (01/01/2027)

**Stato:** scritta e provata con il modello vero; in attesa dell'approvazione dei token.

Metodo: tre partite uguali di Pokérole (avventura inventata, due giocatori, sei turni) giocate con i prompt di prima e rigiocate con quelli nuovi; per Call of Cthulhu, il racconto della stessa scena inventata, dieci volte per versione.

### Difetti trovati e corretti

- **Nomi evitati, in entrambi i giochi** («il volatile», «il felino color crema»): i nomi di persone, Pokémon e luoghi finivano tra le parole consumate che il narratore deve evitare. Ora sono sempre liberi.
- **Battute ripetute, in entrambi i giochi:** il pianificatore riceve, in cima a `<scopi>`, le ultime battute già dette in scena. Chi ha fatto un'offerta senza risposta cambia strada.
- **Gruppi divisi senza motivo (Pokérole):** finché ci si può vedere o chiamare si è nello stesso luogo, quindi nessuna giocata viene rifiutata perché «è in scena l'altro gruppo».
- **Piani rifatti (Pokérole):** chi parla non è sfondo, gli animali comuni non compaiono nemmeno nei modi di dire, e chi risponde a una giocata può parlare anche se era sfondo.

### Pokérole: come si racconta

- Nuova sezione del pianificatore, «Che cosa rende bello un turno»: un centro per turno (`centro` nel piano), chi torna fa una cosa nuova, gesti che dicono chi è, Pokémon con un carattere, le giocate tenere o buffe valgono quanto quelle utili, un indizio per turno.
- I fatti del piano sono appunti asciutti, non prosa: il narratore li fa accadere invece di ricopiarli.
- Il finale è una cosa sola che aspetta una risposta, non un riassunto della scena.
- I Pokémon non sono cibo né merce.
- **Lunghezza come in Call of Cthulhu** (richiesta di Riccardo): tolto il limite di 60–280 parole. Il piano indica da 1 a 10 quanto c'è da raccontare, con la stessa scala dell'altro gioco; è un'indicazione, non un limite. L'apertura parte almeno da 8.

### Call of Cthulhu

- Tolta una contraddizione: una regola chiedeva di chiudere con una domanda, un'altra di non farlo sempre. Ora la domanda c'è sempre e nasce ogni volta da una cosa diversa.
- Tolte le note di lavoro rimaste dentro i prompt e un errore di battitura.
- Nomi di uno scenario vero sostituiti con nomi inventati in un prompt, in un commento, in un test e in questo documento.

## Filoni, ritmo e colpi di scena (01/01/2027)

**Stato:** scritti e provati con il modello vero, nei due giochi; distribuzione dei token approvata da Riccardo il 01/01/2027. API pubblicata il 01/01/2027 (versione `4c2f01bb`).

Richiesta di Riccardo: il Master deve saper condurre. Una scena viva non è una storia impantanata: le scene erano piene di particolari, ma in tante partite gli indizi si accumulavano senza una svolta.

### Perché non bastava un prompt

- Il modello giudicava da sé se la storia andava avanti, e rispondeva sempre di sì.
- Nessuno teneva il conto di che cosa doveva ancora succedere, né da quanti turni non succedeva.
- I colpi di scena erano scritti in un elenco a parte: potevano restare lì per tutta la partita.

### Filoni (`match/threads.ts`, uguali nei due giochi)

- La preparazione della sessione scrive un filone principale e al massimo due secondari. Ogni filone ha una domanda, una posta e tappe in ordine: aggancio, indizio, ostacolo, svolta, climax, conseguenza.
- Ogni svolta dice che cosa i giocatori credono prima, che cosa la ribalta e quali segnali la preparano. Una svolta non si regala in un dialogo qualsiasi: si vive in scena.
- Una tappa vale come avvenuta se si legge davvero in ciò che succede nel turno: non basta che il modello lo dichiari. In una partita di prova aveva copiato una svolta dal copione senza raccontarla: sarebbe diventata un ricordo falso. Si annulla insieme al turno.
- Finito il filone principale, parte una preparazione nuova che ne scrive un altro.
- Filoni e tappe si vedono solo nelle pagine dell'admin.

### Un copione solo

- Richiesta di Riccardo: i filoni e il motivo di chi è in scena devono essere un unico strumento.
- Il pianificatore riceve un blocco solo, `<copione>`: la prossima tappa e, sotto il suo filone, chi e che cosa è in scena, con il suo scopo. Il narratore non lo riceve: sa solo che ritmo tenere.
- Ogni persona, oggetto o evento in scena è legato a un filone e alla tappa verso cui porta, oppure è sfondo. Il server completa o corregge il legame se il piano lo sbaglia.
- Se i giocatori toccano lo sfondo, il piano decide subito che cosa diventa: parte della trama, una piccola sottotrama (al massimo due tappe), oppure una risposta breve che si chiude lì. Se ci tornano dopo una chiusura, l'interesse è vero: diventa trama o sottotrama.
- Il documento della scena, nelle pagine dell'admin, dice per ogni voce il filone e la tappa.

### Ritmo

- Dopo ogni tappa i giocatori hanno spazio, più o meno turni secondo la tappa.
- Passato lo spazio serve uno stimolo: un personaggio, un evento, un incontro o un oggetto. Deve avere una causa nel mondo e non obbliga a una strada.
- Se non basta, la tappa arriva da sola. Un turno a vuoto conta doppio.
- La lunghezza segue il ritmo: più breve quando la tensione sale, più ampia quando si arriva in un posto nuovo o dopo un climax.
- **Il climax si chiude.** Comincia, tiene la tensione per pochi turni e poi finisce, anche con i tiri falliti: un fallimento cambia il modo in cui finisce, non lo rimanda. In una partita di prova durava otto turni per tre giri di tiri sulla stessa cosa.
- **Un tiro fallito non si ritira:** per qualche turno lo stesso personaggio non può ritentare la stessa cosa con un altro tiro. Serve un'altra strada, e il Master ne mostra una.

### L'invito finale conduce

- Richiesta di Riccardo: l'ultima parte del messaggio è il punto in cui il Master guida i giocatori.
- Il piano sceglie come (`guida`): lasciare una scelta aperta, spingere verso la prossima tappa, suggerire altro, proporre di cambiare scena, proporre un salto nel tempo.
- Cambio di scena e salto sono proposte: succedono nel turno dopo, e solo se i giocatori accettano.
- Dopo cinque turni nello stesso luogo il Master è invitato a proporre di andare oltre. Se la prossima tappa ha un'ora sua («stanotte»), propone il salto invece di far aspettare.
- Di solito è una domanda sola e aperta: dopo un bivio («fai questo o quello?») il successivo non lo è.
- In Call of Cthulhu la proposta di una scena ferma non è più una seconda domanda tra parentesi in fondo al messaggio: è l'invito stesso. Il campo `proposta` del piano non c'è più.

### Agende e filoni

- Richiesta di Riccardo: agende e filoni devono essere strettamente correlati, senza contrasti.
- Trovato nelle partite di prova: il brigadiere aveva quattro passi «fatti», compresi quelli del giorno dopo, mentre in gioco era ancora la sera prima; il parroco aveva una tappa del climax a un'ora fissa, lontano dai giocatori; lo stesso personaggio poteva avere due agende.
- Ogni agenda serve un filone o è di sfondo. Un passo che è una tappa aspetta la tappa: non si compie fuori scena né perché è passata l'ora. Quando la tappa succede, i passi che ci portavano sono fatti.
- Le agende si riscrivono quando cambiano le tappe. Chi ne ha una viva non compare più con quella del piano a lungo termine.
- L'orologio di un filone non arriva in fondo prima del suo climax.

### Una storia sola (`match/links.ts`)

Richiesta di Riccardo: tutte le meccaniche di memoria e pianificazione devono essere collegate tra loro. I filoni sono il centro: quando una tappa succede, le altre lo sanno nello stesso momento, e con l'annullamento tornano tutte indietro insieme.

| Meccanica | Prima | Adesso |
|---|---|---|
| Fatti e svolte | una svolta dei filoni poteva non entrare in memoria, o entrarci con poco peso | la tappa diventa un fatto con il suo peso; se c'era già, prende il peso. Finito il filone, le sue svolte sono concluse |
| Segreti delle scene | restavano vietati anche dopo essere venuti fuori | ognuno dice con quale tappa si svela, e da lì è libero |
| Scene preparate | non dicevano quali tappe ospitavano | ogni scena ha le sue tappe |
| Agganci persi | la storia poteva risultare ferma nel turno di una tappa | una tappa è sempre un passo avanti e recupera ciò che si era perso. L'evento che riaggancia i giocatori è il modo in cui arriva la prossima tappa |
| Piano a lungo termine | in Call of Cthulhu una svolta prevista lo faceva riscrivere; in Pokérole non lo faceva nemmeno il climax | si riscrive dopo un climax o una svolta che nessuno aveva previsto. Colpi di scena, semi e fili dei personaggi dicono quale filone nutrono |
| Agende (Call of Cthulhu) | scritte senza sapere come i personaggi vedono i giocatori | leggono le relazioni |
| Strade e missioni (Pokérole) | inventate senza sapere niente della storia | nascono da ciò che i giocatori hanno vissuto, possono servire un filone, e chi prepara le scene le conosce |
| Traguardi (Pokérole) | nascevano dal riassunto | leggono anche le tappe vissute |
| Annullamento (Call of Cthulhu) | la preparazione scritta dopo il turno annullato restava | se ne va con il turno, come in Pokérole |
| Ricostruzione della memoria | cancellava l'avanzamento dei filoni: la storia sarebbe ripartita dalla prima tappa | filoni, scopi e agganci restano |

Le strade e i traguardi leggono solo ciò che i giocatori hanno già vissuto: non possono anticipare niente.

### Passaggio tra i gruppi (`match/alternate.ts`)

- Difetto segnalato da Riccardo: il gioco passava all'altro gruppo mentre il Master stava chiedendo a quello di prima che cosa faceva. Il server sceglieva il gruppo dall'orologio, dopo il racconto, senza guardare che cosa c'era scritto.
- Ora lo decide il Master nel piano, prima del racconto (`stacco`): di norma la scena resta al gruppo che sta giocando. Si stacca quando la scena è a un punto di sospensione, quando il gruppo ha finito o quando i due possono ritrovarsi.
- Quando si stacca, il messaggio lascia in sospeso chi esce e si chiude con una domanda a chi entra, per nome. Il server controlla che l'ultima frase e il gruppo che ha la parola siano gli stessi.
- Non si stacca mai con un tiro, una lotta o una reazione aperti, né al primo turno di un gruppo appena tornato in scena. Dopo cinque turni di fila si stacca comunque, perché l'altro gruppo non resti fermo.
- Nella pagina, sotto il messaggio, si legge a chi passa la scena («Poi: …»).

### Parole e gesti che tornano

- Il server cerca negli ultimi messaggi le frasi già usate (quattro parole di fila o più) e le passa al pianificatore e al narratore, insieme alle parole consumate.
- In Pokérole di solito agisce un solo Pokémon per turno: prima ogni messaggio faceva l'appello di tutti i compagni.

### Agende complete in Pokérole (`games/pokerole/agendas.ts`)

- Richiesta di Riccardo (01/01/2027): agende complete anche in Pokérole. Prima la preparazione scriveva per ognuno tre frasi (che cosa vuole, che cosa fa, che cosa farà), senza ore, e il server non controllava niente.
- Ora è lo stesso motore di Call of Cthulhu (`match/npcs.ts`): obiettivo, che cosa crede, limite, da 3 a 5 passi con l'ora e la traccia che lasciano, più le persone minori con una mini agenda.
- Le scrive una chiamata apposta, `pk_agendas`, dopo ogni preparazione che cambia le tappe, quando un piano è finito o bloccato, oppure dopo 8 turni. Lavora dietro le quinte: nessuno al tavolo aspetta.
- Fuori scena un passo si compie quando arriva la sua ora. Con il gruppo diviso vale l'ora di chi è più indietro. Un passo che è una tappa aspetta i giocatori; se succede davanti a loro, avviene anche la tappa.
- Il turno le legge in `<piani_png>` e risponde nel campo `agende`. Chi racconta legge solo voce e carattere. Annullare un turno annulla anche i passi.
- La preparazione non scrive più agende sue, per non averne due versioni. Le storie già cominciate usano le vecchie finché non arrivano le nuove.
- Nelle pagine dell'admin dei due giochi c'è il riquadro «Le agende dei personaggi».
- Corretto nel motore comune, quindi anche in Call of Cthulhu: un passo fatto davanti ai giocatori ma raccontato con altre parole restava aperto, e chi faceva prima il passo dopo restava fermo a quello saltato. Ora passata l'ora basta la parola del piano, e un passo riconosciuto chiude quelli prima, mai una tappa.
- Le agende nuove aspettano piano e preparazione al massimo 11 turni: con turni molto ravvicinati non venivano mai riscritte.
- Token misurati su 27 turni e approvati da Riccardo il 01/01/2027: agende 17.231 in entrata e 4.438 in uscita per chiamata (al massimo 7.000, senza ragionamento), circa una ogni 9 turni. Il turno intero passa da circa 63.100/11.100 a 67.000/11.100. Call of Cthulhu non cambia.
- Da correggere, visto nella prova: con il gruppo diviso una cosa può risultare in due posti (il cucciolo già tornato in mare, la lente sia sul faro sia nella grotta).

### Prove con il modello vero

Partite simulate di 14–31 messaggi, con uno scenario inventato per gioco e due giocatori guidati dal modello.

| | Senza filoni | Con filoni, agende e memoria collegati |
|---|---|---|
| Pokérole: dove arriva la storia | 28 e 30 messaggi: in una partita mai nella grotta, nell'altra né al faro né nella grotta | 24 messaggi: faro al 5°, lotta al 9°, grotta al 12°, svolta al 14°–17°, climax dal 22° |
| Pokérole: colpi di scena | nessuno; il segreto principale detto in un dialogo | preparati da indizi e scoperti in scena |
| Call of Cthulhu | scene vive, ma al mulino solo al 10° messaggio e nessuna svolta prima del 20° | al mulino al 9°; nella partita più lunga la svolta al 22° |

Restano da migliorare: gli inviti a bivio («fai questo o quello?») sono ancora circa un terzo, qualche immagine torna, e il climax a volte prende un turno di troppo prima di scoppiare.

## Le cause alla radice, dopo due partite intere (01/01/2027)

Richiesta di Riccardo: giocare due avventure dall'inizio, poi «ragionare sui problemi alla radice, non di quei singoli scenari». Due partite di prova, una per gioco (142 e 76 turni), con giocatori guidati dal modello. Quasi tutti i difetti avevano la stessa origine: una cosa importante viveva solo come parole in un piano, e nessuno la teneva e la controllava. Ora la tiene il server. Vale nei due giochi.

| Che cosa si vedeva | Causa | Che cosa c'è adesso |
|---|---|---|
| La stessa vicenda per 90 turni, e il capitolo che il giocatore aspettava sempre rimandato | I filoni nascevano uno dall'altro e nessuno sapeva quale capitolo veniva dopo | `match/spine.ts`: il piano lungo tiene i **capitoli** in ordine; il filone principale è sempre il capitolo in corso, con al massimo 7 tappe; quello dopo si prepara mentre l'altro finisce |
| Una lotta già vinta veniva chiesta di nuovo | Una tappa si chiudeva solo se il piano la riconosceva | Una lotta, uno scontro o un arrivo chiudono da soli la loro tappa (`si_compie`) |
| Appuntamenti saltati senza che nessuno se ne accorgesse | Erano solo frasi | `match/dates.ts`: registro con data e ora, confrontato con l'orologio. Un turno non ci passa sopra in silenzio, e prima di un'attività lunga il gioco dice che cosa si perde |
| «Prima luce a est» alle undici di sera | Il cielo si copiava da un piano all'altro | `match/light.ts`: la luce la decide l'ora; un fatto che dice altro torna indietro |
| Il nome di uno sconosciuto detto dal racconto | Il piano legge lo scenario, e lì c'è il nome vero | `match/veil.ts`: la preparazione scrive come lo chiamano i giocatori (`noto_come`); il nome passa solo quando qualcuno lo dice o si legge |
| Fortuna spesa, e il tiro raccontato come fallito (8 volte su 9) | Il messaggio della Fortuna non arrivava al pianificatore | Arriva, e un piano che racconta il contrario dei dadi torna indietro |
| Una prova che il giocatore non poteva tirare | Nessuno controllava che fosse sulla scheda | Il server la cerca sulla scheda e nel manuale; altrimenti la richiede, e alla fine usa la Fortuna |
| Tre tiri di storia in 142 turni | I tiri dello scenario si perdevano | Una tappa può avere la sua **prova**, con i tre esiti (fallito, riuscito, benissimo): non succede senza dadi |
| Premi dello scenario regalati | La condizione spariva | Una tappa ha il suo **guadagno**, con la condizione per meritarselo |
| Otto ore di cammino confermate tre volte, e mai un arrivo | Il luogo della richiesta non era legato alla scena | Chi finisce una cosa lunga è arrivato lì; la stessa cosa non si richiede |
| 14 turni davanti alla stessa porta | Cambiare scena era solo un consiglio | Dopo 5 turni la proposta di andare oltre è obbligatoria; dopo 9 senza una tappa la scena si sposta |
| Domanda finale sempre allo stesso giocatore, e quasi sempre un bivio | Nessuno contava | Il server conta entrambe le cose e rimanda indietro l'invito |
| «Uno contro uno, ci si ferma a 2 PS» non rispettato (Pokérole) | La lotta non aveva un campo per le regole concordate | `regole` nella sfida: quanti Pokémon a testa e a quanti PS ci si ferma; le applica il motore |
| Pokémon esausti che giocano, cure e sfida nello stesso turno (Pokérole) | Il racconto non conosceva lo stato vero | La scena elenca chi è senza forze; cura e lotta insieme non si possono |
| Scene lontane raccontate a chi non c'era | La tappa «succede da sola» anche altrove | Un fatto che nessuno può vedere torna indietro |
| Lo stesso oggetto in due posti, la stessa notizia data quattro volte | Nessun registro | Ogni oggetto ha il suo `dove`; le iniziative già raccontate si tolgono dal piano |
| Una partita lunga non andava più avanti («too many SQL variables») | La ricerca nella memoria chiedeva fino a 120 fatti insieme, e il database ne accetta 100 per richiesta | Una lista sola, senza limite. Il difetto c'era già anche in produzione |
| Circa una preparazione e un piano lungo su tre scritti senza ragionamento (Call of Cthulhu) | Il ragionamento al massimo a volte consumava tutto lo spazio: risposta vuota, e si passava a nessun ragionamento | Prima si riprova con ragionamento alto, poi senza |

Le verifiche si dicono tutte insieme in un solo nuovo tentativo: prima in Pokérole se ne diceva una per volta, e metà dei turni aveva due problemi.

**Prova breve con il modello vero, dopo le correzioni** (5 turni di Call of Cthulhu, ripresi da una partita lunga, e 7 di Pokérole, da capo). Si sono viste funzionare: la partita lunga che riparte, i capitoli in ordine, il nome di uno sconosciuto mai detto, la sfida a un Pokémon a testa che si ferma a 2 PS, due tiri di storia in 7 turni. Altri difetti trovati e corretti subito dopo, coperti solo dai test:

- un oggetto («il registro») veniva preso per qualcuno che parla senza motivo: in Call of Cthulhu c'entrava in 3 dei 4 secondi tentativi del pianificatore;
- lo scopo generico di un tiro prendeva un nome qualsiasi dalla frase («per capire qualcosa di più su…»): ora resta generico;
- l'invito finale ripeteva la frase detta poche righe sopra (`noEcho`);
- il pianificatore di Call of Cthulhu toccava il tetto di 3.800 token e il piano usciva monco: ora 4.600;
- un piano lungo tagliato a metà dal ragionamento al massimo si riprova con ragionamento alto;
- i Pokémon usati in una lotta si controllano nel racconto, non solo il nome dell'allenatore.

Non visto dal vivo: in Call of Cthulhu la preparazione con i campi nuovi (appuntamenti, prove e luoghi delle tappe), la Fortuna spesa, l'arrivo dopo un'attività lunga, il cambio di scena obbligato dopo 9 turni. In Pokérole il passaggio da un capitolo all'altro.

Token medi per chiamata, entrata/uscita, a parità di turni (prima: turni 68–76 e 1–7 delle partite intere): pianificatore CoC 77.551/3.128 → 78.765/3.277; narratore CoC 23.735/3.036 → 22.914/3.984; pianificatore Pokérole 30.990/1.606 → 31.700/1.571; narratore Pokérole 5.251/863 → 4.605/1.886; preparazione Pokérole 19.147/40.919 → 20.279/44.186. Distribuzione approvata da Riccardo il 01/01/2027. API pubblicata il 01/01/2027 (versione `4c2f01bb`).

### Prova in quattro giocatori (01/01/2027)

Un'avventura breve di Pokérole, 11 giri con quattro allenatori simulati. Difetti trovati e corretti:

- **Grave, pubblicato per qualche ora:** il velo sui nomi trattava da nome ogni parola di una descrizione. Con «Il custode del faro» ogni «del» del racconto diventava «l'uomo in bicicletta». Ora conta solo ciò che è davvero un nome: con la maiuscola, e prima di «del», «di», «con». Le descrizioni non si velano. Nessuna partita vera ne è stata toccata.
- Chi corre avanti da solo perdeva la sua lotta, giocata dagli altri: una tappa o una lotta che riguarda chi è altrove aspetta che la scena torni a lui.
- Ball, medicine e soldi raccontati come consegnati e mai finiti nello zaino: ora servono le righe in «premi» (fino a 5 Ball, fino a 14 righe), e lo stesso dono non si dà due volte.
- Tre Pokémon iniziali su quattro mai nominati: la scena elenca chi non si è ancora visto, e dopo qualche turno il piano deve farlo entrare.
- «Tutti dicono di no»: un fatto non risponde al posto dei giocatori (nei due giochi).
- Un tiro chiesto a chi stava facendo altro, e un ostacolo già affrontato che si ripresentava intatto (nei due giochi).

Le regole nuove, passate sui 228 piani di tre partite di prova, scattano solo sui tre errori veri.

API pubblicata il 01/01/2027 (versione `24acd819`). Token approvati da Riccardo il 01/01/2027: nessuna chiamata nuova, circa 100–150 token in più in entrata al pianificatore di Pokérole (stima); in quattro giocatori la media è 41.037/2.020, il narratore 7.302/1.595.

### Recupero della Fortuna in Call of Cthulhu (02/01/2027)

Richiesta di Riccardo: la Fortuna si poteva solo spendere. Regola facoltativa del manuale, p. 99 (`match/luck.ts`):

- ogni **30 turni** giocati (scelta di Riccardo, senza bisogno di una pausa) ogni giocatore può tirare 1d100: se supera la Fortuna attuale guadagna 1d10 punti, fino a 99. Una partita giocata un po' alla volta non ha vere «sessioni», quindi conta i turni il server;
- il dado lo tira il giocatore con il pulsante «Tira il recupero». La partita non aspetta, il pulsante resta; chi non lo usa non ne accumula due;
- vale per i personaggi dei giocatori vivi, anche fuori scena o occupati;
- nessuna chiamata al modello e nessun prompt cambiato: i due messaggi in chat non arrivano al Master;
- le partite già cominciate contano anche i turni già giocati, per un solo recupero.

Coperto dai test; la scheda in chat non è ancora stata vista in un browser.

### Crescita delle abilità in Call of Cthulhu (02/01/2027)

Richiesta di Riccardo: «esclusivamente a conclusione dello scenario». Regola del manuale, p. 94 (`match/growth.ts`):

- un'abilità usata con successo prende una spunta (✓ nella scheda). Non la danno: i tiri con un dado bonus, quelli comprati con la Fortuna (p. 99), un confronto perso, Valore di Credito e Miti di Cthulhu, le caratteristiche, una specializzazione generica al valore base («Scienza (qualsiasi)»). Un tiro forzato riuscito la dà;
- le spunte non si scrivono: si leggono dai tiri della partita, quindi valgono anche per le partite già cominciate;
- **lo scenario lo conclude l'admin**, dal tavolo, con «Concludi lo scenario». Quando tutti i capitoli del piano del Master sono finiti il pulsante si mette in evidenza, ma non scatta mai da solo. Si può tornare indietro finché nessuno ha tirato. La partita può continuare per l'epilogo, ma i tiri fatti dopo non contano;
- ogni giocatore tira una volta sola, tutte le abilità insieme: 1d100 sopra il valore, o sopra 95, e guadagna 1d10 punti, fino al massimo della scheda (100). La scheda della campagna ha una nuova versione e vale anche per le avventure dopo;
- pugno e armi bianche con lo stesso valore crescono insieme; un'abilità senza punti entra nella scheda quando cresce;
- un'abilità che arriva a 90 dà 2d6 punti Sanità;
- nessuna chiamata al modello, nessun prompt cambiato.

Restano fuori le altre attività della stessa fase (pp. 95–96): recupero di Sanità con il proprio retroscena, Valore di Credito. Sanità e Fortuna di fine partita non passano alla partita dopo: si riparte dai valori della scheda.

Recupero della Fortuna e crescita delle abilità: API pubblicata il 02/01/2027 (versione `01983fa9`), da una copia pulita del commit `a39e5c9`.

## Personaggi coerenti, e ciò che i giocatori hanno dentro (02/01/2027)

Difetto visto da Riccardo in partita (Pokérole): l'ostessa consiglia di andare a fare foto «all'alba», e due messaggi dopo dice che conviene andarci subito. Le sue indicazioni, in ordine: «inserisci ricordi o impulsi inventati dal master, o altri elementi di scena»; «possono essere anche i personaggi a spingerti a fare cose l'importante è che sia coerente»; «verifica queste cose con tutte le strutture di memorizzazione»; «non è solo una questione dei consigli dati»; «è importante che sia chiara l'attitudine di un personaggio in quel momento della storia». Vale nei due giochi.

**Da dove nasceva.**

- La trama vinceva sulle persone: se la tappa voleva qualcosa da un personaggio, lui lo faceva anche contro ciò che aveva detto. Succedeva anche quando il piano stesso ricordava le sue parole.
- Il server ordinava di non ridire le frasi già dette «nemmeno con altre parole», e per non ridire «all'alba» si finiva per dire il contrario.
- Ciò che prova un personaggio dei giocatori non si poteva scrivere, quindi a spingere restava quasi solo la voce degli altri.

**Le memorie, controllate una per una.** I fatti dicono che cosa è successo, le schede chi è una persona, le agende e gli scopi che cosa insegue, le relazioni come vede un altro. Nessuna diceva come si pone *adesso*, né che cosa aveva detto: viveva solo negli ultimi messaggi. Inoltre in Call of Cthulhu i ricordi inventati non si salvavano, e chi prepara scene e agende non sapeva che cosa le persone avevano già detto.

**Gli atteggiamenti** (`match/stance.ts`, chiave `stances` in Pokérole e `atteggiamenti` in Call of Cthulhu):

- Per ogni persona: come si pone adesso (che cosa prova, che cosa vuole dai giocatori, quanto si fida), da quando, com'era prima e che cosa l'ha cambiata; e le ultime 5 cose che ha detto di sapere, volere, promettere o di sé.
- **Cambia solo con una causa.** Se il piano scrive un atteggiamento diverso senza dire che cosa è successo, il server tiene quello di prima.
- Lo leggono: il piano del turno (chi è in scena o nominato, al massimo 6), chi racconta («COME SI PONE Ortensia: …»), la preparazione delle scene, il piano a lungo termine e le agende.
- Segue i cambi di nome e si annulla con il suo turno. Se l'admin riscrive la scheda di una persona (o una sua relazione, in Call of Cthulhu), l'atteggiamento si ripensa. I giocatori non lo vedono.
- **La trama non vale più delle persone.** Se la tappa vorrebbe il contrario di ciò che uno ha detto, il piano sceglie in `se_diverso`: o lo ammette davanti a loro, e dice perché, oppure la cosa arriva da un'altra parte. L'ammissione arriva sempre a chi racconta. Con un tiro in sospeso non si dice e non si salva, perché dipende dal dado.

**I controlli del server**, entrambi con un solo rifacimento del piano:

- `turnedRound`: qualcuno aveva indicato un'ora («all'alba», «domani») e adesso li manda via subito. Se succede ancora, si toglie solo la frase (`steadied`).
- `forgotten`: qualcuno aveva detto di non sapere, o di non aver mai visto, e adesso ne parla come se niente fosse. Se succede ancora, chi racconta riceve l'ordine di farglielo ammettere (`owning`).
- Gli altri modi di contraddirsi (carattere, promesse, storia personale) li tengono a bada la memoria e le regole, senza un controllo apposito.

**I personaggi dei giocatori sentono** (`match/inner.ts`):

- Il Master può raccontare sensazioni, emozioni, impulsi e ricordi. Parole, gesti e decisioni restano del giocatore. In Call of Cthulhu la paura che toglie il controllo la decide sempre la Sanità.
- I ricordi sono inventati ma piccoli: mai parenti, lutti, colpe o segreti nuovi. Diventano un fatto della memoria nei due giochi e si annullano con il loro turno. Il piano rilegge gli ultimi 3 di ogni personaggio, per non inventarne di contrari.
- Non a ogni turno: almeno due di pausa, a meno che serva da stimolo, e un ricordo una volta su due. Lo conta il server.

Versioni: `MASTER_V12`, `PLANNER_TAIL_V26`, `NARRATOR_TAIL_V14`, `PK_PLANNER_V26`, `PK_NARRATOR_V13`.

**Prova con il modello vero** (scene inventate, turni singoli):

| Caso | Prima | Adesso |
|---|---|---|
| «Vado su adesso?», dopo il consiglio dell'alba | l'ostessa si rovescia in circa 7 risposte su 12 | nessun rovesciamento su 16; 2 al limite, 1 piano rifatto |
| Custode ostile alla stampa, incontrato giorni prima | senza memoria non ne resta traccia: in una risposta su 6 dà la chiave | resta ostile in 17 su 17; nelle ultime 11, con la regola definitiva, quando cede il piano prevede che lo ammetta |
| Ostessa che «non ha mai visto» un segno, e la tappa vuole che lo spieghi | 6 su 6 lo spiega come se niente fosse (con la memoria, ma senza la regola su trama e persone) | il piano affronta la cosa in 12 su 12: ammette o corregge; nel racconto si capisce in 6 su 7 |
| La stessa, dopo che le hanno salvato il Pokémon | — | l'atteggiamento cambia per gradi; 7 piani su 10 a posto dopo il controllo, gli altri 3 con l'ammissione nel racconto |

Non ancora vista in una partita intera.

**Token in ingresso, misurati sul testo fisso dei prompt:**

| Chiamata | Prima | Dopo | Differenza |
|---|---:|---:|---:|
| Pokérole, piano | 14.874 | 16.211 | +1.337 |
| Pokérole, racconto | 2.216 | 2.614 | +398 |
| Call of Cthulhu, piano | 20.390 | 21.757 | +1.367 |
| Call of Cthulhu, racconto | 8.535 | 8.944 | +409 |
| Call of Cthulhu, altre chiamate con il prompt del Master | 5.069 | 5.423 | +354 |

A ogni turno si aggiungono gli atteggiamenti di chi è in scena: circa 250 token con una persona, al massimo 700. In uscita il piano cresce di circa 350 token. Preparazione, piano a lungo termine e agende ricevono fino a 12 persone. Nessuna chiamata nuova; il piano si rifà quando un controllo lo rimanda.
