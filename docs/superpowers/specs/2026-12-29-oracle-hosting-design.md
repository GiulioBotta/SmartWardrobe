# App sempre accesa: Oracle Cloud + Tailscale

Data: 2026-12-29 · Stato: approvato; parti sul Mac provate, manca il server

## Perché
L'app deve funzionare dal telefono, ovunque, anche con il Mac spento. Se si ferma con il Mac perde il suo senso.

## Obiettivi
- App accesa 24 ore su 24 su un server, a costo zero.
- Aperta solo dai dispositivi di Giulio, senza password da digitare.
- Dall'icona sulla Home dell'iPhone si apre a schermo intero (già fatto: `app/manifest.ts`).
- I dati di oggi (86 capi, foto, storico) si ritrovano sul server.
- Se Oracle ritira la macchina, si riparte altrove da un backup.

## Fuori da questo lavoro
Sito pubblico, più utenti, dominio proprio, app nativa, distribuzione automatica a ogni commit.

## Vincoli
- Oracle Always Free: 2 OCPU ARM e 12 GB in totale, 200 GB di disco, solo nella regione scelta all'iscrizione.
- Una macchina può essere ritirata se per 7 giorni CPU (95° percentile), rete **e** RAM restano sotto il 20%.
- Il repository GitHub è pubblico: segreti, email e dati non ci finiscono mai.
- Principio del fork: file nuovi, modifiche minime a quelli esistenti.

## Strade considerate
| Strada | Pro | Contro |
|---|---|---|
| **Oracle + Tailscale (scelta)** | gratis, sempre accesa, privata | posti ARM non garantiti, condizioni che possono cambiare |
| Mac + Tailscale | subito pronta | si ferma con il Mac: scartata da Giulio |
| VPS a pagamento + Tailscale | posto garantito | costo mensile: resta il ripiego, con la stessa configurazione |

## Come funziona
```
iPhone / Mac ──Tailscale──> Tailscale Serve (HTTPS) ──> nginx 127.0.0.1:8080 ──> frontend / backend
                                                                         worker, image-worker, Postgres, Redis
```

### Macchina
- Ubuntu ARM, 2 OCPU, **3 GB di RAM**, 50 GB di disco, più 4 GB di swap per le build.
- 3 GB: nella prova sul Mac i contenitori di produzione a riposo usavano circa 400 MB, quindi con il sistema operativo una
  macchina da 4 GB starebbe intorno alla soglia del 20%. Il picco è l'image-worker (fino a 980 MB misurati in sviluppo).
  Si misura sul server nella prima settimana e, se serve, si ridimensiona.
- Nessuna porta pubblica a regime: SSH pubblico solo per la preparazione, poi si entra da Tailscale.
- Scadenza della chiave Tailscale disattivata per il server, altrimenti prima o poi si scollega.

### Login
- `DEBUG=false`: il login di sviluppo sparisce.
- Tailscale Serve aggiunge `Tailscale-User-Login` e cancella le copie inviate dal client. nginx lo confronta con l'unico
  account ammesso (`WARDROBE_OWNER` in `.env`), risponde 403 agli altri e passa all'app `Remote-User`, `Remote-Email` e
  `X-Forward-Auth-Secret`: è il forward-auth già previsto dal progetto originale.
- Sulla copia dei dati del server l'email dell'account diventa quella di Tailscale, così l'accesso ritrova lo stesso armadio.
- Serve un account Tailscale che espone un'email vera (per esempio Google, non GitHub).

### File
| File | Cosa cambia |
|---|---|
| `docker-compose.server.yml` (nuovo) | build dal codice del fork, template nginx con login Tailscale |
| `deploy/nginx/default.conf.template` (nuovo) | template originale + controllo dell'account in ogni `location` |
| `docker-compose.prod.yml` | aggiunte le 6 variabili del fork mancanti: `BATCH_UPLOAD_ENABLED`, `BATCH_GROUP_THRESHOLD`, `BATCH_DUPLICATE_THRESHOLD`, `MAX_BATCH_PHOTOS`, `WARDROBE_SECTIONS_ENABLED`, `GARMENT_CUTOUTS_ENABLED` |
| `deploy/update.sh` (nuovo) | backup → codice nuovo → build → migrazioni → riavvio → controllo di salute |
| `deploy/backup.sh`, `deploy/restore.sh` (nuovi) | copia e ripristino di database e foto |

### Dati e backup
- Trasferimento: `pg_dump` dal Mac e copia delle foto (24 MB), attraverso Tailscale. I percorsi nel database sono relativi,
  quindi il cambio di cartella (`/data/wardrobe` → `/data/uploads`) non richiede modifiche.
- Da quel momento **l'armadio vero è quello sul server**. Quello sul Mac resta una copia per lo sviluppo, non sincronizzata.
- Ogni notte il server salva database e foto e tiene 7 copie; il Mac scarica l'ultima quando è acceso.
- Il ripristino si prova davvero prima di considerare finito il lavoro.

### Attenzioni
- La prova sul Mac usa un progetto Docker separato (`-p wardrobe-prod`): con il nome predefinito userebbe lo stesso volume
  Postgres dello sviluppo. Con 8 GB di RAM si ferma prima lo stack di sviluppo.
- Mac e server usano la stessa chiave Gemini ma contano le richieste separatamente: la quota giornaliera è comune.
- Se le notifiche sono attive in entrambi, arrivano doppie: sul Mac si spengono.

## Ordine del lavoro
1. Commit e push del lavoro in sospeso su `feat/color-of-the-day` (il server prende il codice da GitHub). **Serve l'ok di Giulio.**
2. File di produzione e prova completa sul Mac, compreso backup e ripristino.
3. **Giulio:** account Tailscale (Mac e iPhone), account Oracle, scelta della regione, creazione della macchina.
4. Preparazione del server, trasferimento dei dati, HTTPS privato.
5. Prova dal telefono in 4G **con il Mac spento**.
6. Chiusura dell'SSH pubblico, backup notturno, misura della RAM dopo una settimana.

Se al passo 3 Oracle non ha posti: si riprova nei giorni seguenti; il passo 2 resta valido per qualsiasi altro server.

## Fatto quando
- Con il Mac spento, dall'iPhone in 4G si apre l'app dall'icona, senza barra di Safari e senza password.
- Ci sono gli 86 capi con le foto; un caricamento, una proposta e un "Lo metto oggi" funzionano.
- Un account Tailscale diverso riceve 403; dall'IP pubblico non risponde nessuna porta.
- Un backup è stato ripristinato con successo.
