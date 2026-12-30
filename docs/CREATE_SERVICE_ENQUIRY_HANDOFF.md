# Create Service Enquiry — Client Handoff for Cloud Functions

**Audience:** Cloud Functions architect and implementer  
**Status:** Source-of-truth notes from the live mobile app and staging CRM catalog  
**Date:** 30 December 2026  
**Mobile project:** `Godwit_ios_app-`  
**Staging Firebase project:** `debug-godwit-3bd83`  
**Staging CRM admin:** `11EzdfcBKxrLQGULPBfY`

This document answers what `createServiceEnquiry` needs from the client app and CRM in order to write the same enquiry document the app writes today.

It does not change app code, Cloud Functions, Firestore rules, or production data.

Related documents:

- [NEW_REQUEST_SERVICES_WORKFLOW_AND_DB_MAPPING.md](./NEW_REQUEST_SERVICES_WORKFLOW_AND_DB_MAPPING.md) — current form workflow and field mapping
- [CRM_SERVICE_SPECIFIC_ENQUIRY_DESIGN.md](./CRM_SERVICE_SPECIFIC_ENQUIRY_DESIGN.md) — intended CRM enquiry design

---

## Contents

1. [What the function must do](#1-what-the-function-must-do)
2. [What the caller may send](#2-what-the-caller-may-send)
3. [What the function must resolve itself](#3-what-the-function-must-resolve-itself)
4. [Source files](#4-source-files)
5. [Exact form keys, remarks, and derived fields](#5-exact-form-keys-remarks-and-derived-fields)
6. [Firestore document shape](#6-firestore-document-shape)
7. [CRM service catalog](#7-crm-service-catalog)
8. [Website](#8-website)
9. [Timezone](#9-timezone)
10. [Current behaviour the function should preserve or decide](#10-current-behaviour-the-function-should-preserve-or-decide)
11. [Collections the function uses](#11-collections-the-function-uses)
12. [Items to confirm before release](#12-items-to-confirm-before-release)

---

## 1. What the function must do

Today the mobile app does **not** call a Cloud Function for New Request. After the wizard maps the form, the app writes Firestore itself:

```text
Wizard form
  -> map<Service>FormToAppRequest()
  -> useSubmitServiceRequest()
       adminId, clientId, clientName from the local client profile
       enquiryId generated on each Send
  -> submitServiceRequestToCrmEnquiry()
       read  admins/{adminId}/branch
       read  admins/{adminId}/services
       build the enquiry document
       setDoc(admins/{adminId}/enquiries/{enquiryId}, payload, { merge: true })
```

`createServiceEnquiry` does not exist in the app or in the current functions code.

The target write stays in the same collection:

```text
admins/{adminId}/enquiries/{enquiryId}
```

The function should rebuild the current `buildEnquiryDocument()` document. It should not invent a new collection or a new document shape.

Sign-in and sign-up stay on the existing `client-app-auth` functions:

- `checkClientEmail`
- `checkClientSignupEmail`
- `registerClientAccount`
- `getMyRegistrationStatus`

Those functions must not be edited or redeployed as part of this work.

---

## 2. What the caller may send

The caller should send only:

```ts
{
  requestId: string;
  service:
    | 'hotel'
    | 'flight'
    | 'private_jet'
    | 'villa'
    | 'yacht'
    | 'car_chauffeur'
    | 'airport_vip'
    | 'other';
  tzOffsetMinutes: number;
  form: object;
}
```

The caller must **not** send `adminId`, `clientId`, or `clientName`. If those values arrive, the function should ignore them and resolve identity from the signed-in user.

`requestId` should be the enquiry document ID. The live app currently generates a Firestore auto ID: 20 characters, letters and digits. The live app also generates a **new** ID on every Send press. The target callable should reuse the same `requestId` on retry.

`service` must use the CRM category IDs above. The UI IDs are different for four services:

| UI ID           | Callable `service` |
| --------------- | ------------------ |
| `hotel`         | `hotel`            |
| `flight`        | `flight`           |
| `privateJet`    | `private_jet`      |
| `villa`         | `villa`            |
| `yacht`         | `yacht`            |
| `chauffeur`     | `car_chauffeur`    |
| `airportVip`    | `airport_vip`      |
| `somethingElse` | `other`            |

`form` should contain the current mapper input fields for that service. Dates should travel as strings, because a callable cannot receive JavaScript `Date` objects. Use the same formats the mappers already write:

| Value        | Format               | Example            |
| ------------ | -------------------- | ------------------ |
| Date         | `yyyy-MM-dd`         | `2027-02-14`       |
| Date-time    | `yyyy-MM-dd'T'HH:mm` | `2027-02-14T10:30` |
| Display date | `d MMMM yyyy`        | `14 February 2027` |
| Display time | `h:mm a`             | `10:30 AM`         |

Current wizards send `travellerIds: []` and `travellers: []`. Party size is counts only.

Notes are already combined before mapping: trimmed free text, then selected chips, joined with `. `. Example: `Late check-in. Adjoining rooms`. Chips are not stored as a separate array.

Expected callable response, so the success screen can keep showing the service name:

```ts
{
  enquiryId: string;
  serviceName: string;
}
```

---

## 3. What the function must resolve itself

| Value           | Source                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------- |
| Caller identity | Firebase Auth `uid`                                                                                |
| Active client   | `app_users/{uid}`: `role === 'client'`, `status === 'active'`, non-empty `adminId` and `clientId`  |
| Client name     | `admins/{adminId}/clients/{clientId}.name`, or `""` if missing. Do not use `app_users.name`.       |
| Branch          | First document in `admins/{adminId}/branch`, else `"default"`                                      |
| Service         | `admins/{adminId}/services`, using the current keyword rules unless a later decision replaces them |
| Document ID     | `requestId`                                                                                        |

Existing helper for the active-client check:

`Cloud_Fun_Godwit_Repo/godWitTravel-CF/client-app-auth/src/travellerDocs/authOwnership.js`  
`resolveActiveClientCaller(uid)`

That helper returns `{ adminId, clientId, appUser }`. It throws `unauthenticated` if there is no `uid`, and `permission-denied` if the app user is missing or not an active client.

---

## 4. Source files

Open the mobile project and search these names:

- `mapHotelFormToAppRequest`
- `mapFlightFormToAppRequest`
- `mapPrivateJetFormToAppRequest`
- `mapVillaFormToAppRequest`
- `mapYachtFormToAppRequest`
- `mapChauffeurFormToAppRequest`
- `mapAirportVipFormToAppRequest`
- `mapSomethingElseFormToAppRequest`
- `buildEnquiryDocument`
- `submitServiceRequestToCrmEnquiry`

Matching files:

| Role                      | File                                                                       |
| ------------------------- | -------------------------------------------------------------------------- |
| Hotel mapper              | `src/features/requests/hotel/mapHotelFormToAppRequest.ts`                  |
| Flight mapper             | `src/features/requests/flight/mapFlightFormToAppRequest.ts`                |
| Private Jet mapper        | `src/features/requests/private-jet/mapPrivateJetFormToAppRequest.ts`       |
| Villa mapper              | `src/features/requests/villa/mapVillaFormToAppRequest.ts`                  |
| Yacht mapper              | `src/features/requests/yacht/mapYachtFormToAppRequest.ts`                  |
| Chauffeur mapper          | `src/features/requests/chauffeur/mapChauffeurFormToAppRequest.ts`          |
| Airport VIP mapper        | `src/features/requests/airport-vip/mapAirportVipFormToAppRequest.ts`       |
| Something Else mapper     | `src/features/requests/something-else/mapSomethingElseFormToAppRequest.ts` |
| Document builder          | `src/lib/firebase/enquiries/buildEnquiryDocument.ts`                       |
| Current writer            | `src/lib/firebase/enquiries/submitServiceRequestToCrmEnquiry.ts`           |
| Service keywords          | `src/lib/firebase/enquiries/serviceMap.ts`                                 |
| Branch and service lookup | `src/lib/firebase/enquiries/resolveBranchAndService.ts`                    |
| Shared request types      | `src/lib/firebase/enquiries/appRequestTypes.ts`                            |
| Submit hook               | `src/features/requests/hooks/useSubmitServiceRequest.ts`                   |
| Date formats              | `src/features/requests/shared/formDateUtils.ts`                            |
| Active wizards            | `src/features/requests/*/*RequestWizard.tsx`                               |

The older `*RequestForm.tsx` files are legacy. The current request screens open the wizards. Direct hotel booking in `src/features/hotel-booking/` is a separate flow and is out of scope.

Functions repositories:

| Item                          | Path                                                          |
| ----------------------------- | ------------------------------------------------------------- |
| Functions root                | `/home/anmol/Documents/Cloud_Fun_Godwit_Repo/godWitTravel-CF` |
| Root `firebase.json`          | only the `default` codebase, source `functions`               |
| Existing client auth codebase | `client-app-auth/`, codebase `client-app-auth`                |
| Mobile app                    | no Cloud Functions                                            |

---

## 5. Exact form keys, remarks, and derived fields

Each mapper returns this intermediate object:

```ts
{
  category,
  main,
  when?,
  extra?,
  notes?,
  travellerIds,
  travellers?,
  crmFields?: Record<string, string | number>,
  remarkLines?: string[]
}
```

Remarks are built later by `buildEnquiryDocument()`:

1. `{mainLabel}: {main}`
2. `When: {when}`
3. `{extraLabel}: {extra}`, if both exist
4. each `remarkLines` item
5. `Notes: {notes}`, if notes exist

Lines are joined with `\n`. Empty optional CRM strings are omitted. Finite numbers, including `0`, are kept.

Shared limits on the current wizards:

| Field                                | Limit           |
| ------------------------------------ | --------------- |
| Adults                               | 1–20, default 1 |
| Children and infants                 | 0–20, default 0 |
| Hotel rooms and villa bedrooms       | 1–20            |
| Private jet and chauffeur passengers | 1–20            |
| Yacht guests                         | 1–50            |

Guest labels use `formatTravellerCountLabel()`, for example `1 Adult` or `2 Adults, 1 Child`.

### Hotel — `service: "hotel"`

Current mapper input:

```ts
{
  city: string;
  placeId?: string | null;
  checkIn: Date | null;
  checkOut: Date | null;
  preferredHotel?: string;
  preferredHotelBrandId?: string | null;
  counts: { adults: number; children: number; infants: number };
  roomCount: number;
  notes: string;
  travellerIds: string[];
  travellers: { id: string; name: string }[];
}
```

| Item               | Value                                                                                                                                                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`             | city                                                                                                                                                                                                                         |
| `when`             | check-in / check-out range                                                                                                                                                                                                   |
| `extra`            | `{n} Room` or `{n} Rooms`                                                                                                                                                                                                    |
| `crmFields`        | `destinationCity`, `travelDate`, `checkInDate`, `checkOutDate`, `adults`, `children`, `infants`, `roomCount`, `category` = guest label, `route` = rooms label; optional `preferredHotel`, `preferredHotelBrandId`, `placeId` |
| Remark lines       | `Guests`, `Rooms`, optional `Preferred hotel`, `preferredHotelBrandId`, `Check-in`, `Check-out`, `placeId`                                                                                                                   |
| Builder labels     | `City` / `Rooms`                                                                                                                                                                                                             |
| Keyword / fallback | `hotel` / `Hotel Booking`                                                                                                                                                                                                    |

### Flight — `service: "flight"`

Current mapper input:

```ts
{
  tripType: 'one_way' | 'round_trip';
  flyingFrom: string;
  fromPlaceId?: string | null;
  flyingTo: string;
  toPlaceId?: string | null;
  departure: Date | null;
  returnDate: Date | null;
  preferredAirline?: string;
  preferredAirlineId?: string | null;
  preferredAirlineCode?: string | null;
  cabinClass: string;
  counts: { adults: number; children: number; infants: number };
  notes: string;
  travellerIds: string[];
  travellers: { id: string; name: string }[];
}
```

| Item               | Value                                                                                                                                                                                                                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`             | `{from} → {to}`                                                                                                                                                                                                                                                                                       |
| `when`             | departure date, or range if round trip                                                                                                                                                                                                                                                                |
| `extra`            | cabin class, else guest label                                                                                                                                                                                                                                                                         |
| `crmFields`        | `route`, `travelDate`, `cabinClass`, `tripType` (`One Way` / `Round Trip`), `flyingFrom`, `flyingTo`, `departureDate`, `adults`, `children`, `infants`, `category` = guest label; optional `returnDate`, `preferredAirline`, `preferredAirlineId`, `preferredAirlineCode`, `fromPlaceId`, `toPlaceId` |
| Remark lines       | `Trip type`, `Guests`, optional `Cabin`, `Preferred airline`, airline IDs, `Departure`, `Return`, place IDs                                                                                                                                                                                           |
| Builder labels     | `Route` / `Cabin`                                                                                                                                                                                                                                                                                     |
| Keyword / fallback | `air` / `AIR`                                                                                                                                                                                                                                                                                         |

Cabin values used in the app: `Economy`, `Premium Economy`, `Business`, `First`.

### Private Jet — `service: "private_jet"`

Current mapper input:

```ts
{
  tripType: 'one_way' | 'round_trip';
  flyingFrom: string;
  fromPlaceId?: string | null;
  flyingTo: string;
  toPlaceId?: string | null;
  departure: Date | null;
  departureTime?: Date | null;
  returnDate: Date | null;
  passengers: number;
  notes: string;
  travellerIds: string[];
  travellers: { id: string; name: string }[];
}
```

| Item               | Value                                                                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`             | route                                                                                                                                                                       |
| `when`             | date or range, plus ` · {time}` if departure time exists                                                                                                                    |
| `extra`            | passenger label                                                                                                                                                             |
| `crmFields`        | `route`, `travelDate`, `tripType`, `flyingFrom`, `flyingTo`, `departureDate`, `passengers`, `category` = passenger label; optional `departureTime`, `returnDate`, place IDs |
| Remark lines       | `Trip type`, `Passengers`, optional `Departure`, `Departure time`, `Return`, place IDs                                                                                      |
| Builder labels     | `Route` / `Passengers`                                                                                                                                                      |
| Keyword / fallback | `private jet` / `Private Jet`                                                                                                                                               |

### Villa — `service: "villa"`

Current mapper input:

```ts
{
  destination: string;
  placeId?: string | null;
  checkIn: Date | null;
  checkOut: Date | null;
  bedrooms: number;
  counts: { adults: number; children: number; infants: number };
  notes: string;
  travellerIds: string[];
  travellers: { id: string; name: string }[];
}
```

| Item               | Value                                                                                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`             | destination                                                                                                                                                                        |
| `when`             | check-in / check-out range                                                                                                                                                         |
| `extra`            | bedroom label                                                                                                                                                                      |
| `crmFields`        | `category` = destination, `destinationCity`, `travelDate`, `checkInDate`, `checkOutDate`, `bedrooms`, `route` = bedroom label, `adults`, `children`, `infants`; optional `placeId` |
| Remark lines       | `Guests`, `Bedrooms`, `Check-in`, `Check-out`, `placeId`                                                                                                                           |
| Builder labels     | `Destination` / `Bedrooms`                                                                                                                                                         |
| Keyword / fallback | `other` / `Other Service`                                                                                                                                                          |

Villa child ages are collected in the wizard and are not saved.

### Yacht — `service: "yacht"`

Current mapper input:

```ts
{
  destination: string;
  placeId?: string | null;
  charterStart: Date | null;
  charterEnd: Date | null;
  duration: Date | null;
  durationFlexible: boolean;
  charterType: string;
  guests: number;
  notes: string;
  travellerIds: string[];
  travellers: { id: string; name: string }[];
}
```

| Item               | Value                                                                                                                                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`             | destination                                                                                                                                                                                                                                     |
| `when`             | charter range                                                                                                                                                                                                                                   |
| `extra`            | guest label                                                                                                                                                                                                                                     |
| `crmFields`        | `destinationCity`, `travelDate`, `charterStartDate`, `charterEndDate`, `duration` (`Flexible` by default, otherwise a clock time such as `10:00 AM`), `charterType` (default `Private`), `guests`, `category` = guest label; optional `placeId` |
| Remark lines       | `Charter type`, `Duration`, `Guests`, `Charter start`, `Charter end`, `placeId`                                                                                                                                                                 |
| Builder labels     | `Destination` / `Guests`                                                                                                                                                                                                                        |
| Keyword / fallback | `yacht` / `Yacht`                                                                                                                                                                                                                               |

Charter type values: `Private`, `Shared`.

### Chauffeur — `service: "car_chauffeur"`

Current mapper input:

```ts
{
  city: string;
  cityPlaceId?: string | null;
  serviceType: string;
  pickUp: string;
  pickUpPlaceId?: string | null;
  dropOff: string;
  dropOffPlaceId?: string | null;
  pickUpAt: Date | null;
  returnAt: Date | null;
  passengers: number;
  notes: string;
  travellerIds: string[];
  travellers: { id: string; name: string }[];
}
```

| Item               | Value                                                                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`             | city                                                                                                                                                                                                      |
| `when`             | pickup datetime, optionally through return datetime                                                                                                                                                       |
| `extra`            | `{pickUp} → {dropOff}`, else passenger label                                                                                                                                                              |
| `crmFields`        | `destinationCity`, `travelDate`, `serviceType`, `pickUpLocation`, `dropOffLocation`, `pickUpDateTime`, `returnDateTime`, `passengers`, `route`; optional `cityPlaceId`, `pickUpPlaceId`, `dropOffPlaceId` |
| Remark lines       | `Service type`, `Pick-up`, `Drop-off`, `Passengers`, `Pick-up at`, `Return at`, place IDs                                                                                                                 |
| Builder labels     | `City` / `Pick-up / Drop-off`                                                                                                                                                                             |
| Keyword / fallback | `chauffeur` / `Chauffeur`                                                                                                                                                                                 |

There is no `category` field. Drop-off is required when the service type contains `airport`. Empty `dropOffLocation` and `returnDateTime` are omitted by the builder.

Service type values: `Airport Arrival`, `Airport Departure`, `Disposal`, `Self Drive`.

### Airport VIP — `service: "airport_vip"`

Current mapper input:

```ts
{
  airport: string;
  placeId?: string | null;
  serviceStart: Date | null;
  serviceEnd: Date | null;
  serviceType: string;
  counts: { adults: number; children: number; infants: number };
  notes: string;
  travellerIds: string[];
  travellers: { id: string; name: string }[];
}
```

| Item               | Value                                                                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`             | airport                                                                                                                                                             |
| `when`             | service date range                                                                                                                                                  |
| `extra`            | service type                                                                                                                                                        |
| `crmFields`        | `destinationCity`, `travelDate`, `serviceType`, `serviceStartDate`, `serviceEndDate`, `adults`, `children`, `infants`, `category` = guest label; optional `placeId` |
| Remark lines       | `Service type`, `Guests`, `Service start`, `Service end`, `placeId`                                                                                                 |
| Builder labels     | `Airport` / `Service`                                                                                                                                               |
| Keyword / fallback | `vip` / `Airport VIP`                                                                                                                                               |

Service type values: `Arrival`, `Departure`, `Transit`.

### Something Else — `service: "other"`

Current mapper input:

```ts
{
  city: string;
  placeId?: string | null;
  whenStart: Date | null;
  whenEnd: Date | null;
  counts: { adults: number; children: number; infants: number };
  notes: string;
  travellerIds: string[];
  travellers: { id: string; name: string }[];
}
```

| Item               | Value                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| `main`             | city                                                                                                    |
| `when`             | date range                                                                                              |
| `extra`            | none                                                                                                    |
| `crmFields`        | `category` = city, `destinationCity`, `travelDate`, `adults`, `children`, `infants`; optional `placeId` |
| Remark lines       | `Guests`, `From`, `Until`, `placeId`                                                                    |
| Builder labels     | `City` / none                                                                                           |
| Keyword / fallback | `other` / `Other Service`                                                                               |

If notes exist, the builder also sets `enquiryModel.route` to the notes text. Dates for this service are stored only in `travelDate` and `remarks`.

---

## 6. Firestore document shape

Write path:

```text
admins/{adminId}/enquiries/{requestId}
```

`requestId` is stored in `enquiryId`, `customerVisitId`, and `appRequestId`.

```json
{
  "enquiryId": "REQUEST_ID",
  "customerVisitId": "REQUEST_ID",
  "adminId": "ADMIN_ID",
  "branchId": "BRANCH_ID",
  "date": "<Timestamp>",
  "status": true,
  "clientId": "CLIENT_ID",
  "clientName": "Client Name",
  "travellerId": "",
  "customerId": "",
  "travellerIds": [],
  "travellerName": "",
  "name": "Client Name",
  "tagIdList": [],
  "tagModelList": [],
  "reminderDateList": [],
  "serviceIdList": ["SERVICE_ID"],
  "serviceModelList": [{ "serviceId": "SERVICE_ID", "serviceName": "HOTEL BOOKING" }],
  "source": "client_app",
  "createdByType": "client",
  "createdById": "CLIENT_ID",
  "createdByName": "Client Name",
  "appRequestId": "REQUEST_ID",
  "enquiryModel": {
    "status": 0,
    "interestIndex": 2,
    "remind": true,
    "date": "<Timestamp>",
    "endDate": "<Timestamp>",
    "endRemarks": "",
    "serviceId": "SERVICE_ID",
    "serviceName": "HOTEL BOOKING",
    "remarks": "City: Miami\nWhen: 14 February 2027 – 16 February 2027\nRooms: 1 Room\nGuests: 1 Adult\n...",
    "appCategory": "hotel",
    "destinationCity": "Miami",
    "travelDate": "14 February 2027 – 16 February 2027",
    "additionalNotes": "Late check-in",
    "route": "1 Room",
    "checkInDate": "2027-02-14",
    "checkOutDate": "2027-02-16",
    "adults": 1,
    "children": 0,
    "infants": 0,
    "roomCount": 1,
    "category": "1 Adult",
    "updateLogs": [
      {
        "date": "<Timestamp>",
        "staffId": "",
        "staffName": "Client Name",
        "action": "CREATED_FROM_APP",
        "remarks": "Service request submitted from Client App",
        "changes": ["category=hotel", "travellers=", "serviceName=HOTEL BOOKING"]
      }
    ]
  }
}
```

Rules copied from the current builder:

- `name` is traveller names, else the client name. Current wizards send no named travellers, so `name` is the client name.
- `additionalNotes` may be `""`.
- If no service matches, `serviceIdList` is `[]` and `serviceModelList` is `[{ "serviceId": "", "serviceName": "<fallback>" }]`.
- `updateLogs[].staffName` is the client name, else `"Client App"`.
- Never write `endStaffId`, `endStaffName`, `saleId`, or a Sold status.
- Use a real timestamp inside `updateLogs`. Server timestamps are not allowed inside arrays.
- Current app write is `setDoc` with merge. The target function should create by `requestId` and return the existing document on same-client retry.

Hotel example remarks from the live mapper:

```text
City: Miami
When: 14 February 2027 – 16 February 2027
Rooms: 1 Room
Guests: 1 Adult
Rooms: 1 Room
Preferred hotel: Aman
preferredHotelBrandId: BRAND_ID
Check-in: 2027-02-14
Check-out: 2027-02-16
placeId: GOOGLE_PLACE_ID
Notes: Late check-in
```

Some labels appear twice because the base summary and the service-specific remark lines both include them.

---

## 7. CRM service catalog

Read from staging Firestore:

```text
project: debug-godwit-3bd83
path:    admins/11EzdfcBKxrLQGULPBfY/services
```

That staging project currently has one admin document. On these service documents, `serviceId` equals the document ID. `status` is a boolean: `true` is active, `false` is inactive.

The current app skips a service only when `status === false`. It then takes the **first** remaining document whose `serviceName` contains the keyword, case-insensitive. Document order is Firestore document-ID order.

### Catalog row for each app service

| App service    | Intended catalog `serviceName` | `serviceId` / document ID | Active |
| -------------- | ------------------------------ | ------------------------- | ------ |
| Hotel          | `HOTEL BOOKING`                | `40bgusISd0WuHIXWXKgg`    | yes    |
| Flight         | `AIR`                          | `FnqEYMQODAuumm8iWY3F`    | yes    |
| Private Jet    | `PRIVATE JET`                  | `NDtUmNt81UX4gKbtq2Tr`    | no     |
| Villa          | no Villa or Other service      | —                         | —      |
| Yacht          | `Yacht`                        | `xuxKG0Gs7GAV0RssZ7S2`    | no     |
| Chauffeur      | `CHAUFFEUR DRIVEN SERVICE`     | `4H4yWTzBUm0ULeRSw261`    | yes    |
| Airport VIP    | `AIRPORT VIP MEET AND GREET`   | `69oAU2B36AsVrME3PAQC`    | yes    |
| Something Else | no Other service               | —                         | —      |

### What the current keyword lookup actually writes

| App service    | Keyword       | First active match today                | `serviceId` written    | `serviceName` written        |
| -------------- | ------------- | --------------------------------------- | ---------------------- | ---------------------------- |
| Hotel          | `hotel`       | `HOTEL BOOKING`                         | `40bgusISd0WuHIXWXKgg` | `HOTEL BOOKING`              |
| Flight         | `air`         | `AIRPORT VIP MEET AND GREET`            | `69oAU2B36AsVrME3PAQC` | `AIRPORT VIP MEET AND GREET` |
| Private Jet    | `private jet` | none, because `PRIVATE JET` is inactive | `""`                   | `Private Jet`                |
| Villa          | `other`       | none                                    | `""`                   | `Other Service`              |
| Yacht          | `yacht`       | none, because `Yacht` is inactive       | `""`                   | `Yacht`                      |
| Chauffeur      | `chauffeur`   | `CHAUFFEUR DRIVEN SERVICE`              | `4H4yWTzBUm0ULeRSw261` | `CHAUFFEUR DRIVEN SERVICE`   |
| Airport VIP    | `vip`         | `AIRPORT VIP MEET AND GREET`            | `69oAU2B36AsVrME3PAQC` | `AIRPORT VIP MEET AND GREET` |
| Something Else | `other`       | none                                    | `""`                   | `Other Service`              |

Flight is the ambiguous keyword. Active names containing `air`, in document-ID order:

1. `AIRPORT VIP MEET AND GREET` — `69oAU2B36AsVrME3PAQC`
2. `AIR` — `FnqEYMQODAuumm8iWY3F`
3. `AIR REISSUE` — `SnVegW6k82MLBKL1vMt7`
4. `AIR EXTRAS` — `U1X3Zs8pj1ANE89Z8VuM`

Because `AIRPORT VIP MEET AND GREET` comes first, a Flight request currently attaches the Airport VIP service.

Other active hotel-like names the current lookup does not pick first:

- `HOTEL EXTRAS` — `MMiNVm5WhYfjFQMTQN1L`
- `HOTEL ROOM EXTENSION` — `cpKJkfdI8W7WMm0nhjGY`

Production catalog IDs were not read. Do not copy these staging IDs into production.

If the function copies the current substring lookup, it will reproduce the Flight mismatch and the empty IDs for Private Jet, Villa, Yacht, and Something Else. Mapping each app service to an explicit `serviceId` would remove that ambiguity. That is a product decision, not a change already made in the app.

---

## 8. Website

The authenticated website enquiry form does **not** exist yet.

Website project checked:

```text
/home/anmol/Documents/Godwit-brand-website-him/brand-hub-sparkle
```

`src/components/site/BecomeClient.tsx` is a public onboarding form. It sends name, WhatsApp, email, and booking preferences through EmailJS or WhatsApp. It does not write `admins/{adminId}/enquiries`.

The public booking drawer is a different lead form. Until an authenticated website enquiry form exists, Phase 6 should connect the mobile app first. A website caller can be added later with the same four callable fields.

---

## 9. Timezone

The live mobile app does **not** send `tzOffsetMinutes`.

There is no `getTimezoneOffset()` call and no `tzOffsetMinutes` field in the mobile project.

Current date handling:

- Structured dates are local calendar dates: `yyyy-MM-dd`
- Chauffeur datetimes are local wall time: `yyyy-MM-dd'T'HH:mm`
- Display labels use local `d MMMM yyyy` and `h:mm a`
- No timezone offset is attached

If the callable requires the JavaScript convention, the client would compute:

```ts
const tzOffsetMinutes = new Date().getTimezoneOffset();
```

That value is minutes **behind** UTC. India Standard Time is `-330`. The app does not send this today. When the app is connected to the callable, it will need to add this field. The server should still reject clearly past dates and treat the offset as a helper, because the caller can change it.

---

## 10. Current behaviour the function should preserve or decide

Preserve unless CRM explicitly asks for a change:

1. One enquiry document per request, in `admins/{adminId}/enquiries/{enquiryId}`.
2. The current `enquiryModel` keys and remark labels from the eight mappers.
3. Empty traveller arrays.
4. Villa child ages are not saved.
5. Chauffeur has no `category`.
6. Something Else dates stay in `travelDate` and `remarks`.
7. Lookup failure for branch or services does not block submission.
8. `source: "client_app"` and `createdByType: "client"` for app submissions.

Decide before implementation, because copying today’s app blindly will keep these gaps:

1. Flight keyword `air` currently matches Airport VIP.
2. Private Jet and Yacht catalog rows exist but are inactive, so the app writes an empty `serviceId`.
3. Villa and Something Else look for `other`, and staging has no matching service.
4. The live app generates a new enquiry ID on every Send, so a retry can create a second document.
5. Client name on the live write comes from the local profile. The function should use `clients/{clientId}.name`.
6. `tzOffsetMinutes` is required by the callable contract and is not sent today.
7. Website `source` is undefined because the website does not submit enquiries yet.

---

## 11. Collections the function uses

| Path                                     | Function use                                    |
| ---------------------------------------- | ----------------------------------------------- |
| `app_users/{uid}`                        | Read `role`, `status`, `adminId`, `clientId`    |
| `admins/{adminId}/clients/{clientId}`    | Read `name`                                     |
| `admins/{adminId}/branch/{branchId}`     | Read first document ID                          |
| `admins/{adminId}/services/{docId}`      | Read `status`, `serviceName`, `serviceId`, `id` |
| `admins/{adminId}/enquiries/{enquiryId}` | Create                                          |

Not used by this function:

- `client_app_map/{clientId}`
- `app_provisioning_logs/{logId}`
- `admins/{adminId}/clients/{clientId}/sales/{saleId}`
- `admins/{adminId}/conversations/{clientId}`
- `masterData/hotelBrands/items/{brandId}` — the app keeps reading this while filling the Hotel form
- `masterData/airlines/items/{airlineId}` — the app keeps reading this while filling the Flight form
- Direct hotel booking collections

The function should not write sales, conversations, or per-service collections.

---

## 12. Items to confirm before release

1. Deployed region of the existing client-app functions. The mobile app defaults to `us-central1` through `EXPO_PUBLIC_FIREBASE_FUNCTIONS_REGION`. The `client-app-auth` callables in source do not set a region. Confirm the deployed region in Firebase Console.
2. Whether service lookup should keep substring matching or switch to explicit service IDs.
3. Whether inactive Private Jet and Yacht rows should stay unmatched.
4. Whether Villa and Something Else should keep the Other fallback.
5. Whether App Check and rate limiting are required.
6. Production service catalog IDs on `godwittravel-ec131`. This handoff lists staging IDs only.
7. Website `source` value, once an authenticated website enquiry form exists.

After the function is deployed to staging, the app change is limited to replacing the `setDoc` in `submitServiceRequestToCrmEnquiry()` with the callable, generating `requestId` once, sending `tzOffsetMinutes`, and showing `serviceName` from the response. The collection and document shape stay the same.
