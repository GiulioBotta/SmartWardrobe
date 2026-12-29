# Server privato: Oracle Cloud + Tailscale

L'app gira su una macchina gratuita di Oracle e si apre solo dai dispositivi collegati al tuo Tailscale.
Progetto: `docs/superpowers/specs/2026-12-29-oracle-hosting-design.md`.

## 1. Tailscale (Mac e iPhone)
1. Crea l'account su <https://login.tailscale.com/start> con **Google** (serve un'email vera; GitHub non va bene).
2. Mac: installa la versione **Standalone** da <https://tailscale.com/download> e accedi.
3. iPhone: installa Tailscale dall'App Store e accedi con lo stesso account.

## 2. Oracle Cloud
1. Iscriviti su <https://www.oracle.com/cloud/free/>. Servono telefono e carta, usata per la verifica.
2. **Regione (Home Region): non si cambia più.** Le macchine gratuite si creano solo lì. Francoforte è spesso piena;
   meglio una regione europea meno richiesta, per esempio Milano o Marsiglia. Nessuna garantisce il posto.
3. Resta sull'account gratuito: non premere "Upgrade" o "Pay As You Go".
4. *Compute → Instances → Create instance*:

| Campo | Valore |
|---|---|
| Name | `armadio` |
| Image | Canonical Ubuntu 24.04 |
| Shape | Ampere, `VM.Standard.A1.Flex`, **2 OCPU, 3 GB** |
| Networking | nuova rete, con IP pubblico |
| SSH keys | *Paste public key*: il contenuto di `~/.ssh/id_rsa.pub` |
| Boot volume | 50 GB |

La forma deve mostrare l'etichetta *Always Free-eligible*.

**"Out of host capacity"** significa che non ci sono posti: prova un altro *Availability domain*, se c'è, poi riprova in
altri momenti della giornata.

## 3. Preparazione del server
Dal Mac, con l'IP pubblico mostrato da Oracle:

```bash
ssh ubuntu@IP_PUBBLICO
```

Sul server:

```bash
sudo apt-get update && sudo apt-get -y upgrade
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker ubuntu
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --hostname=armadio --ssh
```

L'ultimo comando stampa un indirizzo: aprilo e accedi con il tuo account. Poi, nella console di Tailscale:
- *Machines → armadio → Disable key expiry*, altrimenti dopo alcuni mesi il server si scollega;
- *DNS*: attiva **MagicDNS** e **HTTPS Certificates**. Il nome `armadio` finisce in un registro pubblico.

## 4. Avvio dell'app
Esci e rientra nel server (serve per usare Docker), poi:

```bash
git clone https://github.com/GiulioBotta/SmartWardrobe.git && cd SmartWardrobe
```

Dal Mac, nella cartella del progetto (`armadio.RETE.ts.net` è il nome mostrato da Tailscale):

```bash
deploy/make-env.sh EMAIL_TAILSCALE "Giulio" https://armadio.RETE.ts.net .env.server.local
scp .env.server.local ubuntu@armadio:SmartWardrobe/.env
WARDROBE_STACK=dev deploy/backup.sh ~/wardrobe-backups
scp ~/wardrobe-backups/FILE.tar ubuntu@armadio:
```

Sul server:

```bash
deploy/dc build
deploy/dc up -d
deploy/restore.sh ~/FILE.tar
deploy/claim-account.sh VECCHIA_EMAIL
sudo tailscale serve --bg 8080
```

Apri `https://armadio.RETE.ts.net` dall'iPhone, poi **Condividi → Aggiungi alla schermata Home**.

## 5. Chiusura delle porte
Solo dopo aver verificato che `ssh ubuntu@armadio` funziona con Tailscale: in Oracle, *Networking → Virtual cloud
networks → Security List*, elimina la regola in ingresso per la porta 22.

## Uso quotidiano (sul server)
| Cosa | Comando |
|---|---|
| Aggiornare l'app all'ultimo `main` | `deploy/update.sh` |
| Copia di database e foto | `deploy/backup.sh` |
| Ripristinare una copia | `deploy/restore.sh backups/FILE.tar` |
| Stato e log | `deploy/dc ps`, `deploy/dc logs -f backend` |

Backup ogni notte alle 3 (UTC), con `crontab -e`:

```
0 3 * * * $HOME/SmartWardrobe/deploy/backup.sh >> $HOME/backup.log 2>&1
```

L'armadio vero è quello sul server: le modifiche fatte sul Mac non arrivano lì, e viceversa.

## Verifiche per chi modifica questi file
```bash
deploy/tests/test_proxy.sh
```
