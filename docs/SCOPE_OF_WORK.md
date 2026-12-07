# Godwit Client App — Scope of Work (Module / Screen / Submodule)

**Product:** Godwit Client App (iOS / Android via Expo)  
**Audience:** Product, engineering, QA, CRM alignment  
**Code root:** `Godwit_ios_app-/`  
**Tenant model:** All CRM data under `admins/{adminId}`; mobile always scopes by `adminId` + `clientId`  
**Status date:** Reflects the codebase as implemented (with Phase 2 / design-only called out)

---

## Status legend

| Mark            | Meaning                                                                           |
| --------------- | --------------------------------------------------------------------------------- |
| **Live**        | Screen / flow shipped and wired to CRM / Firebase (or intentional empty-state UX) |
| **Partial**     | Screen exists; data, chat, or backend still incomplete                            |
| **Placeholder** | Premium empty / coming-soon UI only                                               |
| **Design**      | Architecture / contract documented; not built in app yet                          |
| **Phase 2**     | Reserved folder / future supplier integration                                     |

---

## 1. Product overview

The Godwit Client App is a **member travel client** for Godwit CRM clients. It lets signed-in clients:

1. See **home** attention (current trip, payments due, quick actions)
2. Browse **trips** (CRM Instant Sale bookings) with service-specific detail
3. Submit **service-specific travel requests** → CRM enquiries
4. Manage **profile**: travellers, documents, payments, account access, support
5. (Later) **book hotels via Sabre**, **jets via Avinode**, **message** concierge, **multi-account switch**

**Out of scope for Phase 1 binary:** staff CRM UI, Sabre live booking UI, Avinode booking UI, full messaging backend, push notification centre logic.

---

## 2. App shell & navigation

### 2.1 Routes (`src/app`)

| Route                              | Screen / behaviour                                   | Status |
| ---------------------------------- | ---------------------------------------------------- | ------ |
| `/` (`index`)                      | Auth gate → `MainTabScreen`                          | Live   |
| `/(auth)/sign-in`                  | Email magic-link sign-in                             | Live   |
| `/(auth)/complete-login`           | Complete magic link (paste in `__DEV__` / deep link) | Live   |
| `/trips/[saleId]`                  | Active trip detail (stack)                           | Live   |
| `/profile/[section]`               | Profile hub sections router                          | Live   |
| `/profile/travellers/[customerId]` | Traveller detail                                     | Live   |
| `/profile/payments/[saleId]`       | Invoice detail                                       | Live   |
| `/requests`                        | Requests entry (also opened from centre tab)         | Live   |
| `/document-viewer`                 | In-app document / PDF viewer                         | Live   |
| `+not-found`                       | Unknown route                                        | Live   |

### 2.2 Main tab bar (`features/home`)

| Tab             | Key        | Work                                                | Status      |
| --------------- | ---------- | --------------------------------------------------- | ----------- |
| Home            | `home`     | Greeting, current trip, payments due, quick actions | Live        |
| Trips           | `trips`    | Current / Upcoming / Past lists                     | Live        |
| **Request (+)** | `requests` | Centre raised `+` → service request hub             | Live        |
| Messages        | `messages` | Concierge messaging                                 | Placeholder |
| Profile         | `profile`  | Profile hub + menu                                  | Live        |

**Submodules**

| Submodule      | Path                                               | Work                                                |
| -------------- | -------------------------------------------------- | --------------------------------------------------- |
| Tab selection  | `tabBar/mainTabSelection.ts`                       | Cross-route tab requests; includes `requests`       |
| Tab visibility | `tabBar/HomeTabBarVisibility.tsx`                  | Suppress bar on request wizards / full-screen flows |
| Chrome header  | `components/AppChromeHeader.tsx`, `HomeHeader.tsx` | Shared top chrome                                   |
| Boot / fonts   | `ui/boot`, `ui/fonts`, `ui/loading`                | Splash, bird loader, screen boot                    |

---

## 3. Module catalogue

---

### M01 — Authentication & session

|             |                                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------- |
| **Folders** | `src/auth`, `src/lib/firebase/firebaseAuth.ts`, `src/lib/firebase/appUsers`, `src/lib/session` |
| **Docs**    | `docs/AUTH.md`, `docs/MULTI_ACCOUNT_EMAIL_SWITCHER_ARCHITECTURE.md` (Design)                   |

#### Screens

| Screen              | Work                                          | Status |
| ------------------- | --------------------------------------------- | ------ |
| Sign-in             | Email gate → send Firebase magic link         | Live   |
| Complete magic link | `signInWithEmailLink` → entitlement → session | Live   |
| Auth gate           | Block home until session + active profile     | Live   |

#### Submodules

| Submodule                     | Work                                              | Status            |
| ----------------------------- | ------------------------------------------------- | ----------------- |
| Magic link send / complete    | Action code settings, pending email storage       | Live              |
| `assertRegisteredClientEmail` | Pre-check `app_users` (CRM fallback in dev)       | Live              |
| `validateClientAccess`        | `app_users/{uid}` → `clientId` / `adminId`        | Live              |
| `activeClientProfile`         | Persist display name + scope for Home / features  | Live              |
| `bffSession`                  | App-scoped session markers (Firebase owns tokens) | Live              |
| Testing sign-in by email      | Dev / Testing clients path                        | Live (dev)        |
| Google / Apple sign-in        | Listed in deps; not primary flow                  | Partial / planned |
| Multi-account email switcher  | Same email → many `clientId`s; toggle after login | Design            |

#### Scope of work (this module)

1. Invite-only client login (no public sign-up).
2. Prove email ownership via Firebase Auth.
3. Map UID → Godwit client entitlement.
4. Persist active `adminId` / `clientId` for all feature reads.
5. Secure logout (sign out + clear profile / pending / query cache).
6. **Future:** linked accounts list + account picker / Profile switcher.

---

### M02 — Home

|             |                                                                    |
| ----------- | ------------------------------------------------------------------ |
| **Folders** | `features/home`                                                    |
| **Docs**    | `docs/HOME_PAGE_VISIBLE_DATA.md`, `docs/HOME_PAGE_UI_INVENTORY.md` |
| **Data**    | Current trip card from sales; payments due from ledger             |

#### Screens

| Screen          | Work                                                         | Status     |
| --------------- | ------------------------------------------------------------ | ---------- |
| Home            | Greeting, current trip, payments due, New request / Payments | Live       |
| Testing clients | Dev tooling to pick CRM clients by email                     | Live (dev) |
| Main tabs host  | Switches Home / Trips / Requests / Messages / Profile        | Live       |

#### Submodules / components

| Submodule                 | Work                                | Status |
| ------------------------- | ----------------------------------- | ------ |
| `CurrentTripCard` / empty | Live trip summary → trip detail     | Live   |
| `PaymentsDueCard`         | Amount due snapshot → Payments      | Live   |
| `HomeQuickActions`        | New request (centre tab) + Payments | Live   |
| `GreetingSection`         | Time-based greeting + family label  | Live   |
| Skeletons / exceptions    | Boot loader, unavailable cards      | Live   |

#### Scope of work

1. First attention surface after login.
2. Deep-link into Trips detail and Payments.
3. Entry to New Request via centre tab / quick action.
4. Never invent trip or balance data.

---

### M03 — Trips & booking detail

|             |                                                                 |
| ----------- | --------------------------------------------------------------- |
| **Folders** | `features/trips`, `lib/firebase/sales/**`                       |
| **Docs**    | `docs/TRIPS_VISIBLE_DATA.md`, `docs/TRIPS_FIRESTORE_CONTEXT.md` |
| **Data**    | `admins/{adminId}/clients/{clientId}/sales/{saleId}`            |

#### Screens

| Screen             | Work                                             | Status |
| ------------------ | ------------------------------------------------ | ------ |
| Trips list         | Segments: Current / Upcoming / Past              | Live   |
| Active trip detail | Service-specific body + documents + cancellation | Live   |

#### Submodules (by service)

| Submodule           | Path                                         | Work                                        | Status |
| ------------------- | -------------------------------------------- | ------------------------------------------- | ------ |
| Hotel detail body   | `trips/hotel/*`                              | Room, check-in/out, meal, address, benefits | Live   |
| Air detail body     | `trips/air/*`                                | Carrier, flight, cabin, route               | Live   |
| Private jet body    | `trips/private-jet/*`                        | Operator, aircraft, route                   | Live   |
| Yacht body          | `trips/yacht/*`                              | Yacht card / charter fields                 | Live   |
| Chauffeur body      | `trips/chauffeur/*`                          | Vehicle, route                              | Live   |
| Airport VIP body    | `trips/vip/*`                                | Airport, service, VIP description           | Live   |
| Generic body        | `trips/components/GenericActiveTripBody.tsx` | Visa / experiences / other                  | Live   |
| List UI             | Upcoming rows, day cards, empty / skeleton   | Live                                        |
| Trip documents      | Voucher / confirmation open / share          | Live                                        |
| Message Godwit card | CTA toward messaging                         | Partial (messages not live)                 |

#### Data / lib submodules

| Lib                                                                                                            | Work                                         |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `getClientUpcomingSales`                                                                                       | Paginated sales → trip cards + `serviceKind` |
| `getActiveTripDetail`                                                                                          | Single sale → detail model                   |
| `hotelServices` / `airServices` / `vipServices` / `chauffeurServices` / `privateJetServices` / `yachtServices` | Field extractors                             |
| `currentTrip`                                                                                                  | Home current-trip card builder               |
| `getSaleVoucherPdf`                                                                                            | Open / download confirmation PDF             |

#### Scope of work

1. Present CRM Instant Sale bookings as “trips”.
2. Service-aware list + detail (no invented fields).
3. Prefer stamped `serviceKind`; fall back to name inference.
4. Open vouchers; surface cancellation terms when present.

---

### M04 — Travel requests (CRM enquiries)

|                |                                                  |
| -------------- | ------------------------------------------------ |
| **Folders**    | `features/requests`, `lib/firebase/enquiries/**` |
| **Docs**       | `docs/CRM_SERVICE_SPECIFIC_ENQUIRY_DESIGN.md`    |
| **Write path** | `admins/{adminId}/enquiries/{enquiryId}`         |

#### Screens / flows

| Screen                | Work                                      | Status |
| --------------------- | ----------------------------------------- | ------ |
| Request hub           | “What can we arrange?” 2×4 service grid   | Live   |
| Hotel wizard          | Stay · Travellers · Notes · Review → Send | Live   |
| Flight wizard         | Trip · Travellers · Notes · Review        | Live   |
| Private jet wizard    | Trip · Passengers · Notes · Review        | Live   |
| Villa wizard          | Stay · Travellers · Notes · Review        | Live   |
| Yacht wizard          | Charter · Guests · Notes · Review         | Live   |
| Chauffeur wizard      | Trip · Passengers · Notes · Review        | Live   |
| Airport VIP wizard    | Service · Travellers · Notes · Review     | Live   |
| Something else wizard | Details · Travellers · Notes · Review     | Live   |
| Success view          | Confirmation after submit                 | Live   |

#### Shared request submodules

| Submodule                        | Work                                                      | Status |
| -------------------------------- | --------------------------------------------------------- | ------ |
| Wizard shell / tabs / bottom bar | Shared 4-step chrome                                      | Live   |
| Sheets                           | City, place, dates, hotel/airline prefs, options, summary | Live   |
| Form mappers                     | `map*FormToAppRequest` per service → `AppRequest`         | Live   |
| `useSubmitServiceRequest`        | Idempotent write + alerts                                 | Live   |
| `buildEnquiryDocument`           | Envelope + `enquiryModel`                                 | Live   |
| `resolveBranchAndService`        | Soft branch + service catalog match                       | Live   |
| Master data                      | Hotel brands / airlines quick-select                      | Live   |
| Places autocomplete              | Destination / airport / address                           | Live   |

#### Service catalogue (appCategory)

| UI id         | `appCategory`   | Status |
| ------------- | --------------- | ------ |
| hotel         | `hotel`         | Live   |
| flight        | `flight`        | Live   |
| privateJet    | `private_jet`   | Live   |
| villa         | `villa`         | Live   |
| yacht         | `yacht`         | Live   |
| chauffeur     | `car_chauffeur` | Live   |
| airportVip    | `airport_vip`   | Live   |
| somethingElse | `other`         | Live   |

#### Scope of work

1. One enquiry = one service.
2. App writes CRM contract fields (`source: client_app`, `createdByType: client`).
3. Never opens Instant Sale; CRM **Book / Make Sale** does conversion.
4. Align keys with CRM design doc (no counts in `route` / `category`).
5. Centre tab + Home / Trips CTAs all open the same hub.

---

### M05 — Profile hub

|             |                                    |
| ----------- | ---------------------------------- |
| **Folders** | `features/profile`                 |
| **Docs**    | `docs/PROFILE_HUB_VISIBLE_DATA.md` |

#### Screens

| Screen         | Work                                             | Status |
| -------------- | ------------------------------------------------ | ------ |
| Profile hub    | Client name, menu groups, Support card, sign out | Live   |
| Section router | `/profile/[section]` → feature screens           | Live   |

#### Menu groups / sections

| Group    | Section        | Work                                | Status      |
| -------- | -------------- | ----------------------------------- | ----------- |
| Travel   | Travellers     | Family manifests & VIP profiles     | Live        |
| Travel   | Documents      | Passports, visas, trip docs         | Live        |
| Billing  | Payments       | Ledger, invoices, received, credits | Live        |
| Account  | Notifications  | Alerts preferences / inbox          | Placeholder |
| Account  | Account access | Delegates / assistants              | Partial     |
| Featured | Godwit Support | Concierge desk                      | Placeholder |

#### Scope of work

1. Single hub for account & travel admin.
2. Route each section to its module.
3. Show live client identity from session / CRM.

---

### M06 — Travellers & identity

|             |                                                            |
| ----------- | ---------------------------------------------------------- |
| **Folders** | `features/profile/travellers`, `lib/firebase/customers/**` |
| **Docs**    | `docs/PROFILE_TRAVELLERS_VISIBLE_DATA.md`                  |
| **Data**    | `admins/{adminId}/customers` (+ `customerProfile`)         |

#### Screens

| Screen           | Work                                            | Status |
| ---------------- | ----------------------------------------------- | ------ |
| Travellers list  | Linked travellers for active client             | Live   |
| Traveller detail | Tabs: personal, docs, hotels, airlines, loyalty | Live   |

#### Submodules

| Submodule                                 | Work                              | Status |
| ----------------------------------------- | --------------------------------- | ------ |
| List cards / empty / skeleton / exception | Load states                       | Live   |
| Personal details card                     | Name, contact, relationship, etc. | Live   |
| Travel documents card                     | Passport / visa style docs        | Live   |
| Hotels preferences card                   | Hotel prefs + update              | Live   |
| Airlines preferences card                 | Airline prefs + update            | Live   |
| Loyalty card                              | Loyalty programmes                | Live   |
| Detail hero / tabs                        | Navigation chrome                 | Live   |

#### Scope of work

1. Read travellers linked to `clientId`.
2. Show identity + preferences for concierge use.
3. Allow preference updates where CRM fields support it.
4. **Future:** profile change requests workflow.

---

### M07 — Documents vault

|             |                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------- |
| **Folders** | `features/profile/documents`, `features/documents`, `lib/firebase/documents/**`, `lib/documents/**` |
| **Docs**    | `docs/PROFILE_DOCUMENTS_VISIBLE_DATA.md`                                                            |

#### Screens

| Screen          | Work                           | Status |
| --------------- | ------------------------------ | ------ |
| Documents hub   | Personal + trip document lists | Live   |
| Document viewer | Open / share PDF or file       | Live   |

#### Submodules

| Submodule                   | Work                   | Status |
| --------------------------- | ---------------------- | ------ |
| Personal documents list     | From customer profiles | Live   |
| Trip documents list         | From sales / vouchers  | Live   |
| File kind helpers / actions | Open, download, share  | Live   |

#### Scope of work

1. Aggregate personal + trip documents for the client.
2. Safe open/share without inventing files.
3. Reuse viewer from Trips vouchers where applicable.

---

### M08 — Payments & statements

|             |                                                         |
| ----------- | ------------------------------------------------------- |
| **Folders** | `features/profile/payments`, `lib/firebase/payments/**` |
| **Docs**    | `docs/PROFILE_PAYMENTS_VISIBLE_DATA.md`                 |
| **Data**    | `clientLedger`, sales invoices, payment entries         |

#### Screens

| Screen                  | Work                           | Status    |
| ----------------------- | ------------------------------ | --------- |
| Payments hub            | Amount due hero + 4 tabs       | Live      |
| Invoice detail          | Invoice fields + PDF actions   | Live      |
| Account statement sheet | Statement request / info sheet | Live (UI) |

#### Tabs (submodules)

| Tab      | Work                                       | Status |
| -------- | ------------------------------------------ | ------ |
| Upcoming | Debits / upcoming payment rows + load more | Live   |
| Invoices | Sale-backed invoice list → detail          | Live   |
| Received | Payments received rows                     | Live   |
| Credits  | Credits & refunds rows                     | Live   |

#### Supporting

| Piece                | Work                         | Status |
| -------------------- | ---------------------------- | ------ |
| `paymentsTypeScale`  | Responsive mobile typography | Live   |
| Home payments due    | Snapshot for Home card       | Live   |
| Exception / skeleton | Error & boot UX              | Live   |

#### Scope of work

1. Show ledger-backed balances and lists only.
2. Paginate / load-more per tab.
3. Invoice detail + voucher PDF when available.
4. No invented FX or balances.

---

### M09 — Account access

|                    |                                   |
| ------------------ | --------------------------------- |
| **Folders**        | `features/profile/account-access` |
| **Data (planned)** | `account_users`, access requests  |

#### Screens

| Screen         | Work                     | Status  |
| -------------- | ------------------------ | ------- |
| Account access | List members / delegates | Partial |

#### Submodules

| Submodule              | Work                  | Status  |
| ---------------------- | --------------------- | ------- |
| Member card / skeleton | UI for access members | Partial |

#### Scope of work

1. Show who can use this client account.
2. **Future:** invite / approve assistants; tie into multi-account memberships.

---

### M10 — Notifications

|                  |                                  |
| ---------------- | -------------------------------- |
| **Folders**      | `features/profile/notifications` |
| **Planned data** | `notifications`, `device_tokens` |

#### Screens

| Screen        | Work                | Status      |
| ------------- | ------------------- | ----------- |
| Notifications | Empty / coming-soon | Placeholder |

#### Scope of work

1. In-app notification centre.
2. Push registration (APNs) when product enables.
3. Flight / charter / payment alert categories.

---

### M11 — Messaging

|                  |                                                 |
| ---------------- | ----------------------------------------------- |
| **Folders**      | `features/messages`                             |
| **Planned data** | `conversations`, `messages`, attachments, reads |

#### Screens

| Screen       | Work                   | Status      |
| ------------ | ---------------------- | ----------- |
| Messages tab | Coming-soon empty card | Placeholder |

#### Scope of work

1. Client ↔ Godwit concierge threads.
2. Attachments; read state; optional realtime.
3. Entry points from trip “Message Godwit”.

---

### M12 — Support

|             |                            |
| ----------- | -------------------------- |
| **Folders** | `features/profile/support` |

#### Screens

| Screen         | Work                   | Status      |
| -------------- | ---------------------- | ----------- |
| Godwit Support | Coming-soon empty card | Placeholder |

#### Scope of work

1. Private desk contact / WhatsApp / dispatch.
2. Until wired, premium empty state only (no fake chat).

---

### M13 — Hotels booking (Sabre) — Phase 2

|             |                                    |
| ----------- | ---------------------------------- |
| **Folders** | `features/hotels` (README only)    |
| **Docs**    | `docs/SABRE_HOTEL_BOOKING_FLOW.md` |

#### Planned screens

| Screen                       | Work                                      | Status           |
| ---------------------------- | ----------------------------------------- | ---------------- |
| Hotel search                 | Destination, dates, guests                | Phase 2 / Design |
| Results                      | Selling price only (markup on BFF)        | Phase 2 / Design |
| Hotel detail                 | Rooms, policies, selling total            | Phase 2 / Design |
| Checkout                     | Price Check → pay Godwit PSP → Create PNR | Phase 2 / Design |
| Confirmation / My Trips hold | Held / paid / confirmed                   | Phase 2 / Design |

#### Scope of work

1. App never calls Sabre; BFF owns credentials + markup.
2. App shows **selling price only** (e.g. 110, not 100+10).
3. Payment via Godwit’s own provider.
4. Integrate held/confirmed stays into Trips with `source: sabre_csl` (product decision).

---

### M14 — Private jets booking (Avinode) — Phase 2

|             |                                       |
| ----------- | ------------------------------------- |
| **Folders** | `features/private-jets` (README only) |

#### Scope of work

1. Phase 2 supplier search / quote / book (separate from CRM Instant Sale private-jet **display**).
2. Keep trip detail readers for CRM-sold jets in M03.

---

### M15 — Quotes & approvals — planned

|             |                                      |
| ----------- | ------------------------------------ |
| **Folders** | Not fully built as a feature package |
| **Map**     | `FIREBASE_MAP` module 7              |

#### Scope of work

1. View CRM quotations tied to requests.
2. Approve / question flows.
3. Deep-link from request history when product defines it.

---

### M16 — Platform / shared libraries

| Area             | Path                                            | Work                             | Status                                         |
| ---------------- | ----------------------------------------------- | -------------------------------- | ---------------------------------------------- |
| UI tokens        | `src/ui/tokens`                                 | Colors, typography               | Live                                           |
| Boot / loading   | `src/ui/boot`, `src/ui/loading`, `src/ui/brand` | Splash, bird loader              | Live                                           |
| Config / env     | `src/config`                                    | Validated env                    | Live                                           |
| Firestore client | `src/lib/firebase`                              | Retry, timeout, app init         | Live                                           |
| Master data      | `lib/firebase/masterData`                       | Hotels / airlines catalogs       | Live                                           |
| Places           | request components + Google Places key          | Autocomplete                     | Live                                           |
| Monitoring       | Sentry (deps)                                   | Crash reporting when DSN set     | Partial                                        |
| BFF `/v1`        | `ARCHITECTURE.md` target                        | Long-term: app → BFF → Firestore | Partial (many features still direct Firestore) |

---

## 4. Module map (summary)

```text
Godwit Client App
├── M01 Auth & session .................... Live (+ multi-account Design)
├── M02 Home .............................. Live
├── M03 Trips & booking detail ............ Live (service bodies)
├── M04 Travel requests → CRM enquiries ... Live (8 services)
├── M05 Profile hub ....................... Live
├── M06 Travellers ........................ Live
├── M07 Documents ......................... Live
├── M08 Payments .......................... Live
├── M09 Account access .................... Partial
├── M10 Notifications ..................... Placeholder
├── M11 Messages .......................... Placeholder
├── M12 Support ........................... Placeholder
├── M13 Sabre hotels ...................... Phase 2 / Design
├── M14 Avinode private jets .............. Phase 2
├── M15 Quotes & approvals ................ Planned
└── M16 Platform / shared ................. Live / evolving
```

---

## 5. Cross-module data contracts (must stay stable)

| Concept      | Contract                                                            |
| ------------ | ------------------------------------------------------------------- |
| Client scope | Always `adminId` + `clientId` from session                          |
| Trip         | One Instant Sale doc (or future Sabre booking with explicit source) |
| Enquiry      | One service; `appCategory` + service fields per CRM design          |
| Traveller    | `customers` / `customerProfile` under admin                         |
| Payments     | Ledger + sales; display selling/client amounts only                 |
| Auth         | Firebase UID ≠ clientId; entitlement maps them                      |

Related design docs (not duplicated here):

- `CRM_SERVICE_SPECIFIC_ENQUIRY_DESIGN.md`
- `SABRE_HOTEL_BOOKING_FLOW.md`
- `MULTI_ACCOUNT_EMAIL_SWITCHER_ARCHITECTURE.md`
- `TRIPS_FIRESTORE_CONTEXT.md`
- `AUTH.md`
- `FIREBASE_MAP.md`
- `ARCHITECTURE.md`

---

## 6. Engineering phases (recommended delivery order)

| Phase                                     | Modules                | Outcome                                                        |
| ----------------------------------------- | ---------------------- | -------------------------------------------------------------- |
| **Phase 1A — Live today**                 | M01–M08 (+ shell)      | Login, Home, Trips, Requests, Profile travellers/docs/payments |
| **Phase 1B — Complete placeholders**      | M09–M12                | Account access, notifications, messages, support wired         |
| **Phase 1C — Auth upgrade**               | Multi-account switcher | Toggle accounts linked to one email                            |
| **Phase 1D — Enquiry contract hardening** | M04 + CRM Book flow    | Exact keys; CRM Instant Sale prefill                           |
| **Phase 2A — Sabre hotels**               | M13                    | Search → pay Godwit → PNR → Trips                              |
| **Phase 2B — Avinode jets**               | M14                    | Supplier booking                                               |
| **Phase 2C — Quotes**                     | M15                    | Approve quotations in-app                                      |
| **Platform**                              | BFF `/v1` migration    | Move direct Firestore reads behind API                         |

---

## 7. QA / acceptance checklist (per module)

For each **Live** module, QA should verify:

1. Signed-in client with valid `adminId` / `clientId` only.
2. Empty, loading, offline, and permission-denied states.
3. No raw Firebase / admin IDs in user-visible errors.
4. Navigation back to correct tab / hub.
5. Data matches CRM for the same client (spot-check).

For **Placeholder** modules: empty-state copy only; no fake lists.

For **Phase 2**: follow dedicated design docs before UI build.

---

## 8. Explicit non-goals (this app)

- Godwit **staff CRM** UI (web) — separate product; consumes enquiries / sales.
- Storing Sabre or payment provider secrets on device.
- Showing agency **markup** or Sabre **net** to the client.
- Using `staff` collection for client login.
- Inventing trip, invoice, or traveller records for mockup when CRM has none.

---

_This Scope of Work is the inventory of what the Godwit Client App contains and what each module is responsible for. Update status marks when a Placeholder becomes Live or a Design ships._
