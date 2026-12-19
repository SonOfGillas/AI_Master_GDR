# Avanzamento

## Fase 0: stato attuale e spike Cloudflare

**Stato:** spike verificato in locale per tutto ciò che non richiede account. Streaming LLM ed embedding attendono i token (`docs/GUIDA_ACCOUNT.md`). Le misure CPU sono rinviate alla Fase 7 (prod), come da sezione 16.3 del piano.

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
| Embedding bge-m3 | non provato: Workers AI richiede l'account Cloudflare anche in `wrangler dev` |
| Streaming LLM → WebSocket | non provato: manca `HF_TOKEN` |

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
3. Account HF e Cloudflare: guida in `docs/GUIDA_ACCOUNT.md`. Il token HF va in `spike/.dev.vars`, quelli Cloudflare in `~/.config/ai-master-gdr/cloudflare.env` (fuori dal repository).
4. `web/data/` è vuota: non ci sono campagne vecchie da importare (9.6). Va confermato che i dati non stiano altrove.
5. Piano aggiornato con la sezione 16: selettore dello scenario, solo pregenerati, prima la `versione_dev` locale. È stato aggiunto anche l'ambiente `offline` di wrangler per lo spike, senza Workers AI.
