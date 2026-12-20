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
| `POST /admin/campaigns` | admin | Corpo `{ title, first_match_title? }` → 201 `{ campaign, match }` ("Nuovo gioco") |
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
| `POST /matches/:id/messages` | giocatore con posto | Corpo `{ content }` (gli altri campi si ignorano) → 201 `{ messages }`. `/roll …` o `/tira …` è un tiro. 403 `character_required` senza posto |
| `GET /matches/:id/messages?after=&limit=&rolls_rev=` | membro, admin | `{ messages, rolls, rolls_rev }`. I messaggi dopo l'id `after`, ognuno con il suo `roll` se è un tiro; `rolls` sono i tiri cambiati dopo `rolls_rev` (una scelta fatta su un messaggio già letto) |
| `POST /matches/:id/rolls/:rid` | il giocatore che ha tirato | Fortuna e tiro forzato (manuale pp. 84–86, 99). Corpo `{ choice, level?, reason? }`, con `choice` tra `accept`, `luck` (con `level`: `regular`, `hard`, `extreme`), `push` (con `reason`, cosa fa il personaggio), `push_confirm`, `push_cancel` → `{ roll, messages }`. 400 se sul tiro non c'è più niente da scegliere o la Fortuna non basta |
| `GET /matches/:id/characters/:cid` | il giocatore del posto, admin | `{ character, render, base_skills, sheet, name_field, concept_field, roll_options, check_modifiers, luck_key, state, history }`. `sheet` è la stessa scheda come dati per la pagina: `{ dice_system, groups }`, con per ogni campo `value` (dallo stato della partita se dinamico), `max` risolto, `dynamic`, `computed`, `is_limit`; le liste hanno `columns` e `rows`. `roll_options` sono i tiri da suggerire dopo `/roll`: `{ kind, label, insert, value, check, base, detail }`, con `kind` tra `caratteristica`, `abilita`, `attacco`, `danno`, `dadi` |
| `PUT /admin/matches/:id/characters/:cid/state` | admin | Corpo `{ key, value, reason }`: solo campi `dynamic`, limitati ai loro `min`/`max` |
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
