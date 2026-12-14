# Parser model and validation flow

This current-state guide is for product owners and end users. It starts when
the packing-list content is available to the parser and ends with the
validation result. It does not cover request receipt, document retrieval,
persistence, or downstream notifications.

The flow reflects the current implementation. A file RMS is used to help
identify a parser model; it is **not compared with the dispatch RMS** and does
not restrict the models considered.

## Flow

```mermaid
flowchart TD
    START([Packing-list content available]) --> SANITIZE["Sanitise Excel and CSV content<br/>PDF content passes through unchanged"]
    SANITIZE --> TYPE{"Recognised file type?"}

    TYPE -->|Excel, CSV or PDF| RMS{"Recognised GB RMS found?"}
    TYPE -->|No| UNRECOGNISED["Use unrecognised parser<br/>Result: NOMATCH"]

    RMS -->|No| NO_RMS_RESULT["Use missing-RMS parser<br/>Result: NOREMOS"]
    RMS -->|Yes| MODELS["Try the registered models<br/>for this file type"]

    MODELS --> MODEL_MATCH{"Model RMS pattern and<br/>template structure match?"}
    MODEL_MATCH -->|No| UNRECOGNISED
    MODEL_MATCH -->|Yes| EXTRACT["Use the matched model to extract<br/>standard fields and source locations"]

    NO_RMS_RESULT --> PREPARE
    UNRECOGNISED --> PREPARE
    EXTRACT --> PREPARE["Prepare extracted result"]
    PREPARE --> EMPTY_LINES["Remove wholly empty product lines"]

    EMPTY_LINES --> CORE["Run core checks on every retained line<br/>Record all failures; do not stop at the first"]
    CORE --> COUNTRY_CHECK{"Country validation<br/>enabled for this model?"}
    COUNTRY_CHECK -->|No| LIST_CHECK
    COUNTRY_CHECK -->|Yes| NIRMS["Check each line has a recognised<br/>NIRMS / non-NIRMS designation"]
    NIRMS --> DESIGNATION{"Recognised designation?"}
    DESIGNATION -->|No| LIST_CHECK
    DESIGNATION -->|Yes| IS_NIRMS{"NIRMS line?"}
    IS_NIRMS -->|No| LIST_CHECK
    IS_NIRMS -->|Yes| COUNTRY["Require country of origin<br/>and validate each supplied ISO code"]
    COUNTRY --> COUNTRY_VALID{"Country present and valid?"}
    COUNTRY_VALID -->|No| LIST_CHECK
    COUNTRY_VALID -->|Yes| CODE{"Commodity code supplied?"}
    CODE -->|No| LIST_CHECK
    CODE -->|Yes| INELIGIBLE["Apply matching country and commodity-code<br/>prefix rules, including treatment and exceptions"]
    INELIGIBLE --> LIST_CHECK

    LIST_CHECK["Check the list as a whole<br/>Registration is present and not a missing-RMS result<br/>At least one product line remains<br/>No more than one establishment number"] --> RESULT{"All applicable checks pass?"}
    RESULT -->|Yes| PASS["PASS<br/>all_required_fields_present = true"]
    RESULT -->|No| FAIL["FAIL<br/>Record applicable failure reasons"]
    PASS --> CLEAN["Clean invalid package-count and net-weight values<br/>after recording validation failures"]
    FAIL --> CLEAN
    CLEAN --> END([Return parsed and validated result])

    classDef decision fill:#DCE8E0,stroke:#5F8575,color:#1A202C
    classDef process fill:#FFFFFF,stroke:#CBD5E0,color:#1A202C
    classDef result fill:#E3ECFB,stroke:#5B7FBD,color:#1E3A5F
    classDef pass fill:#15685F,stroke:#15685F,color:#FFFFFF
    classDef fail fill:#B23A3A,stroke:#B23A3A,color:#FFFFFF
    class TYPE,RMS,MODEL_MATCH,COUNTRY_CHECK,DESIGNATION,IS_NIRMS,COUNTRY_VALID,CODE,RESULT decision
    class START,SANITIZE,MODELS,NO_RMS_RESULT,EXTRACT,PREPARE,EMPTY_LINES,CORE,NIRMS,COUNTRY,INELIGIBLE,LIST_CHECK,CLEAN,END process
    class UNRECOGNISED result
    class PASS pass
    class FAIL fail
```

### Initial file and RMS checks

| File type | Preparation and RMS check                                                       | Missing-RMS selector and result                          |
| --------- | ------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Excel     | Sanitise the sheet data, then scan it for a recognised GB RMS.                  | The selector uses `NOREMOS`; the result is `NOREMOS`.    |
| CSV       | Sanitise the row data, then use a CSV-specific RMS check.                       | The selector uses `NOREMOSCSV`; the result is `NOREMOS`. |
| PDF       | Pass the content through unchanged, then use `NOREMOSPDF.matches()` to scan it. | The selector uses `NOREMOS`; the result is `NOREMOS`.    |

RMS recognition includes format-specific exceptions. If no RMS is found, the
selected parser calls `noRemosParse()` and produces `parserModel: NOREMOS`.
An unsupported file type or a file with no matching retailer model produces
`NOMATCH` instead.

### Core product-line checks

| Check                   | Rule                                                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identifier              | A commodity code **or both** nature of products and treatment must be present.                                                                                    |
| Description             | Required; `null`, `undefined`, and `''` count as missing. Whitespace-only text is not treated as missing.                                                         |
| Packages and net weight | Both are required and must convert to non-negative numbers. Zero and decimal values are accepted.                                                                 |
| Commodity-code format   | If supplied, removing whitespace must leave no non-digit characters. A whitespace-only value passes this format check. No length or catalogue check is performed. |
| Net-weight unit         | Must contain `kg`, `kgs`, `kilo`, `kilos`, `kilogram`, or `kilograms`, ignoring case.                                                                             |

### Reading the flow

- Validation records all applicable failures rather than stopping at the first
  failed field. A failed line can have multiple failure reasons.
- Empty-line removal drops rows whose mapped data fields are all `null` or
  `undefined`; an empty string remains for validation. Required-field checks
  treat `null`, `undefined`, and `''` as empty, but not whitespace-only text.
- Commodity-code validation checks format only, not code length or catalogue
  membership. Package counts and weights may be zero or decimals; they are
  not reconciled against document totals.
- The model controls which source columns and extraction rules are used.
  Finding a column does not mean its values have been validated.
- If country validation is enabled, invalid or missing NIRMS/country data can
  fail its own check. Ineligibility is assessed only for a recognised NIRMS
  line with valid country data and a commodity code. Matching exceptions take
  precedence over standard prohibitions.
- Missing RMS and unsupported template outcomes continue through list-level
  validation with no extracted product lines; they do not represent a
  successful parse.

## Where values come from

The parser maps retailer-specific layouts into a shared item shape. Excel and
CSV fields are mapped from model-specific column headings. PDF fields are
extracted from model-specific header patterns and page coordinates.

| Output information                                                           | Typical source and use                                                                                                                                                                          |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registration_approval_number` and `establishment_numbers`                   | RMS text found using the selected model's rules. The primary value and the collected list are model-specific; do not assume every model captures every RMS occurrence.                          |
| `description`, `commodity_code`, `number_of_packages`, `total_net_weight_kg` | Model-mapped row columns or PDF page regions. These are the common product-line values used by core checks.                                                                                     |
| `nature_of_products`, `type_of_treatment`                                    | Optional model-mapped row values; some models can also apply a document-level value to product lines. Nature and treatment provide an alternative identifier when no commodity code is present. |
| `nirms`                                                                      | Optional row value, document-level statement, or model-specific sheet handling. Exact extraction varies by model.                                                                               |
| `country_of_origin`                                                          | Optional row value. Some models can map an exempt-country field as an alternative source.                                                                                                       |
| `total_net_weight_unit`                                                      | Row value or, for models configured to do so, a unit found in the net-weight heading.                                                                                                           |
| `row_location`                                                               | Source row and optional sheet name, or PDF page and row; used to identify affected lines in validation failures.                                                                                |

These are possible sources, not a promise that every model supplies every
optional field. Model configuration determines which columns, blanket values,
and validation settings apply.

## Model and rule combinations

Every matched model receives the core product-line and packing-list checks in
the diagram. Country-of-origin validation is controlled by the selected model,
not inferred from the presence of a country or NIRMS column.

The currently configured coverage is grouped below; the full per-model table
and exact rule limits are in [validation rules](./validation-rules.md#model-specific-check-coverage).

| File type | Models with country/NIRMS validation enabled                                                                                                                                                                                                            | Models without that validation  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Excel     | ASDA3, BANDM1, BARTONREDMAN1, BOOKER2, BUFFALOAD1, BURBANK1, CDS2, CDS3, COOP1, FOWLERWELCH2, GIOVANNI1, GOUSTO1, KEPAK1, MANFREIGHT1, MANFREIGHT2, MARS1, NISA1, NISA2, NUTRICIA3, SAINSBURYS1, SAVERS1, TESCO2, TESCO3, TJMORRIS2, TURNERS1, WARRENS2 | BOOTS1, FOWLERWELCH1, GIOVANNI2 |
| CSV       | ASDA4, ICELAND2, SAVERS2                                                                                                                                                                                                                                | None                            |
| PDF       | GIOVANNI3, GREGGS1, MANDS1                                                                                                                                                                                                                              | None                            |

When enabled, NIRMS designation checks apply to every retained line, country
checks apply to NIRMS lines, and ineligibility rules require valid country
data and a supplied commodity code. A check skipped because a prerequisite is
missing is not evidence that the item passed that check.

## RMS behavior and limits

There are two distinct RMS-related rules:

1. **Parser selection:** the file must contain a recognised RMS, and the
   candidate model's establishment-number pattern and document structure must
   match. The model pattern can distinguish which parser model is eligible.
2. **List validation:** a registration value must be present, and no more than
   one establishment number may be listed. The validator does not verify the
   number against an authoritative register.

The dispatch RMS is not compared with the file RMS, and it does not restrict
parser selection in the current implementation. Any proposed future
comparison or parser restriction is outside this current-state flow.

For detailed acceptance examples, failure messages, reference-data behavior,
and conditional-rule limits, see [validation rules](./validation-rules.md).
The implementation entry points are [parser selection](../../src/services/parsers/parsers.js),
[the model registry](../../src/services/model-parsers.js), [field mapping](../../src/services/parser-map.js),
and [packing-list validation](../../src/services/validators/packing-list-column-validator.js).
