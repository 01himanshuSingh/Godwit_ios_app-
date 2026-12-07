# Sabre Hotel Booking — App Flow & System Design (Godwit Client App)

**Audience:** Product, mobile, backend, operations  
**Target:** Godwit iOS / Android client app + Godwit BFF  
**Supplier:** Sabre Content Services for Lodging (CSL)  
**Status:** Design for Phase 2 (`src/features/hotels`). The app **never** calls Sabre.  
**Payment:** Godwit’s own payment provider (agency-collected). Sabre is not a payment processor.

---

## 1. Product rule (non-negotiable)

Sabre returns a **net / supplier rate**. Godwit’s **Pricing engine** adds **markup**. The **client app only ever receives and displays the selling price**.

```text
Sabre trip price          100
Godwit markup rule        +10
────────────────────────────────
Price shown in the app    110
Price at checkout         110
Price on the receipt      110
```

| Layer                         | Sees                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| Client app                    | **110 only** — one total. Never Sabre net, never markup amount, never “+10”.                        |
| Checkout / voucher / My Trips | The **same 110**.                                                                                   |
| Backend + reports             | **100** (Sabre net) + **10** (markup) + **110** (selling) + **rule id** on every quote and booking. |

If Price Check later returns a new net (e.g. 105), the engine re-applies the same markup rule and the app is sent a **new selling total** (e.g. 115). The client must confirm the new total before pay. The app still never sees 105.

---

## 2. What we take from Little Blue Door (UX only)

Public landing was readable; login, results, and checkout were not. **Do not assume their hotel supplier.** Steal the **shape** of the journey, not their stack.

| Pattern                         | Godwit app                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| First screen is **search only** | Destination or hotel, check-in, check-out, guests (default 2 adults), Search                             |
| Member-only positioning         | Signed-in Godwit clients; rates after login + membership tier                                            |
| Display currency                | Client preferred currency (GBP / EUR / USD / …). **Book in supplier currency**; convert for display only |
| My Trips is core                | Confirmed / held / awaiting payment live in the existing Trips area                                      |
| Concierge                       | WhatsApp / in-app support for high-value stays                                                           |
| Trust                           | Best-rate / membership terms pages when product requires them                                            |

**Typical client journey**

| Step | Screen               | What happens                                              |
| ---- | -------------------- | --------------------------------------------------------- |
| 1    | Home / Hotels        | Search form + member context                              |
| 2    | Search               | Destination + dates + guests → Search                     |
| 3    | Results              | Hotel list: photos, lead **selling** price (110), not net |
| 4    | Hotel detail         | Rooms, rate plans, cancellation, **selling** total        |
| 5    | Checkout             | Guests, pay Godwit, accept terms — amount **110**         |
| 6    | Confirmation / Trips | Hotel confirmation + PNR, voucher, concierge if needed    |

Sign-in already exists (magic link). Hotel book is for **authenticated clients** with `adminId` + `clientId`.

---

## 3. Architecture — who talks to whom

```text
┌─────────────────────────────────────────┐
│  Godwit client app (iOS / Android)      │
│  Search · Results · Detail · Checkout   │
│  My Trips                                │
│  Talks ONLY to Godwit BFF  (/v1/hotels) │
│  Never holds Sabre keys                  │
└──────────────────┬──────────────────────┘
                   │ session token (existing client auth)
                   ▼
┌─────────────────────────────────────────┐
│  Godwit BFF  (API gateway + auth)       │
│  Login, membership tier, rate limits     │
└──────────────────┬──────────────────────┘
                   │
     ┌─────────────┼──────────────┬──────────────────┐
     ▼             ▼              ▼                  ▼
 Hotel Search   Pricing        Booking            Payment
 (Sabre avail)  (markup)       (PNR)              (Godwit PSP)
     │             │              │                  │
     └──────┬──────┘              │                  │
            ▼                     ▼                  ▼
     Sabre adapter          Firestore / DB      Godwit payment
     Token vault            quotes, bookings    provider
     Get Hotel Avail        markup_rules        (card / link)
     Get Hotel Details      audit_log           webhooks
     Hotel Price Check
     Create PNR
     Get Reservation
```

| Layer                         | Responsibility                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Client app**                | UI only. Sends search / select / checkout. Receives **selling prices**. Never calls Sabre.                          |
| **API gateway + auth**        | Existing client session. Lookup membership tier on `clients`. Rate limit search.                                    |
| **Hotel Search service**      | Sabre Get Hotel Avail; merge, filter, sort; short cache of **search results** (minutes).                            |
| **Pricing engine**            | Sabre net → markup rule (hotel / city / tier / default) → **selling price**. App payload contains **selling only**. |
| **Booking service**           | Price Check → wait for payment success → Create PNR → Get Reservation → persist. Retries and failure paths.         |
| **Sabre adapter**             | One module: token refresh, map requests/responses, map errors. Credentials in a vault.                              |
| **Payment provider (Godwit)** | Capture selling amount **110**. Never store raw PAN. Webhook confirms paid.                                         |
| **Database + notify**         | Clients, quotes, bookings, markup rules, audit; email / WhatsApp.                                                   |

### Membership (pricing input, not a new login product)

| Tier on client record   | What Pricing does                       |
| ----------------------- | --------------------------------------- |
| Guest / not used in app | N/A — hotel book requires sign-in       |
| **Member**              | Standard member markup                  |
| **VIP / concierge**     | Lower markup (e.g. −3 points vs member) |

Tier is a field the **Pricing engine** reads. The app does not compute markup.

---

## 4. Price pipeline (backend) — 100 → 110

```text
Sabre Get Hotel Avail / Details / Price Check
        │
        │  netRate = 100   (supplier / negotiated)
        │  taxes/fees as Sabre returns them
        │  RateKey / later BookingKey
        ▼
Godwit Pricing engine
        │
        │  Load markup_rules for: hotelCode → city → membershipTier → global default
        │  Example: +10 (or +10%)
        │  sellingPrice = netRate + markup   →  110
        ▼
API response to the app
        │
        │  { "total": 110, "currency": "GBP", ... }
        │  NO netRate, NO markupAmount, NO ruleId
        ▼
App UI  (results, detail, checkout, receipt)  shows 110
```

**Stored on every quote and every booking (backend only):**

| Field                    | Example                    | Who sees it                    |
| ------------------------ | -------------------------- | ------------------------------ |
| `sabreNetRate`           | 100                        | Ops, reports — **not the app** |
| `markupAmount`           | 10                         | Ops, reports — **not the app** |
| `markupRuleId`           | `rule_dubai_member_10`     | Ops — **not the app**          |
| `sellingPrice`           | 110                        | App + receipt + ledger         |
| `displayCurrency`        | GBP                        | App                            |
| `supplierCurrency`       | as Sabre                   | Backend settlement             |
| `rateSource`             | GDS / aggregator code      | Backend                        |
| `rateKey` / `bookingKey` | Sabre tokens               | Backend, short-lived           |
| `quoteExpiresAt`         | cache / Price Check window | Backend                        |

**Display currency vs book currency:** App may show GBP 110 if the client prefers GBP. Settlement and Sabre remain in the supplier currency. Conversion is a BFF concern; the app still shows **one** number.

---

## 5. End-to-end flow in the Godwit app

### 5.1 Search

**Screen:** Hotels search (keep it to one form).

**Client sends to BFF**

```text
POST /v1/hotels/search
  destination | hotel query
  checkIn, checkOut          YYYY-MM-DD
  adults, children, infants
  preferredCurrency          from client profile
```

**BFF**

1. Auth: `adminId`, `clientId`, membership tier.
2. Sabre **Get Hotel Avail**.
3. Pricing: each lead net → selling.
4. Short cache (a few minutes) keyed by search + tier.
5. Return hotels: name, photos, location, **lead selling price 110**, hotelCode, quoteId.

**App shows:** list + **110**. No “from Sabre”, no “member save vs 100”.

---

### 5.2 Hotel detail

**Client:** `GET /v1/hotels/{hotelCode}?quoteId=...` (or POST with search context).

**BFF:** Sabre **Get Hotel Details**. Pricing on each rate plan. Return rooms, cancellation / guarantee **text** (as allowed to display), photos, **selling totals**.

**App shows:** rooms, rules, **110** (or room-level selling totals). Client picks a rate plan.

---

### 5.3 Checkout (price lock)

**Never book from a cached search price.**

**Client:** `POST /v1/hotels/price-check` with selected `quoteId` / rate token (opaque to the app — a Godwit quote id, not a raw Sabre RateKey if we can hide it).

**BFF**

1. Sabre **Hotel Price Check** (RateKey).
2. New net (still 100, or changed).
3. Re-apply markup → selling **110** (or new total).
4. Persist `rate_quotes` with net, markup, selling, BookingKey, expiry.
5. Return `{ quoteId, total: 110, expiresAt, cancellationSummary }`.

**If price changed:** App shows the **new 110-equivalent total** and asks to continue. Still no net.

---

### 5.4 Pay Godwit (own payment provider)

Sabre does **not** take the client’s money. Default path is **Option A — Pay Godwit in the app**.

| Option                      | How                                                                                                                                       | When                                                                     |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **A. Pay Godwit (default)** | Client pays **110** to Godwit via **our PSP**. Webhook → Booking service Create PNR. Godwit settles Sabre / hotel later.                  | Prepaid / agency-collected rates                                         |
| **B. Pay at hotel**         | Card as **guarantee** only (PSP setup / Sabre guarantee rules). Hotel charges stay. Godwit may earn **commission**, not this markup path. | Only if the **rate** is pay-at-property                                  |
| **C. Hold now, pay later**  | Create PNR / hold, status **Held**, payment deadline. My Trips **Pay now** charges **110**.                                               | Only if supplier allows hold; never promise a longer deadline than Sabre |

**App checkout (Option A)**

1. Guest names (from traveller profiles).
2. Accept terms.
3. Pay **110** with Godwit PSP (native card sheet or payment link).
4. App does **not** call Create PNR. It waits for BFF: `bookingId` + status.

**BFF after PSP webhook `paid`**

1. Verify amount === **sellingPrice 110** on the quote.
2. Sabre **Create PNR**.
3. Sabre **Get Reservation** → hotel confirmation number.
4. Save booking: PNR, hotel conf, `sabreNetRate` 100, `markupAmount` 10, `sellingPrice` 110, `paymentId`, status **Confirmed**.
5. Notify client (push / email / WhatsApp). App shows confirmation + trip.

**Failure paths**

| Failure                    | System                              | App                                      |
| -------------------------- | ----------------------------------- | ---------------------------------------- |
| Price Check changed        | New selling total                   | Re-confirm 110→new total                 |
| Payment failed             | No PNR                              | Retry pay                                |
| Paid but Create PNR failed | Auto-refund **or** ops hold + alert | “We’re confirming your stay” + concierge |
| Token / RateKey expired    | New Price Check                     | Refresh checkout total                   |

---

### 5.5 Confirmation and My Trips

Same **110** on voucher and trip detail.

| Trip field (app)         | Source                                                                |
| ------------------------ | --------------------------------------------------------------------- |
| Hotel, dates, guests     | Our booking record                                                    |
| **Price paid 110**       | `sellingPrice`                                                        |
| PNR + hotel confirmation | Get Reservation                                                       |
| Cancellation deadline    | Policy from details / reservation                                     |
| Status                   | Held · Awaiting payment · Confirmed · Cancelled · Completed / Expired |

**Refresh:** Open trip → BFF reads **our DB first**, then optional Sabre **Get Reservation**.

**Actions:** Pay now (held), download voucher, request change/cancel (concierge + Sabre modify/cancel APIs as certified), chat.

This is **live hotel inventory**, distinct from CRM Instant Sale trips already on `clients/{clientId}/sales`. Product should either nest Sabre stays under Trips with `source: sabre_csl` or keep a Hotels bookings list that still feels like “My trips”. Do not overwrite CRM sales with Sabre PNRs.

---

## 6. Sabre sequence (backend only)

Exact paths and field names come from the **Sabre developer portal** after credentials. This is the **order**, not a copy of JSON.

| #   | Step      | Sabre                 | Godwit                                                           |
| --- | --------- | --------------------- | ---------------------------------------------------------------- |
| 1   | Auth      | Authentication API    | Token in vault; refresh in adapter                               |
| 2   | Search    | **Get Hotel Avail**   | Location, dates, guests, rate sources → HotelCode + lead **net** |
| 3   | Price     | _(our code)_          | Markup → selling **110**; cache minutes                          |
| 4   | Detail    | **Get Hotel Details** | Rate plans, breakdown, cancel/guarantee, photos, commission      |
| 5   | Lock      | **Hotel Price Check** | RateKey → BookingKey + payment/guarantee rules                   |
| 6   | Money     | **Godwit PSP**        | Charge **110** (Option A) or guarantee (B) or hold (C)           |
| 7   | Book      | **Create PNR**        | Lodging segment; **after** payment success on A                  |
| 8   | Read back | **Get Reservation**   | PNR + hotel confirmation stored                                  |
| 9   | After     | Modify / cancel       | Only APIs certified on our PCC                                   |

**Rules**

- Show only rates that **came from Sabre this session / quote**.
- **Always Price Check before payment.**
- **Never book from cached search price.**
- Store **rate source** on every quote.
- GDS chain content is default; aggregators (EPS, Bedsonline, Booking.com, …) need **prior agreement**.
- Confirm with Sabre AM: PCC access, negotiated rates, display/resale restrictions, guarantee vs prepaid.

### Hold (Option C)

| Step | Action                                                                 |
| ---- | ---------------------------------------------------------------------- |
| 1    | Create PNR / hold; status **Held**; save **supplier** payment deadline |
| 2    | Notify client; trip in My Trips with **Pay now** for **110**           |
| 3    | PSP webhook paid                                                       |
| 4    | Price Check if required; **Confirmed**; voucher                        |
| 5    | Timer: unpaid → cancel with Sabre → **Expired**                        |

Never advertise a hold longer than the supplier deadline. Rooms already held in the Godwit Sabre account can be attached to a client by PNR and shown as Held.

---

## 7. Markup rules (backend, never in the app)

Sabre **does not** add Godwit markup. Markup lives in **database rules**, not in the mobile binary.

| Rule type           | Example                 | Priority |
| ------------------- | ----------------------- | -------- |
| Per hotel           | +8% on one HotelCode    | Highest  |
| Per city / region   | +10% Dubai              | High     |
| Per membership tier | VIP −3 points vs member | Medium   |
| Global default      | +12% or fixed +10       | Lowest   |

**Price shown = supplier rate + markup** (+ taxes/fees **as Sabre returns**; do not invent tax lines).

Commission from Sabre / aggregators is stored **separately** from markup. Some suppliers restrict how a rate may be shown or resold — confirm before launch.

---

## 8. Booking status machine

```text
Searching → Quoted → Price checked → [Held] → Paid → Confirmed
                                              ↘ Expired
                                              ↘ Cancelled
```

| Status        | Meaning                     | App                |
| ------------- | --------------------------- | ------------------ |
| Quoted        | Search/detail selling price | Results / detail   |
| Price checked | BookingKey + locked **110** | Checkout           |
| Held          | PNR without payment (C)     | My Trips · Pay now |
| Paid          | PSP success, PNR in flight  | “Confirming…”      |
| Confirmed     | PNR + hotel conf            | Voucher · Trips    |
| Expired       | Hold timed out              | Read-only          |
| Cancelled     | Client / supplier / ops     | Read-only          |

---

## 9. Data the system keeps

**App-facing (safe):** hotel display, dates, guests, **sellingPrice 110**, status, PNR, hotel confirmation, cancellation copy, voucher URL.

**Backend-only:** Sabre tokens, RateKey, BookingKey, `sabreNetRate` 100, `markupAmount` 10, `markupRuleId`, rate source, commission, raw Sabre payloads (audit), payment provider ids.

Suggested stores (BFF / Firestore — names can map to existing `admins/{adminId}` collections):

`clients` (tier, preferredCurrency), `traveller_profiles`, `markup_rules`, `hotel_searches`, `rate_quotes`, `hotel_bookings`, `payments`, `audit_log`.

---

## 10. App module map (when we implement)

Feature folder already reserved: `src/features/hotels` (Phase 2).

| Piece              | Responsibility                                         |
| ------------------ | ------------------------------------------------------ |
| Search screen      | One form; no Sabre types                               |
| Results            | Cards with **selling** lead price                      |
| Detail             | Rooms + policies + **selling** total                   |
| Checkout           | Guests, terms, **pay 110** via Godwit PSP SDK / link   |
| Confirmation       | Numbers + voucher                                      |
| Trips integration  | List/detail for `hotel_bookings` with statuses above   |
| `ClientApi` hotels | `/v1/hotels/*` only selling-price DTOs (Zod)           |
| Mock adapter       | Fixtures with **110** so UI can ship before Sabre cert |

**Do not** put markup percentages in React Native. **Do not** log RateKeys in analytics.

---

## 11. Payment integration (Godwit PSP)

1. Checkout requests `POST /v1/hotels/quotes/{quoteId}/pay` with `amount: 110` (server **recomputes** and ignores a tampered amount).
2. BFF creates a PaymentIntent / session for **sellingPrice** on that quote.
3. App presents PSP UI.
4. Webhook `payment.succeeded` → Booking service (Create PNR).
5. Idempotent: same `paymentId` never creates two PNRs.
6. Ledger / client invoice uses **110** as the client charge; internal report uses 100 + 10.

---

## 12. Rollout

| #   | Task                                                      | Owner             |
| --- | --------------------------------------------------------- | ----------------- |
| 1   | Sabre developer credentials + cert environment            | Agency / Sabre AM |
| 2   | Confirm PCC rates, aggregators, prepaid vs guarantee      | Agency / Sabre    |
| 3   | Sabre adapter: Search, Details, Price Check in test       | Backend           |
| 4   | Pricing engine + markup rules; sample nets → selling      | Backend           |
| 5   | Godwit PSP + Create PNR + Get Reservation + failure cases | Backend           |
| 6   | App: search, results, detail, checkout, My Trips          | Mobile            |
| 7   | Sabre certification, then pilot clients                   | Whole team        |

**Main risks:** rate change search→book (Price Check + re-show **selling** total); supplier display rules; paid-but-unconfirmed (refund / ops alert); secret leaks (vault, never in the app).

---

## 13. One-page sequence (happy path, Option A)

```text
Client                  Godwit BFF                 Pricing              Sabre                 Godwit PSP
  │                         │                         │                   │                      │
  │  Search dates/guests    │                         │                   │                      │
  │────────────────────────►│  Get Hotel Avail        │                   │                      │
  │                         │────────────────────────────────────────────►│                      │
  │                         │  nets (100, …)          │                   │                      │
  │                         │────────────────────────►│  +10 → 110        │                      │
  │  Results: 110           │                         │                   │                      │
  │◄────────────────────────│                         │                   │                      │
  │  Open hotel             │  Get Hotel Details      │                   │                      │
  │────────────────────────►│────────────────────────────────────────────►│                      │
  │  Rooms: 110             │  price each plan        │                   │                      │
  │◄────────────────────────│                         │                   │                      │
  │  Select room            │  Hotel Price Check      │                   │                      │
  │────────────────────────►│────────────────────────────────────────────►│                      │
  │  Checkout total 110     │  save quote 100/10/110  │                   │                      │
  │◄────────────────────────│                         │                   │                      │
  │  Pay 110                │  create payment 110     │                   │                      │
  │─────────────────────────────────────────────────────────────────────────────────────────────►│
  │                         │                         │                   │     webhook paid     │
  │                         │◄───────────────────────────────────────────────────────────────────│
  │                         │  Create PNR             │                   │                      │
  │                         │────────────────────────────────────────────►│                      │
  │                         │  Get Reservation        │                   │                      │
  │                         │────────────────────────────────────────────►│                      │
  │  Confirmed · voucher 110│  store 100, 10, 110     │                   │                      │
  │◄────────────────────────│                         │                   │                      │
```

The client never sees **100** or **+10**. Reports always keep all three numbers.
