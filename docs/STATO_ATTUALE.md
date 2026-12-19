# Stato attuale del codice (Fase 0)

Analisi del codice in `web/` al 19/12/2026, prima di qualsiasi modifica (commit `5fa29d7`).

> **Nota:** il piano chiede di confrontare il codice con `progetto.md`, ma quel file non esiste nel repository né nelle cartelle vicine. Questo documento descrive quindi il comportamento reale del codice e lo confronta con le ipotesi di `PIANO_IMPLEMENTAZIONE.md`. Se `progetto.md` esiste altrove, va aggiunto e questo confronto va ripetuto.

## Panoramica

- **Backend**: FastAPI (`web/backend/app`), circa 1.100 righe. Chiama `https://router.huggingface.co/v1/chat/completions` con `deepseek-ai/DeepSeek-V4.1-Flash`. Non c'è streaming, non si legge `usage` e non si controlla `finish_reason`.
- **Frontend**: React 19 + Vite (`web/frontend`), circa 900 righe. Non c'è router: le schede sono Chat, Documenti, Estensioni e Story log.
- **Dati**: file JSON e Markdown in `web/data/campaigns/<id>/`. Oggi la cartella è **vuota**, quindi non ci sono campagne vecchie da importare (sezione 9.6 del piano).
- **Utenti**: uno solo, in locale. Non ci sono autenticazione, personaggi, posti né dadi.
- Non ci sono test né README, e prima di questa fase non c'era git.

## 1. Dimensione reale dei prompt

Le misure vengono dai builder veri in `prompts.py`, con la stima del piano: `ceil(caratteri / 3,5)`.

| Componente | Caratteri | Token stimati |
| --- | --- | --- |
| Prompt di sistema senza documenti, con log vuoto | 2.001 | 572 |
| Con 1 PDF da 100.000 caratteri | 103.645 | 29.613 |
| Con 4 o più PDF (tetto `MAX_TOTAL_DOC_CHARS` = 400.000) | circa 404.000 | **circa 115.400** |
| Cronologia: ultimi 40 messaggi, OOG compresi | variabile | circa 6.000–12.000 con risposte da 150–300 token |
| Story log, incluso per intero nel prompt di sistema | cresce senza limite | fino a circa 11.400 (40.000 caratteri) e oltre |

Totale per un turno narrativo con il manuale caricato: **circa 125.000–140.000 token in ingresso**, sommando narratore e archivista. È coerente con la stima del piano (circa 130.000).

Ci sono altri tre punti:
- **`MAX_DOC_CHARS` (100.000) è definito in `config.py` ma non viene mai usato.** Vale solo il tetto totale di 400.000 caratteri. I documenti entrano in ordine di caricamento, quindi il primo PDF grosso si mangia tutto il budget e quelli dopo vengono troncati o restano vuoti.
- Il troncamento taglia a metà parola e a metà pagina, a 400.000 caratteri esatti. Un manuale da circa 920.000 caratteri (circa 263.000 token, la stima del piano) entra per circa il **43%**: il piano dice "circa 40%", quindi l'ipotesi regge.
- L'istruzione della modalità sta **prima** dei documenti. Cambiare modalità (Narrativa o OOG) cambia il prefisso e invalida la cache dei prefissi del provider su tutto il manuale. Lo story log sta dopo i documenti, e il prefisso dei documenti resta stabile tra un turno e l'altro.
- `max_tokens` del narratore è 4.096: non c'è un tetto vero alla lunghezza della narrazione.

## 2. Come `storage.py` scrive i file

- `_write_json` scrive in `<file>.tmp` e poi fa `os.replace`: la scrittura del singolo file è atomica, ma:
  - il nome del file temporaneo è fisso. Due scritture concorrenti dello stesso file usano lo stesso `.tmp` e possono incrociarsi;
  - non c'è `fsync`, quindi un crash del sistema operativo può lasciare un file vuoto o vecchio.
- **Non ci sono lock.** Tutte le operazioni sono read-modify-write (`add_extensions`, `update_extension`, `save_chat`, `touch_campaign`). FastAPI le esegue in handler `async` con I/O sincrono.
- **Perdita di messaggi per concorrenza**: `send_message` legge la chat all'inizio e la salva **dopo** due chiamate LLM, che possono durare minuti. Se arrivano due invii sulla stessa chat, il secondo salvataggio sovrascrive il primo: uno scambio sparisce.
- **Il messaggio del giocatore si salva solo se la chiamata LLM principale riesce.** Con un errore 502, un timeout o un errore di rete, l'azione del giocatore non viene registrata da nessuna parte.
- `save_log` scrive `story_log.md` per intero a ogni turno (tmp + replace), senza storico né backup.
- I PDF si salvano come `<id>.pdf` + `<id>.txt` + `<id>.meta.json`. Il testo viene estratto pagina per pagina con `get_text("text")`: niente OCR, niente tabelle, niente titoli o TOC.

## 3. Cosa riceve la chiamata "archivista"

È `build_log_prompt` in `prompts.py`, chiamata da `chats.py` dopo ogni risposta in modalità Narrativa:

- **system** (circa 190 token): "aggiorna story_log.md, restituisci SOLO il contenuto COMPLETO del file, conserva tutte le voci, aggiungi una voce, usa `- [AAAA-MM-DD]`".
- **user**:
  - `<log_attuale>`: **gli ultimi 40.000 caratteri** del log (`get_log()[-40_000:]`), tagliati a un carattere qualsiasi, anche a metà riga e senza l'intestazione;
  - `<azione_giocatore>`: il messaggio;
  - `<risposta_master>`: la narrazione.
- **Non riceve** la data, lo scenario, le schede, le estensioni né i messaggi precedenti. Gli si chiede `[AAAA-MM-DD]` senza dargli la data, quindi le date sono inventate.
- Parametri: modello `LOG_MODEL` (o quello principale), temperatura 0,2, `max_tokens = LOG_MAX_TOKENS` = 4.096.
- Uscita: l'intero log riscritto. Il costo in uscita cresce con il log a ogni turno: è il "circa 4.800 token in uscita" del piano.

## 4. Cosa succede quando il log riscritto viene troncato

Il controllo di validità è solo `if new_log and "#" in new_log`. Poi c'è `storage.save_log(...)`, che **sovrascrive** il file. Ci sono due modi di perdere la storia, e si attivano molto prima di quanto il piano ipotizza.

1. **Troncamento in ingresso (log oltre 40.000 caratteri).** Il modello vede solo la coda del log e restituisce la "versione completa" di quella coda. Il server la salva al posto del file intero: tutto ciò che stava prima degli ultimi 40.000 caratteri viene **cancellato in modo permanente**, al primo turno dopo la soglia e poi a ogni turno.
2. **Troncamento in uscita (log oltre circa 14.000 caratteri), il caso più grave.** Il modello deve riscrivere tutto il log, ma ha `max_tokens` = 4.096 (circa 14.000 caratteri di italiano). Quando il log supera questa dimensione, l'output si interrompe a metà. `finish_reason = "length"` non viene controllato, e l'output troncato contiene ancora `#`, quindi viene salvato: **si perde la parte finale del log**, cioè gli eventi più recenti, compresa la voce appena aggiunta.
3. Con l'output troncato manca anche la chiusura del blocco ```` ``` ````, quindi `strip_fences` non riconosce il blocco e salva nel file anche la riga ```` ```markdown ````.
4. Il modello può anche riassumere o riformulare le voci vecchie ("conserva integralmente" è solo un'istruzione). Nessun controllo lo impedisce, e non c'è un diff né una copia precedente.

Il risultato è che la memoria canonica si degrada in silenzio dopo circa 30–60 turni, a seconda della lunghezza delle voci. Questo conferma la decisione 2 del piano: trascritto append-only, memoria derivata e ricostruibile.

## 5. Altre divergenze e difetti rilevati

| Area | Comportamento attuale | Note per v2 |
| --- | --- | --- |
| Cronologia | `messages[-40:]`, poi si tolgono i messaggi di tuning: con molto tuning la cronologia effettiva scende sotto 40 | v2: `<recenti>` a budget di token |
| OOG nella cronologia narrativa | Domande e risposte OOG entrano come normali turni user/assistant nel contesto narrativo | v2: ruoli `oog_question`/`oog_answer` separati |
| Modalità | Un solo `role: user`, senza autore: un solo giocatore | v2: posti e autore preso dal posto |
| Modello per campagna | `campaign.model` esiste nel backend, ma l'interfaccia non lo espone | v2: `models_by_role` in `settings` |
| Tuning | `parse_json_array` tollera testo intorno al JSON. Deduplica solo nome+regola identici | da conservare come comportamento (10.3) |
| Errori LLM | Nessun ritentativo, nessuna gestione specifica di 402 o 429 | v2: 10.6 |
| Consumi | `usage` non viene letto né registrato | v2: `usage_log` |
| Segreti nello scenario | Lo "scenario" è un PDF come gli altri: niente canone, niente separazione dei segreti | v2: 8.2 |
| Prompt | Refusi: "(modalità in gioco):/masteri normalmente", "metà gioco" (= meta-gioco); placeholder del log vuoto ambiguo ("vorrei che tu creassi…") | sostituiti dai prompt della sezione 11 |
| Sicurezza | CORS `allow_credentials=True`, e con `CORS_ORIGINS` vuoto diventa `*`; nessuna autenticazione | v2: 12.1 |
| Frontend | `ExtensionsView`: "voce persistenti" (refuso) | da correggere nel nuovo frontend |

## 6. Cosa si riusa

- `pdf.py` (estrazione con PyMuPDF) → base della CLI `tools/ingest`, da estendere con TOC, `find_tables`, `page.widgets()` e OCR.
- Il comportamento del Tuning (configuratore → JSON di estensioni) e le tre "scope" delle estensioni.
- La struttura visiva del frontend (sidebar, schede, stile scuro) come punto di partenza per `apps/web`.
