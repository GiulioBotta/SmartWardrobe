# Oracle Hosting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the app 24/7 on a free Oracle ARM VM, reachable only from Giulio's devices, with the Mac switched off.

**Architecture:** `docker-compose.prod.yml` plus an overlay that builds the fork's own images. Tailscale Serve terminates HTTPS
and forwards to nginx on `127.0.0.1:8080`; nginx admits one Tailscale account and signs it in through the app's existing
forward-auth. Shell scripts in `deploy/` handle settings, backup, restore and updates.

**Tech Stack:** Docker Compose, nginx, bash, PostgreSQL 15, Tailscale, Ubuntu ARM.

**Spec:** `docs/superpowers/specs/2026-12-29-oracle-hosting-design.md`

## Global Constraints
- The GitHub repository is public: no secret, email address or data in a tracked file.
- New files over edits; the only edit to an original file is the missing variables in `docker-compose.prod.yml`.
- VM: Ubuntu ARM, 2 OCPU, 3 GB RAM, 50 GB disk, 4 GB swap. No public port once set up.
- `DEBUG=false` on the server. `TRUSTED_PROXY_COUNT=2`.
- Scripts must run on macOS bash 3.2 and on Ubuntu.
- No commit, push or merge without Giulio's explicit yes.

## Review Focus
1. A device sends its own `Remote-User` or `X-Forward-Auth-Secret` → ignored, 403 unless Tailscale names the owner (Task 1).
2. `WARDROBE_OWNER` missing → the stack refuses to start, never opens to everyone (Task 1).
3. The production test on the Mac touches the dev volumes → impossible: separate project name (Task 2).
4. A backup interrupted half way → no truncated file is left looking like a good one (Task 3).
5. Restore of a damaged file → refused before anything is deleted (Task 3).

---

### Task 1: Private sign-in at the proxy
**Files:** Create `deploy/nginx/default.conf.template`, `docker-compose.server.yml`, `deploy/tests/test_proxy.sh`; modify `docker-compose.prod.yml` (`x-backend-env`).

**Interfaces — produces:** env vars `WARDROBE_OWNER` (Tailscale login, an email), `WARDROBE_OWNER_NAME`, `FORWARD_AUTH_SECRET`; images `smartwardrobe-backend:server`, `smartwardrobe-frontend:server`.

- [x] Write `test_proxy.sh`: real nginx + echo upstream. Asserts 403 with no login, another login, and forged `Remote-User`; for the owner (any letter case) the upstream sees exactly one `Remote-User`, `Remote-Email`, `Remote-Name` and secret, with forged values replaced, on `/`, `/api/auth/x`, `/api/v1/x`, `/api/v1/outfits/suggest`.
- [x] Run it: FAIL (template missing).
- [x] Write the template and the overlay; add the 6 missing fork variables to `docker-compose.prod.yml`.
- [x] Run it: PASS. `docker compose config` fails without `WARDROBE_OWNER`.

### Task 2: Settings and one command for the stack
**Files:** Create `deploy/lib.sh`, `deploy/dc`, `deploy/make-env.sh`.

**Interfaces — produces:** `deploy/dc <compose args>`, with `WARDROBE_STACK=server|dev` (default `server`), `WARDROBE_ENV_FILE` (default `.env`), project `wardrobe-server`; `deploy/make-env.sh <owner email> <owner name> <https url> <output file>`.

- [x] `make-env.sh` copies the AI and feature settings from the local `.env`, generates new `POSTGRES_PASSWORD`, `SECRET_KEY`, `NEXTAUTH_SECRET`, `FORWARD_AUTH_SECRET`, writes mode 600, prints no secret and refuses to overwrite.
- [x] `deploy/dc config --volumes` and the project name show no shared volume with the dev stack.

### Task 3: Backup, restore, update
**Files:** Create `deploy/backup.sh [dir]`, `deploy/restore.sh <file>`, `deploy/claim-account.sh <old email>`, `deploy/update.sh`.

- [x] Backup: `pg_dump -Fc` + photos (no `models/`) in one `wardrobe-<UTC>.tar`, written to a temporary name, checked, then renamed; keeps the newest 7. Works on both stacks.
- [x] Restore: checks the file first, asks to type `ripristina` (or `--yes`), backs up the current state, replaces database and photos, runs migrations.
- [x] `claim-account.sh`: gives the dev account the owner's email, so the first Tailscale sign-in joins it.
- [x] Update: refuses a dirty checkout; backup → `git pull --ff-only` → build → up → migrate → health check.

### Task 4: Full rehearsal on the Mac
- [x] Back up the dev stack (read only), stop it, start `wardrobe-server`, restore, claim the account.
- [x] Through nginx with the owner's header: sign-in works, 86 garments and their photos load. Without it: 403.
- [x] Damaged and truncated backups are refused with the data intact. Measure RAM.
- [x] Remove the rehearsal project's containers and volumes, restart the dev stack.

### Task 5: Guide, then the real server
**Files:** Create `deploy/README.md` (Italian).
- [x] Oracle sign-up, VM settings, Tailscale on Mac, iPhone and VM.
- [ ] **Giulio:** accounts and VM. Then: commit and push (with his yes), set up the VM, transfer, nightly backup, copy to the Mac.
- [ ] Phone on 4G with the Mac off; another account gets 403; no port answers on the public IP; RAM checked after a week.
