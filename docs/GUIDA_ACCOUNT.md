# Guida: account Hugging Face e Cloudflare

Ti servono per la `versione_dev` locale: Hugging Face per l'LLM (il Master), Cloudflare per gli embedding (la ricerca nel manuale). Entrambi sono gratuiti o quasi. Ci vogliono circa 20 minuti.

> **Regola d'oro:** i token sono password. **Non incollarli in chat** e non metterli in file dentro il repository. Più sotto ti dico esattamente in quali file scriverli. Quei file restano solo sul tuo PC e git li ignora.

Le voci dei menu possono cambiare leggermente nel tempo. Se non trovi qualcosa, cerca la parola chiave indicata tra virgolette.

---

## Parte 1: Hugging Face

### 1.1 Crea l'account

1. Vai su **https://huggingface.co/join**.
2. Inserisci email e password, poi scegli un nome utente.
3. Apri l'email di conferma e clicca il link. Senza conferma i token non funzionano.

### 1.2 Aggiungi un metodo di pagamento e i crediti

L'account gratuito include solo pochi centesimi di credito al mese per le chiamate ai modelli, e finiscono in pochi turni.

1. Vai su **https://huggingface.co/settings/billing**.
2. Aggiungi una carta ("Add payment method").
3. Se la pagina lo propone, ricarica 5–10 $ di crediti ("Add credits" o "Buy credits"). Bastano per mesi: con il piano nuovo un turno costa meno di mezzo centesimo.
4. Facoltativo, ma consigliato: se c'è un limite di spesa mensile ("spending limit"), impostalo a 5 $. Così un errore non ti svuota la carta.

Non serve l'abbonamento PRO.

### 1.3 Crea il token

1. Vai su **https://huggingface.co/settings/tokens**.
2. Clicca **"Create new token"**.
3. Scegli il tipo **"Fine-grained"**.
4. Nome: `ai-master-gdr-dev`.
5. Nella lista dei permessi spunta **solo** la casella **"Make calls to Inference Providers"**, nella sezione "Inference". Non spuntare nient'altro.
6. Clicca **"Create token"** e copia il token (inizia con `hf_`). Viene mostrato **una sola volta**: se lo perdi, ne crei un altro.

### 1.4 Controlla i provider del modello

1. Apri **https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash**.
2. Nel riquadro a destra ("Inference Providers") guarda quali provider lo offrono.
3. Non c'è niente da aggiungere: i provider sono già tutti attivi di default, e la pagina **https://huggingface.co/settings/inference-providers** serve solo a cambiarne l'ordine o a disattivarne qualcuno. Non toccarla. Basta che i provider del passo 2 non siano stati disattivati.
4. Scrivimi i nomi dei provider che vedi al passo 2 (i nomi, non il token).

### 1.5 Salva il token sul PC

Apri il terminale di WSL (Ubuntu) ed esegui:

```bash
nano ~/progetti/ai_master_gdr/spike/.dev.vars
```

Il file esiste già, con dentro `HF_TOKEN=` vuoto. Incolla il token dopo l'uguale, senza spazi né virgolette:

```text
HF_TOKEN=hf_il_tuo_token
ADMIN_KEY=dev-local-key
```

Per salvare e uscire: `Ctrl+O`, `Invio`, `Ctrl+X`.

---

## Parte 2: Cloudflare

### 2.1 Crea l'account

1. Vai su **https://dash.cloudflare.com/sign-up**.
2. Inserisci email e password e conferma l'email.
3. Se ti chiede di aggiungere un sito o un dominio, **salta** ("Skip" oppure vai direttamente alla dashboard): non serve un dominio.
4. Il piano è **Free**: non serve la carta.

### 2.2 Scegli il sottodominio `workers.dev`

**Facoltativo per la `versione_dev`**: il sottodominio serve solo per pubblicare online (Fase 7). Se non lo trovi, salta questo passo.

1. Nel menu a sinistra apri **"Workers & Pages"** (a volte si trova sotto "Compute").
2. **Non** cliccare "Create application": l'applicazione la crea `wrangler` da sola quando serve.
3. Nella colonna di destra cerca la voce **"Subdomain"** (`<qualcosa>.workers.dev`). Spesso Cloudflare l'ha già assegnato da solo, partendo dal nome dell'account. Se non c'è, verrà creato al primo deploy.
4. Se c'è e ti piace, scrivimelo. Se vuoi cambiarlo, c'è "Change" accanto.

### 2.3 Trova l'Account ID

1. Sempre in **"Workers & Pages"**, nella colonna di destra c'è **"Account ID"**: una stringa di 32 caratteri. In alternativa: clicca il nome del tuo account in alto, poi "Copy Account ID".
2. Copialo. Non è un segreto vero, ma trattalo comunque come il token.

### 2.4 Crea il token API

`wrangler` non riesce a fare il login interattivo dal mio terminale, quindi serve un token.

1. In alto a destra clicca l'icona del profilo → **"My Profile"** → **"API Tokens"**. Indirizzo diretto: **https://dash.cloudflare.com/profile/api-tokens**.
2. Clicca **"Create Token"**.
3. Accanto al modello **"Edit Cloudflare Workers"** clicca **"Use template"**.
4. Nella sezione "Permissions" clicca **"+ Add more"** e aggiungi la riga **Account → Workers AI → Edit**. Serve per gli embedding.
5. In "Account Resources" scegli **Include → il tuo account**.
6. In "Zone Resources" lascia **Include → All zones** (non hai zone, quindi è innocuo).
7. Clicca **"Continue to summary"** e poi **"Create Token"**.
8. Copia il token. Anche questo viene mostrato una sola volta.

### 2.5 Salva token e Account ID sul PC

Nel terminale WSL:

```bash
mkdir -p ~/.config/ai-master-gdr && nano ~/.config/ai-master-gdr/cloudflare.env
```

Scrivi queste due righe:

```text
CLOUDFLARE_API_TOKEN=il_tuo_token
CLOUDFLARE_ACCOUNT_ID=il_tuo_account_id
```

Salva (`Ctrl+O`, `Invio`, `Ctrl+X`). Poi rendilo leggibile solo da te:

```bash
chmod 600 ~/.config/ai-master-gdr/cloudflare.env
```

Il file sta fuori dal progetto, quindi non può finire su GitHub per sbaglio.

---

## Quando hai finito

Scrivimi in chat solo:

- "fatto";
- i nomi dei provider di DeepSeek V4.1 Flash (1.4);
- il sottodominio `workers.dev` (2.2).

Io controllo che i token funzionino senza mai stamparli, e provo streaming ed embedding dello spike in locale.

## Più avanti (non adesso)

- **GitHub** (repository pubblico, Pages, secret del repository): solo nella Fase 7, quella di produzione.
- **PDF dei manuali e degli scenari**: te li chiedo nella Fase 2. Andranno in una cartella fuori dal repository, per esempio `~/gdr-materiale/`, non dentro il progetto.
- **Una scheda pregenerata vera**: nella Fase 3.
