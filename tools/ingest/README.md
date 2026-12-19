# tools/ingest

Carica manuali e scenari in un gioco dell'API locale (deve girare `npm run dev:api`). Legge il PDF con PyMuPDF e pulisce il testo: intestazioni ripetute, numeri di pagina, lettere decorative, colonne, capilettera. Poi lo divide per titoli e lo carica a blocchi di 10. Un caricamento interrotto riprende da dove si era fermato: basta rilanciare lo stesso comando.

Il testo non entra mai nel repository. Per ogni PDF lo strumento scrive accanto al PDF, in `~/gdr-materiale/`, una copia `.txt` leggibile di ciò che vedrà il modello. Se il PDF fosse dentro il repository, la copia va invece in `~/gdr-materiale/testi/`.

## Installazione (una volta)

```bash
cd tools/ingest && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

La chiave admin si legge da `AIMASTER_ADMIN_KEY` oppure da `apps/api/.dev.vars`. Non viene mai stampata.

## Comandi

```bash
# Capitoli di un PDF con pagine e token stimati, per scegliere gli scenari (16.1)
.venv/bin/python ingest.py toc ~/gdr-materiale/…/libro.pdf

# Manuale: tutto tranne le pagine indicate (copertina, scenari dentro il manuale, indice analitico)
.venv/bin/python ingest.py rules manuale.pdf --campaign ID --title "…" --lang en --exclude-pages 1-9,344-383

# Uno scenario di un libro. --prepare avvia le chiamate LLM: l'estratto per il narratore
# e, per le campagne lunghe, indice e schede per capitolo.
.venv/bin/python ingest.py scenario libro.pdf --campaign ID --title "Genius Loci" --pages 36-57 --lang en --prepare

# Riassunto delle regole (map-reduce, chiamate LLM), poi stato di documenti, scenari, job e costi
.venv/bin/python ingest.py digest --campaign ID
.venv/bin/python ingest.py status --campaign ID
```

`--dry-run` estrae e scrive il `.txt` senza caricare nulla: utile per controllare prima il risultato.

## Scelte (piano 8.3, 16.7)

- **Numeri di pagina**: sono quelli del PDF (contando da 1), non quelli stampati sulla pagina.
- **Titoli**: i livelli dell'indice del PDF (`--toc-levels`, 1 per i manuali) più i titoli riconosciuti dalla grandezza dei caratteri, al massimo 3. Un titolo è un riquadro a margine se usa un font raro fra i titoli o se ha un prefisso ripetuto seguito dai due punti ("KEEPER SUGGESTION: …"). Un riquadro non fa da genitore alle sezioni che lo seguono.
- **Manuali**: frammenti di ~500 token con 60 token di sovrapposizione. **Scenari**: ~500 token *senza* sovrapposizione, così unendoli si riottiene il testo originale (16.7).
- **Tabelle**: quelle che PyMuPDF riconosce diventano tabelle markdown. `--no-tables` le salta ed è più veloce: il manuale di CoC richiede ~2 minuti con le tabelle.
