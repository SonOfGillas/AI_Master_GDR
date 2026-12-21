# AI Master GDR

Un'app web per giocare di ruolo online con gli amici, con un LLM nel ruolo del Master. Specifica: [PIANO_IMPLEMENTAZIONE.md](PIANO_IMPLEMENTAZIONE.md). Avanzamento: [docs/AVANZAMENTO.md](docs/AVANZAMENTO.md).

| Cartella | Contenuto |
| --- | --- |
| `apps/api` | Worker TypeScript (Cloudflare) con tre Durable Objects: Directory, Campaign, Match |
| `apps/web` | Frontend React + Vite |
| `tools/ingest` | Caricamento di manuali e scenari dai PDF (Python + PyMuPDF), vedi il suo README |
| `tools/eval` | Domande di prova sulla ricerca nelle regole |
| `spike/` | Esperimenti della Fase 0 |
| `docs/` | Stato attuale, avanzamento, API, guide |

## Avvio in locale (`versione_dev`)

Prerequisiti: Node 22 (`nvm use 22`), le chiavi in `apps/api/.dev.vars` (vedi `apps/api/.dev.vars.example` e `docs/GUIDA_ACCOUNT.md`) e il token Cloudflare in `~/.config/ai-master-gdr/cloudflare.env`, fuori dal repository: serve per gli embedding di Workers AI anche in locale.

Primo avvio:

```bash
npm --prefix apps/api install && npm --prefix apps/web install
```

In due terminali separati:

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Poi apri http://localhost:5173 e sblocca l'admin con la `ADMIN_KEY` di `apps/api/.dev.vars`.

I dati locali stanno in `apps/api/.wrangler/state`, che git ignora. Cancellare quella cartella azzera tutto.

Test:

```bash
npm test
```

Il materiale di gioco (manuali, scenari, schede) **non va mai nel repository**: sta in `~/gdr-materiale/`.

## Produzione

Come mettere online API (Cloudflare Workers) e web app (GitHub Pages): [docs/DEPLOY.md](docs/DEPLOY.md).
