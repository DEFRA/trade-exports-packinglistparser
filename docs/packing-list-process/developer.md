# Packing List Process — Developer Onboarding

This document covers the packing-list parsing/validation pipeline specifically.
For broader service concerns (logging, cache system, TDS sync, testing
conventions), see the [Developer Guide](../DEVELOPER-GUIDE.md). It's derived
from [source.md](./source.md) — if the two disagree, treat `source.md` as
correct and update this file.

## End-to-End Flow with Implementation Pointers

### 1. Request Receipt

Validates `application_id`, `packing_list_blob`, and
`SupplyChainConsignment.DispatchLocation.IDCOMS.EstablishmentId`.

- **Route:** [src/routes/packing-list-process.js](../../src/routes/packing-list-process.js)
- **Payload validation:** [src/services/packing-list-process-message-validation.js](../../src/services/packing-list-process-message-validation.js) — `validateProcessPackingListPayload()`
- **Orchestration entry point:** [src/services/packing-list-process-service.js](../../src/services/packing-list-process-service.js) — `processPackingList()`

### 2. Blob Download

Downloads the file from blob storage and converts Excel/CSV to JSON (PDF
stays as a `Buffer`).

- [src/services/blob-storage/ehco-blob-storage-service.js](../../src/services/blob-storage/ehco-blob-storage-service.js) — `downloadBlobFromApplicationFormsContainerAsJson()`

### 3. Dispatch Location Lookup

- [src/services/dynamics-service.js](../../src/services/dynamics-service.js) — `getDispatchLocation()`

### 4–7. Packing List Parsing

Orchestrated by [src/services/parser-service.js](../../src/services/parser-service.js) — `parsePackingList()`, which runs sanitisation → parser discovery → extraction → validation:

| Step | Name                    | Pointer                                                                                                                |
| ---- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 4    | Input sanitisation      | [src/utilities/json-file.js](../../src/utilities/json-file.js) — `sanitise()`                                          |
| 5    | Parser discovery        | [src/services/parsers/parser-factory.js](../../src/services/parsers/parser-factory.js) — `findParser()`                |
| 6–7  | Extraction & validation | [src/services/parsers/parser-factory.js](../../src/services/parsers/parser-factory.js) — `generateParsedPackingList()` |

See [parser-discovery-extraction-generic.md](./parser-discovery-extraction-generic.md)
for the discovery algorithm, and
[parser-discovery-extraction-detailed.md](./parser-discovery-extraction-detailed.md)
for the per-file-type (Excel/CSV/PDF) breakdown with function-level pointers.
Validation rules (per field, per stage, and the ineligible-goods matching
logic) are documented in [validation-rules.md](./validation-rules.md).

> **Note:** `parser-service.js` still contains a conditional branch for
> AI-style PDF parser results, but current parser selection (`findParser()` →
> `getPdfNonAiParser()`) returns non-AI parser objects, so that branch is not
> used in the current runtime flow.

### 8. S3 Persistence

- [src/services/s3-service.js](../../src/services/s3-service.js) — `uploadJsonFileToS3()`

### 9. Downstream Notification

- [src/services/trade-service-bus-service.js](../../src/services/trade-service-bus-service.js) — `sendMessageToQueue()`

PLP sends a processing-result message to the Trade Platform Service Bus:

```json
{
  "body": {
    "applicationId": "123456789",
    "approvalStatus": "approved",
    "failureReasons": ""
  },
  "type": "uk.gov.trade.plp",
  "source": "trade-exportscore-plp",
  "messageId": "c91ec4bb-ff9c-4f17-9271-c98a4c98d3a2",
  "correlationId": "0d67b15c-6879-4970-b5a7-3f0e721f50c3",
  "subject": "plp.idcoms.parsed",
  "contentType": "application/json",
  "applicationProperties": {
    "EntityKey": "123456789",
    "PublisherId": "PLP",
    "SchemaVersion": 1,
    "Type": "Internal",
    "Status": "Complete",
    "TimestampUtc": 1795786680000
  }
}
```

`messageId` and `correlationId` are generated for each message.
`TimestampUtc` is generated as Unix epoch time in milliseconds.

## Parser Factory

- `findParser()` — Step 5: discovers the appropriate parser based on file type and content.
- `generateParsedPackingList()` — Steps 6 & 7: extracts data and runs validation.

The [model coverage table](./validation-rules.md#model-specific-check-coverage)
documents which supported models enable NIRMS, country and ineligibility checks.
Its settings come from [Excel](../../src/services/model-headers.js),
[CSV](../../src/services/model-headers-csv.js) and
[PDF](../../src/services/model-headers-pdf.js) header registries.
[parser-combine.js](../../src/services/parser-combine.js) copies
`validateCountryOfOrigin` into the parsed result, defaulting to `false`.
[packing-list-column-validator.js](../../src/services/validators/packing-list-column-validator.js)
uses that flag to activate the conditional checks. Re-align the table when
models or their settings change. Header recognition and field extraction do
not themselves establish that a treatment value is recognised or correct.

## Result Shape

```javascript
// {
//   business_checks: {
//     all_required_fields_present: true,
//     failure_reasons: null
//   },
//   items: [
//     {
//       description: "Product description",
//       commodity_code: "0123456789",
//       number_of_packages: 10,
//       total_net_weight_kg: 50.5,
//       total_net_weight_unit: "kg",
//       row_location: { rowNumber: 5, sheetName: "Sheet1" }
//     }
//   ],
//   registration_approval_number: "RMS-GB-000000-001",
//   parserModel: "ASDA1",
//   establishment_numbers: ["RMS-GB-000000-001"],
//   dispatchLocationNumber: "LOC123"
// }
```

## HTTP API Contract

### Request

```http
POST /process-packing-list
Content-Type: application/json

{
  "packing_list_blob": "https://sndexpinfsto002.blob.core.windows.net/application-forms/1816178042827/supplementary-documents/happypath.xlsx",
  "application_id": "1816178042827",
  "SupplyChainConsignment": {
    "Consignor": {
      "DefraCustomer": {
        "OrgId": "d3b3b3b3-3b3b-3b3b-3b3b-3b3b3b3b3b3b"
      }
    },
    "Consignee": {
      "DefraCustomer": {
        "OrgId": "d3b3b3b3-3b3b-3b3b-3b3b-3b3b3b3b3b3b"
      }
    },
    "OperatorResponsibleForConsignment": {
      "TRACES": {
        "OperatorId": "12355"
      },
      "system": "EHCO"
    },
    "DispatchLocation": {
      "IDCOMS": {
        "EstablishmentId": "d3b3b3b3-3b3b-3b3b-3b3b-3b3b3b3b3b3b"
      }
    },
    "DestinationLocation": {
      "IDCOMS": {
        "EstablishmentId": "d3b3b3b3-3b3b-3b3b-3b3b-3b3b3b3b3b3b"
      }
    }
  }
}
```

`packing_list_blob` must be a valid URL from the configured EHCO blob storage
account/container (`ehcoBlob.blobStorageAccount`, `ehcoBlob.containerName`).
`EstablishmentId` must be a valid UUID string.

### Response — success (200 OK)

```json
{
  "result": "success",
  "data": {
    "approvalStatus": "approved",
    "reasonsForFailure": [],
    "parserModel": "ASDA3"
  }
}
```

`reasonsForFailure` is an array and is empty when there are no failure reasons.
`approvalStatus` is one of `approved`, `rejected_ineligible` (prohibited/
ineligible items), `rejected_coo` (country-of-origin rules failed), or
`rejected_other` (other validation failures).

### Response — success, no match (200 OK)

```json
{
  "result": "success",
  "data": {
    "approvalStatus": "rejected_other",
    "reasonsForFailure": "No valid RMS establishment number found",
    "parserModel": "NOREMOS"
  }
}
```

### Response — validation error (400 Bad Request)

```json
{
  "result": "failure",
  "error": "Validation failed: application_id must be a positive integer",
  "errorType": "client"
}
```

### Response — error (500 Internal Server Error)

```json
{
  "result": "failure",
  "error": "Something went wrong",
  "errorType": "server"
}
```

## Persisted S3 Record

After processing, PLP stores a mapped JSON record in S3. This record contains
more detail than the HTTP response, including the dispatch location, creation
time and parsed items. The scheduled TDS sync transfers this JSON file to TDS.

```json
{
  "applicationId": 1162,
  "registrationApprovalNumber": "RMS-GB-000162-001",
  "allRequiredFieldsPresent": false,
  "parserModel": "model-1",
  "reasonsForFailure": "Invalid weight specifications in sheet \"(DO NOT SORT) Packing List\" row 58 through row 620.\n",
  "dispatchLocationNumber": "RMS-GB-000162-001",
  "createdAt": "2026-03-20T09:40:05.123",
  "approvalStatus": "rejected_ineligible",
  "items": [
    {
      "description": "Generic drink brand 330ML CAN",
      "natureOfProducts": null,
      "typeOfTreatment": null,
      "commodityCode": 2202100000,
      "numberOfPackages": 39,
      "totalWeight": 43.99,
      "totalWeightUnit": "KGs",
      "countryOfOrigin": "NL",
      "nirms": null,
      "row": 1,
      "location": "Sheet1",
      "failure": "Prohibited item identified on the packing list"
    },
    {
      "description": "SPARKLING WATER 500ML",
      "natureOfProducts": null,
      "typeOfTreatment": null,
      "commodityCode": 3004900000,
      "numberOfPackages": 14,
      "totalWeight": 24.26,
      "totalWeightUnit": "KGs",
      "countryOfOrigin": "FR",
      "nirms": null,
      "row": 56,
      "location": "Sheet1",
      "failure": null
    },
    {
      "description": null,
      "natureOfProducts": null,
      "typeOfTreatment": null,
      "commodityCode": 3306900000,
      "numberOfPackages": null,
      "totalWeight": 71.88,
      "totalWeightUnit": "KGs",
      "countryOfOrigin": "IE",
      "nirms": null,
      "row": 999,
      "location": "Sheet3",
      "failure": "Product description is missing; No of packages is invalid; Total net weight is invalid"
    }
  ]
}
```

## Parser Result Types

| Result Type | Description                                                                                                    | HTTP Status | Persistence / Notification                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------- |
| `MATCHED`   | Retailer parser identified and extraction completed; business validation may still reject via `approvalStatus` | 200         | Persist to S3, send notification                                  |
| `NOREMOS`   | No valid RMS establishment number found                                                                        | 200         | Persist to S3, send notification (unless disabled by config/flag) |
| `NOMATCH`   | Catch-all for unrecognised documents                                                                           | 200         | Persist to S3, notification skipped                               |
| `ERROR`     | Processing exception occurred                                                                                  | 500         | No persistence, no notification                                   |

Notification is also skipped when `tradeServiceBus.disableSend` is enabled or
the caller passes `stopDataExit=true`.

## Ineligible Goods Matching Functions

- **`hasIneligibleItems(item)`** — entry point, called once per product line.
  Checks preconditions (NIRMS goods, valid country of origin, commodity code
  present) before delegating to `isIneligibleItem()`. Returns `false`
  immediately if any precondition fails.
- **`isIneligibleItem(countryOfOrigin, commodityCode, typeOfTreatment)`** —
  core matching logic. Normalises inputs, looks up each country's rules from
  cache (prefix-matched against `commodityCode`), and applies the
  exception-first decision logic described in
  [validation-rules.md](./validation-rules.md#ineligible-goods).

```javascript
hasIneligibleItems({
  nirms: 'yes',
  country_of_origin: 'BR',
  commodity_code: '0207',
  type_of_treatment: null
})
// Returns: true (Brazil + 0207 is a blanket ban)

isIneligibleItem('CN', '0706', 'Raw') // rule: { commodity_code: '0706', type_of_treatment: '!Raw' }
// Returns: false (exception allows Raw)
```

**Key points for implementers:**

1. Only NIRMS items are checked — non-NIRMS goods skip the check entirely.
2. Commodity matching is prefix-based (`startsWith`) — a rule for `0207`
   also matches `020700`.
3. Treatment comparison is case-insensitive but exact after trimming — ensure
   parsers trim treatment values.
4. Exception rules use a `!` prefix (e.g. `!Raw`) to create an allow-list.
5. Country of origin can be comma-separated (e.g. `BR,CN`) — each country is
   checked independently.
6. Rule data is loaded from cache (S3/MDM) on startup, with a static JSON
   fallback — ensure the cache is initialized before relying on it in tests.

## Adding a New Retailer Parser

Create a header definition, matcher, and parser, then register them. See the
[Parser Models section of the Developer Guide](../DEVELOPER-GUIDE.md#parser-models)
for a full worked example with code, and
[src/services/parsers/README.md](../../src/services/parsers/README.md) for the
authoritative step-by-step instructions. The currently implemented parsers are
listed in the
[Developer Guide's parser tables](../DEVELOPER-GUIDE.md#currently-implemented-parsers).

In short:

1. Create `src/services/model-headers/[retailer].js` with field regex patterns and the establishment-number regex.
2. Create `src/services/matchers/[retailer]/model1.js` returning a `matcherResult` constant.
3. Create `src/services/parsers/[retailer]/model1.js` implementing `parse()`.
4. Register both in `src/services/model-parsers.js`.
5. Add unit tests alongside the new files, and integration tests under `test/parser-service/[retailer]/`.

## Related Documentation

- [Developer Guide](../DEVELOPER-GUIDE.md) — architecture, logging, cache, TDS sync, testing guidelines
- [source.md](./source.md) — canonical process description
- [tester.md](./tester.md) — product/test-focused summary
- [validation-rules.md](./validation-rules.md) — full validation rule set
