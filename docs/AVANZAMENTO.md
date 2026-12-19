# Avanzamento

## Fase 0: stato attuale e spike Cloudflare

**Stato:** codice pronto, misure **non ancora eseguite**. Mancano i prerequisiti manuali (vedi sotto).

### Fatto

- Il repository git è inizializzato. Il commit di partenza `5fa29d7` contiene il codice esistente e il piano. Il `.gitignore` di radice esclude segreti (`.env`, `.dev.vars`), dati di gioco (`web/data/`, `*.pdf`) e build.
- `docs/STATO_ATTUALE.md`: analisi del codice attuale, con misure dei prompt fatte con i builder veri. In sintesi:
  - circa 115.000 token di soli documenti per turno, circa 125.000–140.000 in tutto;
  - `MAX_DOC_CHARS` non viene mai usato;
  - nessun lock sui file, e il messaggio del giocatore va perso se l'LLM fallisce;
  - l'archivista vede solo gli ultimi 40.000 caratteri del log e lo riscrive per intero con `max_tokens` = 4.096;
  - la perdita di storia inizia già con un log di **circa 14.000 caratteri** (output troncato e salvato), non solo oltre i 40.000.
- `spike/`: un Worker TypeScript con un Durable Object SQLite e un endpoint per ogni misura (FTS5, bge-m3, scansione coseno int8 in versione A e B, streaming LLM → 2 WebSocket con la Hibernation API). Ci sono anche lo script `run-spike.sh`, che esegue la sequenza completa, e `summarize-tail.sh`, che riassume il tempo CPU per endpoint. Gli endpoint sono protetti da `ADMIN_KEY`, così il Worker pubblico non consuma crediti HF a chiunque.

### Misurato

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
2. **Node.js non è installato in WSL** (`node`, `npm` e `npx` mancano), quindi lo spike non è stato né compilato (`tsc`) né eseguito. Il codice non è ancora verificato.
3. Prerequisiti manuali della sezione 14: crediti e token HF, provider di DeepSeek V4.1 Flash, account Cloudflare, `wrangler login`, secret `HF_TOKEN` e `ADMIN_KEY`.
4. `web/data/` è vuota: non ci sono campagne vecchie da importare (9.6). Va confermato che i dati non stiano altrove.
