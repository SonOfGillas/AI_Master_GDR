# API (Worker `apps/api`)

Base in locale: `http://localhost:8787`. Tutte le risposte sono JSON. Gli errori hanno la forma `{ "error": "<codice>", "message": "<testo italiano>" }`.

## Intestazioni e ruoli

| Intestazione | Chi | Note |
| --- | --- | --- |
| `X-Admin-Key` | admin | Confrontata in tempo costante con il secret `ADMIN_KEY`. Una chiave sbagliata dà sempre 401, non viene declassata a giocatore. |
| `X-Player-Key` | giocatore | Chiave casuale da 128 bit generata dal browser (32 caratteri esadecimali, ammessi 22–128 caratteri `[A-Za-z0-9_-]`). Il server ne conserva solo lo SHA-256. |

CORS: sono ammesse solo le origini in `ALLOWED_ORIGIN` (in locale `http://localhost:5173` e `http://127.0.0.1:5173`). Un browser da un'altra origine riceve 403 `forbidden_origin`. I client senza `Origin`, come la CLI o curl, passano.

## Endpoint (Fase 1)

| Metodo e percorso | Chi | Risposta |
| --- | --- | --- |
| `GET /health` | chiunque | `{ status, environment }` |
| `GET /whoami` | chiunque | `{ role: "admin" \| "player" \| "anonymous" }` (401 con una chiave admin sbagliata) |
| `POST /join` | giocatore | Corpo `{ campaign_id, invite_token }` → `{ campaign }`. 403 `invalid_invite` se il token è sbagliato, di un'altra campagna o revocato. Si può ripetere senza effetti. |
| `GET /campaigns` | giocatore, admin | `{ campaigns }`: il giocatore vede solo le campagne in cui è entrato, l'admin tutte |
| `GET /campaigns/:id` | membro, admin | `{ campaign, matches }`; 403 se non sei membro |
| `GET /matches/:id` | membro, admin | `{ match, campaign }`: il MatchDO legge la sua campagna via RPC |
| `POST /admin/campaigns` | admin | Corpo `{ title, first_match_title?, game?, game_settings? }` → 201 `{ campaign, match }` ("Nuovo gioco"). `game` è `coc7` (predefinito) o `pokerole3`; `game_settings` solo per Pokérole: `{ special_defense: "percezione" \| "vitalita", lethal, region, starting_rank }`. Finché Pokérole non è giocabile, le azioni di gioco rispondono 409 `game_not_ready` e le schede degli investigatori 409 `wrong_game` |
| `POST /admin/campaigns/:id/matches` | admin | Corpo `{ title, scenario_id? }` → 201 `{ match }` |
| `POST /admin/campaigns/:id/invites` | admin | 201 `{ invite, token, join_path }`. Il token si vede **solo ora**. |
| `GET /admin/campaigns/:id/invites` | admin | `{ invites }` (senza token) |
| `DELETE /admin/campaigns/:id/invites/:inviteId` | admin | 204 |

Tutte le rotte `/admin/*` rispondono 401 senza una chiave admin valida, prima di qualsiasi altro controllo.

## Endpoint (Fase 3)

Errori con un codice: `character_required` (403), `seat_taken` e `already_seated` (409), `forbidden` (403), `bad_request` (400).

| Metodo e percorso | Chi | Risposta |
| --- | --- | --- |
| `GET /matches/:id/seats` | membro, admin | `{ characters, my_character_id }`: i personaggi giocabili con il posto (`{ display_name, mine }` o `null`) |
| `POST /matches/:id/seats/:cid/claim` | giocatore | Corpo `{ display_name, switch? }`. 409 `seat_taken` se è di un altro browser, 409 `already_seated` se hai già un posto e manca `switch: true` |
| `POST /matches/:id/seats/:cid/release` | giocatore (il suo), admin (qualsiasi) | `{ characters, my_character_id }` |
| `POST /matches/:id/messages` | giocatore con posto | Corpo `{ content, mode? }`, con `mode` tra `narrative` (predefinito) e `oog` (fuori gioco). Un'azione in gioco avvia il turno del Master → 202 `{ messages, turn }`; 409 `turn_in_progress` se un turno è già in corso, e allora non parte niente. `/roll …` o `/tira …` è un tiro (201): se è già definitivo avvia il turno. Fuori gioco → 201, la risposta arriva come messaggio `oog_answer`, senza lock né memoria. 403 `character_required` senza posto |
| `GET /matches/:id/messages?last=` | membro, admin | Apertura della pagina: la stessa risposta di sotto, ma solo con gli ultimi `last` messaggi (sempre compreso l'ultimo del Master) e con `earlier`, quanti ce ne sono prima. In Pokérole è `GET /matches/:id/pokerole/story?last=` |
| `GET /matches/:id/messages?before=&limit=` | membro, admin | Un blocco di messaggi più vecchi di `before`, nei due giochi: solo `{ messages, earlier }` |
| `GET /matches/:id/messages?after=&limit=&rolls_rev=` | membro, admin | `{ messages, rolls, rolls_rev, turn, hidden }`. I messaggi dopo l'id `after`, ognuno con il suo `roll` se è un tiro e con `meta` se il Master ha chiesto tiri (`roll_requests`) o reazioni (`reaction_requests`); `rolls` sono i tiri cambiati dopo `rolls_rev`; `turn` è il turno in corso o l'ultimo (`running`, `done`, `failed`), `hidden` gli id dei messaggi tolti da un annullamento |
| `POST /matches/:id/attack-mode` | il giocatore a cui il Master ha chiesto un colpo d'arma da fuoco | Come spara (manuale p. 112). Corpo `{ mode }` con `singolo`, `mira`, `due_colpi`, `tre_colpi` (pistola) o `raffica` (arma automatica): le scelte possibili sono in `roll_requests[].modes` → 202 `{ messages, turn }`. Con `mira` il colpo arriva nel round dopo |
| `POST /matches/:id/long/stop` | giocatore impegnato | Smette prima del tempo ciò che stava facendo. Il sì o no alla domanda del Master si scrive come messaggio |
| Campo `table` di `GET /matches/:id/messages` | | `{ groups: [{ place, time, who, busy, playing, next? }], long, luck, over, looks_over }`: dove e a che ora è ogni gruppo, chi deve confermare una cosa lunga, gli id dei personaggi che possono tirare il recupero della Fortuna, se lo scenario è concluso (`over`) e se lo sembra (`looks_over`: tutti i capitoli del piano sono finiti) |
| `POST /admin/matches/:id/hooks` | admin | `{ id, decision: "recupera" \| "lascia", how }`: che cosa fare di un aggancio perso |
| `POST /matches/:id/messages/:mid/reaction` | il giocatore attaccato | Reazione a un attacco (manuale pp. 103–108). Corpo `{ index, choice }`, con `choice` tra `dodge` e `fight_back` in mischia, `cover` e `none` contro armi da fuoco → 202 `{ messages, turn }`. Il server tira per entrambi e avvia il Master |
| `POST /matches/:id/turns/last/undo` | chi ha giocato il turno, admin | Annulla l'ultimo turno: messaggi, fatti, stato, schede, riassunti e piani nati da quel turno |
| `POST /matches/:id/turns/last/regenerate` | chi ha giocato il turno, admin | Annulla e rifà il turno con lo stesso messaggio → 202 |
| `POST /matches/:id/turns/:tid/retry` | chi ha giocato il turno, admin | Riprova un turno `failed` → 202 |
| `GET /campaigns/:id` | membro, admin | `{ campaign, matches }`; ogni partita ha `scenario: { id, title }` o `null` |
| `GET /matches/:id` | membro, admin | `{ match, campaign, scenario }`, con `scenario: { id, title, mode, archived }` o `null` |
| `GET /matches/:id/diary` | membro, admin | `{ synopsis, chapters, facts, entities }`: solo ciò che i PG sanno |
| `GET /matches/:id/story-log.md` | membro, admin | Il diario in Markdown |
| `POST /matches/:id/rolls/:rid` | il giocatore che ha tirato | Fortuna e tiro forzato (manuale pp. 84–86, 99). Corpo `{ choice, level?, reason? }`, con `choice` tra `accept`, `luck` (con `level`: `regular`, `hard`, `extreme`), `push` (con `reason`, cosa fa il personaggio), `push_confirm`, `push_cancel` → `{ roll, messages }`. 400 se sul tiro non c'è più niente da scegliere o la Fortuna non basta |
| `POST /matches/:id/luck` | il giocatore | Recupero della Fortuna (manuale p. 99), senza corpo: il server tira 1d100 e, se supera la Fortuna attuale, 1d10 punti (massimo 99) → `{ messages }`. 400 se il suo personaggio non è in `table.luck` |
| `PUT /admin/matches/:id/scenario-over` | admin | Corpo `{ over }`: lo scenario è concluso, e si apre la crescita delle abilità; con `false` si torna indietro, finché nessuno ha tirato |
| `POST /matches/:id/growth` | il giocatore | Crescita delle abilità (manuale p. 94), senza corpo: 1d100 per ogni abilità usata con successo, 1d10 punti se supera il valore o va oltre 95. Crea una nuova versione della scheda → `{ messages }`. 400 se lo scenario non è concluso, se ha già tirato o se non c'è niente da tirare |
| `GET /matches/:id/characters/:cid` | il giocatore del posto, admin | `{ character, render, base_skills, sheet, name_field, concept_field, roll_options, check_modifiers, luck_key, growth, state, history }`. `growth` è `{ ticks: [{ name, value, names }], open, done }`: le abilità con la spunta, e se è il momento di tirare. `sheet` è la stessa scheda come dati per la pagina: `{ dice_system, groups }`, con per ogni campo `value` (dallo stato della partita se dinamico), `max` risolto, `dynamic`, `computed`, `is_limit`; le liste hanno `columns` e `rows`. `roll_options` sono i tiri da suggerire dopo `/roll`: `{ kind, label, insert, value, check, base, detail }`, con `kind` tra `caratteristica`, `abilita`, `attacco`, `danno`, `dadi` |
| `PUT /admin/matches/:id/characters/:cid/state` | admin | Corpo `{ key, value, reason }`: solo campi `dynamic`, limitati ai loro `min`/`max` |
| `PUT /admin/matches/:id/scenario` | admin | Corpo `{ scenario_id }` (o `null`): lo scenario di cui la partita è un'istanza. Solo prima del primo turno, altrimenti 400 |
| `PUT /admin/matches/:id/party/:character_id` | admin | Un personaggio libero entra nel party come PNG interpretato dal Master (409 se un giocatore lo ha) → `{ characters, … }` con `party_npc` |
| `DELETE /admin/matches/:id/party/:character_id` | admin | Il PNG lascia il party |
| `PUT /admin/matches/:id/plan-mode` | admin | Corpo `{ plan_mode: "always" \| "auto" \| "off", narrator_temperature? }`: Pianifica → Narra |
| `GET /admin/matches/:id/session-prep` | admin | La preparazione della sessione: `{ prep: { version, trigger, plan, current_scene, context_tokens, … }, versions, pending, error, off_plan, threads, agendas, markdown }`. `agendas`: le agende dei personaggi (`name`, `party`, `thread`, `wants`, `believes`, `where`, `limit`, `blocked`, `did`, `steps` con `what`, `by`, `trace`, `beat`, `done`); `null` in Pokérole, come `threads`. `threads`: i filoni della storia, con le tappe avvenute e la prossima, chi è in scena per ognuno (`stage`) e chi si muove (`movers`: `name`, `beat`). Ce li ha anche `GET /admin/matches/:id/memory`; `null` in Pokérole, dove stanno nella pagina della storia |
| `POST /admin/matches/:id/session-prep` | admin | Corpo `{ notes? }`: «Prepara la sessione», con note per il Master → 202 |
| `POST /admin/matches/:id/start` | admin | «Inizia la partita»: il Master prepara la sessione, poi apre con la scena iniziale dello scenario → 202 `{ turn }`. Serve uno scenario e almeno un giocatore seduto |
| `DELETE /admin/matches/:id` | admin | Corpo `{ admin_key }`: la chiave admin riscritta, ricontrollata dal server (403 se sbagliata). Cancella per sempre la partita → 204 |
| `GET /admin/matches/:id/memory` | admin | `{ facts, entities, world, proposals, profiles, turns, jobs, summaries, settings, id_leaks }`. In `facts`, `importance` va da 1 a 5 (5: svolta, sempre davanti al Master) e `closed_turn` è il turno in cui il fatto si è concluso. Vale per entrambi i giochi. `id_leaks`: le ultime volte che un ID di persona stava per arrivare al modello ed è stato sostituito con il nome (`role`, `version`, `count`, `at`); di norma vuoto |
| `GET /admin/matches/:id/people` | admin | Che cosa cambierebbe passando questa partita agli ID, senza scrivere niente: `{ game, people, generic, clashes, lost_ids, left_alone, unreadable, read }`. `people`: `id` (per i PNG solo previsto), `kind`, `name`, `aliases`, `where` (quante volte e dove; `annulla` = nelle copie per l'annulla), `past_only` (resta solo nelle copie per l'annulla), `may_be` (nome dubbio: resta una persona a parte). `clashes`: voci doppie di una stessa persona, da unire |
| `GET /admin/matches/:id/people`, partita già per ID | admin | `by_id_since`, `people` (`id`, `kind`, `name`, `aliases`) e `report`, il rapporto della conversione (null per le partite nate dopo) |
| `POST /admin/matches/:id/people/join` | admin | Corpo `{ from, into }`, due ID: unisce due voci della stessa persona. `from` diventa `into`: posizioni, oggetti, agende, PF da nemico, munizioni e relazioni; in Pokérole schede, volti e lotte. Un personaggio non può diventare un'altra persona, e due avversari dello stesso scontro si uniscono solo quando è finito (400). Non si annulla |
| `POST /admin/matches/:id/memory` | admin | Una modifica, `{ kind, … }`: `fact_add`, `fact_edit` (anche `importance` e `closed`), `entity`, `entity_delete`, `world`, `profile`, `settings` (`chapter_every_turns`, `master_plan_every_turns`) |
| `POST /admin/matches/:id/proposals/:pid` | admin | Corpo `{ approve }`: una modifica alla scheda proposta dall'archivista |
| `GET /admin/matches/:id/turns/:tid/backstage` | admin | Blocchi del contesto con i token, chiamate LLM con i consumi, fatti e messaggi del turno |
| `POST /admin/matches/:id/turns/:tid/archive` | admin | Riprova l'archivista su un turno → 202 |
| `GET /admin/matches/:id/master-plan`, `…/master-plan.md` | admin | Il piano del Master con valutazione, voci bloccate e versioni; in Markdown |
| `PUT /admin/matches/:id/master-plan` | admin | Corpo `{ plan, locked: { fields, items } }`: nuova versione; le voci bloccate restano uguali agli aggiornamenti |
| `POST /admin/matches/:id/master-plan/update` | admin | Aggiorna il piano ora → 202 |
| `POST /admin/matches/:id/chapter` | admin | Chiude il capitolo ora → 202 |
| `GET`, `POST /admin/matches/:id/rebuild` | admin | Stima del costo; poi ricostruisce la memoria turno per turno → 202 |
| `GET`, `PUT /admin/campaigns/:id/sheet-template` | admin | Il modello di scheda (`{ version, template, draft }`); `PUT` salva una nuova versione |
| `POST /admin/campaigns/:id/sheet-template/upgrade-sheets` | admin | Porta tutte le schede all'ultima versione del modello → `{ upgraded, unverified }` (quelle che hanno perso la verifica) |
| `POST /admin/campaigns/:id/sheet-template/propose` | admin | Corpo `{ source_text }`: bozza proposta dall'LLM |
| `GET /admin/campaigns/:id/characters?scenario_id=&archived=1` | admin | `{ characters }` con `issues` e `verified_at` |
| `POST /admin/campaigns/:id/characters` | admin | Corpo `{ source_text, form_fields?, source_name?, scenario_id?, origin? }` → 201, o 200 se lo stesso testo era già importato |
| `GET /admin/campaigns/:id/characters/:cid` | admin | `{ character, sheet, template, base_skills, render_full, render_short }` |
| `PUT /admin/campaigns/:id/characters/:cid/sheet` | admin | Corpo `{ data, verify }`: nuova versione, controlli rifatti |
| `PATCH /admin/campaigns/:id/characters/:cid` | admin | Corpo `{ color?, scenario_id?, archived? }` |
| `GET /admin/campaigns/:id/rollables` | admin | Il catalogo delle prove possibili, con il blocco per il Master (`block`) |
| `POST /admin/campaigns/:id/rollables` | admin | Corpo `{ sources: [{ doc_id, page_from, page_to }] }` → 202 `{ job_id }` |
| `PUT /admin/campaigns/:id/rollables` | admin | Corpo `{ caratteristiche, abilita }`: ricontrollato, approvazione tolta |
| `POST /admin/campaigns/:id/rollables/approve` | admin | Approva il catalogo |

### Sintassi di `/roll`

- Dadi: `/roll 1d20+5`, `/roll 2d20kh1`, `/roll 4d6kl3`, `/roll d%`, `/roll 1d10+@abilita.dodge`, `/roll 1d6+@derivati.damage_bonus`. Con `dice_system: "pool"` anche `/roll 8d10>=7`.
- Etichetta: quello che segue `#` dice a cosa serve il tiro, per esempio `/roll 1d10 # Attacco di follia in tempo reale (Tabella VII)`.
- Prove d100: `/roll <abilità o caratteristica> [difficile|estrema] [bonus [n]] [penalità [n]]`. Il nome può essere quello del manuale, quello italiano del catalogo o la sola specializzazione (`Rissa`).

## Esempi

```bash
# Nuovo gioco
curl -X POST localhost:8787/admin/campaigns -H "x-admin-key: $ADMIN_KEY" \
  -H 'content-type: application/json' -d '{"title":"Call of Cthulhu","first_match_title":"Doors to Darkness"}'

# Link d'invito (il frontend lo trasforma in http://localhost:5173/#/join/<campaign>/<token>)
curl -X POST localhost:8787/admin/campaigns/<campaign_id>/invites -H "x-admin-key: $ADMIN_KEY"

# Ingresso di un giocatore
curl -X POST localhost:8787/join -H "x-player-key: 0123456789abcdef0123456789abcdef" \
  -H 'content-type: application/json' -d '{"campaign_id":"<campaign_id>","invite_token":"<token>"}'
```

## Link d'invito

Il formato è `<url del frontend>#/join/<campaign_id>/<token>`. Il token sta nel frammento dell'URL, quindi non arriva nei log dei server (12.1). Dopo l'ingresso, il frontend sostituisce la voce della cronologia, così il token sparisce anche dalla barra degli indirizzi e dal tasto "indietro".

### Fase 5

- `GET /matches/:id` restituisce anche `match.plan_mode` e `match.narrator_temperature`.
- Un messaggio del Master può avere in `meta`:
  - `refused: true`: l'azione non si può fare e il testo spiega perché;
  - `difficult`: il motivo per cui l'azione è quasi impossibile, con il tiro «estrema».
- Prima di un tiro la risposta contiene solo lo scopo (`roll_requests[].purpose`), mai le conseguenze. Fa eccezione il tiro forzato: `push_warning` dice che cosa si rischia, prima della conferma. La conseguenza è un messaggio di sistema con `meta.event` `{ kind: "outcome", ok }`. Il perché di ogni presenza secondaria è in `world.scopi` della memoria (`name`, `why`, `leads`, `since`), solo per l'admin.
- `GET /admin/matches/:id/memory` restituisce anche `relations` (una per direzione: `from_name`, `to_name`, `livello`, `impressione`, `pensa`, `prova`, `vuole`, `diffida`, `episodi_json`) e `relation_levels`.
- `POST /admin/matches/:id/memory` accetta anche:
  - `{ kind: "relation", da, verso, livello, impressione, pensa?, prova?, vuole?, diffida?, episodio }`: l'admin non ha i limiti di crescita;
  - `{ kind: "relation_delete", da, verso }`.
- `GET /admin/matches/:id/turns/:tid/backstage`: `turn.plan_json` (piano, esiti dei PNG, effetti, transizione, tentativi falliti) e `turn.constraints_json`.
- `POST /matches/:id/fallen/choice` (giocatore con un PG morto): corpo `{ choice: "spectator" | "npc" | "new", character_id?, talk? }`. «new» si può usare una volta per giocatore per partita; con `talk: true` l'arrivo si scrive dopo il dialogo con il Master. Risponde con i posti.
- `GET`, `POST /matches/:id/intro` (giocatore): dialogo con il Master prima di giocare, in ogni gioco: `{ intro: { open, status, lines, choices, offer, start, left } }`. `POST`: `{ do: "open" }`, `{ do: "say", text }` (fino a 600 caratteri), `{ do: "accept" }`, `{ do: "skip" }`, `{ do: "retry" }`.
- `DELETE /admin/matches/:id/fallen/:character_id`: l'admin annulla una morte registrata per errore. `PUT` con `{ cause }` registra una morte che l'archivista non ha colto.
- Posti: ogni personaggio ha `fallen` (la causa della morte, o null), `entry` (`pending`, `done` o `failed`) e `party_npc`. La risposta ha anche `new_character_used`.
- Messaggi narrativi e tiri di un PG morto → 409 `character_dead`; di un personaggio nuovo in attesa del suo ingresso → 409 `entry_pending`.
- Stato del mondo: `nemici.<nome>` = `{ nome, pf, pf_max, stato, note? }`.

- Tiri (20/12/2026): dopo l'inizio della partita, `/roll` è accettato solo per il tiro che il Master ha chiesto a quel personaggio nell'ultimo messaggio, una volta sola. Gli altri ricevono 409 `roll_not_requested`. Le richieste già tirate hanno `done: true`.
- Messaggi di sistema del combattimento: `meta.event` con `kind` tra `damage`, `hp`, `defense`, `miss`, `maneuver`, `malfunction`, `aim`, `burst`, `attack_roll`, `combat` (`phase`: `start`, `round`, `end`).

### Dati di Pokérole

Solo per i giochi `pokerole3`: negli altri rispondono `wrong_game` (409). `:kind` è `species`, `moves`, `abilities` o `items`.

| Metodo e percorso | Chi | Cosa fa |
|---|---|---|
| `GET /admin/campaigns/:id/pokerole` | admin | Quante voci e immagini, correzioni, dubbi |
| `GET /admin/campaigns/:id/pokerole/state` | admin | Voci (con hash) e immagini già presenti, per riprendere un caricamento |
| `POST /admin/campaigns/:id/pokerole/entries` | admin | `{ kind, entries: [{ hash, data }] }`, fino a 50. Se una voce non è valida non ne scrive nessuna |
| `POST /admin/campaigns/:id/pokerole/images` | admin | `{ images: [{ mime, width, height, data_base64, icon? }] }`, fino a 40. `icon`: la chiave della parola chiave che l'immagine illustra |
| `POST /admin/campaigns/:id/pokerole/finish` | admin | `{ ids, doubts }`: toglie ciò che non c'è più, sostituisce i dubbi (quelli risolti restano risolti), segnala i collegamenti a vuoto |
| `PUT /admin/campaigns/:id/pokerole/doubts/:n` | admin | `{ settled }` |
| `GET /admin/campaigns/:id/pokerole/:kind` | admin | Elenco breve |
| `GET /admin/campaigns/:id/pokerole/:kind/:voce` | admin | `{ entry, original }`: `original` ha i valori letti dei campi corretti |
| `PATCH /admin/campaigns/:id/pokerole/:kind/:voce` | admin | `{ patch }` corregge alcuni campi; `{ patch: null }` toglie le correzioni |
| `GET /campaigns/:id/pokerole/images/:sha256` | chi è nel gioco | Un'immagine |
| `GET /campaigns/:id/pokerole/icons/:chiave` | chi è nel gioco | L'icona di una parola chiave delle mosse (`area`, `reazione_1`, …) |

### Allenatori e squadre di Pokérole

Solo per le partite `pokerole3`: nelle altre rispondono `wrong_game`. Ogni modifica risponde con la vista della partita aggiornata, la stessa di `GET /matches/:id/pokerole`.

| Rotta | Chi | Cosa |
| --- | --- | --- |
| `GET /matches/:id/pokerole` | chi è nel gioco, admin | `{ settings, started, trainers, dex }`. Il proprio allenatore è intero; degli altri solo ciò che si vede al tavolo. L'admin vede tutto |
| `GET /matches/:id/pokerole/dex/:specie` | chi è nel gioco, admin | Pagina del Pokédex: tipi, debolezze, descrizione. `known` ha attributi, abilità, mosse ed evoluzioni solo se qualcuno del gruppo ne ha avuto uno, altrimenti è `null`. Una specie mai incontrata dà 404; i parenti mai visti compaiono senza nome |
| `GET /matches/:id/pokerole/creation` | chi è nel gioco | Regole (punti, limiti), specie consigliate per cominciare, strumenti in vendita |
| `GET /matches/:id/pokerole/creation/:specie` | chi è nel gioco | Scheda della specie, mosse e abilità al rango di partenza, e una proposta già pronta. Solo specie consigliate: le altre danno 404 |
| `POST /matches/:id/pokerole/trainer` | giocatore | `{ trainer, pokemon, purchases: [{ item, qty }] }`: crea tutto insieme → 201. Se qualcosa non torna, 400 con l'elenco dei problemi e niente viene scritto |
| `GET /matches/:id/pokerole/trainer/old` | giocatore | I propri allenatori nelle altre partite dello stesso gioco: `{ trainers: [{ match, title, name, rank, badges, money, team, box }] }` |
| `POST /matches/:id/pokerole/trainer/old` | giocatore | `{ match }`: porta qui una copia di quell'allenatore, riposato, con squadra, Box, borsa e soldi → 201. Nell'altra partita resta com'era |
| `DELETE /matches/:id/pokerole/trainer` | giocatore | Cancella il proprio allenatore, solo prima della storia |
| `PUT /matches/:id/pokerole/goals/:n` | giocatore | `{ done }` |
| `POST /matches/:id/pokerole/goals` | giocatore | `{ text }`: aggiunge un traguardo |
| `POST /matches/:id/pokerole/goals/offer` | giocatore | `{ text, accept }`: risponde al traguardo proposto dal Master (`goal` nella storia: `text`, `why`) |
| `GET /matches/:id/pokerole/growth` | giocatore | Rango dell'allenatore: che cosa manca, punti da distribuire, traguardi proposti dal Master |
| `POST /matches/:id/pokerole/growth` | giocatore | `{ spread: { attributes, social, skills }, goals }`: sale di rango, con i traguardi nuovi |
| `GET /matches/:id/pokerole/training` | giocatore | Chi può allenarsi, in che cosa, con quale probabilità, e il cibo che aiuta |
| `GET /campaigns/:c/pokerole/sprites` | chi è nel gioco, admin | I volti fra cui un giocatore può scegliere |
| `GET /campaigns/:c/pokerole/sprites/:key` | chi è nel gioco, admin | L'immagine di un volto |
| `PUT /matches/:id/pokerole/face` | giocatore | `{ key }`: il volto del proprio allenatore; `null` lo toglie |
| `GET`, `POST /admin/campaigns/:c/pokerole/people`, `POST …/people/finish` | admin | Personaggi e sprite del gioco: che cosa c'è già, caricamento a lotti, pulizia di ciò che non c'è più |
| `POST /matches/:id/pokerole/bag` | giocatore | `{ item, from, to, qty }`: da una tasca all'altra |
| `GET /matches/:id/pokerole/pokemon/:pid` | proprietario, admin | Scheda completa, con i dadi già contati |
| `PATCH /matches/:id/pokerole/pokemon/:pid` | proprietario, admin | `{ place?, index?, nickname?, held?, ability? }`: squadra o Box, posizione, soprannome, strumento tenuto, abilità usata in lotta |
| `GET /matches/:id/pokerole/pokemon/:pid/growth` | proprietario, admin | Che cosa comprano i Punti Allenamento, con costo e motivo di ciò che non si può. `?machine=strumento`: solo le mosse di quella macchina |
| `POST /matches/:id/pokerole/pokemon/:pid/growth` | proprietario | `{ do: "raise", spread, learn }`, `{ do: "learn", move, forget?, machine? }`, `{ do: "forget", move }`, `{ do: "retrain", spread, forget }`, `{ do: "evolve", form }`. Risponde con la stessa vista. Mentre il Master risponde: 409; durante una lotta: 400 |
| `GET /matches/:id/pokerole/arena` | giocatore | Arena di prova: `{ battle, team }`. `battle` è `null` se non c'è una lotta; `team` serve a cominciarne una. Dell'avversario solo ciò che si vede: niente PS in cifre, valori, mosse, abilità o strumento |
| `POST /matches/:id/pokerole/arena` | giocatore | `{ kind: "wild" \| "trainer", rank, size?, species?, team: [{ id, ability? }], reactions?, slots?, inside?, place?: { challenges, cover } }` → 201. `slots`: quanti Pokémon insieme (1–3); `inside`: l'allenatore entra in campo; `ambush`: tenta un'imboscata, solo contro i selvatici; `size` con `slots` e `wild` è un branco. Senza `slots` un selvatico è sempre uno solo. Sostituisce la lotta precedente. `species` assente = a sorpresa |
| `POST /matches/:id/pokerole/arena/choose` | giocatore | `{ seq, choice: { type, move?, hits?, to?, when?, item?, target?, qty?, use?, at?, way?, mode?, soft? } }`. `soft`: come trattenere il colpo, `half`, `clean`, `plain`. `mode` è l'`id` scelto fra i `modes` dell'opzione: il modo in cui si usa una mossa, oppure la trasformazione con `{ type: "form", mode }`, che non costa azioni. `{ type: "grab", target }` afferra. `at` sono i bersagli di una mossa, `target` chi riceve strumento, Ball, aiuto o difesa, `way` entrare o uscire dal campo. `{ type: "let" }` lascia fare a un Pokémon che non ascolta. Negli eventi `n` è il danno o la cura e `type` il tipo della mossa. `seq` è il numero dell'ultimo passo: se non lo è più, 409 `stale` |
| `POST /matches/:id/pokerole/arena/undo` | giocatore | `{ seq }`: torna a prima dell'ultima scelta, fino a 20 passi |
| `PUT /matches/:id/pokerole/arena/reactions` | giocatore | `{ reactions: "chiedi" \| "schiva" \| "contrasta" \| "incassa" \| "proteggi" }`: vale da subito |
| `DELETE /matches/:id/pokerole/arena` | giocatore | Chiude la lotta |
| `POST /admin/matches/:id/pokerole/trainers/:tid/give` | admin | Una cosa sola tra `{ pokemon: { species, rank, nickname? } }`, `{ item: { id, qty } }`, `{ money }`. Con `qty` o `money` negativi si toglie |
| `PATCH /admin/matches/:id/pokerole/pokemon/:pid` | admin | `{ hp?, will?, status?, happiness?, loyalty?, training? }`: correzione a mano, entro i massimi del Pokémon. Compare nella storia. Non durante una lotta |
| `PATCH /admin/matches/:id/pokerole/trainers/:tid` | admin | `{ hp?, will? }` |
| `DELETE /admin/matches/:id/pokerole/trainers/:tid` | admin | Cancella un allenatore con i suoi Pokémon |
| `GET /matches/:id/pokerole/trainer/ready` | giocatore | I personaggi pronti di questa partita: `{ characters: [{ id, name, idea, blurb, background, rank, team, taken }] }` |
| `POST /matches/:id/pokerole/trainer/ready` | giocatore | `{ character }`: lo gioca. 409 se lo ha già preso un altro |
| `PUT /admin/matches/:id/pokerole/adventure` | admin | `{ adventure }`, `null` per toglierla. Solo prima che la storia cominci |
| `GET`, `POST /admin/campaigns/:c/pokerole/adventures` | admin | Avventure e personaggi pronti, con lunghezza (`script`) e sezioni (`sections`) del copione; `{ title, intro, notes, script }` per crearne una, copione fino a 1.000.000 di caratteri |
| `GET`, `PUT`, `DELETE /admin/campaigns/:c/pokerole/adventures/:id` | admin | Una avventura intera, con copione. Cancellata, i suoi personaggi restano liberi |
| `POST /admin/campaigns/:c/pokerole/premades`, `GET`, `PUT`, `DELETE …/premades/:id` | admin | `{ adventure, blurb, face, trainer, team, box, bag }`, con nomi o id. La risposta elenca in `warnings` ciò che esce dalle regole di creazione. Di un Pokémon bastano `species` e `rank` |
| `POST /admin/campaigns/:c/pokerole/premades/:id/pokemon` | admin | `{ species, rank }`: aggiunge un Pokémon già pronto |
| `GET /admin/campaigns/:c/pokerole/premades/creation[/:species?rank=]` | admin | Come la creazione di un giocatore |

### Storia di Pokérole

`GET` e `POST` della storia rispondono con la vista del giocatore: `{ begun, told, turn, step, messages, hidden, scene, checks, encounters, round, fight, can_undo }`. In `encounters`, `intro` è la presentazione di chi sfida e `look` il Pokémon selvatico o quello che lo sfidante ha accanto. `messages` contiene solo quelli dopo `after`; `hidden` i numeri di quelli annullati. Scenario, piani e scene preparate non escono mai da qui.

| Rotta | Chi | Cosa |
| --- | --- | --- |
| `GET /matches/:id/pokerole/story?after=N` | chi è nel gioco, admin | La storia |
| `POST /matches/:id/pokerole/story?after=N` | giocatore | `{ do: "say" \| "ask", text }`, `{ do: "pass" \| "undo" \| "again" \| "retry" \| "center" }`, `{ do: "roll", check, will }`, `{ do: "fight", team, reactions, slots?, inside?, now? }` (in un incontro di più giocatori comincia quando tutti hanno risposto, o subito con `now`: chi non ha risposto resta fuori), `{ do: "join", encounter }` (ci si affianca a un compagno davanti a un selvatico), `{ do: "treat", item, pokemon }`, `{ do: "trade", action: "buy" \| "sell", item, qty, pocket? }`, `{ do: "train", pokemon, attribute, skill, difficulty, coach: { attribute, skill }, food?, text? }` |
| | | Anche `{ do: "will", check, use: "luck" \| "pain" }` (vale per la scena), `{ do: "ball", pokemon, out }`, `{ do: "contest", act: "enter", pokemon }`, `{ do: "contest", act: "show", phase, skill? \| move?, daring?, fate? }`, `{ do: "contest", act: "leave" \| "close" }` |
| `GET /matches/:id/pokerole/moves` | giocatore | Le mosse della propria squadra fuori dalla lotta: per ogni Pokémon se può usarle adesso, per ogni mossa `outside` (che cosa fa, quanto dura, che cosa costa), dadi e icone |
| `POST /matches/:id/pokerole/story` con `do: "move"` | giocatore | `{ do: "move", pokemon, move, target?, text? }`: usa una mossa fuori dalla lotta, è la giocata del turno. La storia ha `stretch` (da quando dura la scena) e `active` (effetti ancora validi: `who`, `move`, `text`, `until`, `ball`). I messaggi di sistema hanno `meta.event` `move` o `move_end` |
| Tiri nella storia | | `checks` dice che cosa si tenta (`purpose`), mai che cosa succede nei due casi; lo stesso per `talk.attempt` in lotta. La conseguenza di un tiro è un messaggio di sistema con `meta.event` `outcome` (riuscito) o `outcome bad` (fallito) |
| Cose lunghe | giocatore | `{ do: "long", yes }` risponde a «vuoi farlo davvero?», `{ do: "stop_long" }` smette prima. Nella storia: `long.asks`, `busy` (`what`, `until`), fase `tempo` in `round` |
| `do: "train"` | giocatore | `{ do: "train", drills: [{ pokemon, attribute, skill, difficulty }], coach, food?, text? }`: un esercizio per ogni Pokémon. Vale ancora la forma di prima, con un esercizio solo |
| Documento della scena | admin | In `GET /admin/matches/:id/pokerole/story`: `stage` con `now` e `before`; ogni voce ha `name`, `kind`, `role` (`sfondo` se è solo atmosfera, altrimenti assente), `why`, `fits`, `leads`, `thread` e `beat` (il filone e la tappa che serve), `cue`, `place`, `since`, e se è finita `end` e `until`. In Call of Cthulhu sono `world.scopi` e `world.usciti_di_scena` di `GET /admin/matches/:id/memory` |
| Gruppi separati | | Nella storia `groups` (`place`, `time`, `who`, `busy`, `playing`, `next: false` se è in scena l'altro gruppo: chi ne fa parte può scrivere solo fuori gioco, il resto è rifiutato); `scene` è quella di chi guarda; nei messaggi `meta.scene_for` dice di chi è la scena e `meta.next_for` a chi passa, quando il Master la stacca |
| `POST /admin/matches/:id/pokerole/story` con `do: "hook"` | admin | `{ do: "hook", id, decision: "recupera" \| "lascia", how }`. La lista è in `drift`. Accanto ci sono `threads`, i filoni della storia, `agendas`, come in `session-prep`, e `agendas_error`, l'ultimo aggiornamento non riuscito |
| `GET /matches/:id/pokerole/story/map` | chi è nel gioco, admin | La mappa: `areas` (`id`, `name`, `habitat`, `x`, `y` in passi di un'area, `seen`, `day`, `center`, `shop`, `gym`, `spots`, `people`, `wild`; una strada ha anche `road`: `unknown` specie ancora da incontrare, `secret` solo se scoperto, `mission` solo se presa), `missions` (`title`, `who`, `ask`, `state`: `presa`, `compiuta`, `fallita`, `road`), `links` (coppie di id), `here`, `place`. Le aree che i giocatori non hanno mai sentito nominare non ci sono |
| `GET /matches/:id/pokerole/story/contest` | giocatore | Nel concorso: che cosa si può mostrare adesso, con quanti dadi |
| `GET /matches/:id/pokerole/story/shop` | giocatore | Cosa si vende, solo dove c'è un negozio |
| `POST /matches/:id/pokerole/story` con `do: "pension"` | giocatore | `{ do: "pension", what: "leave" \| "visit" \| "take", pokemon }`: solo dove c'è un Centro Pokémon. La storia ha `pension`: `price`, `points` e `guests` (`id`, `days`, `paid`, `cost`, `points`, `happiness`, `loyalty`). Chi è lì ha `pension: true` nel box |
| Oggetti di trama | chi è nel gioco | `keepsakes` in ogni allenatore: `[{ name, what }]`, al massimo 30. Li dà e li toglie il Master, o l'admin con il God mode |
| Lotte ufficiali | giocatore | La lotta ha `official` e `fouls` (le sanzioni prese). Opzioni e bersagli con `foul` si possono scegliere, ma sono irregolari. Le righe del diario hanno `hp` (PS rimasti; per gli avversari la barra in %) e `card` per chi entra; `ask.lost`: ordine perso perché si guidano troppi Pokémon |
| `GET /matches/:id/pokerole/story/battle` | giocatore | La propria lotta, come quella dell'arena, con `tells` (il racconto dei round). Con più giocatori: `me.actives`, `me.human`, `allies` e `foe.actives` sono chi è in campo, `waits` chi deve scegliere, `since` il passo della propria ultima scelta, `auto` il pilota automatico. `book` elenca, per ogni proprio Pokémon che aspetta, `round`, `choices` (già prenotate), `dropped` (perché una prenotazione è caduta) e `options`; `allies[].ready` dice se il compagno ha già scelto. Annulla solo chi ha fatto l'ultima scelta |
| `POST /matches/:id/pokerole/story/battle` | giocatore | `{ do: "choose", seq, choice, line? }`, `{ do: "line", text }` (battuta o gesto), `{ do: "propose", text }` (un'idea: la posta arriva in `talk.attempt`), `{ do: "try" \| "forget" }`, `{ do: "yield", line? }` (ci si arrende), `{ do: "offer", yes }` (la resa offerta), `{ do: "undo" \| "close", seq }`, `{ do: "react", reactions }`, `{ do: "ball", seq, item, target? }` a lotta vinta, `{ do: "auto", on }` (il server sceglie per chi è assente), `{ do: "book", mon, choices }` (fino a 5 scelte fatte in anticipo; un elenco vuoto le toglie) |
| `GET /matches/:id/pokerole/story/battle/:trainerId` | chi è nel gioco | La lotta di un compagno, senza scelte |
| `GET /admin/matches/:id/pokerole/story` | admin | Scenario, memoria, spesa, errore dell'ultimo master plan. `purposes`: perché ogni presenza secondaria è in scena (`name`, `why`, `leads`, `since`, `turns`). `god`: `last` (ultime cinque correzioni: `instruction`, `answer`, `done`, `failed`), `rules` e `course` (indicazioni di regia e di piano) |
| `POST /admin/matches/:id/pokerole/story` | admin | `{ do: "start", notes, script? }` (`script`: uno scenario proprio, fino a 1.000.000 di caratteri), `{ do: "direct", text }`, `{ do: "god", text }` (God mode: corregge ciò che `text` dice; il turno ha `mode: "god"`, poi `"resume"`), `{ do: "proceed" \| "undo" \| "again" \| "retry" }`, `{ do: "stop", trainer }` (interrompe la lotta di quell'allenatore, senza vincitori), `{ do: "auto", trainer, on }`, `{ do: "steadfast", name, on }` (non si arrende mai) |

Master plan e preparazione usano le stesse rotte di Call of Cthulhu: `/admin/matches/:id/master-plan`, `/master-plan/update`, `/session-prep`. Prima dell'avvio della storia le richieste di rifarli rispondono `400`.
