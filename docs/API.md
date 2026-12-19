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
