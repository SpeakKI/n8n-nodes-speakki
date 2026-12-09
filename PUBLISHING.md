# Veröffentlichen und verifizieren lassen

Diese Anleitung führt dich vom lokalen Repo bis zur Einreichung im n8n Creator Portal. Stand: 09.12.2026, geprüft gegen die n8n-Doku vom selben Tag (Verification guidelines, UX guidelines, Submit community nodes) und `@n8n/node-cli` 1.5.4.

## 1. Platzhalter ersetzen

Alle Platzhalter findest du mit:

```sh
grep -rn "SPEAKKI_GITHUB_ORG\|REPLACE_WITH\|Placeholder icon" --exclude-dir=node_modules --exclude-dir=dist .
```

| Platzhalter | Wo | Was du einträgst |
| --- | --- | --- |
| `SPEAKKI_GITHUB_ORG` | `package.json` (`homepage`, `repository`, `bugs`), `credentials/SpeakkiApi.credentials.ts` (`documentationUrl`), `nodes/*/*.node.json` | Name deiner GitHub-Organisation |
| `REPLACE_WITH_MAINTAINER_EMAIL@speakki.de` | `package.json` → `author.email` | Kontaktadresse für das Paket. n8n prüft, dass Autor bzw. Maintainer auf npm und im Repo zusammenpassen. |
| `"name": "Speakki"` | `package.json` → `author.name`, `LICENSE.md` (Copyright) | Firmenname, wie er rechtlich korrekt lautet |
| Icons | `icons/speakki.svg`, `icons/speakki.dark.svg` | Offizielles Speakki-Logo als SVG (hell und dunkel). Der Linter warnt, wenn der Kontrast zum Hintergrund zu schwach ist. |
| `https://api.speakki.de` | `credentials/SpeakkiApi.credentials.ts`, `nodes/shared/SpeakkiApi.ts` (`DEFAULT_BASE_URL`) | **Prüfen:** Ist das die endgültige API-Adresse? |
| `https://speakki.de/docs/entwickler/` | `README.md` (Resources) | **Prüfen:** Stimmt der öffentliche Link zur Entwickler-Doku? |

Danach `npm run lint` laufen lassen. Die Regel `no-template-placeholders` meldet übrig gebliebene `<...>`-Platzhalter in `package.json`, die Großbuchstaben-Platzhalter oben erkennt sie nicht.

## 2. Optional: auf einen npm-Scope umstellen

Willst du `@<scope>/n8n-nodes-speakki` statt `n8n-nodes-speakki`, änderst du:

1. `package.json` → `"name": "@<scope>/n8n-nodes-speakki"`. `publishConfig.access` steht schon auf `public`, sonst wäre ein Scope-Paket privat.
2. `nodes/Speakki/Speakki.node.json` → `"node": "@<scope>/n8n-nodes-speakki.speakki"` und `nodes/SpeakkiTrigger/SpeakkiTrigger.node.json` → `"node": "@<scope>/n8n-nodes-speakki.speakkiTrigger"` (`npm run lint:fix` korrigiert das auch).
3. In `examples/*.json` die Node-Typen `n8n-nodes-speakki.speakkiTrigger` → `@<scope>/n8n-nodes-speakki.speakkiTrigger`.
4. Im `README.md` den Paketnamen bei der Installation.

## 3. GitHub-Repo anlegen

1. GitHub-Organisation anlegen (falls noch nicht da).
2. Darin ein **öffentliches** Repo `n8n-nodes-speakki` anlegen, ohne README und Lizenz (beides ist schon hier).
3. Lokal verbinden und hochladen:

   ```sh
   git remote add origin git@github.com:<org>/n8n-nodes-speakki.git
   git push -u origin main
   ```

4. Prüfen, dass der Workflow **CI** grün durchläuft (Lint, Build, Tests, lokaler Scanner).

## 4. npm vorbereiten

1. npm-Konto anlegen bzw. npm-Organisation für den Scope, 2FA einschalten.
2. Veröffentlicht wird **nur über GitHub Actions** (`.github/workflows/publish.yml`), mit Provenance. Seit 01.05.2026 nimmt n8n verifizierte Nodes, die lokal veröffentlicht wurden, nicht mehr an.
3. Authentifizierung, zwei Wege:
   - **Trusted Publishing (empfohlen):** auf npmjs.com in den Paket-Einstellungen unter *Publish access → Trusted Publishers* einen Publisher hinzufügen: GitHub Actions, Owner = deine Org, Repository = `n8n-nodes-speakki`, Workflow = `publish.yml`. Kein Token im Repo nötig.
   - **Token:** Granular Access Token mit Schreibrecht auf npmjs.com anlegen und im GitHub-Repo als Secret `NPM_TOKEN` speichern.
4. Hinweis zur Reihenfolge: Nach meinem Kenntnisstand lässt sich ein Trusted Publisher nur für ein Paket eintragen, das auf npm schon existiert. Dann gilt: erstes Release mit `NPM_TOKEN` (läuft trotzdem in GitHub Actions mit Provenance), danach Trusted Publisher eintragen und das Secret `NPM_TOKEN` löschen. Prüf das kurz in der npm-Doku, bevor du loslegst.
5. Der Name `n8n-nodes-speakki` war am 09.12.2026 auf npm noch frei.

## 5. Erstes Release

Das Publish-Workflow startet bei jedem Tag der Form `1.2.3` (ohne `v`).

**Variante A, wie von n8n vorgesehen:**

```sh
GITHUB_TOKEN=<token mit repo-Recht> npm run release
```

`n8n-node release` fragt die neue Version ab, schreibt das Changelog, committet, taggt, pusht und legt ein GitHub-Release an. Voraussetzungen: Branch `main`, sauberer Arbeitsstand, Upstream gesetzt. Der Push des Tags startet `publish.yml`, das Lint, Tests und Build ausführt und mit Provenance veröffentlicht.

**Variante B, wenn du genau `0.1.0` willst** (die Version steht schon in `package.json`):

```sh
git tag 0.1.0
git push origin 0.1.0
```

Danach prüfen:

```sh
npm view n8n-nodes-speakki
npx @n8n/scan-community-package n8n-nodes-speakki
```

Der zweite Befehl prüft jetzt auch Provenance und die Quellen im Repo. Lokal lief bisher nur der Teil vor dem Veröffentlichen.

## 6. In n8n testen

Bevor du einreichst, einmal in einer echten n8n-Instanz gegen die fertige Speakki-API (Staging) testen:

1. In n8n unter **Settings → Community Nodes** `n8n-nodes-speakki` installieren.
2. Credential anlegen und testen.
3. Beide Beispiele aus `examples/` importieren, aktivieren und in Speakki einen Testanruf auslösen.
4. Jede Aktion des Speakki-Nodes einmal ausführen.

## 7. Im Creator Portal einreichen

1. Auf <https://creators.n8n.io/nodes> anmelden bzw. registrieren.
2. Paket einreichen. Die Prüfung dauert laut n8n bis zu vier Wochen, du bekommst Mails zum Stand.
3. n8n behält sich vor, Nodes abzulehnen, die mit eigenen kostenpflichtigen Funktionen konkurrieren. Das betrifft Speakki nach meiner Einschätzung nicht.

Vorformulierte Texte (Englisch):

**Short description**

> Trigger n8n workflows on Speakki AI phone assistant events (calls, appointments, WhatsApp) and start outbound calls.

**Long description**

> Speakki is an AI phone assistant for small and mid-sized businesses. It answers calls, books appointments and handles WhatsApp conversations. The Speakki Trigger registers its webhook automatically, verifies every delivery with Standard Webhooks signatures and can answer the synchronous call.starting event, so a workflow can look up the caller in a CRM and pass their name, variables or a custom greeting to the assistant before it picks up. The Speakki node starts outbound calls and reads conversations, contacts, appointments and assistants, and downloads media from WhatsApp messages.

**Use cases**

> - Send the summary, captured data and transcript of every call to a CRM, ticket system or team chat when the call ends.
> - Personalize calls: on call.starting, look up the caller by phone number and return their name, customer number and a custom greeting within 4 seconds.
> - Sync appointments booked, moved or canceled by the assistant into another calendar or booking system.
> - Start reminder or follow-up calls from any trigger, for example a new order or an overdue invoice, and react to the result with the Outbound Call Finished event.
> - Hand over WhatsApp conversations to a support tool and archive media files sent by customers.

## 8. Checkliste der Anforderungen

| Anforderung (n8n-Doku) | Status |
| --- | --- |
| Mit `n8n-node` CLI erzeugt (`npm create @n8n/node`, Vorlage `programmatic/example`) | erfüllt |
| Paketname `n8n-nodes-…` bzw. `@scope/n8n-nodes-…` | erfüllt |
| Keyword `n8n-community-node-package` | erfüllt |
| Nodes und Credentials in `package.json` → `n8n` | erfüllt |
| Ein Dienst je Paket, Trigger programmatisch | erfüllt |
| Kein bestehender n8n-Node, kein Logic/Flow-Node | erfüllt |
| Keine Laufzeit-Abhängigkeiten | erfüllt (`dependencies` leer) |
| Kein Zugriff auf Umgebungsvariablen oder Dateisystem | erfüllt |
| TypeScript, n8n-Fehlerklassen, `continueOnFail` | erfüllt |
| Linter (`npm run lint`) ohne Befund | erfüllt |
| Scanner `@n8n/scan-community-package` | lokal erfüllt (1.6.0); Provenance-Teil offen bis zum ersten Release |
| UX-Richtlinien (Title/Sentence Case, Get Many mit Return All/Limit, Simplify, Passwortfeld) | erfüllt nach eigener Prüfung |
| Nur Englisch in Node und README | erfüllt |
| MIT-Lizenz | erfüllt (`LICENSE.md`) |
| README mit Anleitung, Credentials, Beispielen | erfüllt |
| Veröffentlichung per GitHub Actions mit Provenance | vorbereitet (`publish.yml`), offen |
| npm-Repo-URL passt zum öffentlichen GitHub-Repo | offen (Platzhalter `SPEAKKI_GITHUB_ORG`) |
| Autor auf npm und im Repo gleich | offen (Platzhalter E-Mail) |
| Eigenes Logo statt Platzhalter-Icon | offen |
| Test gegen die echte Speakki-API | offen (bisher nur gegen einen Mock in n8n 3.5.4) |

## 9. Vor dem Release mit dem Backend abgleichen

Die Webhook-Routen, `/v1/me` und der Medien-Download sind im Speakki-Vertrag noch nicht enthalten. Diese Annahmen stecken in `nodes/shared/SpeakkiApi.ts` und müssen zum fertigen Backend passen:

- `GET /v1/webhooks` liefert `{ data: [...] }` (optional mit `next_cursor`) ohne Paging-Parameter; jedes Objekt hat `id`, `url`, `events`, `allAssistants`, `agentIds`, `source`.
- `GET /v1/webhooks/{id}` und `DELETE /v1/webhooks/{id}` antworten mit 404 im Fehlerformat `{ error: { code, message } }`, wenn es den Webhook nicht gibt. `DELETE` antwortet mit 2xx (Body egal).
- `POST /v1/webhooks` antwortet mit 200/201 und `{ id, …, secret }`; 409, wenn `call.starting` für einen Assistenten schon vergeben ist. Der Body nutzt `allAssistants` und `agentIds` in camelCase, die übrige API snake_case.
- `GET /v1/assistants` liefert laut Vertrag nur Assistenten, die **für ausgehende Anrufe bereit** sind. Der Trigger nutzt dieselbe Liste für den Assistenten-Filter; eingehende Assistenten fehlen dort. Das Backend braucht entweder eine Liste aller Assistenten oder einen Parameter dafür.
- `GET /v1/whatsapp/messages/{id}/media` liefert eine absolute, vorsignierte URL. Ohne Speakki-Host wird sie ohne API-Schlüssel geladen; zeigt sie auf die API selbst, mit Schlüssel.
- Rate-Limit-Antworten senden `Retry-After` in Sekunden (sonst wartet der Node 1, 2, 4 Sekunden).
- Jede Zustellung (auch `outbound_call.finished` und `outbound_campaign.finished`) nutzt den neuen Umschlag `{ version, event, deliveryId, occurredAt, test, organization, agent, … }` und die Standard-Webhooks-Header. Heute haben diese beiden Ereignisse noch `{ event, created_at, data }` und den Header `Speakki-Signature`.
