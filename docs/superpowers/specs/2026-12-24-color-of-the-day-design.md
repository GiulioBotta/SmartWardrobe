# Il colore di oggi: design

Stato: approvato dall'utente il 2026-12-24. Bozze: `.superpowers/bozze-aspetto/bozze.html` (riga 3) e `colore-casi.html`.

## Perché
L'aspetto attuale non convince l'utente per quattro motivi, tutti confermati: si vedono pochi vestiti, è tutto riquadri,
la palette è piatta, la barra in alto spreca spazio. I vestiti devono diventare la grafica dell'app.

## Obiettivi
- Appena apri Oggi vedi un outfit tuo, grande, da indossare con un tocco.
- Il colore dell'app viene dai capi e cambia con l'outfit.
- Un aspetto riconoscibile, leggibile sia con capi neri sia con capi bianchi.

## Fuori dal progetto
Nome e logo nuovi, logica di scelta degli outfit, nuove funzioni, pagine nascoste (`lib/sections.ts`).

## Alternative considerate
1. **Steso**: tiene il caffè; troppo vicina a oggi.
2. **Anta aperta**: asta e grucce; capi piccoli, idea che può stancare.
3. **Il colore di oggi**: scelta dall'utente.

## Aspetto
- **Colore di campo** (Oggi e swipe): un mezzo tono per ogni colore di `garment_vocabulary.json`, in una tabella fissa del
  frontend (`lib/outfit-color.ts`). Si usa il capo più colorato dell'outfit; a parità vince il più grande (giacca, sopra,
  sotto, scarpe). Nero, bianco e grigio non contano: se ci sono solo quelli, grigio caldo `#CFCBC6`.
- **Altre pagine**: sfondo neutro chiaro `#F2F1F0`, testo e pulsanti pieni `#1B1416`. Spariscono crema e marrone.
- **Tema scuro**: il campo si abbassa ma resta un mezzo tono, altrimenti i capi neri spariscono. Le altre pagine sono scure,
  con i capi appoggiati su una superficie di mezzo tono.
- **Carattere**: Bricolage Grotesque per tutto; Gelasio e Inter escono. Per cinese, giapponese e coreano, che il font non
  copre, resta il carattere di sistema.
- **Forme**: niente riquadri attorno ai contenuti. Pulsante principale a pillola piena, azioni secondarie solo testo.
- Contrasto minimo 4,5:1 per ogni colore di campo, controllato da un test.

## Schermate
- **Guscio**: in alto solo il contenuto della pagina e il profilo; tema, lingua e uscita passano nel menu del profilo.
  Barra in basso scura con Oggi, Armadio, Outfit. "Altro" confluisce nel menu del profilo. Il tasto + resta in Armadio.
- **Oggi**: meteo, titolo grande, outfit composto con i ritagli, "Lo indosso", "Vedi altri" (apre lo swipe), striscia dei
  sette giorni. Un giorno senza outfit resta vuoto; toccare un giorno apre quell'outfit. "Scelgo io" e "Rimetti un look"
  restano sotto la striscia. Dopo la scelta: "Oggi indossi" con "Ho cambiato idea".
- **Swipe**: stessi gesti, pulsanti e tasti di ora. Lo sfondo passa al colore della carta che arriva.
- **Armadio**: capi senza riquadro, sezioni con titolo e numero, filtri come testo. Raccolte, ordine e preferiti invariati.
- **Outfit e Cronologia**: ogni outfit è una composizione sul suo colore.
- **Suggerisci, Da rivedere, Analisi, Impostazioni**: prendono colori, carattere e forme nuove, con la struttura di oggi.

## Ritagli
- Nuova tabella `item_cutouts` (WebP trasparente, lato massimo 800 px) e `GET /item-cutouts`, che restituisce la mappa
  capo → indirizzo. Non una colonna di `clothing_items`: ogni scrittura lì cambia `updated_at` e fa rifare gli embedding.
- Job nell'image worker con il rembg già installato, uno alla volta; un cron completa i capi che non l'hanno. Si rifà quando la
  foto cambia (rotazione, nuova principale, sfondo rifatto). Dietro `GARMENT_CUTOUTS_ENABLED`, spenta di default.
- Prova su 37 foto dell'armadio: 36 buone, una sbagliata (T-shirt Aimé Leon Dore, maniche perse). Quindi nella scheda del
  capo c'è "Usa la foto intera", e la prima volta si guardano insieme tutti gli 83 ritagli.
- Senza ritaglio il capo appare come foto con angoli arrotondati: nessuna schermata dipende dal ritaglio.
- Le foto originali non vengono modificate.

## Outfit già pronto
- Alla prima apertura di Oggi, se non ci sono proposte per il giorno, l'app ne chiede tre: una richiesta a Gemini al giorno.
  Lo swipe riusa le stesse, quindi "Vedi altri" è immediato.
- Durante l'attesa (circa 4-6 secondi) e in caso di errore o quota finita, Oggi resta usabile: "Scelgo io", "Rimetti un look",
  "Riprova".
- Niente generazione notturna: il Mac di notte può dormire. Si rivede con il trasloco su VM.
- I titoli devono nominare i due capi principali in massimo cinque parole ("Cappotto navy, maglione crema") al posto di frasi
  generiche: si modifica l'istruzione all'IA in `outfit_language.py`.

## Ordine di lavoro
1. Ritagli: migrazione, job, API, revisione degli 83 capi con l'utente.
2. Colori, carattere, guscio.
3. Oggi e swipe. **Pausa: l'utente prova dal telefono prima di proseguire.**
4. Armadio, Outfit, Cronologia, poi le altre pagine.

Ogni passo ha i suoi test (backend, vitest, E2E) e lascia l'app funzionante. Testi nuovi in 8 lingue.

## Rischi
- **RAM** (Mac da 8 GB): i ritagli girano uno alla volta; misurare con `docker stats`.
- **Composizione**: outfit con tre strati, abiti interi o accessori hanno bisogno di posizioni proprie; si provano da 2 a 6 capi.
- **Aggiornamenti del progetto originale**: il restyling tocca molti file esistenti; si passa il più possibile da token e
  componenti nuovi.
