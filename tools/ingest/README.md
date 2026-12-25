# tools/ingest

Per copiare una campagna intera dal PC alla produzione: `copy_campaign.py` (vedi `docs/DEPLOY.md`, passo 4).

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

# Campagna su più PDF, scritta per un'altra edizione delle regole (16.9)
.venv/bin/python ingest.py scenario --campaign ID --title "…" --lang en --rules-edition "CoC 5.5" \
  --part "I=BOOK_I.pdf:13-71" --part "II=BOOK_II.pdf:9-232"

# Materiale di supporto ricercabile ma escluso dal riassunto (supplementi, vecchio manuale per la conversione)
.venv/bin/python ingest.py rules vecchio.pdf --campaign ID --title "…" --lang en --kind other

# Handout e mappe (16.8): ritaglia le immagini e le carica come «da approvare».
# --kind player (giocatori), keeper (solo Master), illustration (immagini dei libri, senza il testo attorno).
# Con --scenario le etichette citate nel testo ("London Handout #1") collegano l'immagine al capitolo.
# --printed-offset: pagina del PDF meno pagina stampata nei libri dello scenario, per i rimandi «BOOK II, PAGE 12».
.venv/bin/python ingest.py images Handouts.pdf --campaign ID --scenario SID --kind player --exclude-pages 1-3 --printed-offset 2

# Personaggi pregenerati, una scheda per pagina (16.2). --propose-template, al primo giro, fa proporre
# all'LLM il modello di scheda dalla prima pagina: va controllato e salvato nella scheda Personaggi.
.venv/bin/python ingest.py pregens schede.pdf --campaign ID --pages 2-11 --scenario SID

# Una scheda personaggio di un giocatore: tutte le pagine del PDF sono un solo personaggio
.venv/bin/python ingest.py sheet scheda.pdf --campaign ID

# Riassunto delle regole (map-reduce, chiamate LLM), poi stato di documenti, scenari, job e costi
.venv/bin/python ingest.py digest --campaign ID
.venv/bin/python ingest.py status --campaign ID
```

`--dry-run` estrae e scrive il `.txt` senza caricare nulla: utile per controllare prima il risultato. Per `images` salva i ritagli in `~/gdr-materiale/immagini/<pdf>/`, mai nel repository.

## Pokérole

Legge il manuale di Pokérole e carica i dati in un gioco (docs/PIANO_POKEROLE.md, 6). Tutto ciò che legge resta in `~/gdr-materiale/pokerole/`.

```bash
# PDF -> dati.json e immagini, con l'elenco dei dubbi. Le correzioni stanno in correzioni.json
.venv/bin/python -m pokerole leggi

# Cosa invierebbe, senza inviare; poi il caricamento. Se si interrompe, lo stesso comando riprende
.venv/bin/python -m pokerole carica --campaign ID --prova
.venv/bin/python -m pokerole carica --campaign ID

# Un'avventura con i suoi personaggi pronti, da ~/gdr-materiale/pokerole/campagne/CARTELLA (formato in pokerole/campaign.py)
.venv/bin/python -m pokerole campagna CARTELLA --campaign ID --prova
.venv/bin/python -m pokerole campagna CARTELLA --campaign ID

# Test
.venv/bin/python -m unittest test_pokerole test_pdftext
```

Per un altro server: `--api URL` e la chiave in `AIMASTER_ADMIN_KEY`.

## Scelte (piano 8.3, 16.7)

- **Numeri di pagina**: sono quelli del PDF (contando da 1), non quelli stampati sulla pagina.
- **Titoli**: i livelli dell'indice del PDF (`--toc-levels`, 1 per i manuali) più i titoli riconosciuti dalla grandezza dei caratteri, al massimo 3. Un titolo è un riquadro a margine se usa un font raro fra i titoli o se ha un prefisso ripetuto seguito dai due punti ("KEEPER SUGGESTION: …"). Un riquadro non fa da genitore alle sezioni che lo seguono.
- **Manuali**: frammenti di ~500 token con 60 token di sovrapposizione. **Scenari**: ~500 token *senza* sovrapposizione, così unendoli si riottiene il testo originale (16.7).
- **Tabelle**: quelle che PyMuPDF riconosce diventano tabelle markdown. `--no-tables` le salta ed è più veloce: il manuale di CoC richiede ~2 minuti con le tabelle.
- **Immagini (16.8)**: i riquadri delle immagini di una pagina vengono raggruppati (un handout è spesso fatto di più immagini sovrapposte: carta, foto, decorazioni) e allargati al testo che toccano, perché molti handout sono testo incorniciato da piccoli ornamenti. La pagina renderizzata viene ritagliata su ogni gruppo a 150 dpi, in JPEG: PyMuPDF non scrive WebP, e servirebbe una libreria in più. Si scartano le immagini sotto i 150 pixel di lato e quelle nella stessa posizione su almeno 3 pagine (intestazioni, cornici). Le etichette come «LONDON HANDOUT #1» sopra l'immagine e i rimandi come «BOOK II, PAGE 08» sotto viaggiano col ritaglio. Una pagina con due etichette sopra un solo gruppo viene divisa in due handout.
- **Mappe come luoghi (16.8)**: una pagina con un titolo «… Map» o «… Players' Map» è una mappa, e il titolo diventa il luogo. Con `--printed-offset` i rimandi alle pagine dei libri diventano pagine dello scenario: il server ne ricava i capitoli e, se a quella pagina c'è un titolo «London 1923 Map», anche il luogo. Un'immagine senza etichetta che rimanda a una pagina di mappa è una mappa anche senza titolo stampato. `--category` forza `handout`, `map` o `prop` (materiale del viaggio: calendari, biglietti, cartoline).
- **Schede (16.2)**: il testo di ogni pagina, senza le righe verticali delle decorazioni, più i campi del modulo PDF se ci sono. Il server estrae i valori con l'LLM e li controlla sul testo: i campi del modulo vincono sull'estrazione. Ricaricare la stessa scheda non crea un doppione.
