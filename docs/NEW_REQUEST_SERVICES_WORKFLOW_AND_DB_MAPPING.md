# New Request Forms — Service Workflow and Firebase Mapping

This document describes the current implementation of the eight **New Request** services in the Godwit mobile app: Hotel, Flight, Private Jet, Villa, Yacht, Chauffeur, Airport VIP, and Something Else.

All eight services write to **one Firestore collection**:

```text
admins/{adminId}/enquiries/{enquiryId}
```

There is no separate collection per service. The service is identified by `enquiryModel.appCategory`, together with the resolved CRM `serviceId` and `serviceName`. Submitting a request creates an enquiry for the Godwit team; it does not create a booking, sale, or payment.

This document covers the active `*RequestWizard.tsx` screens. The older `*RequestForm.tsx` files in the same folders are legacy and are not opened by the current request screens. Direct hotel booking (`src/features/hotel-booking/`) is a separate flow.

---

## Contents

1. [Service Overview](#1-service-overview)
2. [Common User Workflow](#2-common-user-workflow)
3. [Data Read While Filling the Form](#3-data-read-while-filling-the-form)
4. [Submission Workflow](#4-submission-workflow)
5. [Common Firestore Document](#5-common-firestore-document)
6. [Service-Specific Fields and Mappings](#6-service-specific-fields-and-mappings)
7. [Example Firestore Document](#7-example-firestore-document)
8. [After Submission](#8-after-submission)
9. [Implementation Notes and Gaps](#9-implementation-notes-and-gaps)
10. [Source Files](#10-source-files)

---

## 1. Service Overview

| Service        | UI ID           | `enquiryModel.appCategory` | Steps                                 | CRM service keyword | Fallback `serviceName` |
| -------------- | --------------- | -------------------------- | ------------------------------------- | ------------------- | ---------------------- |
| Hotel          | `hotel`         | `hotel`                    | Stay → Travellers → Notes → Review    | `hotel`             | `Hotel Booking`        |
| Flight         | `flight`        | `flight`                   | Trip → Travellers → Notes → Review    | `air`               | `AIR`                  |
| Private Jet    | `privateJet`    | `private_jet`              | Trip → Travellers → Notes → Review    | `private jet`       | `Private Jet`          |
| Villa          | `villa`         | `villa`                    | Stay → Travellers → Notes → Review    | `other`             | `Other Service`        |
| Yacht          | `yacht`         | `yacht`                    | Charter → Guests → Notes → Review     | `yacht`             | `Yacht`                |
| Chauffeur      | `chauffeur`     | `car_chauffeur`            | Trip → Passengers → Notes → Review    | `chauffeur`         | `Chauffeur`            |
| Airport VIP    | `airportVip`    | `airport_vip`              | Service → Travellers → Notes → Review | `vip`               | `Airport VIP`          |
| Something Else | `somethingElse` | `other`                    | Details → Travellers → Notes → Review | `other`             | `Other Service`        |

The UI catalog is static (`src/features/requests/data/requestServices.ts`). The CRM service lookup is defined in `src/lib/firebase/enquiries/serviceMap.ts`.

---

## 2. Common User Workflow

```mermaid
flowchart TD
    A[Footer + Request] --> B[RequestsScreen: What Can We Arrange?]
    B --> C[Select one of 8 services]
    C --> D[Step 1: Service details]
    D -->|Continue: validate| E[Step 2: Travellers / Passengers / Guests]
    E -->|Continue| F[Step 3: Notes and quick-add chips]
    F -->|Continue| G[Step 4: Review]
    G -->|Edit| D
    G -->|Send to Godwit| H[Map form to AppRequest]
    H --> I[Read branch and services]
    I --> J[Write admins/adminId/enquiries/enquiryId]
    J -->|Success| K[Request Sent to Godwit]
    J -->|Failure| L[Show error alert; keep form data]
    K --> B
```

1. **Open the service list.** The center **+ Request** button opens `RequestsScreen` (`MainTabScreen`), which is also available at the `/requests` route. It shows a grid of eight services.
2. **Select a service.** `RequestsScreen` renders the matching `*RequestScreen`, which renders that service's `*RequestWizard`. The wizard hides the app header and bottom navigation and shows its own header with step progress.
3. **Step 1 — Service details.** The user fills in the service-specific fields. **Continue** validates this step. If validation fails, errors appear under the fields and the user stays on the step.
4. **Step 2 — Party size.** The user sets travellers, passengers, or guests. This step can be skipped because it has defaults. If the party is empty, the app restores a minimum of one adult or one passenger/guest.
5. **Step 3 — Notes.** Free-text notes and service-specific quick-add chips. Optional for every service.
6. **Step 4 — Review.** Shows the summary. The user can edit a section or tap **Send to Godwit**. The Review step is disabled until Step 1 is valid. The footer summary also opens a preview sheet at any step.
7. **Submit.** Only the final **Send to Godwit** action writes to Firestore. Before that, form data exists only in local React state; there is no saved draft.
8. **Success.** The app shows `RequestSuccessView` with the Firestore enquiry ID as the reference. Both **View Request** and **New Request** return to the service selection grid.

**Back and close.** Android back and the header **Back** button go to the previous step. On the first step, back closes the wizard; the **✕** button closes it from any step. Currently only the Hotel wizard passes `hasUnsavedChanges`, so only Hotel asks the user to confirm discarding unsaved input.

### Shared validation

| Rule             | Behavior                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Required text    | Must be non-empty and at least 2 characters after trimming, unless the field specifies a minimum of 1 (for example, service type or cabin class).                                                      |
| Required dates   | Must be today or later.                                                                                                                                                                                |
| Date ranges      | The calendar lets the user pick a start date and then a later end date. Tapping the same day as the start restarts the selection. The validator itself accepts an end date on or after the start date. |
| Date-time        | Chauffeur pick-up must not be in the past (one-minute tolerance).                                                                                                                                      |
| Final submission | The shared submit code checks the session, that the main field is non-empty, and that the category is supported. The Review step does not rerun the full Step 1 validation.                            |

### Shared traveller and notes fields

| UI field                     | Used by                                           | Default and limits    | Firestore field                                                               |
| ---------------------------- | ------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------- |
| Adults (ages 15+)            | Hotel, Flight, Villa, Airport VIP, Something Else | Default 1; range 1–20 | `enquiryModel.adults`                                                         |
| Children (ages 2–14)         | Same five services                                | Default 0; range 0–20 | `enquiryModel.children`                                                       |
| Infants (under 2)            | Same five services                                | Default 0; range 0–20 | `enquiryModel.infants`                                                        |
| Single passenger/guest count | Private Jet, Chauffeur, Yacht                     | Default 1             | `enquiryModel.passengers` or `enquiryModel.guests`                            |
| Notes + quick-add chips      | All services                                      | Empty, optional       | `enquiryModel.additionalNotes`, and a `Notes:` line in `enquiryModel.remarks` |

Notes are combined as trimmed free text followed by the selected chips, joined with `. ` (for example, `Late arrival. Adjoining rooms. Dietary needs`). Chips are not stored as a separate array. The review screen displays the same values separated by commas.

The current wizards do **not** load or select saved travellers. Every wizard submits `travellerIds: []` and `travellers: []`; only party counts are saved.

### Date and time formats

| Format                | Example                   | Used for                                                               |
| --------------------- | ------------------------- | ---------------------------------------------------------------------- |
| `yyyy-MM-dd`          | `2027-02-14`              | Structured date fields such as `checkInDate`, `departureDate`          |
| `yyyy-MM-dd'T'HH:mm`  | `2027-02-14T10:30`        | Chauffeur `pickUpDateTime`, `returnDateTime` (local time, no timezone) |
| `d MMMM yyyy`         | `14 February 2027`        | Display text in `travelDate`                                           |
| `h:mm a`              | `10:30 AM`                | Private Jet departure time, Yacht duration                             |
| Firestore `Timestamp` | Client time at submission | Document creation and audit timestamps                                 |

---

## 3. Data Read While Filling the Form

| Source                                                                              | Operation                                                                                                                   | Used by                                                       | Fields read                                                                                                                           |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Local active client profile (memory + AsyncStorage `godwit.activeClientProfile.v1`) | Read at submission                                                                                                          | All services                                                  | `adminId`, `clientId`, `name`                                                                                                         |
| `admins/{adminId}/clients/{clientId}`                                               | Indirect; the profile screen can refresh the local profile from this document. The request form does not query it directly. | All services                                                  | Client identity and display name                                                                                                      |
| Google Places API (New), not Firestore                                              | `POST https://places.googleapis.com/v1/places:autocomplete`                                                                 | All services                                                  | `placePrediction.placeId` (or `place`), `structuredFormat.mainText`, `structuredFormat.secondaryText`, `text`                         |
| `masterData/hotelBrands/items/{brandId}`                                            | Firestore read                                                                                                              | Hotel                                                         | Document ID, `name` → `brandName` → `label` → `title`; `monogram` → `code` → `abbr`; `isActive`, `active`, `status`                   |
| `masterData/airlines/items/{airlineId}`                                             | Firestore read                                                                                                              | Flight                                                        | Document ID, `code` → `iata` → `iataCode`; `name` → `airlineName` → `label` → `title`; `cabinClasses`; `status`, `active`, `isActive` |
| `admins/{adminId}/branch/{branchId}`                                                | Firestore read at submission                                                                                                | All services                                                  | Document ID of the first branch returned                                                                                              |
| `admins/{adminId}/services/{docId}`                                                 | Firestore read at submission                                                                                                | All services                                                  | `status`, `serviceName`, `serviceId`, `id`                                                                                            |
| Static app code                                                                     | No database call                                                                                                            | Flight, Private Jet, Yacht, Chauffeur, Airport VIP, all notes | Trip types, fallback cabin classes, yacht charter types, chauffeur and VIP service types, note chips                                  |

The arrows above show fallback order: the first non-empty value is used.

### Google Places

- Implemented in `src/lib/places/googlePlacesAutocomplete.ts` and used by `PlaceSearchSheet`.
- Starts after at least 2 characters, with a 300 ms debounce. Sends `input`, `languageCode: "en"`, and `includedPrimaryTypes`.
- Filters: `(cities)` for cities and destinations, `airport` for airports, and no type filter (`geocode`) for chauffeur pick-up and drop-off addresses.
- Selecting a suggestion stores its `mainText` and Google place ID.
- The user can choose **Use “…”** to enter text manually. In that case the text is saved and the place ID is omitted.
- If the Places API key is missing or the request fails, manual entry still works.

### Hotel and airline master data

- Both catalogs are global (`masterData/...`), not scoped under `admins/{adminId}`.
- Queries are ordered by `name` ascending. Quick select loads the first 5 documents; the search sheet loads 40 per page.
- Search uses a case-sensitive Firestore prefix match on `name`, debounced by 280 ms.
- Inactive records are filtered out on the client after the query. Because of this, a page can show fewer items than the requested page size.
- Hotel brands are inactive when `isActive === false`, `active === false`, or `status === "inactive"`. Airlines are inactive under the same conditions, and also when `status === false`.
- React Query caches these reads for 5 minutes. Airlines are also kept in an in-memory cache, which `getCabinClasses()` checks before reading the airline document.
- `cabinClasses` entries may be strings or objects containing `label`, `name`, or `id`.

---

## 4. Submission Workflow

```text
Service wizard (local form state)
  → map<Service>FormToAppRequest()          service-specific mapper
  → AppRequest                              common intermediate object
  → useSubmitServiceRequest.submitRequest() session + duplicate-tap guard
  → submitServiceRequestToCrmEnquiry()
       ├─ read admins/{adminId}/branch
       ├─ read admins/{adminId}/services
       ├─ buildEnquiryDocument()
       └─ setDoc(admins/{adminId}/enquiries/{enquiryId}, payload, { merge: true })
```

1. **Map the form.** Each service converts its form into an `AppRequest` with `category`, `main`, `when`, `extra`, `notes`, `travellerIds`, `travellers`, `remarkLines`, and `crmFields`.
2. **Check the session.** `useSubmitServiceRequest()` reads the active client profile. If `adminId` or `clientId` is missing, it shows **Sign in required** and stops. If `main` is empty, it shows **Missing details**.
3. **Generate the ID.** Firestore generates a new enquiry document ID locally. The same ID is stored in `enquiryId`, `customerVisitId`, and `appRequestId`.
4. **Resolve the branch.** Reads one document from `admins/{adminId}/branch` (`limit(1)`, no ordering) and uses its document ID. If none exists or the read fails, `branchId` is `"default"`.
5. **Resolve the CRM service.** Reads all documents from `admins/{adminId}/services`, skips documents where `status === false`, and takes the first whose `serviceName` contains the service keyword (case-insensitive substring). It stores `serviceId` (or `id` if `serviceId` is empty) and `serviceName`. If nothing matches or the read fails, `serviceId` is `""` and `serviceName` is the fallback from the overview table. These lookup failures do not block submission.
6. **Build the document.** `buildEnquiryDocument()` starts with the base fields from `SERVICE_MAP`, then merges the service's `crmFields` into `enquiryModel`. Later values overwrite earlier ones. Strings are trimmed; empty strings and non-finite numbers from `crmFields` are not copied. Numeric zero is kept.
7. **Remove conversion fields.** The writer deletes `endStaffId`, `endStaffName`, and `saleId` from the top level and from `enquiryModel`, and forces `enquiryModel.status = 0`.
8. **Write.** Direct client-side Firestore `setDoc(..., { merge: true })`. No Cloud Function or REST endpoint is involved.
9. **Retry and errors.** Transient Firestore errors are retried up to 4 attempts total, with exponential backoff starting at 400 ms, reusing the same document ID. If the write still fails, the app shows **Couldn’t send** (permission, connection, missing session, or generic message) and keeps the entered data. A manual resubmission generates a new ID. An in-flight guard ignores repeated taps while a submission is running.

### How `enquiryModel.remarks` is built

`remarks` is a newline-separated text summary:

```text
<service main label>: <main>
When: <display date or date range>
<service extra label>: <extra>        (if present)
<service-specific detail lines>
Notes: <notes and selected chips>     (if present)
```

| Service        | Main label    | Extra label          |
| -------------- | ------------- | -------------------- |
| Hotel          | `City`        | `Rooms`              |
| Flight         | `Route`       | `Cabin`              |
| Private Jet    | `Route`       | `Passengers`         |
| Villa          | `Destination` | `Bedrooms`           |
| Yacht          | `Destination` | `Guests`             |
| Chauffeur      | `City`        | `Pick-up / Drop-off` |
| Airport VIP    | `Airport`     | `Service`            |
| Something Else | `City`        | None                 |

---

## 5. Common Firestore Document

**Path:** `admins/{adminId}/enquiries/{enquiryId}`

### Top-level fields

| Firestore field    | Type             | Value written by the current wizards                    |
| ------------------ | ---------------- | ------------------------------------------------------- |
| `enquiryId`        | string           | Generated Firestore document ID                         |
| `customerVisitId`  | string           | Same as `enquiryId`                                     |
| `appRequestId`     | string           | Same as `enquiryId`; shown to the user as the reference |
| `adminId`          | string           | Active profile `adminId`                                |
| `branchId`         | string           | Resolved branch document ID, or `"default"`             |
| `date`             | Timestamp        | `Timestamp.now()` from the client                       |
| `status`           | boolean          | `true` (record is active)                               |
| `clientId`         | string           | Active profile `clientId`                               |
| `clientName`       | string           | Active profile `name`, or `""`                          |
| `travellerId`      | string           | `""` (no named traveller selected)                      |
| `customerId`       | string           | `""`                                                    |
| `travellerIds`     | string[]         | `[]`                                                    |
| `travellerName`    | string           | `""`                                                    |
| `name`             | string           | Falls back to `clientName`                              |
| `tagIdList`        | array            | `[]`                                                    |
| `tagModelList`     | array            | `[]`                                                    |
| `reminderDateList` | array            | `[]`                                                    |
| `serviceIdList`    | string[]         | `[serviceId]`, or `[]` if no service ID was resolved    |
| `serviceModelList` | array of objects | `[{ serviceId, serviceName }]`, always one entry        |
| `source`           | string           | `"client_app"`                                          |
| `createdByType`    | string           | `"client"`                                              |
| `createdById`      | string           | Active profile `clientId`                               |
| `createdByName`    | string           | Active profile `name`, or `""`                          |
| `enquiryModel`     | object           | Service and enquiry details below                       |

### Common `enquiryModel` fields

| Firestore field                | Type      | Value written                                                                                                                                                               |
| ------------------------------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enquiryModel.status`          | number    | `0` = Open                                                                                                                                                                  |
| `enquiryModel.interestIndex`   | number    | `2` = High                                                                                                                                                                  |
| `enquiryModel.remind`          | boolean   | `true`                                                                                                                                                                      |
| `enquiryModel.date`            | Timestamp | Submission time                                                                                                                                                             |
| `enquiryModel.endDate`         | Timestamp | Submission time (initial value; not the travel end date)                                                                                                                    |
| `enquiryModel.endRemarks`      | string    | `""`                                                                                                                                                                        |
| `enquiryModel.serviceId`       | string    | Resolved CRM service ID, or `""`                                                                                                                                            |
| `enquiryModel.serviceName`     | string    | Resolved CRM service name, or fallback                                                                                                                                      |
| `enquiryModel.appCategory`     | string    | Service category from the overview                                                                                                                                          |
| `enquiryModel.travelDate`      | string    | Human-readable date, date range, or date-time                                                                                                                               |
| `enquiryModel.additionalNotes` | string    | Combined notes and chips, or `""`                                                                                                                                           |
| `enquiryModel.remarks`         | string    | Full text summary                                                                                                                                                           |
| `enquiryModel.updateLogs`      | array     | One entry: `{ date, staffId: "", staffName: clientName or "Client App", action: "CREATED_FROM_APP", remarks: "Service request submitted from Client App", changes: [...] }` |

The `changes` array contains `category=<appCategory>`, `travellers=<traveller IDs>`, and `serviceName=<serviceName>`.

The app never writes `endStaffId`, `endStaffName`, `saleId`, or a Sold status.

---

## 6. Service-Specific Fields and Mappings

In the tables below, every Firestore field is inside `admins/{adminId}/enquiries/{enquiryId}`. Fields marked **optional** are omitted when the user does not provide them, unless stated otherwise. Every service also writes the common fields from section 5.

### 6.1 Hotel

- **Screen:** `src/features/requests/hotel/components/HotelRequestWizard.tsx`
- **Mapper:** `src/features/requests/hotel/mapHotelFormToAppRequest.ts`
- **Workflow:** Stay → Travellers → Notes → Review → Send to Godwit

| Step       | UI field                  | Requirement / default             | Data source                                             | Firestore field(s)                                                                                   |
| ---------- | ------------------------- | --------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Stay       | City                      | Required                          | Google Places `(cities)` or manual                      | `enquiryModel.destinationCity`; `enquiryModel.placeId`                                               |
| Stay       | Check-in                  | Required                          | Calendar                                                | `enquiryModel.checkInDate`; part of `enquiryModel.travelDate`                                        |
| Stay       | Check-out                 | Required                          | Calendar                                                | `enquiryModel.checkOutDate`; part of `enquiryModel.travelDate`                                       |
| Stay       | Preferred hotel           | Optional; default "No preference" | `masterData/hotelBrands/items` (quick select or search) | `enquiryModel.preferredHotel` (brand name); `enquiryModel.preferredHotelBrandId` (brand document ID) |
| Stay       | Number of rooms           | Required; default 1; range 1–20   | Stepper                                                 | `enquiryModel.roomCount`; `enquiryModel.route` as text, e.g. `"2 Rooms"`                             |
| Travellers | Adults, children, infants | Default 1 / 0 / 0                 | Steppers                                                | `enquiryModel.adults`, `children`, `infants`; `enquiryModel.category` as guest text                  |
| Notes      | Notes and chips           | Optional                          | Free text + static chips                                | `enquiryModel.additionalNotes`, `enquiryModel.remarks`                                               |

- **Note chips:** Late check-in, Ski-in/ski-out, Adjoining rooms, Anniversary, Dietary needs, Airport transfer.
- **Additional remark lines:** Guests, Rooms, Preferred hotel, `preferredHotelBrandId`, Check-in, Check-out, `placeId`.
- The number of nights is calculated for display only and is not stored as its own field.

### 6.2 Flight

- **Screen:** `src/features/requests/flight/components/FlightRequestWizard.tsx`
- **Mapper:** `src/features/requests/flight/mapFlightFormToAppRequest.ts`
- **Workflow:** Trip → Travellers → Notes → Review → Send to Godwit

| Step       | UI field                  | Requirement / default                                      | Data source                                                                                   | Firestore field(s)                                                                                                               |
| ---------- | ------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Trip       | Trip type                 | Required; default Round Trip. Options: One Way, Round Trip | Static list                                                                                   | `enquiryModel.tripType` (`"One Way"` or `"Round Trip"`)                                                                          |
| Trip       | Flying from               | Required                                                   | Google Places `airport` or manual                                                             | `enquiryModel.flyingFrom`; `enquiryModel.fromPlaceId`                                                                            |
| Trip       | Flying to                 | Required; must differ from Flying from                     | Google Places `airport` or manual                                                             | `enquiryModel.flyingTo`; `enquiryModel.toPlaceId`                                                                                |
| Trip       | Departure date            | Required                                                   | Calendar                                                                                      | `enquiryModel.departureDate`; part of `enquiryModel.travelDate`                                                                  |
| Trip       | Return date               | Required for Round Trip; hidden and cleared for One Way    | Calendar                                                                                      | `enquiryModel.returnDate` (round trip only); part of `enquiryModel.travelDate`                                                   |
| Trip       | Preferred airline         | Optional                                                   | `masterData/airlines/items` (quick select or search)                                          | `enquiryModel.preferredAirline` (e.g. `"EK — Emirates"`); `enquiryModel.preferredAirlineId`; `enquiryModel.preferredAirlineCode` |
| Trip       | Cabin class               | Required; default Business                                 | Selected airline's `cabinClasses`, otherwise static Economy, Premium Economy, Business, First | `enquiryModel.cabinClass`                                                                                                        |
| Travellers | Adults, children, infants | Default 1 / 0 / 0                                          | Steppers                                                                                      | `enquiryModel.adults`, `children`, `infants`; `enquiryModel.category` as guest text                                              |
| Notes      | Notes and chips           | Optional                                                   | Free text + static chips                                                                      | `enquiryModel.additionalNotes`, `enquiryModel.remarks`                                                                           |

- **Derived field:** `enquiryModel.route` = `"<flyingFrom> → <flyingTo>"`.
- If the selected airline does not offer the current cabin class, the app switches to that airline's first cabin class.
- **Note chips:** Window seat, Extra legroom, Special meal, Lounge access, Fast track, Assistive needs.
- **Additional remark lines:** Trip type, Guests, Cabin, Preferred airline, `preferredAirlineId`, `preferredAirlineCode`, Departure, Return, `fromPlaceId`, `toPlaceId`.

### 6.3 Private Jet

- **Screen:** `src/features/requests/private-jet/components/PrivateJetRequestWizard.tsx`
- **Mapper:** `src/features/requests/private-jet/mapPrivateJetFormToAppRequest.ts`
- **Workflow:** Trip → Travellers → Notes → Review → Send to Godwit

| Step       | UI field        | Requirement / default                                   | Data source                       | Firestore field(s)                                                                                |
| ---------- | --------------- | ------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------- |
| Trip       | Trip type       | Required; default One Way. Options: One Way, Round Trip | Static list                       | `enquiryModel.tripType` (`"One Way"` or `"Round Trip"`)                                           |
| Trip       | Flying from     | Required                                                | Google Places `airport` or manual | `enquiryModel.flyingFrom`; `enquiryModel.fromPlaceId`                                             |
| Trip       | Flying to       | Required; must differ from Flying from                  | Google Places `airport` or manual | `enquiryModel.flyingTo`; `enquiryModel.toPlaceId`                                                 |
| Trip       | Departure date  | Required                                                | Calendar                          | `enquiryModel.departureDate`; part of `enquiryModel.travelDate`                                   |
| Trip       | Return date     | Required for Round Trip                                 | Calendar                          | `enquiryModel.returnDate` (round trip only); part of `enquiryModel.travelDate`                    |
| Trip       | Departure time  | Optional preferred local time                           | Time picker                       | `enquiryModel.departureTime` (e.g. `"10:00 AM"`); appended to `enquiryModel.travelDate` after `·` |
| Travellers | Passengers      | Default 1; range 1–20                                   | Stepper                           | `enquiryModel.passengers`; `enquiryModel.category` as text, e.g. `"2 Passengers"`                 |
| Notes      | Notes and chips | Optional                                                | Free text + static chips          | `enquiryModel.additionalNotes`, `enquiryModel.remarks`                                            |

- **Derived field:** `enquiryModel.route` = `"<flyingFrom> → <flyingTo>"`.
- No aircraft catalog is read from Firestore.
- **Note chips:** Catering, Ground transfer, Pet onboard, Wi‑Fi, Flexible timing.
- **Additional remark lines:** Trip type, Passengers, Departure, Departure time, Return, `fromPlaceId`, `toPlaceId`.

### 6.4 Villa

- **Screen:** `src/features/requests/villa/components/VillaRequestWizard.tsx`
- **Mapper:** `src/features/requests/villa/mapVillaFormToAppRequest.ts`
- **Workflow:** Stay → Travellers → Notes → Review → Send to Godwit

| Step       | UI field                  | Requirement / default                          | Data source                        | Firestore field(s)                                                              |
| ---------- | ------------------------- | ---------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------- |
| Stay       | Destination               | Required                                       | Google Places `(cities)` or manual | `enquiryModel.destinationCity`; `enquiryModel.category`; `enquiryModel.placeId` |
| Stay       | Check-in                  | Required                                       | Calendar                           | `enquiryModel.checkInDate`; part of `enquiryModel.travelDate`                   |
| Stay       | Check-out                 | Required                                       | Calendar                           | `enquiryModel.checkOutDate`; part of `enquiryModel.travelDate`                  |
| Stay       | Bedrooms                  | Required; default 5; range 1–20                | Stepper                            | `enquiryModel.bedrooms`; `enquiryModel.route` as text, e.g. `"5 Bedrooms"`      |
| Travellers | Adults, children, infants | Default 1 / 0 / 0                              | Steppers                           | `enquiryModel.adults`, `children`, `infants`                                    |
| Travellers | Child ages                | Shown for each child; ages 2–14; defaults to 7 | Local state only                   | **Not saved to Firestore**                                                      |
| Notes      | Notes and chips           | Optional                                       | Free text + static chips           | `enquiryModel.additionalNotes`, `enquiryModel.remarks`                          |

- Villa is matched to the CRM service containing `other`, the same as Something Else. `enquiryModel.appCategory: "villa"` distinguishes it.
- **Note chips:** Private chef, Pool heating, Staffed villa, Near beach, EV charger, Baby equipment.
- **Additional remark lines:** Guests, Bedrooms, Check-in, Check-out, `placeId`.

### 6.5 Yacht

- **Screen:** `src/features/requests/yacht/components/YachtRequestWizard.tsx`
- **Mapper:** `src/features/requests/yacht/mapYachtFormToAppRequest.ts`
- **Workflow:** Charter → Guests → Notes → Review → Send to Godwit

| Step    | UI field        | Requirement / default                               | Data source                        | Firestore field(s)                                                           |
| ------- | --------------- | --------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------- |
| Charter | Destination     | Required                                            | Google Places `(cities)` or manual | `enquiryModel.destinationCity`; `enquiryModel.placeId`                       |
| Charter | Charter start   | Required                                            | Calendar                           | `enquiryModel.charterStartDate`; part of `enquiryModel.travelDate`           |
| Charter | Charter end     | Required                                            | Calendar                           | `enquiryModel.charterEndDate`; part of `enquiryModel.travelDate`             |
| Charter | Charter type    | Required; default Private. Options: Private, Shared | Static list                        | `enquiryModel.charterType` (`"Private"` or `"Shared"`)                       |
| Charter | Duration        | Optional; default Flexible                          | Time picker or Flexible button     | `enquiryModel.duration` (`"Flexible"` or a clock value such as `"10:00 AM"`) |
| Guests  | Guests          | Default 1; range 1–50                               | Stepper                            | `enquiryModel.guests`; `enquiryModel.category` as text, e.g. `"4 Guests"`    |
| Notes   | Notes and chips | Optional                                            | Free text + static chips           | `enquiryModel.additionalNotes`, `enquiryModel.remarks`                       |

- No yacht inventory is read from Firestore.
- **Note chips:** Crewed, Watersports, Chef onboard, Marina berth, Celebration.
- **Additional remark lines:** Charter type, Duration, Guests, Charter start, Charter end, `placeId`.

### 6.6 Chauffeur

- **Screen:** `src/features/requests/chauffeur/components/ChauffeurRequestWizard.tsx`
- **Mapper:** `src/features/requests/chauffeur/mapChauffeurFormToAppRequest.ts`
- **Workflow:** Trip → Passengers → Notes → Review → Send to Godwit

| Step       | UI field             | Requirement / default                                                                                | Data source                                  | Firestore field(s)                                               |
| ---------- | -------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| Trip       | City                 | Required                                                                                             | Google Places `(cities)` or manual           | `enquiryModel.destinationCity`; `enquiryModel.cityPlaceId`       |
| Trip       | Service type         | Required; default Airport Arrival. Options: Airport Arrival, Airport Departure, Disposal, Self Drive | Static list mirroring CRM Instant Sale       | `enquiryModel.serviceType`                                       |
| Trip       | Pick-up              | Required                                                                                             | Google Places address/place search or manual | `enquiryModel.pickUpLocation`; `enquiryModel.pickUpPlaceId`      |
| Trip       | Drop-off             | Required for Airport Arrival and Airport Departure; optional for Disposal and Self Drive             | Google Places address/place search or manual | `enquiryModel.dropOffLocation`; `enquiryModel.dropOffPlaceId`    |
| Trip       | Pick-up date & time  | Required; cannot be in the past                                                                      | Date-time picker                             | `enquiryModel.pickUpDateTime`; part of `enquiryModel.travelDate` |
| Trip       | Return date & time   | Optional; must be on or after pick-up                                                                | Date-time picker                             | `enquiryModel.returnDateTime`; part of `enquiryModel.travelDate` |
| Passengers | Number of passengers | Default 1; range 1–20                                                                                | Stepper                                      | `enquiryModel.passengers`                                        |
| Notes      | Notes and chips      | Optional                                                                                             | Free text + static chips                     | `enquiryModel.additionalNotes`, `enquiryModel.remarks`           |

- **Derived field:** `enquiryModel.route` = `"<pick-up> → <drop-off>"`, or just the pick-up if there is no drop-off.
- No vehicle catalog is read from Firestore.
- **Note chips:** Child seat, Meet & greet, Extra luggage, Quiet ride, Multilingual driver.
- **Additional remark lines:** Service type, Pick-up, Drop-off, Passengers, Pick-up at, Return at, `cityPlaceId`, `pickUpPlaceId`, `dropOffPlaceId`.

### 6.7 Airport VIP

- **Screen:** `src/features/requests/airport-vip/components/AirportVipRequestWizard.tsx`
- **Mapper:** `src/features/requests/airport-vip/mapAirportVipFormToAppRequest.ts`
- **Workflow:** Service → Travellers → Notes → Review → Send to Godwit

| Step       | UI field                  | Requirement / default                                           | Data source                            | Firestore field(s)                                                                  |
| ---------- | ------------------------- | --------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------- |
| Service    | Airport                   | Required                                                        | Google Places `airport` or manual      | `enquiryModel.destinationCity`; `enquiryModel.placeId`                              |
| Service    | Service type              | Required; default Arrival. Options: Arrival, Departure, Transit | Static list mirroring CRM Instant Sale | `enquiryModel.serviceType`                                                          |
| Service    | Service start             | Required                                                        | Calendar                               | `enquiryModel.serviceStartDate`; part of `enquiryModel.travelDate`                  |
| Service    | Service end               | Optional                                                        | Calendar                               | `enquiryModel.serviceEndDate`; if omitted, the start date is saved                  |
| Travellers | Adults, children, infants | Default 1 / 0 / 0                                               | Steppers                               | `enquiryModel.adults`, `children`, `infants`; `enquiryModel.category` as guest text |
| Notes      | Notes and chips           | Optional                                                        | Free text + static chips               | `enquiryModel.additionalNotes`, `enquiryModel.remarks`                              |

- There is no dedicated flight number field; the user can add flight details in Notes.
- **Note chips:** Fast track, Lounge, Baggage assist, Meet on aircraft, Family assistance.
- **Additional remark lines:** Service type, Guests, Service start, Service end, `placeId`.

### 6.8 Something Else

- **Screen:** `src/features/requests/something-else/components/SomethingElseRequestWizard.tsx`
- **Mapper:** `src/features/requests/something-else/mapSomethingElseFormToAppRequest.ts`
- **Workflow:** Details → Travellers → Notes → Review → Send to Godwit

| Step       | UI field                  | Requirement / default | Data source                        | Firestore field(s)                                                                                             |
| ---------- | ------------------------- | --------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Details    | City                      | Required              | Google Places `(cities)` or manual | `enquiryModel.destinationCity`; `enquiryModel.category`; `enquiryModel.placeId`                                |
| Details    | When — from               | Required              | Calendar                           | Part of `enquiryModel.travelDate`; `From:` line in `enquiryModel.remarks`                                      |
| Details    | When — until              | Optional              | Calendar                           | Part of `enquiryModel.travelDate`; `Until:` line in `enquiryModel.remarks`. If omitted, the start date is used |
| Travellers | Adults, children, infants | Default 1 / 0 / 0     | Steppers                           | `enquiryModel.adults`, `children`, `infants`                                                                   |
| Notes      | Notes and chips           | Optional              | Free text + static chips           | `enquiryModel.additionalNotes`; `enquiryModel.route`; `enquiryModel.remarks`                                   |

- This service has no dedicated start/end date fields in `enquiryModel`. The dates are stored in `travelDate` and `remarks`.
- `enquiryModel.route` is written only when notes or chips are present.
- **Note chips:** Dining, Tickets, Experience, Gift, Other. These chips are the only way to categorize the custom request.
- **Additional remark lines:** Guests, From, Until, `placeId`.

---

## 7. Example Firestore Document

Hotel request written to `admins/ADMIN_ID/enquiries/ENQUIRY_ID`. `"<Timestamp>"` represents a Firestore Timestamp.

```json
{
  "enquiryId": "ENQUIRY_ID",
  "customerVisitId": "ENQUIRY_ID",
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
  "serviceModelList": [{ "serviceId": "SERVICE_ID", "serviceName": "Hotel Booking" }],
  "source": "client_app",
  "createdByType": "client",
  "createdById": "CLIENT_ID",
  "createdByName": "Client Name",
  "appRequestId": "ENQUIRY_ID",
  "enquiryModel": {
    "status": 0,
    "interestIndex": 2,
    "remind": true,
    "date": "<Timestamp>",
    "endDate": "<Timestamp>",
    "endRemarks": "",
    "serviceId": "SERVICE_ID",
    "serviceName": "Hotel Booking",
    "remarks": "City: Miami\nWhen: 14 February 2027 – 16 February 2027\nRooms: 1 Room\nGuests: 1 Adult\nRooms: 1 Room\nPreferred hotel: Aman\npreferredHotelBrandId: BRAND_ID\nCheck-in: 2027-02-14\nCheck-out: 2027-02-16\nplaceId: GOOGLE_PLACE_ID\nNotes: Late check-in",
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
    "preferredHotel": "Aman",
    "preferredHotelBrandId": "BRAND_ID",
    "placeId": "GOOGLE_PLACE_ID",
    "updateLogs": [
      {
        "date": "<Timestamp>",
        "staffId": "",
        "staffName": "Client Name",
        "action": "CREATED_FROM_APP",
        "remarks": "Service request submitted from Client App",
        "changes": ["category=hotel", "travellers=", "serviceName=Hotel Booking"]
      }
    ]
  }
}
```

---

## 8. After Submission

The mobile app's request feature only writes the enquiry. It does not read the enquiry back or subscribe to its status.

According to the broader CRM design in [CRM_SERVICE_SPECIFIC_ENQUIRY_DESIGN.md](./CRM_SERVICE_SPECIFIC_ENQUIRY_DESIGN.md), the downstream CRM process is:

1. The enquiry appears in the CRM client Enquiries list as Open (`enquiryModel.status = 0`).
2. CRM staff review it and prepare options.
3. Staff can convert it into an Instant Sale under `admins/{adminId}/clients/{clientId}/sales/{saleId}`.
4. The CRM then updates the enquiry with the sale and staff details. That design defines `enquiryModel.status` as `0` Open, `1` Sold, and `2` Cancelled.

That downstream CRM processing is not implemented in this mobile repository.

---

## 9. Implementation Notes and Gaps

These are observations from the current code, not changes made by this document.

1. **Villa child ages are lost.** The Villa form collects child ages, but `mapVillaFormToAppRequest()` does not receive or save them.
2. **No named travellers.** The Firestore document supports traveller IDs, but all current wizards send empty traveller arrays.
3. **Overloaded CRM fields.** `enquiryModel.category` and `enquiryModel.route` have different meanings per service. For example, Hotel stores the guest summary in `category` and the room count in `route`, while Villa stores the destination in `category` and the bedroom count in `route`. The CRM design document says counts should not be stored in these fields, but the current mappers still do so.
4. **Shared CRM service for Villa and Something Else.** Both look for a service whose name contains `other`.
5. **Substring service matching.** The first matching service wins, and the query has no ordering. For example, a service name containing `air` could match Flight even if it is not the intended air service.
6. **Yacht duration uses a time picker.** The saved value is a clock time such as `10:00 AM`, rather than a number of hours.
7. **Something Else dates are unstructured.** They are only present in `travelDate` and `remarks`.
8. **Discard confirmation is Hotel-only.** The other seven wizards close without asking if the user has unsaved input.
9. **Repeated remark lines.** Some details, such as Hotel rooms, appear twice in `enquiryModel.remarks` because both the base summary and the service-specific lines include them.

---

## 10. Source Files

| Area                       | File                                                             |
| -------------------------- | ---------------------------------------------------------------- |
| Service selection          | `src/features/requests/RequestsScreen.tsx`                       |
| Service list               | `src/features/requests/data/requestServices.ts`                  |
| Static dropdown options    | `src/features/requests/data/requestInventory.ts`                 |
| Shared wizard UI           | `src/features/requests/wizard/RequestWizardShell.tsx`            |
| Validation                 | `src/features/requests/shared/validateRequestForm.ts`            |
| Date formatting            | `src/features/requests/shared/formDateUtils.ts`                  |
| Submission hook            | `src/features/requests/hooks/useSubmitServiceRequest.ts`         |
| Service-to-CRM mapping     | `src/lib/firebase/enquiries/serviceMap.ts`                       |
| Branch and service lookup  | `src/lib/firebase/enquiries/resolveBranchAndService.ts`          |
| Firestore document builder | `src/lib/firebase/enquiries/buildEnquiryDocument.ts`             |
| Firestore writer           | `src/lib/firebase/enquiries/submitServiceRequestToCrmEnquiry.ts` |
| Hotel and airline catalogs | `src/lib/firebase/masterData/`                                   |
| Location search            | `src/lib/places/googlePlacesAutocomplete.ts`                     |
