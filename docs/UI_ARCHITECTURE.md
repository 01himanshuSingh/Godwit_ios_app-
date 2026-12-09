# Godwit Client App — UI Architecture, Brand Colors & Card System

**Scope:** Current production UI architecture of the Godwit iOS/Android Client App (`Godwit_ios_app-`).  
**Source of truth:** `src/ui/tokens/colors.ts`, `src/ui/tokens/typography.ts`, `src/app/_layout.tsx`, and feature screens under `src/features/`.

---

## 1. Brand Color System

Defined in `src/ui/tokens/colors.ts` (single source of truth).

### Primary & Secondary

| Role          | Token    | Hex       | Usage                                                                                   |
| ------------- | -------- | --------- | --------------------------------------------------------------------------------------- |
| **Primary**   | `forest` | `#1B2915` | Primary CTA fills, headings, primary text, active tab/icon state, dark hero cards       |
| **Secondary** | `sand`   | `#D8CDB8` | Primary CTA label on `forest`, icon wells, status badges (`Valid`), warm luxury accents |

### Full Token Palette

| Token               | Hex       | Role                                                 |
| ------------------- | --------- | ---------------------------------------------------- |
| `background`        | `#EDECEA` | Root screen canvas (warm stone)                      |
| `card`              | `#F7F6F4` | Soft card fill / nested row surfaces / empty cards   |
| `surface`           | `#DEDBD4` | Secondary subtle surface / neutral pills             |
| `border`            | `#D4D0C8` | Card hairlines, dividers, input borders              |
| `headerBorder`      | `#C2BDB4` | Chrome header bottom rule                            |
| `muted`             | `#5C6658` | Subtitles, metadata, back labels, secondary copy     |
| `fieldLabel`        | `#2F382C` | Uppercase form field labels (`CITY`, `FULL NAME`, …) |
| `accent`            | `#3D4F38` | Interactive text actions (e.g. picker `Done`)        |
| `primaryForeground` | `#F7F6F4` | High-contrast text on `forest` surfaces              |

### Semantic / Surface Conventions (used in components)

- **Elevated white card:** `#FFFFFF` with `StyleSheet.hairlineWidth` border in `colors.border` (`#D4D0C8`)
- **Error / expired:** `#B42318` (input validation) · `#8B3A3A` (expired document badge/text)
- **Subtle chevron / placeholder:** `#C4C0B8` (chevrons) · `#B5B1A8` (input placeholders)

---

## 2. Typography Architecture

Defined in `src/ui/tokens/typography.ts` and loaded via `src/ui/fonts/useGodwitFonts.ts` before the boot gate clears.

| Family                                          | Weights                         | Role                                                                        |
| ----------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------- |
| **Cormorant Garamond** (`fontFamily.cormorant`) | `light`, `regular`, `medium`    | Editorial serif — screen titles, hero names, empty-state headlines, amounts |
| **Manrope** (`fontFamily.manrope`)              | `regular`, `medium`, `semibold` | Geometric sans — body copy, uppercase micro-labels, buttons, badges, inputs |

---

## 3. Current UI Architecture (Layered)

The app uses **Expo Router (file-based)** + **React Native `StyleSheet`** + **feature-sliced UI** (no monolithic UI kit library; design tokens + reusable shells/cards).

```text
AppProviders (React Query, SafeArea, GestureHandler, AuthProvider)
  └─ GodwitBootGate (bird splash until fonts + session hydrate)
       └─ AuthGate (unauthenticated → (auth)/sign-in | complete-login)
            └─ RootNavigation (src/app/_layout.tsx)
                 ├─ AppChromeHeader (shared top bar; hidden on (auth) & document-viewer)
                 └─ Expo Router Stack (headerShown: false)
                      ├─ Main Tab Shell (src/app/index.tsx → HomeTabBar)
                      │    ├─ Home
                      │    ├─ Trips
                      │    ├─ Requests (+ centre tab)
                      │    ├─ Messages
                      │    └─ Profile
                      └─ Push / Detail Routes
                           ├─ /trips/[saleId]
                           ├─ /requests
                           ├─ /profile/[section]  (ProfileSectionRouter)
                           ├─ /profile/payments/[saleId]
                           ├─ /profile/travellers/add
                           ├─ /profile/travellers/[customerId]
                           ├─ /profile/travellers/[customerId]/passport
                           ├─ /profile/travellers/[customerId]/visa
                           └─ /document-viewer
```

### Key Architectural Layers

| Layer                       | Location                                                             | Responsibility                                                                                                                                                                                                                                                    |
| --------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Design Tokens**           | `src/ui/tokens/`                                                     | Colors + font family constants                                                                                                                                                                                                                                    |
| **Brand & Boot**            | `src/ui/brand/`, `src/ui/boot/`, `src/ui/loading/`                   | Godwit bird mark, official loader, `ScreenBootLoader`, `isScreenBooting`                                                                                                                                                                                          |
| **App Chrome**              | `src/features/home/components/AppChromeHeader.tsx`, `HomeTabBar.tsx` | Persistent top bar and bottom navigation                                                                                                                                                                                                                          |
| **Shared Screen Shell**     | `src/features/profile/components/ProfileSectionShell.tsx`            | Back row, serif title, optional `titleTrailing` / `subtitleTrailing`, responsive padding (`<360`, `<768`, `>=768`), optional `stickyHeader` + `collapsibleBody`, `layoutPreset` (`default`, `travellers`, `payments`, `invoiceDetail`, `requests`, `requestForm`) |
| **Form Primitives**         | `src/features/requests/components/`                                  | `RequestFormField`, `DateFieldPicker` (`native` & `dayMonthYear`), `OptionSelectField`, `StepperFieldRow`, `FieldErrorText`, `SendToGodwitButton`                                                                                                                 |
| **Feature Screens & Cards** | `src/features/{home,trips,requests,messages,profile}/`               | Screen-level React Query orchestration + pure presentational cards                                                                                                                                                                                                |

### Styling & Interaction Rules

- **StyleSheet-first:** Visual styles live on `View` / `Text` / `TextInput` `StyleSheet.create` objects; `Pressable` acts as a plain touch wrapper.
- **Responsive breakpoints:** Width-based layout helpers (`< 360` compact phone, `< 768` phone, `>= 768` tablet with centered `maxWidth: 680`).
- **4-state screen contract:** Every data screen explicitly handles `boot` (`ScreenBootLoader` / skeleton) → `exception` (`*ExceptionCard` + Retry) → `empty` (`*EmptyCard`) → `data` (list/detail cards).
- **Privacy by design:** Never render `adminId`, `clientId`, `customerId`, or raw Firestore/Cloud Function errors in UI.

---

## 4. Card Types in the App

Cards are the primary content container across all surfaces (`borderRadius: 16–20`, hairline `colors.border`, `#FFFFFF` or `colors.card` fill).

### 4.1 Hero / Summary Cards

High-emphasis overview cards at the top of a hub or detail screen.

- **Home:** `CurrentTripCard`, `PaymentsDueCard`
- **Profile:** `ProfileAccountCard`, `AmountDueCard`, `TravellerDetailHero`

### 4.2 List Container Cards

Single white rounded card containing hairline-divided rows with avatar/icon, title, meta line, badges, and chevron (`›`).

- **Profile / Travellers:** `TravellerListCard`, `ProfileMenuCard`, `AccountAccessMemberCard`
- **Payments:** `UpcomingPaymentsListCard`, `InvoicesListCard`, `PaymentsReceivedListCard`, `CreditsAndRefundsListCard`
- **Documents:** `PersonalDocumentsListCard`, `TripDocumentsListCard`

### 4.3 Expandable / Accordion Section Cards

Collapsible white cards with uppercase eyebrow header, summary line, optional inline edit or `+ Add` action, and nested item cards.

- **Traveller Detail:** `PersonalDetailsCard`, `TravelDocumentsCard`, `LoyaltyCard`, `HotelsCard`, `AirlinesCard`
- **Trips Detail:** `TripDocumentsCard`, `CancellationTermsCard`, `UpcomingDayCard`, `MessageGodwitCard`

### 4.4 Action & Service Picker Cards

Interactive grid/selection cards used in flows.

- **Requests:** `RequestServiceCard`, `TravellerCountCard`, `TravellersSelectionCard`
- **Profile:** `ProfileSupportCard`

### 4.5 Empty-State Cards

Centered `colors.card` (`#F7F6F4`) card with circular `colors.sand` icon well, Cormorant title, muted body copy, and optional primary `forest` pill CTA.

- `TravellersEmptyCard`, `TripsEmptyCard`, `MessagesEmptyCard`, `NotificationsEmptyCard`, `SupportEmptyCard`

### 4.6 Exception / Error Cards

Consistent recovery card with friendly copy (auth / permission / offline / unknown) and optional `Retry` button.

- `TravellersExceptionCard`, `TravellerDetailExceptionCard`, `PaymentsExceptionCard`, `DocumentsExceptionCard`, `TripsExceptionCard`, `ProfileExceptionCard`, `GreetingUnavailableCard`

### 4.7 Skeleton Cards

Animated placeholder blocks (`SkeletonBone`) matching card geometry during secondary loads.

- `HomeScreenSkeleton`, `TravellersListSkeleton`, `TravellerDetailSkeleton`, `PaymentsSkeleton`, `DocumentsSkeleton`, `AccountAccessMemberSkeleton`
