# Growth engine events

Once & Ours can report its funnel to the Hopperlace Growth Engine, which
compares ad spend with what visitors actually do. This is **off by default**.
Nothing is loaded and nothing is sent until the founder sets the environment
variables below herself. Removing them and redeploying turns it off again.

Once it is on, the browser half is **opt-in**: each visitor is asked, and no
script is loaded, no browser event is sent and nothing is stored until they
choose "Allow" (see [Consent](#consent)). The product works the same whatever
they answer.

## What is sent, and when

| Step | Engine stage | Where it fires | Sent by |
| --- | --- | --- | --- |
| `landing_view` | view | The SDK's own automatic view, when a visitor lands on `/` or `/pricing` (a fresh landing, not a return from Stripe, Google or an email sign-in link) | Browser SDK |
| `story_started` | start | First accepted nonblank narrator turn in a non-sample draft, including direct generation and live speech | Browser SDK |
| `story_start_saved` | custom | The server has stored, for the first time for that story, a non-sample story holding at least one original (nonblank narrator) turn (`POST /api/stories`, `save`) | Server (`server/growth.ts`) |
| `story_signin_required` | custom | An initial nonblank submission encounters the sign-in gate | Browser SDK |
| `signup` | custom | An account's first sign-in (`lib/account-client.ts`: page load after a Google or email-link return, or the in-page email code) | Browser SDK |
| `story_completed` | activate | A newspaper is written from the narrator's own words (not the sample) (`app/storypress.tsx`, `makePaper`) | Browser SDK |
| `checkout_opened` | checkout | Stripe has created the Checkout Session, just before the redirect (`lib/billing-client.ts`, `startCheckout`) | Browser SDK |
| `purchase` | purchase | Verified webhook: the first subscription checkout, or an account's first story pack | Server (`server/growth.ts`) |
| `renewal` | repeat | Verified webhook: `invoice.paid` with `billing_reason=subscription_cycle`, or a second (or later) story pack | Server (`server/growth.ts`) |

Starts count drafts. Restoring a draft, retrying a question or signing in does
not itself create a start. Other explicit browser steps retain best-effort
tab/day suppression. Counts have different units. Never infer a user conversion
rate from these totals. Update the growth stage map first, verify both sides
in staging and mark the reporting cutover. Keep older signup-based data separate.

Every "Browser SDK" row is sent only after the visitor has allowed analytics.
So is `story_start_saved`: the server sends it, but only for a save the
browser marked, and the browser marks a save only with consent. `purchase`
and `renewal` are sent whatever the visitor answered: they come from verified
Stripe webhooks and carry no personal data. They carry attribution only when
the checkout carried it, which the browser adds only with consent.

### Started locally, and saved

"Story start" is the first accepted original contribution. It is reported
twice, on purpose:

- `story_started` is **local acceptance**. The browser sends it when the
  first nonblank narrator turn enters the draft on the device. Nothing has
  reached the server yet.
- `story_start_saved` is **server-side persistence**. The server sends it
  after it has stored a copy of that story that holds an original turn.

A visitor who is not signed in never reaches the save path: the draft stays
on the device and `POST /api/stories` requires an account. For them
`story_started` without `story_start_saved` is the expected state. Both
steps count the same visitors (those who allowed analytics), so
`story_started` minus `story_start_saved` is the number of stories that were
started locally and never persisted.

How the server knows which save is the first: it cannot tell from the save
alone without another database read, so the browser marks it. The story
saver (`lib/story-saver.ts`) adds `growth: { start: true }` to the first save
that carries an original turn when it has not seen a server copy with one,
and the server checks the stored story against the definition before
sending. Every other save makes no engine request. Details:

- A story that arrives already saved with an original turn (opened from My
  stories, or a draft restored after a reload) is taken as already reported.
  Stories saved before this shipped therefore send nothing. If the page
  closes between accepting the first turn and saving it, that start is saved
  on a later visit without being reported.
- If the visitor allows analytics after the first such save, the next save
  carries the marker instead.
- Copies and translations are not starts (`derivative`, `originStoryId`).
- `event_id` is `story_start_saved:` plus the first 32 hex characters of the
  SHA-256 of the story id: the same for every retry or repeated marker, so
  the engine counts a story once, and the story id is not exposed.
- The event has no `value`. It carries `attribution` (the same cleaned object
  as checkout, `landing_seen` included) only when the browser knew the tab's
  landing; otherwise none.
- Without the growth engine the browser adds no field: the save request is
  byte for byte what it was. The step needs all three variables below: the
  SDK URL for the browser to mark the save, the ingest URL and secret for the
  server to send.
- The send follows the money events' rules: signed, after the write, every
  error swallowed and logged with the event id only, a 2.5 second timeout and
  at most 3 seconds before the save answers. A slow or failing engine cannot
  fail a save or change its answer.

Money events never come from the browser. `purchase` and `renewal` are sent
only from `POST /api/stripe-webhook`, after the Stripe signature has been
verified, the event has been claimed (a redelivery sends nothing), the
terms-of-service gate has passed, and the entitlement or pack grant has been
written. The first invoice of a new subscription (`subscription_create`) is
not sent, because its checkout has already counted the purchase. Subscription
updates and cancellations are not money events.

### The server event

One event per webhook, sent as a JSON batch to the engine's `POST /v1/events`:

```json
[{
  "event_id": "evt_... (the Stripe event id, so retries are idempotent)",
  "client": "once-and-ours",
  "stage": "purchase",
  "step": "purchase",
  "occurred_at": "Stripe's event time, ISO 8601",
  "value": { "amount_minor": 999, "currency": "USD" },
  "attribution": { "utm_source": "...", "utm_campaign": "...", "landing_seen": true },
  "source": "webhook"
}]
```

- `value` is Stripe's `amount_total` (checkout) or `amount_paid` (invoice) in
  minor units, with Stripe's currency upper-cased. It is left out if Stripe
  did not report one; nothing is estimated.
- `attribution` is included only when the checkout carried UTMs or the
  `landing_seen` marker (below). A money event without it is of unknown
  origin, not organic.
- The body is signed with HMAC-SHA256 over the exact bytes sent, in the
  header `X-Growth-Signature: sha256=<hex>`, the scheme the engine verifies.

### Attribution

When the growth engine is configured and the visitor has allowed analytics,
the browser remembers the landing page's `utm_source`, `utm_medium`,
`utm_campaign`, `utm_content`, `utm_term`, `utm_id`, `platform` and
`placement` in that tab's `sessionStorage`, together with `landing_seen:
true`. `startCheckout` sends them with the checkout request, and the server
copies the cleaned values into the Checkout Session's `metadata` (and, for a
subscription, `subscription_data.metadata`, so renewal invoices keep them).
Only those eight keys and the marker are kept: values are trimmed and capped
at 200 characters, and any value containing `@` is dropped. Stripe metadata
holds the marker as the string `true`, and the server event sends it as the
boolean `attribution.landing_seen`. Without the growth engine, or without
the visitor's consent, the checkout request is unchanged.

`landing_seen` separates three cases that would otherwise look alike:

| The event carries | Meaning |
| --- | --- |
| UTMs and `landing_seen: true` | The visit came from a campaign link. |
| `landing_seen: true` only | The landing page was observed and had no campaign link: direct or organic. |
| No `attribution` | Unknown. The landing was not observed: the visitor had not allowed analytics at the time, allowed it on a later page, or continued in another tab. Not organic. |

Before the visitor answers, the landing's UTMs are held in memory for that
page load only. If they allow analytics on the same page load, the landing
view and its attribution are still correct. If they answer on a later page
load, that tab's landing stays unknown. Attribution is per tab: a sign-in
link opened in a new tab starts with nothing (cross-tab attribution is not
solved).

### Consent

Optional analytics is opt-in. `lib/growth.ts` holds the rule and
`app/storypress.tsx` the notice.

- **The notice** is shown only when `GROWTH_SDK_URL` is set and the visitor
  has not answered. It is a strip in the page flow under the header, never
  over the page, with two equal buttons, "Allow" and "No thanks". It goes
  away only by choosing. The copy is in `lib/analytics-copy.ts` (en, zh, es).
- **Before an answer:** no SDK script, no browser event, and nothing written
  to `sessionStorage` or `localStorage`. Steps reached meanwhile are queued in
  memory (at most ten) for that page load.
- **Allow:** the answer is stored, the landing record is written, the SDK is
  loaded and the queued steps are sent.
- **No thanks:** the answer is stored and the queue is dropped. Nothing else
  happens, on this visit or later ones.
- **The stored answer** is the only thing kept without consent:
  `localStorage` key `growth.consent`, holding `granted` or `denied` and the
  date, for example `denied:2027-01-02`. No identifier.
- **Changing it:** once answered, the footer shows "Analytics preferences"
  beside the legal links. It reopens the same two choices and says whether
  analytics is on. Withdrawing stops every send at once (the SDK already in
  the page is no longer called), removes every `growth.` key from that tab's
  `sessionStorage`, the SDK's session id included, and loads nothing on later
  pages. Another open tab follows the new answer from its next page load.

The SDK is loaded with these script-tag attributes:

| Attribute | Value |
| --- | --- |
| `data-consent` | Always `granted`. The SDK does nothing without it, and the app adds the tag only after "Allow". |
| `data-landing` | `true` when this page load is an entry page (`isEntryLocation`), otherwise `false`. It tells the SDK that a landing without a campaign link is direct or organic. One exception: it is `false` on an entry page when the tab's landing had a campaign link that the page URL no longer shows (the visitor opened `/pricing` or a legal page before allowing, or reloaded). The SDK reads campaign links from the URL only, so `true` there would count a campaign visit as organic. |
| `data-view-step="landing_view"` | On an entry page: names the SDK's automatic view. |
| `data-auto-view="false"` | On any other page: the SDK sends no view of its own. |

## Privacy

- No cookies and no third-party pixels. The SDK is the engine's own
  first-party script. Once the visitor has allowed analytics it keeps a
  random session id, rotated daily, in `sessionStorage`, and the engine
  stores only a salted hash of it.
- No personal data. Browser events carry only the step name. Server events
  carry only the fields shown above. Never an email, name, phone, user id,
  Stripe customer id, story content or IP. The engine also refuses any
  payload with such fields.
- The owner id is used on the server only to look up earlier pack grants (to
  tell a first pack from a second one). It is never sent.
- The story id is used on the server only to derive the `story_start_saved`
  event id. Neither it nor any story content is sent.
- Failure logs carry the Stripe event id (or, for `story_start_saved`, the
  event id, which is a digest) and an HTTP status only.
- **Consent:** the SDK loads only after the visitor chooses "Allow" in the
  consent notice (above). Setting `GROWTH_SDK_URL` shows the notice; it does
  not load the SDK by itself. The privacy page does not describe optional
  analytics yet. Review its wording before you turn this on.

## Reliability

The webhook's answer to Stripe never depends on the engine. The send happens
only after the billing effect has been written. Every error is caught and
logged. The engine request times out after 2.5 seconds, and the webhook waits
at most 3 seconds for it before answering. It waits briefly rather than
returning at once because serverless runtimes may freeze work that is still
running after the response. If the engine is down, refuses the event, or
hangs, the webhook still returns 200. That event is not retried: the engine
can be reconciled against Stripe later.

A story save is protected the same way. `story_start_saved` is sent only
after the story has been stored, under the same timeout and budget, and the
save's answer is the same whether the engine accepts, refuses or hangs.

## Environment variables

Set these in Vercel → Settings → Environment Variables (or the Sites secret
store), then **redeploy**. Never commit a value.

| Variable | Kind | Value |
| --- | --- | --- |
| `GROWTH_SDK_URL` | Config | `https://growth.hopperlace.ai/sdk.js`. This is the app's equivalent of a public variable: the server passes it to the browser through the `GET /api/story` services payload, the same way as the share-image credit URL. `?client=once-and-ours` is added automatically. Must be https. |
| `GROWTH_INGEST_URL` | Config | `https://growth.hopperlace.ai` (the `/v1/events` path is added; the full events URL also works). Must be https. |
| `GROWTH_INGEST_HMAC` | Secret | This client's ingest secret. It must equal the engine's `INGEST_HMAC_ONCE_AND_OURS` worker secret. Server-only: never use a browser-exposed prefix. |

The founder sets all three herself. Nothing is sent until they are set:

- No `GROWTH_SDK_URL`: no consent notice is shown, no script is loaded, no
  browser event is sent, no UTMs are stored or added to checkout, browser
  storage is not read or written, and the services payload is unchanged.
- No `GROWTH_INGEST_URL` or no `GROWTH_INGEST_HMAC`: the webhook makes no
  extra request and behaves exactly as before.

The engine must also accept events for this client. In its
`clients/once-and-ours.json`, `ingest.mode` must not be `"none"` (with
`"none"` the engine answers 403 to everything). Its `stage_map` must name
every step in the table above. `story_start_saved` is new: add
`"story_start_saved": "custom"` to the engine's `stage_map` **before** this
app ships, because the engine refuses an event with an unknown stage.

## Verification

```sh
npm run build
node scripts/check-growth.mjs
```

The check re-implements the engine's signature verifier and personal-field
rejection and runs the webhook through the bundled worker with every upstream
mocked. It covers the signature, the purchase and renewal mapping, UTM and
`landing_seen` metadata at checkout, dormancy while unset, consent (nothing
loaded, sent or stored before "Allow", after "No thanks" or after a
withdrawal), `story_start_saved` (which save is marked, the event, and an
unchanged save when the engine is down, refusing or hanging), and a 200 from
the webhook when the engine is down, refusing or hanging. It does not prove a
live round trip.
After setting the variables on a Preview deployment, make one test-mode
purchase and confirm the event appears in the engine's report for that day.
