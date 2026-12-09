# Veröffentlichen und verifizieren lassen

Diese Anleitung führt dich vom lokalen Repo bis zur Einreichung im n8n Creator Portal. Stand: 09.12.2026, geprüft gegen die n8n-Doku vom selben Tag (Verification guidelines, UX guidelines, Submit community nodes) und `@n8n/node-cli` 1.5.4.

## 1. Platzhalter ersetzen

Alle Platzhalter findest du mit:

```sh
grep -rn "SPEAKKI_GITHUB_ORG\|REPLACE_WITH\|Placeholder icon" --exclude-dir=node_modules --exclude-dir=dist .
```

| Platzhalter                                | Wo                                                                                                                                     | Was du einträgst                                                                                                        |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `SPEAKKI_GITHUB_ORG`                       | `package.json` (`homepage`, `repository`, `bugs`), `credentials/SpeakkiApi.credentials.ts` (`documentationUrl`), `nodes/*/*.node.json` | Name deiner GitHub-Organisation                                                                                         |
| `REPLACE_WITH_MAINTAINER_EMAIL@speakki.de` | `package.json` → `author.email`                                                                                                        | Kontaktadresse für das Paket. n8n prüft, dass Autor bzw. Maintainer auf npm und im Repo zusammenpassen.                 |
| `"name": "Speakki"`                        | `package.json` → `author.name`, `LICENSE.md` (Copyright)                                                                               | Firmenname, wie er rechtlich korrekt lautet                                                                             |
| Icons                                      | `icons/speakki.svg`, `icons/speakki.dark.svg`                                                                                          | Offizielles Speakki-Logo als SVG (hell und dunkel). Der Linter warnt, wenn der Kontrast zum Hintergrund zu schwach ist. |
| `https://api.speakki.de`                   | `credentials/SpeakkiApi.credentials.ts`, `nodes/shared/SpeakkiApi.ts` (`DEFAULT_BASE_URL`)                                             | **Prüfen:** Ist das die endgültige API-Adresse?                                                                         |
| `https://speakki.de/docs/entwickler/`      | `README.md` (Resources)                                                                                                                | **Prüfen:** Stimmt der öffentliche Link zur Entwickler-Doku?                                                            |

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
   - **Trusted Publishing (empfohlen):** auf npmjs.com in den Paket-Einstellungen unter _Publish access → Trusted Publishers_ einen Publisher hinzufügen: GitHub Actions, Owner = deine Org, Repository = `n8n-nodes-speakki`, Workflow = `publish.yml`. Kein Token im Repo nötig.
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
2. Credential anlegen und testen. Empfohlene Scopes (entspricht der n8n-Voreinstellung im Dashboard): `calls:read`, `calls:write`, `campaigns:read`, `contacts:read`, `appointments:read`, `webhooks:read`, `webhooks:write`, `whatsapp:read`. Für den Test von `call.starting` zusätzlich `calls:control` und danach im Dashboard am Webhook die Anruf-Aktionen erlauben, sonst wirken reject/forward nicht.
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

| Anforderung (n8n-Doku)                                                                      | Status                                                                     |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Mit `n8n-node` CLI erzeugt (`npm create @n8n/node`, Vorlage `programmatic/example`)         | erfüllt                                                                    |
| Paketname `n8n-nodes-…` bzw. `@scope/n8n-nodes-…`                                           | erfüllt                                                                    |
| Keyword `n8n-community-node-package`                                                        | erfüllt                                                                    |
| Nodes und Credentials in `package.json` → `n8n`                                             | erfüllt                                                                    |
| Ein Dienst je Paket, Trigger programmatisch                                                 | erfüllt                                                                    |
| Kein bestehender n8n-Node, kein Logic/Flow-Node                                             | erfüllt                                                                    |
| Keine Laufzeit-Abhängigkeiten                                                               | erfüllt (`dependencies` leer)                                              |
| Kein Zugriff auf Umgebungsvariablen oder Dateisystem                                        | erfüllt                                                                    |
| TypeScript, n8n-Fehlerklassen, `continueOnFail`                                             | erfüllt                                                                    |
| Linter (`npm run lint`) ohne Befund                                                         | erfüllt                                                                    |
| Scanner `@n8n/scan-community-package`                                                       | lokal erfüllt (1.6.0); Provenance-Teil offen bis zum ersten Release        |
| UX-Richtlinien (Title/Sentence Case, Get Many mit Return All/Limit, Simplify, Passwortfeld) | erfüllt nach eigener Prüfung                                               |
| Nur Englisch in Node und README                                                             | erfüllt                                                                    |
| MIT-Lizenz                                                                                  | erfüllt (`LICENSE.md`)                                                     |
| README mit Anleitung, Credentials, Beispielen                                               | erfüllt                                                                    |
| Veröffentlichung per GitHub Actions mit Provenance                                          | vorbereitet (`publish.yml`), offen                                         |
| npm-Repo-URL passt zum öffentlichen GitHub-Repo                                             | offen (Platzhalter `SPEAKKI_GITHUB_ORG`)                                   |
| Autor auf npm und im Repo gleich                                                            | offen (Platzhalter E-Mail)                                                 |
| Eigenes Logo statt Platzhalter-Icon                                                         | offen                                                                      |
| Abgleich mit den endgültigen API-Formen                                                     | erfüllt gegen den Vertrag (`v1.json`, Stand 09.12.2026), siehe Abschnitt 9 |
| Test gegen die echte Speakki-API                                                            | offen (bisher nur gegen einen Mock in n8n 3.5.4)                           |

## 9. Abgleich mit dem Backend

Stand 09.12.2026: Der Node ist an die endgültigen Routen aus Etappe 1 angeglichen (Vertrag `apps/api/openapi/v1.json` im Worktree `speakki-automation`, Branch `feat/automation-webhooks`). Alle Pfade und Formen stehen in `nodes/shared/SpeakkiApi.ts`.

Abgeglichen:

- `GET /v1/me` liefert `{ organization: { id, name }, api_key: { prefix, name, scopes } }`. Der Credential-Test prüft nur, ob der Schlüssel gilt. Fehlt später eine Berechtigung, nennt die Fehlermeldung alle fehlenden aus `details.missing_scopes` (sonst `any_of_scopes` bzw. `required_scope`) und verweist auf „Connections > Webhooks & API“ im Dashboard (403 `insufficient_scope`). Fehlt `calls:control`, erklärt ein Zusatz, wofür der Scope da ist und warum er sensibel ist.
- Security-Review 09.12.2026: `POST /v1/webhooks` verlangt je Ereignis den Lese-Scope (`call.*`/`outbound_*` → `calls:read`, `appointment.*` → `appointments:read`, `whatsapp.*` → `whatsapp:read`), `call.starting` zusätzlich `calls:control`. `GET /v1/webhooks/samples` prüft den Lese-Scope ebenso (der Node ruft die Route nicht auf). Credential-Hinweis und README listen die empfohlenen Scopes und beschreiben `calls:control` als optional und sensibel.
- `allow_call_actions` (nur lesend) steht im Webhook-Typ. Ohne Freigabe im Dashboard verwirft Speakki `action`. Der Trigger zeigt bei `call.starting` einen Hinweis (Scope, Freigabe im Dashboard, nur deutsche und österreichische Ziele, keine Sonder- oder Notrufnummern); README und Beispiel-Workflow ebenso. Weil n8n den Webhook beim Deaktivieren löscht und beim Aktivieren neu anlegt, ist die Freigabe danach wieder aus; das steht im Hinweis und in der README.
- Nachtrag (Commits `5e777bd04`, `904a2ee3a`): Ereignisse mit Kontakt (`call.starting`/`started`/`ended`, `appointment.*`, `whatsapp.*`) brauchen zusätzlich `contacts:read`; `outbound_campaign.finished` braucht `campaigns:read` statt `calls:read`. Quelle im Backend: `WEBHOOK_EVENT_API_SCOPES` in `packages/contracts/src/client/api-v1.ts`. README-Tabelle und Credential-Hinweis folgen dem; seit Backend-Commit `40244f1ce` enthält die n8n-Voreinstellung im Dashboard auch `campaigns:read` (ältere n8n-Schlüssel ohne ihn scheitern beim Abonnieren von `outbound_campaign.finished` mit 403, bestehende Endpunkte laufen weiter).
- `DELETE /v1/webhooks/{id}` geht nur mit dem Schlüssel, der den Endpunkt angelegt hat: anderer Schlüssel 403 `managed_by_other_key`, im Dashboard angelegt 403 `managed_in_dashboard`. Beide behandelt der Node gleich (stehen lassen, Warnung ins Log mit Hinweis aufs Dashboard). Damit ein Credential-Wechsel nicht an einer Wiederholung hängen bleibt, fließt ein SHA-256 des API-Schlüssels in den Idempotency-Key ein (nie im Klartext); mit neuem Schlüssel legt der Trigger einen neuen Endpunkt an, der alte muss im Dashboard gelöscht werden.
- Allgemein: Der Node löscht ohnehin nur eigene (`source: n8n`); kommt der Code trotzdem, lässt er den Endpunkt stehen, schreibt eine Warnung ins Log und macht weiter (beim Ersetzen nach einer 200-Wiederholung bricht er mit klarer Meldung ab). Andere 403 bleiben Fehler.
- Assistenten-Filter des Triggers kommt aus `GET /v1/webhooks/assistants` (`{ data: [{ id, name }] }`, alle Einstiegs-Assistenten, auch ohne ausgehende Anrufe). `GET /v1/assistants` nutzt nur noch „Outbound Call → Start“.
- `POST /v1/webhooks` mit `{ url, events, name, all_assistants, assistant_ids?, source: "n8n" }` (Name höchstens 60 Zeichen). `Idempotency-Key` = `n8n-` + SHA-256 aus Workflow-ID, Node-ID, Hash des API-Schlüssels, URL, Ereignissen und Assistenten. Damit ist er je Workflow und Node stabil; die Einstellungen gehören dazu, weil Speakki bei gleichem Schlüssel den zuerst angelegten Endpunkt zurückgibt.
  - 201 mit `secret`: ID und Secret landen in den Static Data des Nodes.
  - 200 ohne Secret (Wiederholung): Stimmt die ID mit den Static Data überein und ist dort ein Secret, wird es weiter genutzt. Sonst löscht der Node den Endpunkt und legt ihn mit demselben Schlüssel neu an (der Schlüssel hängt am Endpunkt und wird beim Löschen frei).
  - 409 `conflict` → „The Speakki webhook '<endpoint_name>' already receives 'Call Starting' for the assistant '<assistant_name>'“ mit Hinweis, was zu tun ist. 422 `limit_reached` → Meldung mit der Grenze von 20 Webhooks. 404 `assistant_not_found` → Hinweis, die Assistenten neu zu wählen.
- `GET /v1/webhooks` (`{ data }` ohne `next_cursor`), `GET /v1/webhooks/{id}` (404 `not_found`), `DELETE /v1/webhooks/{id}` (`{ deleted: true }`). Webhook-Objekt in snake_case mit `all_assistants`, `assistant_ids`, `source`, `status`. Beim Aktivieren wird ein Endpunkt mit `status: auto_paused` ersetzt; einen im Dashboard pausierten lässt der Node stehen und schreibt eine Warnung ins Log. Verwaiste Endpunkte (gleiche URL, `source: n8n`) räumt er weg.
- `GET /v1/webhooks/samples?event=` liefert `{ data: [...] }`. Der Node nutzt die Route heute nicht, die Funktion steht für spätere Musterdaten bereit.
- Signatur nach Standard Webhooks wie umgesetzt; `speakki-event` dient als Rückfall, wenn der Body kein `event` hat.
- Body-Formen: `outbound_call.finished` und `outbound_campaign.finished` bleiben `{ event, created_at, data }` (snake_case), alle anderen haben den Umschlag in camelCase. README und Beispiele zeigen beides; `call.starting`-Antwort inklusive `action` (reject/forward).
- `GET /v1/whatsapp/messages/{id}/media` liefert `{ url, expires_at, mime_type, filename, size_bytes }` (Felder außer `url` und `expires_at` können `null` sein). Die URL ist ein vorsignierter S3-Link und wird ohne API-Schlüssel geladen. 410 `media_expired` hat eine eigene Meldung.
- `retry-after` kommt laut Vertrag in Sekunden; eigene Grenze 30/min für `POST /v1/calls` und den Medien-Download steht in README und Fehlerhinweis.

Noch offen auf Backend-Seite (nicht im Node lösbar):

- Die Anruf-Aktionen gehen bei jedem Neuanlegen verloren (Deaktivieren und Aktivieren, geänderte Ereignisse oder Assistenten). Für Kunden mit reject/forward ist das lästig. Denkbar wäre, dass das Backend die Freigabe bei gleichem Idempotency-Key oder gleicher URL übernimmt; das ist eine Produktentscheidung.

- Bisher stellt das Backend nur `call.ended`, `outbound_call.finished` und `outbound_campaign.finished` wirklich zu. `call.starting`, `call.started`, `appointment.*` und `whatsapp.*` lassen sich abonnieren, kommen aber erst mit Etappe 2. Bis dahin ist der Trigger für diese Ereignisse nicht gegen echte Zustellungen getestet.
- Der Voice-Agent setzt `variables` aus der `call.starting`-Antwort erst mit Etappe 2 als `custom.<name>` in den Prompt ein. Die README beschreibt den Zielzustand.
- Die Entwickler-Doku (`apps/docs-speakki/.../webhooks.mdx`) nennt noch den alten Header `Speakki-Signature`.
- Kein Lauf gegen eine echte API-Instanz: Alles oben ist gegen den Vertrag und Unit-Tests geprüft, nicht gegen Staging.
