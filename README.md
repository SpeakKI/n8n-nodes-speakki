# n8n-nodes-speakki

This is an n8n community node package for [Speakki](https://speakki.de), the AI phone assistant platform for calls, WhatsApp and appointments.

It contains two nodes:

- **Speakki Trigger** starts a workflow when something happens in Speakki: a call starts or ends, an appointment is booked, a WhatsApp message arrives, and more. It can also answer the synchronous `call.starting` event, so your workflow can pass customer data to the assistant before it picks up.
- **Speakki** starts outbound calls and reads conversations, contacts, appointments and assistants. It can also download media files from WhatsApp messages.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

- [Installation](#installation)
- [Credentials](#credentials)
- [Trigger](#trigger)
- [Answering call.starting](#answering-callstarting)
- [Actions](#actions)
- [Signature verification](#signature-verification)
- [Examples](#examples)
- [Compatibility](#compatibility)
- [Resources](#resources)
- [License](#license)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation. In short: in n8n, go to **Settings > Community Nodes**, select **Install**, enter `n8n-nodes-speakki` and confirm.

## Credentials

You need a Speakki API key.

1. In the Speakki dashboard, go to **Connections > Webhooks & API** and create an API key. It starts with `spk_live_`.
2. In n8n, create a new **Speakki API** credential and paste the key into **API Key**.
3. Leave **Base URL** at `https://api.speakki.de` unless Speakki support tells you otherwise.

n8n checks the key with `GET /v1/me` when you save the credential. Requests are sent with the header `Authorization: Bearer <API key>`.

**Recommended scopes** (permissions) for a key used with these nodes, as in the n8n preset of the Speakki dashboard: `calls:read`, `calls:write`, `campaigns:read`, `contacts:read`, `appointments:read`, `webhooks:read`, `webhooks:write` and `whatsapp:read`.

**Optional and sensitive:** `calls:control`. Only needed for the `call.starting` event. With it, Speakki sends the caller's number, the contact and the assistant's instructions (system prompt) to n8n before each call, and your workflow can influence the call. Only add it if you use `call.starting`.

What each part needs:

| Used for                                              | Scopes                                                         |
| ----------------------------------------------------- | -------------------------------------------------------------- |
| Speakki Trigger (always)                              | `webhooks:read` and `webhooks:write`                           |
| Trigger events `call.started`, `call.ended`           | additionally `calls:read` and `contacts:read`                  |
| Trigger event `call.starting`                         | additionally `calls:read`, `contacts:read` and `calls:control` |
| Trigger events `appointment.*`                        | additionally `appointments:read` and `contacts:read`           |
| Trigger events `whatsapp.*`                           | additionally `whatsapp:read` and `contacts:read`               |
| Trigger event `outbound_call.finished`                | additionally `calls:read`                                      |
| Trigger event `outbound_campaign.finished`            | additionally `campaigns:read`                                  |
| Outbound Call: Get, Get Many; Conversation; Assistant | `calls:read`                                                   |
| Outbound Call: Start                                  | `calls:write`                                                  |
| Contact                                               | `contacts:read`                                                |
| Appointment                                           | `appointments:read`                                            |
| WhatsApp Message: Download Media                      | `whatsapp:read`                                                |

A webhook delivers the same data as the read API, so Speakki checks the read scope of every selected event when the trigger registers its webhook.

The credential test only checks that the key is valid. If a scope is missing, the node's error lists the missing scopes, for example "The Speakki API key is missing the scopes 'calls:read', 'calls:control'", and explains where to create a key with them.

Each API key may send 120 requests per minute. Starting outbound calls and downloading WhatsApp media have their own limit of 30 requests per minute each. The nodes wait and retry automatically when Speakki answers with HTTP 429.

## Trigger

Add the **Speakki Trigger** node, pick the events and activate the workflow. The node registers a webhook in Speakki on activation and removes it on deactivation. You do not have to copy any URL.

The webhook appears in the Speakki dashboard as `n8n: <workflow name>`. You can pause or delete it there, but change its events only in n8n. The trigger only deletes webhooks that n8n created; webhooks created in the dashboard stay untouched. Speakki lets only the API key that created a webhook delete it. If you switch the trigger to a credential with a different API key, the trigger registers a new webhook and cannot remove the old one; it logs a warning, and you should delete the old webhook in the Speakki dashboard (otherwise Speakki keeps sending events to it, which the trigger rejects because the signing secret no longer matches). If Speakki paused the webhook after several days of failed deliveries, deactivating and activating the workflow creates a fresh one. Speakki allows up to 20 webhooks per organization; activation fails with a clear message when the limit is reached.

| Parameter                        | Description                                                                                                                                                                       |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Events                           | The events that start the workflow (see below).                                                                                                                                   |
| Respond                          | Only for `call.starting`: answer right away, or with the output of the last node.                                                                                                 |
| Options > Assistant Names or IDs | Only start the workflow for these assistants. Leave empty for all assistants. The list shows every assistant that answers calls or chats, including those without outbound calls. |
| Options > Verify Signature       | On by default. Rejects requests without a valid Speakki signature.                                                                                                                |

### Events

| Event                        | When it fires                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| `call.starting`              | A call is about to start. Speakki waits up to 4 seconds for your response.          |
| `call.started`               | An assistant answered or placed a call.                                             |
| `call.ended`                 | A call ended, with summary, captured data and transcript (if recording is enabled). |
| `appointment.booked`         | An assistant booked an appointment.                                                 |
| `appointment.rescheduled`    | An appointment was moved to a new time.                                             |
| `appointment.canceled`       | An appointment was canceled.                                                        |
| `outbound_call.finished`     | An outbound call was completed, not reached, blocked or canceled.                   |
| `outbound_campaign.finished` | An outbound campaign was completed or canceled.                                     |
| `whatsapp.message.received`  | A customer sent a WhatsApp message.                                                 |
| `whatsapp.message.sent`      | The assistant or your team sent a WhatsApp message.                                 |
| `whatsapp.capture.completed` | An assistant finished capturing data in a WhatsApp conversation.                    |
| `whatsapp.handover`          | An assistant handed a WhatsApp conversation over to your team.                      |

### Output

The output item is the JSON body of the delivery plus `webhookId`. There are two body formats.

**`outbound_call.finished` and `outbound_campaign.finished`** keep the format of the Speakki API (snake_case). `data` is the same object as `GET /v1/calls/{id}` or the campaign in the API:

```json
{
	"event": "outbound_call.finished",
	"created_at": "2026-11-16T09:02:15.000Z",
	"data": {
		"id": "c3b1…",
		"status": "completed",
		"to": "+4930123456789",
		"assistant_id": "5e2a9c1b-…",
		"…": "…"
	},
	"webhookId": "msg_2c7Kx…"
}
```

**All other events** use the envelope below (camelCase), followed by the fields of the event, for example `call`, `contact`, `appointment`, `conversation` or `message`:

```json
{
	"version": 1,
	"event": "call.ended",
	"deliveryId": "6f1c2a9e-3b7d-4e5f-8a1c-9d2e4b6f8a13",
	"occurredAt": "2026-11-16T09:02:15.000Z",
	"test": false,
	"organization": { "id": "b7e4d1c9-…", "name": "Example Plumbing" },
	"agent": { "id": "5e2a9c1b-…", "name": "Reception" },
	"call": { "…": "…" },
	"webhookId": "msg_2c7Kx…"
}
```

`webhookId` is the value of the `webhook-id` header. It stays the same when Speakki retries a delivery, so you can use it (or `deliveryId`) to skip duplicates. Deliveries sent with **Send test event** in the Speakki dashboard have `"test": true`.

WhatsApp events with a file contain `message.media.messageId`. Pass it to **Speakki > WhatsApp Message > Download Media** to get the file.

## Answering call.starting

With `call.starting` your workflow can look up the caller, for example in your CRM, and tell the assistant who is calling before the call begins.

1. Use an API key with the scope `calls:control` (see [Credentials](#credentials)).
2. Create a **separate workflow** that only listens to **Call Starting**. Other events in the same workflow would slow it down. A Speakki assistant can send `call.starting` to only one webhook; if another workflow already listens to it for the same assistant, activation fails with a message that says so.
3. Set **Respond** to **When Last Node Finishes**.
4. Make the **last node** of the workflow output one item whose JSON is the response.
5. Only if you want to reject or forward calls: activate the workflow, then allow **call actions** for its webhook in the Speakki dashboard under **Connections > Webhooks & API**. This cannot be done through the API.

The request contains the envelope plus `greeting`, `instructions`, `language`, `tools`, `call` (`interactionId`, `callId`, `direction`, `callerPhone`, `calleePhone`, `startedAt`, `dashboardUrl`) and `contact` (or `null` for unknown callers).

The response may contain these fields. All of them are optional:

```json
{
	"variables": { "customer_number": "4711", "open_invoice": false },
	"caller": { "name": "Nathan Smith" },
	"greeting": "Hello Nathan, nice to hear from you again. How can I help?",
	"instructions_append": "The caller is an existing customer with number 4711.",
	"action": { "type": "forward", "number": "+4930123456789" }
}
```

| Field                 | Meaning                                                                                                                                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variables`           | Up to 50 values for the assistant. Names use lowercase letters, digits and underscores and start with a letter (at most 40 characters). Each value is a string (up to 1000 characters), number or boolean. In the assistant's prompt they are available as `custom.<name>`. |
| `caller.name`         | The caller's name, used by the assistant (up to 100 characters).                                                                                                                                                                                                            |
| `greeting`            | Replaces the assistant's first sentence for this call (up to 1000 characters).                                                                                                                                                                                              |
| `instructions_append` | Extra instructions for this call only (up to 8000 characters).                                                                                                                                                                                                              |
| `action`              | `{ "type": "reject" }` declines the call. `{ "type": "forward", "number": "+49…" }` forwards it (number up to 32 characters). Only works after you allowed call actions for the webhook in the Speakki dashboard; otherwise Speakki ignores it.                             |

**Call actions:** They are off by default. Allow them once for the webhook in the Speakki dashboard (Connections > Webhooks & API); the webhook object shows the setting as `allow_call_actions` (read-only). Speakki remembers the permission for the exact webhook URL (the production URL of the trigger node). When n8n creates the webhook again with the same URL, for example after deactivating and activating the workflow or after changing events or assistants, it starts with call actions on, as long as the API key has `calls:control`. Test executions use n8n's test URL, which is a different URL, so call actions stay off there. Turning the setting off or deleting the webhook in the dashboard removes the remembered permission. Calls can only be forwarded to German and Austrian numbers, never to special, premium-rate or emergency numbers. Outbound calls ignore `action`.

An empty object `{}` means "start the call normally". Speakki checks each field on its own: an invalid or unknown field is dropped, the valid ones are still used.

**Time limit:** Speakki waits at most **4 seconds**. If the workflow is slower, fails or returns invalid JSON, the call starts normally without your data. Keep lookups short and avoid slow nodes in this workflow.

A complete example: in [`examples/call-starting-caller-lookup.json`](examples/call-starting-caller-lookup.json), a placeholder node looks up the customer by `call.callerPhone`, and an **Edit Fields** node in JSON mode builds the response:

<!-- prettier-ignore -->
```js
{{ JSON.stringify(
  $json.blocked ? { action: { type: 'reject' } }
  : $json.accountManagerPhone ? { action: { type: 'forward', number: $json.accountManagerPhone } }
  : $json.found ? {
      variables: { customer_number: $json.customerNumber, open_invoice: $json.openInvoice },
      caller: { name: $json.firstName + ' ' + $json.lastName },
      greeting: 'Hello ' + $json.firstName + ', nice to hear from you again. How can I help?'
    }
  : {}
) }}
```

> The **Respond to Webhook** node only works after n8n's own Webhook, Form or Chat trigger, so this trigger uses **When Last Node Finishes** instead.

## Actions

| Resource         | Operation      | Description                                                                                                                                                         |
| ---------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Outbound Call    | Start          | Let an assistant call a number now or at a planned time. Supports variables, metadata, retries and an idempotency key.                                              |
| Outbound Call    | Get            | Retrieve an outbound call with its status and attempts.                                                                                                             |
| Outbound Call    | Get Many       | List outbound calls, optionally by status or campaign.                                                                                                              |
| Conversation     | Get            | Retrieve a phone conversation, including its transcript when available.                                                                                             |
| Conversation     | Get Many       | List inbound and outbound conversations, optionally by direction and time range.                                                                                    |
| Contact          | Get / Get Many | Read the phone book, optionally by exact phone number or search term.                                                                                               |
| Appointment      | Get / Get Many | Read appointments, optionally by time range and status.                                                                                                             |
| Assistant        | Get Many       | List assistants that are ready for outbound calls.                                                                                                                  |
| WhatsApp Message | Download Media | Download the image, audio, video or document of a WhatsApp message into a binary field. The JSON output has `message_id`, `filename`, `mime_type` and `size_bytes`. |

"Get Many" operations support **Return All** and **Limit** and follow Speakki's cursor pagination. Operations with many fields have a **Simplify** option that returns the ten most useful fields.

WhatsApp deletes media files after a while. If the file is gone, the node fails with "The WhatsApp media file is no longer available" (HTTP 410), so download files soon after the message arrives.

Outbound calls follow Speakki's rules: only numbers in Germany, Austria and Switzerland, Monday to Saturday from 8:00 to 20:00 German time, one call per number and day. When Speakki declines a call, the node shows the reason.

## Signature verification

Speakki signs every delivery according to the [Standard Webhooks](https://www.standardwebhooks.com/) specification:

- Headers: `webhook-id`, `webhook-timestamp` (Unix seconds) and `webhook-signature` (`v1,<base64>`, several signatures separated by spaces).
- Signed content: `<webhook-id>.<webhook-timestamp>.<raw body>`, HMAC-SHA256 with the base64-decoded part of the signing secret after `whsec_`.
- Deliveries older or newer than 5 minutes are rejected.
- The event name is also sent in the `speakki-event` header.

The trigger receives the signing secret once when it creates the webhook and stores it in the workflow's static data. It checks the signature on the raw request body with a constant-time comparison. Invalid requests get HTTP 401 and do not start the workflow.

Only turn **Verify Signature** off for debugging.

## Examples

Two workflows to import (**Workflows > Import from File**):

- [`examples/call-ended-to-crm.json`](examples/call-ended-to-crm.json): `call.ended` → skip test events → map the most important fields → placeholder for your CRM.
- [`examples/call-starting-caller-lookup.json`](examples/call-starting-caller-lookup.json): `call.starting` → look up the customer (placeholder) → reject blocked callers, forward VIP callers, or respond with variables, caller name, greeting and extra instructions.

After importing, select your Speakki credential in the trigger node.

## Compatibility

- Built with `@n8n/node-cli` 1.5 against `n8n-workflow` 3.5.
- Tested in a local n8n 3.5.4 instance against a mock of the Speakki API: credential test, assistant list, webhook registration and removal, signature check and the `call.starting` response.
- No runtime dependencies.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [Speakki developer documentation](https://speakki.de/docs/entwickler/)
- [Standard Webhooks specification](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md)

## License

[MIT](LICENSE.md)
