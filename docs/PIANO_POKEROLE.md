# Pokérole: piano per il secondo gioco dell'app

Stato: **approvato da Riccardo** il 23/12/2026. Fasi da 1 a 9 fatte: vedi [AVANZAMENTO.md](AVANZAMENTO.md).

Richiesta di Riccardo: una sezione dell'app per giocare a Pokérole, un combattimento molto più elaborato di quello di Cthulhu, e poter vedere i Pokémon che si hanno e quelli in campo, soprattutto durante le lotte.

Fonte: manuale Pokérole v3.0 in italiano (657 pagine), in `~/gdr-materiale/pokerole/`. Valgono le regole di `PIANO_IMPLEMENTAZIONE.md`, sezione 0. In questo documento le regole sono riassunte a parole nostre: testi, tabelle e immagini del manuale non entrano nel repository.

---

## 1. In breve

1. **Pokérole è una sezione a parte.** Chi crea un gioco sceglie Cthulhu o Pokérole. Le partite di Cthulhu restano come sono.
2. **La lotta la gestisce il server, non l'IA.** Turni, dadi, danni, stati ed effetti li calcola il codice. L'IA racconta ciò che è già successo.
3. **Una schermata di lotta** mostra i Pokémon in campo con immagine, PS, stati e azioni usate, e le mosse come pulsanti.
4. **Una pagina «La mia squadra»** mostra i Pokémon posseduti: squadra, Box, schede complete.
5. **I dati si importano dal manuale** in un archivio privato: circa 1.240 schede di Pokémon e 840 mosse, più abilità e strumenti.
6. **Si procede in 9 fasi.** Dopo la fase 4 si può provare una lotta vera in un'arena di prova. Dopo la fase 5 si gioca una storia.

---

## 2. Cosa cambia rispetto a Cthulhu

| | Cthulhu | Pokérole |
| --- | --- | --- |
| Dadi | 1d100 sotto un valore | Tanti d6 quanti Attributo + Abilità; ogni 4, 5 o 6 è un successo |
| Difficoltà | Livelli di successo | Numero di successi richiesti |
| Personaggi per giocatore | 1 | 1 allenatore e fino a 6 Pokémon in squadra, più il Box |
| Azioni per round | Di solito 1 | Fino a 5; ogni azione in più richiede un successo in più |
| Difesa | Schivare o reagire | Schivata, contrasto, mosse di reazione, protezioni, ripari |
| Effetti | Pochi | Stati, aumenti e riduzioni, meteo, terreni, trappole, campi di forza, abilità, strumenti |
| Crescita | Tra le sessioni | Continua: allenamento, mosse nuove, evoluzione, ranghi |
| Chi controlla | Il giocatore il suo PG | Il giocatore l'allenatore, e i Pokémon **in lotta**; fuori dalla lotta il Pokémon lo interpreta il Master, secondo la sua Natura |

**Si riusa**: accessi e inviti, chat e giri di dichiarazioni, memoria, tre livelli di pianificazione, notifiche e promemoria, god mode e annulla, archivio delle immagini, coda dei lavori, regole del tavolo (niente spoiler, prima il tiro poi il racconto).

**Non si riusa**: tiri d100, ferite, Sanità, Fortuna, armi da fuoco, inseguimenti, combattimento attuale, creazione dell'investigatore, parti dei prompt sul mestiere del Custode.

---

## 3. Funzionalità

### 3.1 Sezione e creazione del gioco

- Nella pagina iniziale i giochi sono divisi per sezione. Creando un gioco si sceglie il sistema.
- Impostazioni di Pokérole, scelte alla creazione:
  - Difesa Speciale basata su Vitalità o su Percezione (il manuale ammette entrambe);
  - danno letale sì o no;
  - regione e rango di partenza.
- **Storia libera.** Oggi ogni partita parte da uno scenario caricato. Il manuale di Pokérole non ne contiene uno. Serve quindi una partenza nuova: Riccardo scrive poche righe (regione, tono, obiettivo) e il Master ne scrive uno scenario intero a capitoli: luoghi, palestre, rivale, squadra criminale, finale. Sopra ci lavorano il master plan e la preparazione della sessione, come in Call of Cthulhu. Resta possibile incollare uno scenario proprio.

### 3.2 Allenatore

- Creazione guidata: idea, età, Natura, punti secondo età e rango, abilità, soldi, primi acquisti, Pokémon iniziale. I limiti li controlla il server.
- Scheda: PS, Volontà, rango, attributi, abilità, traguardi, medaglie, soldi, borsa.
- Borsa con tasca grande (non usabile in lotta), tasca piccola (usabile in lotta) e pozioni con le dosi rimaste.

### 3.3 «La mia squadra»: vedere i propri Pokémon

- **Squadra**: sei caselle con immagine, nome, tipo, rango, PS, Volontà, stato e strumento tenuto. Un Pokémon esausto è in grigio.
- **Box**: tutti gli altri, con ricerca e filtro per tipo. Si sposta un Pokémon tra Box e squadra nei luoghi che lo permettono.
- **Scheda del Pokémon**: immagine grande, attributi con il limite della specie, abilità, mosse con i dadi già calcolati («Precisione 6 dadi, Danno 7 dadi»), debolezze e resistenze, Natura, Felicità, Lealtà, Punti Allenamento, linea evolutiva.
- **Pokédex della partita**: Pokémon visti e catturati. Di quelli mai visti non si mostra nulla (regola «Mai spoilerare»).
- Ogni giocatore vede in dettaglio i propri. Dei compagni vede ciò che si vede al tavolo: specie, PS, stato.

### 3.4 Lotta

È la parte più grande: sezioni 4 e 5.

### 3.5 Cattura

- Lanciare la Ball costa un'azione all'allenatore: un tiro per colpire, poi il tiro del sigillo.
- Il server somma da solo i bonus per PS bassi e stati. Prima del lancio mostra quanti successi servono.
- Il selvatico può tentare di evitare la Ball. Un fallimento grave la rompe.
- Un Pokémon catturato entra in squadra, oppure nel Box se la squadra è piena. Felicità e Lealtà iniziali dipendono da come è stato trattato.
- Altre strade raccontate dal Master, ma registrate dal server: adozione, acquisto, scambio, amicizia, rilascio.

### 3.6 Crescita

- **Punti Allenamento** assegnati dal server a fine lotta e con le sessioni di allenamento (una al giorno di gioco).
- Si spendono per salire di rango (mai sopra l'allenatore), imparare mosse, evolversi, superare i limiti, riallenarsi. Il server mostra solo le spese possibili, con il costo.
- **Evoluzione**: a punti, con pietra, scambio, Felicità o altra condizione. La decide il giocatore, la racconta il Master, l'immagine cambia davanti a tutti.
- **Mosse**: al massimo Percezione + 3; quando se ne impara una in più si sceglie quale dimenticare.
- **Felicità e Lealtà**: le propone l'archivista in base a ciò che si ruola, al massimo di un punto per volta e sempre con un motivo visibile.
- **Disobbedienza**: un Pokémon di rango più alto dell'allenatore obbedisce poco o per niente.
- **Rango dell'allenatore**: sale con i traguardi. Li propone il Master, li conferma il giocatore.
- Le scelte fatte dove il manuale lascia spazio sono elencate in [AVANZAMENTO.md](AVANZAMENTO.md), fase 6.

### 3.7 Mondo

- Centro Pokémon, negozio con prezzi e soldi veri, pensione, uova.
- **Incontri selvatici** scelti per ambiente e con un livello di sfida calcolato: rango, vantaggio di tipo, numero di avversari. Il Master chiede «un incontro impegnativo nella foresta», il server compone la squadra avversaria.
- **Mosse usate fuori dalla lotta** (illuminare una grotta, volare, seguire una traccia): il giocatore lo scrive e il Master chiede il tiro adatto.

---

## 4. Motore di lotta

### 4.1 Principi

- Codice puro e separato: riceve lo stato e una scelta, restituisce lo stato nuovo e l'elenco di ciò che è successo. Si prova senza IA e senza rete.
- I dadi li tira il server e sono sempre visibili.
- Ogni passo si può annullare. God mode e «annulla» riportano indietro anche la lotta, i Pokémon e gli strumenti usati.
- L'IA non può cambiare PS, stati o esiti.

### 4.2 Svolgimento

1. **Inizio**: formato (selvatico, allenatore, orda, ufficiale), chi entra, abilità scelta, iniziativa.
2. **Turno**: il primo in ordine fa un'azione: mossa, manovra, attesa, cambio, strumento, cattura, fuga.
3. **Precisione**: dadi, successi richiesti (1 per la prima azione, 2 per la seconda e così via), penalità di dolore e di stato.
4. **Reazione** di chi è bersaglio: subire, schivare, contrastare, usare una mossa di reazione o una protezione.
5. **Danno**: attributo + potenza + bonus di tipo proprio + extra − difesa; poi efficacia, resistenze, immunità, brutto colpo.
6. **Effetti aggiuntivi**, poi reazioni tardive.
7. Si torna al punto 2 finché tutti hanno finito le azioni o nessuno vuole più agire.
8. **Fine round**: danni da stato e meteo, cure, durate che scadono, cambi.
9. **Fine lotta**: Punti Allenamento, soldi, cosa resta (ferite, stati), racconto.

### 4.3 Cosa deve gestire

| Area | Contenuto |
| --- | --- |
| Azioni | Fino a 5 per round, ogni mossa una volta per round, azioni doppie, triple e successive, mosse caricate, ricarica, frenesia, azione trattenuta |
| Difese | Schivata, contrasto con danno a entrambi, scudi con penalità se ripetuti, riparo, sostituto, difendere un alleato |
| Reazioni | Priorità da 1 a 6, reazioni tardive, una per turno, reazione a una reazione solo se più alta |
| Bersagli | Singolo, casuale, tutti gli avversari, area, campo, lato, alleato, sé stesso; numero massimo secondo il rango |
| Tipi | I 18 tipi, doppie debolezze, immunità |
| Stati | Bruciatura in tre gradi, congelamento, paralisi, veleno e intossicazione, sonno, confusione, tentennamento, infatuazione, inibizione, blocco |
| Aumenti e riduzioni | Vale il più alto; mosse e strumenti non si sommano tra loro, ma si sommano a un'abilità |
| Campo | Meteo, terreni, campi di forza, trappole all'entrata, sfide ambientali |
| Volontà | Ignorare il dolore, ritentare i dadi falliti, successo automatico, attivare le cure |
| Allenatore | Ordini, strumenti, mandare in campo o richiamare (due volte gratis per round, poi costa un'azione), ripararsi, entrare in campo, fuggire |
| Più combattenti | 2 contro 2, gruppo contro orda, alleati del party. Le scelte fatte dove il manuale lascia spazio sono in [AVANZAMENTO.md](AVANZAMENTO.md), fase 7 |

### 4.4 Mosse e abilità come dati

Scrivere a mano il codice di 840 mosse sarebbe lungo e fragile. Ogni mossa diventa una scheda di **effetti elementari** (circa 40), per esempio «3 dadi opportunità: tentennamento» oppure «Destrezza del bersaglio −1». Il manuale segna gli stessi effetti con delle icone ripetute, quindi gran parte del lavoro è meccanica.

Ogni mossa e ogni abilità ha uno stato:

- **automatica**: il server fa tutto;
- **parziale**: precisione e danno automatici, un effetto speciale ancora da applicare a mano;
- **manuale**: l'effetto lo decide il Master e l'admin può correggere.

Lo stato si vede nella scheda, così nessuno scopre a metà lotta che un effetto manca. Si parte dalle mosse più comuni e si misura la copertura a ogni fase.

### 4.5 Avversari

Le azioni dei nemici le sceglie il **server**, non l'IA: elenca le mosse legali, stima l'esito e sceglie secondo rango e Natura. Un selvatico inesperto sbaglia spesso, un capopalestra segue una strategia. Così la scelta è immediata, sempre valida e non costa nulla. Il Master decide prima della lotta **chi** è l'avversario e **cosa vuole** (difendere il nido, scappare, umiliare un PG).

I nemici non sfruttano informazioni che non potrebbero avere: le mosse e le abilità non ancora mostrate dai giocatori non entrano nel calcolo.

### 4.6 Giocare a distanza

È il punto più delicato. Al tavolo una reazione si dichiara in un secondo. Qui i giocatori rispondono quando possono, e un round può avere molte reazioni. Soluzioni:

- **Ordini di reazione**: ogni giocatore imposta come si comporta il suo Pokémon: «chiedimi sempre», «schiva se conviene», «contrasta se conviene», «incassa», «proteggiti sotto metà PS». Si cambiano in qualsiasi momento.
- **Notifica** solo a chi deve decidere, con un pulsante che apre la scelta. Vale il promemoria ogni 24 ore già esistente.
- **«Ho finito il round»** chiude le azioni rimaste, senza dover rispondere a ogni giro.
- **Lotte in parallelo**: se due giocatori lottano ognuno contro il proprio avversario, non si aspettano a vicenda.
- Nessun timer: resta la regola del piano principale.

### 4.7 Racconto

- Ogni passo compare subito come riga tecnica, scritta dal server («Precisione: 4 successi su 2. Schivata: 3. Colpito, 4 danni»).
- L'IA racconta **una volta per round**, e in più nei momenti forti: un K.O., un brutto colpo, una cattura, un'evoluzione, la fine.
- Il racconto riceve solo fatti già avvenuti. Il server controlla che un Pokémon non sia dato per sconfitto se non lo è.
- Se l'IA non risponde la lotta va avanti lo stesso.
- **Contesto piccolo** (richiesta di Riccardo, 23/12/2026): le chiamate di lotta ricevono solo i fatti del round, l'essenziale sui Pokémon in campo e una riga sulla scena. Niente storia completa, niente riassunti lunghi, niente testi delle mosse. Fissato nella fase 5: al massimo 650 token di fatti, circa 400 in tutto nelle prove, e 220 di risposta.

---

## 5. Schermata di lotta

Pensata prima per il telefono.

```
┌──────────────────────────────────────────┐
│ Round 2   ☔ Pioggia (3)   Lato nemico: ▲ │  campo, meteo, trappole
├──────────────────────────────────────────┤
│  [immagine]   NEMICO A     Fuoco         │
│               PS ██████░░░░  Paralizzato │
│               Azioni ●●○○○               │
│                                          │
│        [immagine]   IL TUO POKÉMON       │
│                     PS ████████░░ 6/8    │
│                     Volontà ◆◆◆◇◇        │
│                     Azioni ●○○○○         │
├──────────────────────────────────────────┤
│ Ordine:  Tu → Nemico A → Bruno           │
├──────────────────────────────────────────┤
│ [Mossa 1  Acqua ] [Mossa 2  Normale]     │  tipo, dadi, successi
│ [ 6d ≥2 · danno 7d · super efficace ]    │  richiesti, efficacia
│ [Manovre] [Strumenti] [Cambia] [Ball]    │
│ [Aspetta]            [Ho finito il round]│
├──────────────────────────────────────────┤
│ Diario della lotta                       │
└──────────────────────────────────────────┘
```

- **Immagini** di tutti i Pokémon in campo, i propri in primo piano. Un effetto breve quando uno viene colpito, cade o entra in campo; si può spegnere.
- **PS dei nemici**: solo la barra, senza numeri. Tipo e debolezze si vedono se la specie è nota al giocatore.
- **Pulsanti delle mosse** con tipo, dadi, successi richiesti in quel momento e avviso se la mossa non è utilizzabile, con il motivo.
- **Scelta del bersaglio** toccando il Pokémon.
- **Riquadro di reazione** quando si viene attaccati: chi attacca, con cosa, quanti successi ha fatto, quanti dadi si hanno per schivare o contrastare.
- **Panchina**: le icone della squadra con i PS, per i cambi.
- Con molti combattenti le schede si rimpiccioliscono; quella di chi agisce resta grande.
- Colori accompagnati sempre da testo o simbolo; utilizzabile con lettore di schermo e tastiera.

Fuori dalla lotta, nella partita, una striscia mostra la propria squadra con le immagini. Un tocco apre la scheda.

---

## 6. Dati dal manuale

### 6.1 Prova già fatta

Ho provato l'estrazione su alcune pagine, prima di scrivere il piano:

| Dato | Esito |
| --- | --- |
| Testi delle regole | Si leggono bene |
| Attributi dei Pokémon (pallini base e limite) | Sono disegni, non testo, ma si contano in modo esatto. Letti 26 riquadri su 28, in 7 pagine di regioni diverse; quelli confrontati a occhio con la pagina erano giusti. I 2 mancanti sono nella stessa pagina: causa da capire nella fase 2 |
| Immagini dei Pokémon | Ogni Pokémon è un'immagine a sé, con sfondo trasparente. Lato di circa 150–250 punti: adatta al telefono, un po' piccola a tutto schermo |
| Rango delle mosse | È un'icona colorata, disegnata come i pallini. Lettura da realizzare |
| Mosse | Testo ordinato. Gli effetti sono scritti anche a parole, le icone servono da controllo |
| Testo del Pokédex | Le colonne si mescolano: va letto per posizione, non in ordine |

### 6.2 Importazione

- Uno strumento locale in `tools/ingest/` legge il PDF e produce file in `~/gdr-materiale/`, mai nel repository.
- Controlli automatici: base non superiore al limite, 5 attributi, tipi validi, ogni mossa elencata da un Pokémon presente tra le mosse, ogni abilità esistente, linee evolutive complete.
- La traduzione contiene refusi e nomi non uniformi (alcuni rimasti in inglese). Una tabella di corrispondenze li corregge, e un elenco mostra a Riccardo i casi dubbi.
- Verifica a campione: 5 Pokémon per regione e 5 mosse per tipo, confrontati con la pagina.
- Il caricamento avviene a lotti e si può riprendere, per restare nei limiti gratuiti di scrittura.

### 6.3 Immagini e diritti

Pokémon è un marchio di altri, e Pokérole è un progetto di fan senza scopo di lucro. Quindi:

- le immagini restano nell'archivio privato e le vede solo chi è entrato con un invito;
- nel repository e nel sito pubblico non c'è nessuna immagine, nome di specie o testo del manuale: i test usano creature inventate;
- la sezione è per giocare tra amici, non per essere pubblicata.

Se un'immagine manca, la scheda mostra una sagoma con il colore del tipo.

---

## 7. Il Master di Pokérole

- **Prompt separato**: avventura, meraviglia, amicizia, umorismo, rivalità. Niente orrore né Sanità. Restano in cima le regole del tavolo.
- **I Pokémon sono personaggi**: fuori dalla lotta reagiscono secondo Natura, Felicità e Lealtà. Una battuta o un gesto a testa, come per i PNG del party.
- **Contesto**: schede sintetiche della squadra di chi è in scena, non di tutto il Box. Le regole della lotta restano fuori dai turni narrativi, come già deciso per Cthulhu.
- **Il pianificatore** può chiedere: un tiro, un incontro, una lotta con un allenatore, una visita al negozio, un premio, un traguardo. Il server controlla e applica.
- **Lungo termine**: palestre, rivale, squadra criminale e leggende come fronti.
- **God mode**: può anche correggere una lotta, un Pokémon o la borsa, e tornare indietro. Fatto nella fase 6: valori di Pokémon e allenatore, borsa, interruzione di una lotta. Resta da fare la correzione dei valori dentro una lotta in corso.
- **Spesa**: la lotta costa circa una chiamata breve per round. Va misurata nella fase 5, prima di aprire il gioco a tutti.

---

## 8. Struttura tecnica

- `campaigns.game`: `coc7` per i giochi esistenti, `pokerole3` per i nuovi.
- **Moduli per gioco**: `apps/api/src/games/pokerole/` con dadi, tipi, motore, effetti, avversari, cattura, crescita, creazione, incontri, prompt. Il codice di Cthulhu **non viene spostato**: `match.ts` riceve pochi punti di aggancio (inizio turno, tiro, effetti, stato della partita, annulla).
- **Nel gioco** (CampaignDO): `pk_species`, `pk_moves`, `pk_abilities`, `pk_items`, immagini. I dati si caricano una volta per gioco.
- **Nella partita** (MatchDO): `pk_trainers`, `pk_pokemon`, `pk_bag`, `pk_dex`, `pk_battles`, `pk_battle_events`, e lo storico per l'annulla. Gli allenatori usano gli stessi posti (`seats`) dei personaggi.
- **Aggiornamenti in tempo reale** con il WebSocket esistente: arriva solo ciò che ogni giocatore può vedere. PS esatti, mosse e strumenti dei nemici non lasciano il server.
- **Doppio tocco**: ogni scelta porta il numero del passo a cui risponde. Se il passo è superato viene rifiutata senza effetti.
- **Pagine nuove**: `pages/pokerole/` con lotta, squadra, scheda, Pokédex, creazione, negozio. Si caricano solo quando servono.

---

## 9. Fasi

Alla fine di ogni fase: test, `docs/AVANZAMENTO.md`, commit, e attesa dell'ok di Riccardo.

| Fase | Contenuto | Finita quando |
| --- | --- | --- |
| **1. Due giochi** | Campo `game`, sezioni nella pagina iniziale, punti di aggancio | Tutti i test attuali passano senza modifiche e una partita di Cthulhu si comporta come prima |
| **2. Dati** | Importazione di Pokémon, mosse, abilità, strumenti e immagini, con controlli; pagina di verifica per l'admin | Nessun errore nei controlli automatici, casi dubbi risolti, campione confrontato con le pagine |
| **3. Allenatore e squadra** | Creazione guidata, Pokémon iniziale, pagina squadra, Box, schede con immagini | Dal telefono si crea un allenatore con il suo Pokémon e si vedono entrambe le schede |
| **4. Lotta 1 contro 1** | Motore, avversari, schermata, reazioni, ordini, cambi, strumenti; **arena di prova** senza IA | Una lotta intera si gioca dal telefono; gli esempi del manuale danno lo stesso risultato; 1.000 lotte simulate finiscono senza errori |
| **5. Storia** | Prompt, storia libera, incontri, cattura, racconto della lotta, Centro Pokémon, negozio | Una sessione vera: esplorare, incontrare, lottare, catturare. Spesa misurata |
| **6. Crescita** | Allenamento, rango, mosse, evoluzione, Felicità e Lealtà, disobbedienza | Un Pokémon sale di rango, impara una mossa e si evolve in una partita di prova |
| **7. Lotte di gruppo** | 2 contro 2, orde, lotte in parallelo, allenatore in campo, ripari, sfide ambientali | Due giocatori vincono insieme contro un'orda, rispondendo in momenti diversi |
| **8. Copertura** | Mosse, abilità e strumenti rimasti parziali o manuali | Almeno 95% delle mosse automatiche; le altre in un elenco visibile. **Fatta il 23/12/2026: 851 mosse su 851, 313 abilità su 313, 60 strumenti da tenere su 60** |
| **9. Avanzate** | Morfosintonia, Megaevoluzione, Mosse Z, Dynamax, Teracristal; palestre, Lega, rivale, leggendari | Una alla volta, secondo ciò che serve alla storia. **Fatta il 23/12/2026: capitoli 13 e 14** |

La fase 4 è la più lunga. Nella fase 4 si coprono le mosse disponibili ai primi tre ranghi, che bastano per iniziare a giocare.

**Test.** Oltre a quelli del motore: annulla a metà lotta, due scelte inviate insieme, un giocatore che esce, reazione ricevuta in ritardo, squadra tutta esausta, dati nascosti che non arrivano al browser.

---

## 10. Rischi

| Rischio | Risposta |
| --- | --- |
| La lotta a distanza è lenta | Ordini di reazione, «ho finito il round», lotte in parallelo. Si prova nella fase 4 prima di costruire il resto |
| Combinazioni impreviste tra effetti | Effetti elementari, simulazioni con migliaia di lotte, correzione dell'admin durante la partita |
| Regole ambigue o tradotte male | Un elenco «interpretazioni», una riga per caso, approvato da Riccardo |
| Dati letti male dal PDF | Controlli, campione, e correzione dalla pagina admin senza rifare l'importazione |
| Cthulhu smette di funzionare | Codice separato e test esistenti invariati a ogni fase |
| Limiti gratuiti di Cloudflare | Caricamento a lotti, motore leggero, tempo di calcolo misurato nella fase 4 |
| L'IA racconta un esito sbagliato | Riceve solo fatti avvenuti; controllo sul server; la riga tecnica resta quella valida |

---

## 11. Decisioni per Riccardo

| # | Domanda | Consiglio |
| --- | --- | --- |
| 1 | Quando un nemico attacca, il gioco aspetta sempre la reazione del giocatore? | Sì, ma ognuno può impostare ordini automatici per il proprio Pokémon |
| 2 | Chi sceglie le mosse dei nemici? | Il server. L'IA decide chi sono e cosa vogliono |
| 3 | Da dove partono le storie? | Storia libera da poche righe tue, con la possibilità di caricare uno scenario |
| 4 | Quali Pokémon importare? | Tutti: il lavoro è quasi lo stesso che per una sola regione. La regione della storia decide quali si incontrano |
| 5 | Danno letale? | Spento, attivabile alla creazione del gioco |
| 6 | Difesa Speciale? | Percezione: più strategia e Pokémon più diversi tra loro. In cambio i propri Pokémon sono un po' più fragili |
| 7 | Immagini del manuale nell'archivio privato? | Sì, visibili solo a chi ha un invito |

---

## 12. I personaggi del mondo

Sono dell'ambientazione, non della trama. Ognuno ha sprite, squadra, carattere, modo di parlare, storia e, se serve, un segreto. Le schede stanno fuori dal repository e si caricano nel gioco con `python -m pokerole personaggi --campaign <id>`.

- A ogni turno il piano riceve in `<personaggi_del_mondo>` la scheda intera di chi è presente o nominato, e una riga per al massimo 4 persone che potrebbero passare di lì. Il narratore riceve solo carattere e voce, mai i segreti.
- Un nome inventato dal Master che è per caso quello di un personaggio famoso resta di un'altra persona, a meno che la scheda fosse davanti al Master o ciò che se ne dice la richiami. Il volto già visto dai giocatori decide per sempre.
- Chi non ha uno sprite suo prende quello del suo mestiere. I giocatori scelgono solo tra i mestieri.

## 13. I poteri

Megaevoluzione, Mosse Z, Dynamax, Teracristal e Morfosintonia (il legame) stanno in lotta sotto «Poteri» e non costano azioni.

| | Serve | In lotta |
| --- | --- | --- |
| Mega | Pietrachiave addosso, Megapietra tenuta, forma finale | 1 Volontà e 1 carica, poi una per round in campo; 10 cariche al giorno |
| Z | Cerchio Z addosso, Cristallo Z del tipo della mossa | Una al giorno; un'altra costa 3 Volontà a entrambi |
| Dynamax | Polsino addosso, uno stadio o un luogo della Lega | 3 round, una volta, prima di agire |
| Tera | Terasfera addosso, Teracristallo tenuto | Una volta per lotta, 1 Volontà, tipo a scelta |
| Legame | Felicità e Lealtà | Da 1 a 5, ogni livello una volta |

Questi strumenti non hanno una voce nel manuale: li definisce l'app (`powers.ts`). Le mosse Dynamax e Z nascono da quelle del Pokémon.

## 14. Palestre, Lega, chi ritorna

- **Sfide ufficiali**: `lotta.gara` nel piano (`palestra`, `torneo`, `superquattro`, `campione`), con `medaglia`, `tipo`, `doppia`. Il server dà medaglia e premio (una volta e mezza) a chi vince e tiene il conto. Medaglia e tipo sono quelli dello scenario, se ci sono.
- **Capipalestra**: squadra al livello degli sfidanti, tutta del loro tipo. Da avanzato in su usano il potere della regione: Alola Z, Galar Dynamax, Paldea Tera, altrove Mega.
- **La strada**: 8 medaglie, Torneo in 5 turni, Via Vittoria, Superquattro, Campione. Il Master ne legge solo quando c'entra (`<sfide>`, al massimo 700 token).
- **Chi ritorna**: chi ha un nome e ha già lottato torna con gli stessi Pokémon, cresciuti, e ricorda com'è andata. Così funziona il rivale.
- **Leggendari**: solo con livello «estremo». Uno catturato non si incontra più.
- **Doni rari**: gli strumenti dei poteri li può dare il Master da 3 medaglie o rango avanzato, uno ogni 15 turni, oppure l'admin.

## 15. La mappa

Richiesta di Riccardo del 23/12/2026: una schermata che si disegna con le aree inventate giocando, con gli sprite dei vecchi giochi.

- **Aree e luoghi.** Un'area è una città, una strada, un bosco, una grotta. Ogni area ha dentro i suoi luoghi: molo, palestra, Centro.
- **Chi decide.** Il Master dice in quale area si è e quali altre sono state nominate, con la direzione rispetto a una già nota. Il server sceglie il posto sulla griglia, una volta sola: un'area non si sposta più e due aree non si sovrappongono. Se il Master non dice l'area, si resta in quella di prima.
- **Niente anticipazioni.** Un'area entra sulla mappa solo se il suo nome è comparso nel racconto. Chi l'ha solo sentita nominare la vede sotto le nuvole.
- **Collegamenti.** Una strada unisce le aree tra cui si è passati, o quella nuova e la vicina indicata. Sull'acqua diventa un ponte di assi.
- **Che cosa ricorda ogni area:** giorno della prima visita, Centro, negozio, palestra, luoghi, persone, Pokémon selvatici incontrati. Li scrive il server, senza chiamate.
- **Annulla** riporta indietro anche la mappa.
- **Partite già cominciate.** Finché non c'è un turno nuovo si vede solo il posto attuale. Al primo turno il Master riceve i posti già visitati e li mette in mappa.
- **Disegno.** `mapart.js` decide che cosa va dove, sempre uguale per la stessa area. Le tessere sono un'immagine sola (`mappa/tessere.png`) che sta nella cartella privata e si carica nel gioco: `python -m pokerole mappa --campaign <id> --api <indirizzo>`. La grafica è di Nintendo e Game Freak: mai nel repository. Senza tessere la mappa si vede a colori piatti.

## 16. Le strade

Richieste di Riccardo del 23/12/2026: strade come i percorsi dei giochi, che collegano i posti, con Pokémon propri, segreti, personaggi e missioni.

- **Quando nasce una strada.** Tra due paesi, verso un'isola, o quando il Master dice per che strada si arriva a un posto. È un'area a sé, in mezzo alle due: «Percorso 1», «Percorso 2» e così via, o il nome che le dà il Master. Verso un'isola passa sul mare. I posti vicini (un bosco sopra il paese) restano uniti senza strada; le aree già in mappa non si spostano.
- **Pokémon.** Il server ne sceglie cinque dai dati del gioco, per ambiente, regione e forza del gruppo: quattro comuni e uno raro. Non cambiano più. Gli incontri su quella strada usano solo loro; quello raro esce circa una volta su otto, o se lo si cerca. Fanno eccezione un Pokémon già comparso nel racconto e le sfide estreme. Mai leggendari.
- **Persone, segreto, missione.** Due persone, un segreto e una missione per strada, inventati da una chiamata piccola (`PK_ROAD_V1`) appena la strada è vicina. Non conosce la trama, quindi non può rovinarla. Nessuno aspetta; se non riesce, la strada funziona lo stesso.
- **Il viaggio.** La prima volta si finisce il turno sulla strada e lì succede qualcosa; poi si arriva. Una strada già fatta si attraversa subito.
- **Niente anticipazioni.** Segreti, persone e missioni non arrivano alla pagina finché non si scoprono. Si vede solo quante specie mancano.
- **Missioni.** Si prendono accettando a voce e si chiudono quando la loro condizione è successa. Paga il server, una volta sola: 200 ₽ per rango a ogni allenatore (Principiante 200) e un oggetto da negozio al primo.
- **Annulla** riporta indietro anche segreti, missioni e premi.

## 17. Volontà, Ball, concorsi, palestre

Verifica chiesta da Riccardo su sette punti (25/12/2026), con le regole del manuale accanto.

- **Punti Volontà** (pp. 28, 72). Massimo = Percezione + 3, per gli allenatori e per i Pokémon. Tre usi, uno per volta: *stringere i denti* (il dolore toglie un successo in meno), *tentare la sorte* (a ogni tiro si ritira un dado fallito), *sfidare il destino* (un successo sicuro). Fuori dalla lotta i primi due valgono per tutta la scena: finché il posto non cambia, o per sei ore. Sorte e destino non si sommano. Chi spende l'ultimo punto crolla a fine scena, e lo si legge prima di spenderlo. Tornano con il riposo, vincendo, con un traguardo raggiunto, allenandosi. Il Master può chiedere un tiro di Volontà: tanti dadi quanti i punti massimi, e il dolore non conta. Il dolore non conta nemmeno sui tiri di Vitalità.
- **Trattenere l'azione** (p. 76). Si passa la mano e si agisce appena un altro ha fatto la sua mossa. Se trattengono tutti, il round finisce. Prima l'azione trattenuta andava persa.
- **Trattenere il colpo** (p. 77). Metà danni, nessun effetto aggiunto su chi è colpito, niente dadi in più con un critico: anche insieme.
- **Dadi.** Rotolano e si fermano uno dopo l'altro; l'esito compare quando sono fermi. Chi ha chiesto al dispositivo meno movimento li vede già fermi.
- **Dentro o fuori dalla Ball.** Il server lo sa per ogni Pokémon. Si cambia con «Richiama» e «Fai uscire», o scrivendolo: le parole del giocatore valgono più del piano. Chi è nella Ball non vede, non sente e non agisce; il narratore ne riceve solo il nome. Chi finisce una lotta in campo resta fuori; un esausto non esce.
- **Concorsi di bellezza.** Il manuale li nomina e non dà regole: queste sono nostre, sui suoi dadi. Cinque categorie, una per Attributo sociale. Tre prove: il Pokémon si presenta, mostra una mossa (due dadi in più se il tipo piace alla giuria), poi chiude con l'allenatore (più sono legati, più dadi). Ogni successo è un punto. Un numero rischioso vale due punti in più con almeno tre successi, zero con meno. Da uno a tre rivali, forti quanto il rango; chi la storia ha già mostrato tiene il suo Pokémon. Il primo vince un fiocco e 300 ₽ per rango, il secondo 100. Gioca tutto il server, senza chiamate; il Master racconta l'esito.
- **Cure in lotta** (pp. 69, 77, 82). Un'azione dell'allenatore e un tiro di Acume + Medicina; servono tanti successi quante azioni ha già speso, più uno. Il Pokémon curato perde un'azione. Al massimo 3 PS per round, tranne le cure complete. La pagina dice dadi, probabilità e motivo quando non si può.
- **Palestre** (pp. 15–16, 630–631). Prima la prova del posto o un allievo da battere, poi il capo: lo garantisce il server. Conta una prova riuscita; dopo due tentativi il capo accetta comunque, così nessuno resta alla porta. Niente strumenti dalla borsa, capo più attento, medaglia e premio dal server. Chi perde non paga e può riprovare. Una macchina per una mossa ogni due medaglie.

## 18. Avventure e personaggi pronti

- **Che cos'è un'avventura.** Titolo e presentazione per i giocatori; indicazioni e copione per il Master. Sta nel gioco, non nella partita: la stessa si può giocare più volte.
- **Personaggi pronti.** Allenatore, squadra, borsa, soldi, una riga di presentazione. Legati a un'avventura o liberi per ogni partita. Ognuno lo prende un giocatore solo per partita. Chi esce dalle regole di creazione è ammesso, con un avviso.
- **Pokémon in breve.** Basta scrivere specie e rango: punti e mosse li mette il server.
- **Da dove.** Dalla pagina «Avventure e personaggi» del gioco, o da una cartella privata con `python -m pokerole campagna CARTELLA --campaign ID`. Ricaricare aggiorna ciò che ha lo stesso titolo o nome.
- **In partita.** L'admin sceglie l'avventura prima di cominciare. I giocatori vedono titolo, presentazione e personaggi; copione e indicazioni non arrivano mai alla loro pagina.
- **Dove sta il materiale.** Solo in `~/gdr-materiale/pokerole/campagne/` e nel gioco. Mai nel repository.

## 19. God mode

Richiesta di Riccardo del 26/12/2026: la stessa God mode di Call of Cthulhu, adattata a Pokérole.

- **Come si usa.** L'admin scrive a parole sue che cosa correggere, dal pulsante «God mode» sotto la storia. Una chiamata piccola (`PK_GOD_V1`) lo traduce in operazioni; il server controlla ognuna e la applica. Se una non va, le altre valgono lo stesso.
- **Che cosa cambia.** Schede di allenatori e Pokémon (ogni valore, rango, mosse, medaglie, traguardi), Pokémon e strumenti dati, tolti o passati, chi è fuori dalla Ball, scena, ora, memoria, mappa, missioni, incontri, sfide, concorsi, tiri attesi, prove di palestra. In lotta: PS, Volontà e stato di chiunque sia in campo, o lotta fermata.
- **Tornare indietro.** Fino a un racconto del Master, o a una giocata: allora il Master risponde di nuovo. Arriva a 40 turni fa, e sempre all'inizio della storia. Per questo ogni turno conserva com'era il tavolo anche alla sua fine. Non si può annullare.
- **Regia e piano.** Un'indicazione di regia vale a ogni turno finché non la si toglie; se riguarda il modo di raccontare la legge anche il narratore. Una di piano rifà subito il master plan. Restano anche tornando indietro.
- **Il Master riprende.** Dopo ogni correzione racconta la situazione nuova, senza nominarla. Non lo fa se sono cambiati solo regia o piano: non c'è niente di diverso da raccontare. Se si aspettano dadi, una lotta o un concorso, ne tiene conto nel turno dopo.
- **Niente anticipazioni.** I giocatori leggono solo ciò che cambia sul tavolo. L'istruzione, i fatti segreti, la regia e il piano li vede solo l'admin.
- **Annulla** toglie la correzione e il suo racconto, anche a lotta in corso.

## 20. Traguardi proposti dal Master

Richiesta di Riccardo del 26/12/2026: il Master propone traguardi nati dalle giocate, all'altezza del rango; il giocatore accetta o rifiuta.

- **Quando.** Al più uno ogni sei turni per allenatore, o al turno dopo un traguardo raggiunto. Mai due proposte insieme, né più di due traguardi della storia ancora aperti. Se le giocate non dicono niente, nessuna proposta.
- **Da dove nasce.** Una chiamata piccola in sottofondo (`PK_GOALS_V1`): nessuno aspetta. Vede solo ciò che i giocatori sanno, quindi non può anticipare niente.
- **Misura.** Per ogni rango è scritto che cosa vale un traguardo e che cosa è troppo poco, seguendo quelli suggeriti dal manuale (pp. 30-31). Il modello deve dire per quale rango sarebbe un'impresa.
- **Controlli del server.** Scarta e fa rifare: imprese di un altro rango, catture di Pokémon troppo deboli o troppo forti, medaglie già vinte o fuori portata, troppe poche specie, traguardi già avuti, raggiunti o rifiutati.
- **Risposta.** «Accetto» o «No, grazie» nella storia o nella scheda. La vede solo il suo giocatore; il tavolo legge solo i traguardi accettati.
- **Salire di rango.** Ne servono tre, e almeno tanti quanti se ne è dati il giocatore. Quelli accettati dalla storia contano come gli altri ma non aumentano il numero: accettare non allunga la strada.
- **Rango nuovo.** Quando un allenatore può salire, il Master prepara fino a tre traguardi per il rango che lo aspetta. Quelli non raggiunti restano scritti nel modulo: si tengono o si tolgono.

## 21. L'archivio del copione

Richiesta di Riccardo del 26/12/2026: una campagna lunga, con informazioni sparse tra trama, personaggi, luoghi e Pokémon di zona, non si taglia. Il Master deve trovare da solo ciò che gli serve; chi scrive il master plan vede tutto il testo.

- **Il testo resta intero.** Fino a 1.000.000 di caratteri. Oltre, la pagina lo dice e non salva: non taglia mai. All'avvio della storia il copione viene diviso ai suoi titoli in sezioni, e le sezioni lunghe in schede di circa 900 token. Ogni riga sta in una scheda; una tabella spezzata ripete l'intestazione. Senza titoli si usano le righe come «Atto II» o i paragrafi.
- **Ricerca.** Per parole (FTS5, il titolo pesa di più) e per significato (bge-m3, calcolato in sottofondo), fuse insieme. Se il significato non è disponibile bastano le parole.
- **Scenario e master plan** leggono il copione intero. Se un fornitore rifiuta un testo così lungo, il piano si rifà con le sezioni scelte dall'archivio.
- **Preparazione delle scene.** Fino a 60.000 token legge tutto. Oltre, una chiamata piccola (`PK_RESEARCH_V1`) sceglie dall'indice dei titoli le sezioni che servono; il server aggiunge il capitolo in corso, il successivo e le persone della scena. Ogni scena preparata annota le sue sezioni.
- **Turno.** Riceve fino a 6.000 token di schede: ciò che dicono i giocatori, chi è presente, il posto, la scena preparata, i selvatici dei luoghi nominati, le strade se qualcuno si mette in viaggio. Vale per ogni copione, anche corto.
- **Pokémon.** Le specie scritte nelle schede pescate sono ammesse come se la storia le avesse nominate.
- **Niente spoiler.** Le schede le legge solo chi pianifica il turno, mai il narratore. Le righe «Nasconde», «Segreto», «Verità» entrano fra le cose che un invito o una presentazione non può rivelare.
- **Le immagini** non si leggono: il loro contenuto va scritto nel copione, in una sezione sua.
- **Per l'admin.** «Avventure e personaggi» dice in quante sezioni è diviso il copione; «Regia», alla voce Scenario, quali pagine ha riletto l'ultimo turno.
- **Storie già cominciate.** L'archivio nasce al primo turno dopo l'aggiornamento.

## 22. Il dialogo prima di giocare

Richiesta di Riccardo del 26/12/2026, per tutti i giochi: scelto il personaggio, si apre una finestra in cui il Master presenta la storia senza spoiler e decide con il giocatore da dove parte.

- **Quando.** Appena un giocatore ha un personaggio: pronto, creato da lui o portato da un'altra partita. Si apre da sola la prima volta; chiusa, resta una barra per riprenderla. In Pokérole anche per chi si unisce a storia cominciata, prima della sua prima giocata; in Call of Cthulhu anche per il personaggio nuovo dopo una morte: il suo arrivo si scrive dopo l'accordo.
- **Chi parla non conosce lo scenario.** Così non ha niente da lasciarsi sfuggire. I passaggi sono tre:
  1. **Scheda pubblica**, una volta per partita: una chiamata legge lo scenario intero (fino a 320.000 token) e scrive ciò che direbbe un abitante qualunque: contesto, luoghi, persone, modi di entrare, limiti. Per ogni persona dichiara che cosa lo scenario nasconde: se c'è qualcosa, il server la toglie, insieme alle righe che la nominano. Due revisori, uno sui fatti e uno sui sottintesi, danno un verdetto su ogni riga; senza due «ok» la riga cade.
  2. **Dialogo**: il Master legge solo scheda pubblica, personaggio, nomi degli altri personaggi e conversazione.
  3. **Controllo** di ogni risposta con lo scenario intero, con gli stessi due occhi: segreti indovinati per caso, fatti che devono ancora succedere, inizi che non reggono. A chi parla si dice quali frasi rifare, mai il perché. Dopo tre tentativi le frasi rimaste si tolgono.
- **Se un controllo non risponde**, il giocatore non legge niente e può riprovare.
- **Memoria del fornitore.** Lo scenario apre le richieste 1 e 3 ed è sempre uguale: dalla seconda chiamata è già in memoria.
- **A storia cominciata** la scheda pubblica è una per ogni nuovo arrivato e dice solo dove può incontrare il gruppo.
- **Che cosa si decide.** Luogo, situazione, legami, ciò che il personaggio sa. In più una nota solo per il Master, scritta dal controllo: come intrecciare quell'inizio alla trama. Il giocatore conferma, chiede modifiche o lascia decidere al Master. Al massimo 12 messaggi suoi.
- **Dove finisce.** In scenario (se lo scrive il Master), master plan, preparazione e apertura. Se cambia l'avventura o lo scenario della partita, il dialogo ricomincia.
- **Gli altri giocatori.** Ciò che uno ha deciso con il Master non si racconta agli altri: lo legge solo il controllo.
- **Non blocca nessuno.** L'admin vede chi sta ancora parlando con il Master e può cominciare lo stesso.

## 23. Le mosse fuori dalla lotta, le scene e le icone

Richiesta di Riccardo del 27/12/2026: le mosse devono servire anche nella storia, con una definizione di scena e un avviso quando un effetto si interrompe. In più, icone del manuale su ogni mossa e una grafica migliore per debolezze e resistenze.

- **Che cos'è una scena.** Comincia quando finisce la precedente. Finisce quando il gruppo cambia zona della mappa (non se la zona cambia solo nome), dopo 6 ore di gioco, quando la situazione si chiude (lo dice il Master) o quando comincia una lotta, per chi vi entra.
- **Quanto dura un effetto.** «Per l'intera scena»: fino a fine scena. Un certo numero di round: circa 10 minuti di gioco. Sonno, paralisi e simili: qualche ora. Ciò che un Pokémon ha su di sé finisce anche se rientra nella Ball o va esausto.
- **Avvisi.** La storia scrive che cosa ha fatto la mossa e quanto vale; quando smette, quali mosse e perché. Gli effetti ancora attivi sono sempre in vista.
- **Come si usa.** Dal pulsante «Usa una mossa» (Pokémon, mossa, su che cosa) o scrivendolo. Le regole le applica il server: conosce la mossa, è fuori dalla Ball, non è esausto, non è in lotta, ha la Volontà.
- **Tiro.** Con i dadi di Precisione della mossa, solo se qualcosa si oppone. Chi si rafforza, si cura, aiuta un compagno o cambia il tempo ci riesce e basta.
- **Che cosa fa.** Ricavato dai dati della mossa: aumenti ai tiri (al massimo +3), PS, problemi di stato, tempo. Un colpo ha l'effetto del suo tipo: scalda, bagna, taglia, illumina. Il resto lo decide il Master.
- **Cure.** Quelle che costano Volontà la spendono. Le altre valgono una volta per scena.
- **I Pokémon degli altri.** Anche quelli degli NPC e i selvatici usano le loro mosse nella storia. Il Master riceve l'elenco di chi è in scena con ciò che sa fare; chi arriva dopo usa solo mosse che la sua specie può imparare. Durata, avvisi e cure seguono le stesse regole. Le mosse di uno stesso Pokémon restano le stesse al suo rango, e quelle che ha mostrato le ha anche in lotta.
- **Icone.** 206 disegni del manuale, ritagliati dallo strumento di import e caricati nel gioco come le altre immagini: non sono nel repository. Ogni icona ha una spiegazione; il testo della mossa resta.
- **Debolezze e resistenze.** Due riquadri, «Attento a» e «Si difende bene da», con i danni in più o in meno.

## 24. Tiri con una posta e presenze con uno scopo

Richiesta di Riccardo del 28/12/2026, dopo aver giocato: spesso non era chiara la conseguenza di un tiro, un fallimento non costava niente, e in scena comparivano persone e cose che non portavano a nulla.

- **Quando si tira.** Solo se l'esito è incerto e sia riuscire sia fallire cambiano qualcosa. Altrimenti la giocata riesce e basta. Se il giocatore chiede di tirare, si tira, con una posta vera.
- **Prima dei dadi.** Il pianificatore scrive perché si tira, che cosa si ottiene, che cosa si perde e se ci si fa male (1 o 2 PS). Il server rimanda indietro un tiro senza posta, o con una posta vuota come «non succede niente».
- **Che cosa vede il giocatore.** Prima dei dadi: solo che cosa tenta e quale tiro serve. Che cosa succede se riesce o se fallisce lo sa solo il Master, anche come avvertimento (Riccardo, 29/12/2026). Vale nei due giochi e per i tentativi in lotta. Unica eccezione il tiro forzato di Call of Cthulhu: lì il Master annuncia il rischio.
- **Dopo i dadi.** Succede ciò che era stato deciso. Con un successo pieno c'è un vantaggio in più, con un disastro un secondo guaio. Se il piano dimentica la conseguenza, vale quella decisa prima.
- **Detta chiaramente.** Dopo il racconto una riga dice che cosa ha comportato il tiro, verde o rossa. Se conterrebbe un segreto, la conseguenza si omette.
- **Ferite.** I PS li toglie il server: uno in più con un disastro, e mai sotto 1.
- **Perché è in scena.** Per ogni persona o cosa secondaria il pianificatore scrive perché c'è e a che cosa porta. L'elenco torna a ogni turno. Dopo 4 turni senza esito, la voce chiede di arrivare al dunque o di uscire di scena.
- **Chi non ha uno scopo.** Il server rimanda il piano una volta. Se manca ancora, il turno va avanti e al turno dopo il pianificatore se lo vede segnalato.
- **Chi legge gli scopi.** Solo l'admin, in Regia, sotto «Perché è in scena». Non arrivano ai giocatori né al narratore.
- **Pokémon degli altri.** Un Pokémon nominato insieme a una persona («un ragazzo con un Nebulone») resta di quella persona.

### Lo stesso in Call of Cthulhu

Richiesta di Riccardo dello stesso giorno. Il modulo è in comune (`match/stakes.ts`); cambia ciò che segue.

- **Eccezioni.** La Sanità segue le regole del manuale e non ha bisogno di una posta. Lotte e inseguimenti restano com'erano.
- **Indizi necessari.** Con un fallimento arrivano lo stesso, ma a un prezzo.
- **Ferite.** Non c'è un valore fisso: il danno lo tirano i dadi del manuale, dopo il tiro.
- **Tiro forzato.** Se fallisce, oltre alla conseguenza decisa c'è un secondo guaio.
- **Prima i dadi.** Se tutte le giocate aspettano un tiro, il racconto non parte. Negli altri casi il server toglie dal piano ciò che lascerebbe capire l'esito, in un senso o nell'altro: nessuno sente, si volta o si convince prima dei dadi.
- **Chi ha già un'agenda.** I compagni e i PNG della trama non hanno bisogno di uno scopo scritto; chi è solo di passaggio sì.
- **Dove si leggono gli scopi.** Memoria del Master, scheda «Stato», «Perché è in scena». Se un turno si annulla, tornano com'erano.

## 25. Più giocatori nello stesso turno

Richiesta di Riccardo del 28/12/2026, per entrambi i giochi: le giocate non devono avvenire per forza tutte insieme, e nessuna deve essere dimenticata. Il modulo è in comune (`match/ladder.ts`).

- **La scaletta.** Per ogni giocata il pianificatore scrive chi la fa, che cosa fa, che cosa cambia e in quale passo succede. Lo stesso passo vuol dire insieme. Conta il tempo nella storia, non chi ha scritto per primo. Chi agisce dopo trova la scena come l'hanno lasciata gli altri.
- **Due cose in una giocata.** Diventano due voci, ognuna con la sua reazione.
- **Con una condizione.** «Se Ada riesce la seguo» succede solo se la condizione si avvera. Altrimenti il personaggio si ferma e vede che cosa succede invece.
- **Nessuna persa nel piano.** Se manca un giocatore, il server rimanda il piano.
- **Nessuna persa nel racconto.** Il narratore riceve la scaletta. Se non nomina un giocatore, riscrive una volta. Se manca ancora, il server aggiunge la conseguenza decisa nel piano, prima dell'invito finale.
- **Limite del controllo.** Il server vede se un giocatore è nominato, non se la risposta è buona. Per chi fa due cose, che siano raccontate entrambe dipende dalle istruzioni.
- **Giocate molto lunghe.** Se insieme non entrano nella chiamata, si accorciano le più lunghe e non se ne toglie nessuna (Pokérole).
- **Impossibile per uno solo.** Le altre giocate succedono lo stesso. Un tiro non rende possibile ciò che non lo è, come volare senza ali.
- **Con i dadi, in Pokérole.** Se qualcuno deve tirare, tutto si racconta dopo il tiro, come prima.
- **Con i dadi, in Call of Cthulhu.** Chi non dipende dal tiro ha subito la sua risposta. Chi tira, e chi aspetta il tiro di un altro, resta in sospeso con le sue parole e riceve risposta nel turno dopo i dadi; se manca, il piano torna indietro. Se intanto quel giocatore fa altro, vale la giocata nuova.

## 26. Lotte con tre o quattro giocatori

Richieste di Riccardo del 28/12/2026. Fra cinque proposte ha scelto le mosse prenotate, con due fronti quando la scena lo chiede. Poi ha chiesto che la difficoltà si decida prima di ogni lotta e che lo scontro si tari su quella, soprattutto con più giocatori contro un solo PNG.

### Aspettare meno

- **Prenotare.** Chi aspetta sceglie già mossa e bersaglio, fino a cinque azioni. Il server le gioca quando tocca a quel Pokémon.
- **Che cosa si prenota.** Mosse, passare la mano, finire il round, cambio, manovre, fiamme e ghiaccio. Non strumenti, Ball, Volontà, trasformazioni e fuga.
- **Quando la prenotazione cade.** Se il Pokémon sente più dolore, se davanti c'è un altro avversario o se la scelta non è più valida, il gioco la richiede e dice perché.
- **Ordine libero fra compagni.** Se due giocatori sono vicini nell'iniziativa, senza avversari in mezzo, agisce per primo chi è pronto. Le altre regole del manuale non cambiano.
- **Annullare.** Chi annulla la propria scelta non toglie le prenotazioni degli altri.

### Due fronti

- Il pianificatore può dividere il gruppo in due lotte in parallelo (`secondo_fronte`), solo con almeno tre allenatori e solo se la scena ha davvero due posti o due avversari.
- Ogni allenatore sta da una parte sola. Se i conti non tornano, il server rimanda il piano.

### Quanto deve essere difficile

- **Lo decide il Master, prima.** Per ogni scontro sceglie il livello e scrive il motivo (`perche_livello`). Senza motivo il piano torna indietro. Il motivo lo vede solo l'admin.
- **Lo mette in pratica il server.** Quando la lotta comincia, `balance.ts` prova in anticipo lo scontro con i colpi medi delle squadre che entrano davvero, e ne ricava la probabilità di vittoria dei giocatori. Poi cambia gli avversari finché si avvicina a quella voluta.
- **Che cosa cambia.** Il rango (fino a due in più o in meno), i PS e, per chi è in minoranza, alcune azioni gratuite a round. La pagina lo mostra sugli avversari.
- **Obiettivi.** Vittorie: facile 95%, normale 85%, impegnativo 68%, difficile 48%, estremo 30%.
- **Facile** non rinforza mai nessuno.
- **Quando gli avversari sono troppo forti.** Scendono di rango; se sono già al più basso, hanno fino a metà dei PS. Se non basta, qualche selvatico del branco si tiene lontano, e la pagina lo dice. A un allenatore non si toglie nessuno.
- **Le ferite** con cui si entra non rendono la lotta più facile: si pesa la squadra intera.
- **Un giocatore solo** contro un selvatico facile o normale lo trova com'è. Negli altri casi i cambiamenti sono più piccoli: un rango, metà PS in più se gli avversari non sono in minoranza, il doppio se lo sono.
- **Quanti Pokémon ha un PNG.** Contro tre o più allenatori sono quelli che dice il Master, anche uno solo: sarà lui a valere per tutti.
- **Cattura.** Un esemplare con più PS, una volta preso, torna a quelli normali.

La formula viene da 1.768 lotte giocate dal motore, 952 delle quali con tre giocatori contro un PNG. Verifica su lotte nuove, tre contro un PNG, dopo la taratura:

| Livello | Voluto | Vinte | Lotte |
| --- | --- | --- | --- |
| normale | 85% | 81% | 211 |
| impegnativo | 68% | 62% | 207 |
| difficile | 48% | 51% | 209 |
| estremo | 30% | 36% | 203 |

Sono due serie sommate. In queste lotte sceglie il computer per entrambe le parti, senza strumenti; l'errore è di circa sei punti. Con quattro giocatori le prove sono poche (84 in tutto): 85, 78, 57 e 14%.

## 27. Interpretare durante la lotta

Richiesta di Riccardo del 28/12/2026. Fra quattro piani ha scelto A, B e C; la scena libera fra un round e l'altro resta da parte.

### A. Battute e gesti

- Due per round, fino a 200 caratteri, da soli o insieme alla mossa, anche mentre si aspetta.
- Non cambiano i dadi e non fermano nessuno. Il racconto del round li riprende con le parole del giocatore, e il Master li ritrova quando la storia continua.

### B. Tentare qualcosa che non è una mossa

- Il giocatore scrive l'idea. Il Master dice, prima dei dadi, che tiro serve. Che cosa succede nei due casi è già deciso, ma si scopre dopo. Il giocatore tira o lascia perdere.
- Tira sempre l'allenatore. Costa una delle sue azioni del round; un tentativo per round, fino a tre idee proposte. Aspetta solo chi scrive.
- Se riesce, un effetto solo, da una lista chiusa applicata dal server:

| Effetto | Che cosa fa |
| --- | --- |
| slancio | dadi in più alla prossima mossa di un compagno |
| disturbo | 2 dadi in meno alla prossima mossa di un avversario |
| attira | gli avversari se la prendono con un Pokémon scelto |
| riparo | un riparo; non nelle lotte ufficiali |
| scuote | toglie confusione o infatuazione |
| resa | l'altra parte si offre di smettere |
| scena | cambia la scena, non i numeri |

- Se fallisce: il proprio Pokémon ha un dado in meno, l'avversario ne ha uno in più, oppure si perde solo l'azione.
- La resa si può ottenere dal secondo round, quando gli avversari hanno al massimo metà dei PS, mai in uno scontro estremo e mai nelle lotte ufficiali.
- Annullare il tiro rimette il tentativo com'era, da tirare di nuovo.

### C. L'avversario dialoga

- Reagisce a ciò che conta: un Pokémon va a terra, ne entra uno nuovo, un colpo toglie almeno il 40% dei PS, la sua squadra è allo stremo (35% dei PS), la lotta finisce. Vale per i Pokémon di entrambe le parti.
- Risponde a ciò che i giocatori gli dicono, una volta per round.
- Parla secondo il suo carattere: la presentazione con cui è arrivato, la scheda della trama (ruolo e voce, mai ciò che nasconde), quella che il Master ha scritto giocando, o quella del personaggio canonico.
- Se gli avversari sono più persone («Ivo e Mirta»), possono parlare in due, anche fra loro. Con due fronti ogni lotta ha la sua voce.
- Limiti: da solo una volta per round, due se qualcuno cade; in tutto 12 per lotta, più quella allo stremo e l'ultima.
- Può diventare più aggressivo, più prudente o, allo stremo, offrire la resa. La resa vale se accettano tutti i giocatori in campo; se uno rifiuta, si continua.
- Se il modello non risponde, la lotta va avanti senza la battuta. Nessuno aspetta mai. I Pokémon selvatici non parlano.
- Chi annulla una mossa cancella anche le reazioni dell'avversario a quella mossa.

### Chi non si arrende mai

- I personaggi fondamentali della trama hanno il flag `mai_resa`: lottano fino all'ultimo Pokémon. Non offrono la resa, un tentativo di convincerli può solo colpirli o distrarli, e la loro voce ne tiene conto.
- Lo mette il Master quando scrive lo scenario o quando apre la sfida. L'admin lo cambia in Regia → Scenario → Persone, anche a lotta iniziata, o con la God mode per chiunque altro. La parola dell'admin vince su tutto e resta anche se si annulla un turno.
- Se sfidano in due e uno non si arrende mai, non si arrende nessuno dei due.
- I giocatori non vedono il flag. Loro possono sempre arrendersi.

### Anche i giocatori possono arrendersi

- C'è un pulsante sempre visibile, anche nel turno degli altri, con una conferma. Contro i selvatici si chiama «Ritirati». Nel mezzo di uno scambio di colpi si aspetta che finisca.
- Ognuno decide per sé: richiama i suoi Pokémon ed esce, i compagni continuano. Se non resta nessuno, la lotta è persa.
- Si può scrivere un'ultima frase. Il Master sa chi si è arreso e continua la storia da lì. Si può annullare come ogni altra scelta.
- Nessuna chiamata in più al modello.

Battute, esiti e motivi passano dal controllo sui segreti, come il resto del racconto.

### Equilibrio

Simulazione con tre giocatori contro un PNG, 493 lotte. In quelle «con» ogni giocatore tenta qualcosa in ogni round:

| Livello | Senza | Con |
| --- | --- | --- |
| normale | 89% | 87% |
| impegnativo | 67% | 71% |
| difficile | 59% | 64% |
| estremo | 40% | 53% |

Sono circa 60 lotte per casella, quindi l'errore è di circa 12 punti: i tentativi aiutano, ma quanto di preciso non si può dire. La taratura non cambia.

### La chat della lotta

Mostra il round in corso e quello prima. Parole in fumetti (le proprie a destra, l'avversario con il suo sprite), esiti dei tentativi al centro, colpi con i PS persi e i dadi, racconto del Master a fine round. Il resto è nel diario.

## 28. Cose lunghe, gruppi separati, agganci persi (29/12/2026)

### Una cosa lunga si chiede prima

- Il Master stima quanto tempo serve per ogni giocata. Se è lunga lo dice, con l'ora di fine, e chiede se il giocatore vuole farla davvero. Agli altri chiede che cosa fanno intanto.
- Chi dice sì è impegnato fino a quell'ora. Il turno degli altri non può superarla, così l'orologio resta giusto per tutti. Chi ci ripensa fa altro. Si può smettere prima, senza ottenere niente.
- «Non faccio nulla» mentre un compagno è impegnato fa passare il tempo fino a quando ha finito.

### Allenamento

- Ogni Pokémon può avere un esercizio diverso (Attributo, Abilità, difficoltà) nella stessa seduta di 2 ore. Il manuale lo permette (p. 109): la prova è di ogni Pokémon, la seduta è una al giorno.
- È una cosa lunga: gli altri giocano intanto.

### Gruppi separati

- Ogni gruppo ha la sua scena, il suo orologio e le sue risposte (`sides.ts`). Il turno in cui ci si divide li racconta tutti; da lì in poi ognuno ha turni suoi.
- La parola va a chi è più indietro con l'ora. Fino a 10 minuti di differenza conta chi ha avuto risposta meno di recente. Gioca sempre un gruppo solo. A parità, tocca a quello a cui il Master ha appena fatto la domanda. Chi deve ancora tirare i dadi finisce prima. Se tutto il gruppo passa, il suo tempo scorre e la parola va avanti. Nessun gruppo ha più di tre turni di fila (`match/alternate.ts`, la stessa regola di Call of Cthulhu).
- Chi non è in scena non può giocare: la chat in gioco è disattivata e il server rifiuta giocate, passi, mosse e allenamenti. Può sempre scrivere fuori gioco. La stessa regola vale in Call of Cthulhu, dove in uno scontro o inseguimento la scena è del gruppo che vi partecipa. «Non faccio nulla» porta il gruppo all'ora dell'altro e gli passa la parola.
- Il Master non racconta a un gruppo ciò che fa o scopre l'altro. Chi si ritrova nello stesso posto torna insieme, all'ora di chi è più avanti.
- Limite: durante i tiri, una lotta o un concorso di un gruppo, l'altro può scrivere ma aspetta che finiscano.

### Agganci persi

- Se la storia non avanza per qualche turno, o i giocatori saltano un'interazione importante, il Master lo segna. La preparazione della sessione decide se fargliela recuperare e come, e può far succedere qualcosa che li coinvolge.
- In Regia l'admin vede la lista e può decidere lui: «Fallo recuperare», scrivendo come, oppure «Resta perso».
- Chi parla ai giocatori ha sempre uno spunto, cioè perché parla proprio a loro e proprio adesso.

### Il documento della scena, in entrambi i giochi

- Il Master tiene un documento suo con tutto ciò che mette in scena: persone, Pokémon di altri, oggetti ed eventi. Per ognuno scrive perché l'ha messo, che cosa nel mondo lo fa trovare proprio lì e proprio in quel momento (`coerenza`), a che cosa porta e, se parla ai giocatori, lo spunto.
- Ogni voce ha un `ruolo`: `trama` o `sfondo`.
- Per ciò che è di trama la domanda di controllo è: «e questo che ci fa qui, adesso?». Atmosfera, caso e «serve alla trama» non sono risposte. Se la risposta non regge, la cosa non entra in scena.
- Lo sfondo può esserci anche solo per atmosfera: basta scriverlo. Resta di passaggio: non parla per primo ai giocatori, non porta indizi, non chiude il turno. Se un giocatore si rivolge a lui, risponde con semplicità.
- Una cosa di sfondo diventa di trama solo se il Master lo decide e scrive la voce intera. Non ha la scadenza dei 4 turni, e il documento tiene solo le ultime 4.
- Il server fa riscrivere il piano se lo sfondo parla senza che nessuno l'abbia interpellato, chiude il turno o lo occupa quasi tutto (`upstaged`). Chi scrive il racconto riceve l'elenco di ciò che è solo sfondo.
- Vale anche per i personaggi della trama, quando entrano. Restano fuori i dettagli di sfondo e, in Call of Cthulhu, i PNG del party.
- Il server controlla il piano (`match/onstage.ts`): voci senza motivo o senza coerenza, eventi che arrivano dal nulla, figure viste ma mai spiegate. Se manca qualcosa il piano si riscrive, una volta sola. Ciò che resta senza coerenza viene richiesto al turno dopo, oppure esce di scena.
- Anche la preparazione della sessione lo scrive in anticipo per ogni scena (`in_scena`).
- Chi ha fatto la sua parte resta scritto, con il luogo e come è finito: le ultime 40 voci.
- I giocatori non lo vedono, e non lo legge chi scrive il racconto. L'admin lo trova in Memoria (in Pokérole, Regia → Memoria).

### Pagina

- Interruttore «In gioco / Fuori gioco» e «Non faccio nulla» uguali nei due giochi. Barra dei gruppi con posto, ora e di chi è la parola. In Call of Cthulhu, anche la fascia con luogo e ora.
- La chat mostra gli ultimi 15 messaggi. Gli altri si aprono con un pulsante.

## 29. Regole di lotta verificate, oggetti di trama, Pensione, lotta animata (30/12/2026)

### Lotta

- **Tre o più Pokémon.** In natura se ne possono guidare fino a 6. A ogni round ognuno tira Percezione, e deve fare tanti successi quanti sono i Pokémon che guidi ancora in piedi. Il tiro non costa azioni. Dolore e problemi di stato tolgono successi come in ogni prova. Chi fallisce non segue l'ordine, e la pagina ne dice il motivo.
- **Più bersagli.** Un solo tiro di Precisione e un solo tiro di danni, che parte da chi ha la difesa più alta. Chi ha una difesa più bassa riceve in più i dadi della differenza.
- **Manovre.** Anche i Pokémon del giocatore possono usare Scontro, con Forza o Speciale. L'allenatore in campo può afferrare. «Stabilizzare un alleato» manca: serve la regola facoltativa dei danni letali, che l'app non applica.
- **Volontà.** «Stringi i denti» vale fino alla fine della lotta, «Tenta la sorte» per il round, «Sfida il destino» per la prova successiva.
- **Lotte ufficiali.** Sono vietati le medicine dalla borsa, un secondo problema di stato sullo stesso Pokémon e i gesti sleali. Le scelte irregolari sono segnate, ma si possono fare. L'arbitro interviene: ammonizione, poi multa di 5000 ₽, poi squalifica. Il Master riceve le irregolarità come prima cosa da raccontare e restano nella memoria della storia. Gli avversari non ne commettono.
- Alla fine di una lotta ufficiale gli strumenti rubati, scambiati o fatti cadere tornano al loro posto, se non sono stati consumati.

### MT e DT

- Una MT insegna sempre la stessa mossa: quella scelta la prima volta. Una DT si consuma. In entrambi i casi la mossa deve essere alla portata del rango.

### Oggetti di trama

- Il Master fa prendere e lasciare cose della storia (`oggetti` nel piano). Stanno nella Borsa, e il Master sa sempre che cosa ha addosso ogni allenatore. L'annulla li rimette a posto, il God mode li corregge.

### Pensione Pokémon

- Si trova nei Centri Pokémon. Si lascia un Pokémon, ma mai l'ultimo della squadra.
- Costa 300 ₽ al giorno, da pagare al ritiro. Il manuale non dà un prezzo: questo è scelto da noi. Se i soldi non bastano, valgono solo i giorni pagati.
- Ogni giorno vale 6 Punti Allenamento, e la Felicità sale di 1, più 1 ogni 3 giorni. Ogni 5 giorni senza una visita si perde 1 punto di Lealtà.
- Uova e allevamento restano affidati al racconto.

- **Mosse scudo.** Durano fino alla fine del round, contro ogni colpo. Il manuale non dice la durata in modo esplicito: è la lettura scelta da Riccardo il 30/12/2026 (a favore, Fintoattacco che ne toglie gli effetti «per il resto del Round»). La chat dice quanti danni toglie lo scudo e quanti ne ha fermati a ogni colpo.

### Tutorial aperto a tutti

- `apps/web/public/pokerole-tutorial.html`: la «Scuola del Master» fornita da Riccardo il 31/12/2026, 14 lezioni con dadi, quiz e una lotta di prova. Senza le lezioni sulle icone delle mosse e sui concorsi di bellezza, tolte su sua richiesta.
- Si apre senza invito dalla pagina iniziale e dalla barra laterale. È una pagina sola che non chiama nessun server (né la nostra API né il modello): la regola `Content-Security-Policy` lo vieta anche al browser. I progressi restano in `localStorage`.
- Usa alcuni nomi veri di specie, mosse e strumenti come esempi: eccezione voluta alla regola dei nomi inventati, solo per questo file.
- `apps/web/test/tutorial.test.mjs` disegna ogni passo di ogni lezione.

### Extra info: da dove vengono i dadi

- Pulsante «Extra info» accanto a «Lotta animata», spento all'inizio, ricordato dal browser (`aimaster.pk_extra`). Il dettaglio sta nella chat e nel diario: acceso, la chat è più alta. Nella lotta animata sotto i Pokémon non compare: la chat si apre da sola, e ogni azione resta 3,5 secondi in più.
- Per precisione, danno, schivata, contrasto e le prove di attributo e abilità mostra due righe: i dadi pezzo per pezzo (attributo, abilità, potenza, stesso tipo, aumenti, meteo, difesa del bersaglio…) e che cosa diventano i successi (dolore, efficacia, protezione…).
- I pezzi nascono dentro il calcolo del motore (`Tally` in `battle.ts`): ognuno è la differenza dal valore precedente, quindi la somma è sempre il numero vero. Stanno in `Event.calc`.
- Degli altri, avversari e compagni, i valori restano un pezzo solo (`piecesFor` in `arena.ts`): il server non manda alla pagina il dettaglio.
- Non arriva al modello: il Master legge solo il testo delle righe.

### Dado ritirato

- Con «Tenta la sorte» (o con un portafortuna) il dado fallito resta visibile e barrato, con accanto quello nuovo, in un riquadro dorato. Subito dopo il tiro la chat dice da quanto a quanto è passato e se ha dato un successo. Vale in lotta e nelle prove della storia.
- Il Master non riceve queste righe: i token non cambiano.

### Strumenti

- I 154 strumenti del manuale (pp. 120-133) sono tutti nel database. Dei tenuti si mostra la descrizione, non i pezzi letti dalla colonna disegnata.

### Lotta animata

- Interruttore nella pagina della lotta, spento di partenza e ricordato dal dispositivo. Spento: tutto compare subito, come prima.
- Acceso: ogni azione, anche degli avversari e dei compagni, compare in grande in un riquadro sotto i Pokémon, una frase alla volta, con dadi, scatto di chi attacca, colpo, barra dei PS, entrate e uscite. Un tocco va avanti, «Salta» va alla fine. Le frasi già lette finiscono nella chat, che resta chiusa sotto. Le scelte tornano alla fine.
- La logica è in `apps/web/src/pages/pokerole/replay.js`, senza stato e con i suoi test.
