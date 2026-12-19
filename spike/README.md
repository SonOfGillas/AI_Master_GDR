# Spike della Fase 0

Un Worker con un solo Durable Object SQLite (`SpikeDO`) che misura i quattro punti della Fase 0 del piano. Ogni operazione è una richiesta HTTP separata, così `wrangler tail` riporta il tempo CPU di ciascuna.

| Endpoint | Cosa misura |
| --- | --- |
| `POST /spike/fts/seed?from=&count=` | Inserimento di frammenti sintetici in italiano in `chunks` + FTS5 |
| `GET /spike/fts/query?q=` | Query FTS5 `bm25()`, primi 50 risultati |
| `POST /spike/embed?n=` | Embedding bge-m3 di `n` testi (Workers AI) |
| `POST /spike/vec/seed?source=random\|ai&from=&count=` | Salvataggio di vettori int8 a 1.024 dimensioni |
| `GET /spike/vec/scan?mode=full\|two_stage&qsource=random\|ai` | Scansione coseno: completa (versione A) o sui 50 candidati FTS (versione B) |
| `POST /spike/llm` | Streaming dal router HF e inoltro dei delta a tutti i WebSocket |
| `GET /spike/ws?key=` | WebSocket con la Hibernation API |
| `GET /spike/status`, `POST /spike/reset` | Conteggi e azzeramento |

Il testo è sintetico (`src/text.ts`): nel repository non entra nessun manuale. Lo stemming è volutamente rozzo; lo stemmer Snowball vero arriva nella Fase 2.

## Come eseguirlo

Prerequisiti: Node 20 o più recente, un account Cloudflare, crediti Hugging Face.

```bash
cd spike
npm install
npx wrangler login
npx wrangler secret put HF_TOKEN
npx wrangler secret put ADMIN_KEY
npm run deploy
```

In un terminale, registra i tempi:

```bash
npm run tail > tail.jsonl
```

Apri `https://ai-master-gdr-spike.<sottodominio>.workers.dev/` in **due schede**, inserisci la chiave e premi "Connetti WebSocket" in entrambe. Poi, in un altro terminale:

```bash
SPIKE_URL=https://ai-master-gdr-spike.<sottodominio>.workers.dev ADMIN_KEY=... ./run-spike.sh
```

Alla fine interrompi `tail` e riassumi:

```bash
./summarize-tail.sh tail.jsonl
```

Se `cpuTime` non compare nell'output di `tail`, leggi il tempo CPU in Dashboard → Workers → ai-master-gdr-spike → Metrics (percentili CPU) e nella scheda del Durable Object.

Per sviluppo locale senza account Cloudflare c'è `npm run dev:offline`: tutto funziona tranne gli embedding. Con l'account si usa `npm run dev`. In entrambi i casi copia `.dev.vars.example` in `.dev.vars`. Workers AI in locale chiama comunque l'API remota, e i tempi CPU locali **non** valgono come misura.
