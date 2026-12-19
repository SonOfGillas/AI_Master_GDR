# Esempio reale: Call of Cthulhu 7ª edizione

Analisi del materiale fornito da Riccardo il 19/12/2026. I PDF stanno in `~/gdr-materiale/call_of_cthulhu/`, **fuori dal repository**: sono materiale Chaosium protetto da copyright e non devono mai finire su GitHub. Qui sotto ci sono solo misure e struttura, nessun estratto.

## Materiale

| File | Pagine | Testo | TOC | Note |
| --- | --- | --- | --- | --- |
| `rule-books/call-of-cthulhu-core-rulebook.pdf` (72 MB) | 448 | 1,63 milioni di caratteri, circa **406.000 token** (inglese, circa 4 caratteri per token) | 83 voci, 2 livelli, 16 capitoli | 55 pagine quasi vuote (illustrazioni), 2.481 immagini; testo estraibile, **niente OCR**. Il capitolo 15 contiene **2 scenari** (pp. 345 e 364) |
| `scenarios/door_to_darkness_book/cha23148_-_doors_to_darkness_v1.4.pdf` | 146 | 359.000 caratteri, circa 90.000 token | 96 voci; al livello 1 ogni scenario è una voce | Introduzione per il Keeper + **5 scenari** + handout + pregenerati + indice |
| `…/doors_to_darkness_pre-generated_characters_v1.pdf` | 11 | 20.650 caratteri | nessuno | **10 investigatori**, una pagina ciascuno, testo semplice: niente campi modulo, niente tabelle |
| `…/cha23148_-_doors_to_darkness_handouts_v2.pdf` | 22 | 8.270 caratteri | nessuno | Soprattutto immagini (lettere, ritagli, mappe) |

## Scenari in *Doors to Darkness*

| Scenario | Pagine | Token circa | Supera i 4.000 token? |
| --- | --- | --- | --- |
| (Introduzione "Sharing Nightmares": consigli al Keeper, non è uno scenario) | 8–14 | 8.600 | — |
| The Darkness Beneath the Hill | 15–35 | 13.800 | sì → canone |
| Genius Loci | 36–57 | 14.100 | sì → canone |
| Servants of the Lake | 58–76 | 15.200 | sì → canone |
| Ties that Bind | 77–96 | 13.600 | sì → canone |
| None more Black | 97–111 | 14.300 | sì → canone |

- **Risposta alla domanda 6** (16.4): sì, il TOC di livello 1 separa bene le avventure. La CLI può proporre gli scenari leggendo il TOC; l'admin deve solo scartare le voci che non sono scenari (Introduzione, Handout, Pregenerati, Indice).
- Dentro gli scenari il TOC **non ha sottotitoli**. Le sezioni vanno ricavate dalle dimensioni dei caratteri: titoli a 25 pt e 17 pt, testo a circa 9–11 pt.
- **Risposta alla domanda 1** (sezione 15): gli scenari sono **più lunghi** di 15.000 caratteri (circa 55.000 ciascuno). Il percorso "canone + sezioni recuperate" (8.2) è quello normale, non l'eccezione.
- Anche il manuale base contiene scenari: il selettore (16.1) deve poter attingere sia da un libro di scenari sia dal manuale.

## Personaggi pregenerati

- 10 investigatori. Ogni pagina ha: nome, professione, età; le caratteristiche `STR CON SIZ DEX INT APP POW EDU`; `SAN`, `HP`, `MP`, `Luck`, `Move`, `Damage Bonus`, `Build`; combattimento (`Brawl`, `Dodge`, armi con danno); abilità nel formato `Nome 65% (32/13)`, cioè valore, metà e un quinto; poi Backstory (descrizione, tratti, ideologia, persone, luoghi, oggetti), Equipment e Player Notes.
- I pregenerati stanno anche dentro il libro (pp. 127–136) e **non sono legati a uno scenario specifico**. **Risposta alla domanda 7**: valgono per tutto il libro (`scenario_id` NULL).
- Il testo è pulito e i numeri compaiono come interi isolati: il controllo `not_found_in_source` (7.2) funziona. I valori "metà" e "un quinto" sono campi `derived` (`floor(x/2)`, `floor(x/5)`) e si possono confrontare con quelli stampati.
- Alcune voci del Backstory sono **vuote di proposito** (le completa il giocatore): il modello di scheda deve ammettere `null` senza segnalarlo come errore.

## Sistema di gioco (risposta alla domanda 2)

Call of Cthulhu usa un **d100 sotto la soglia**, con livelli di successo. La grammatica dei dadi di 10.4 va estesa:

- prova = `1d100 <= valore`, con esito a livelli: `critical` (01), `extreme` (≤ un quinto), `hard` (≤ metà), `regular` (≤ valore), `failure`, `fumble` (100, oppure 96–100 se il valore è sotto 50);
- dadi bonus e penalità: si tirano più decine e si tiene la migliore o la peggiore (non è `kh`/`kl` su d20);
- la difficoltà della prova (`regular`/`hard`/`extreme`) la sceglie il pianificatore; il server confronta;
- SAN, Luck e MP sono valori `dynamic`; perdita di SAN con espressioni del tipo `1/1D6` (successo/fallimento);
- le prove contrapposte confrontano i livelli di successo.

Proposta: `dice_system: "d100_levels"` nel modello di scheda, con un risolutore dedicato accanto a quello `d20`. Lo schema di "prove" del piano riceve `difficolta` e `dadi_bonus`/`dadi_penalita`. L'esito resta `success`/`failure` per le condizioni degli effetti, ma il livello si salva in `rolls.outcome_level`.

## La lingua: il punto più importante

**Il materiale è in inglese, il gioco si svolge in italiano.** Il piano presupponeva testi italiani (stemmer italiano, stima di 3,5 caratteri per token). Le conseguenze:

1. **Ricerca lessicale**: una query italiana ("provo a nascondermi") non trova nulla con FTS5 su un testo inglese ("Stealth"). Lo stemming va scelto **per documento** (`documents.lang`: `it` o `en`, con lo Snowball corrispondente), e la ricerca lessicale serve solo se la query è nella stessa lingua.
2. **Ricerca vettoriale**: bge-m3 è multilingue, quindi italiano → inglese funziona. Per i documenti in inglese la ricerca vettoriale diventa **la fonte principale**. La versione B (vettori solo sui 50 candidati FTS) non funziona tra lingue diverse. La versione A (scansione completa) sì, e i numeri sono piccoli: circa 850 frammenti di regole + circa 200 di scenario.
3. **Query ponte**: il pianificatore (o, nella chiamata unica, una regola sui termini) può produrre `parole_chiave_en` per la ricerca nel manuale. In alternativa si usa un **glossario della campagna** (termine italiano → termine del manuale, per esempio Furtività → Stealth, Individuare → Spot Hidden, Custode → Keeper), mantenuto dall'admin e usato per tradurre la query prima di FTS5. Il glossario serve anche al narratore, per usare nomi italiani coerenti.
4. **Narrazione**: il Master scrive in italiano usando fonti in inglese. Nel prompt di sistema va aggiunta una riga sui nomi: i nomi propri restano originali, i termini di gioco si traducono secondo il glossario.
5. **Stima dei token**: in inglese circa 4 caratteri per token, in italiano circa 3,5. `estimateTokens` usa la lingua del testo.
6. **Schede**: le chiavi dei campi del modello restano quelle della scheda (`str`, `spot_hidden`); le etichette per l'interfaccia possono essere in italiano.

## Handout

Gli handout sono soprattutto immagini da mostrare ai giocatori al momento giusto. Il piano attuale non li prevede. Proposta per una fase futura: l'admin "rivela" un handout nella partita e tutti lo vedono nel trascritto. Per ora restano fuori.
