---
description: 'Generate all code and support files required to add a new coordinate-based PDF parser model for a trader/exporter, including matcher, parser, model header, registration, and tests, following DEFRA PLP conventions.'
agent: agent
tools: ['search/codebase', 'edit/editFiles', 'search']
---

# Create New PDF Parser

> **Shared guidelines** (persona, field mapping structure, registration rules, tool requirements, and quality criteria) are maintained in [create-new-parser/shared-guidelines.md](create-new-parser/shared-guidelines.md) — load and apply them alongside these PDF-specific instructions.

## Task Specification

The primary task is to generate a new set of files that will allow a **PDF** packing list to be parsed into a standard format and processed for a new trader/exporter. PDF parsers in this codebase are **coordinate-based** (non-AI): they locate text items by their `x`/`y` positions rather than reading raw text streams. Use the Giovanni3, MANDS1 and GREGGS1 parsers as examples; choose the patterns supported by the new PDF's layout rather than copying one model's assumptions.

**Gather from the user or representative, sanitised PDFs:**

- The establishment number pattern, field mappings and expected output
- Representative PDFs covering relevant page layouts and variants; inspect extracted header and data coordinates, including neighbouring columns
- Stable header-text regexes for required and optional columns (e.g. `country_of_origin`, `nirms`)
- The header and data-row locations, page and footer markers, and whether headers repeat on subsequent pages
- Whether any columns need header-relative adjustments, anchor columns, or other layout-specific boundaries to avoid missing values or capturing adjacent columns
- Whether blanket NIRMS, blanket `type_of_treatment`, or any other blanket values need to be resolved from outside the row-level data table
- Coordinates or additional examples when the PDFs do not provide enough evidence to establish reliable boundaries

**Constraints:**

- A matcher must be created to determine if a PDF file matches the model (see `src/services/matchers/giovanni/model3.js` for example)
- A parser must be created to extract structured row data from the PDF (see `src/services/parsers/giovanni/model3.js` for example)
- Both matcher and parser must use `pdfHelper.extractPdf` from `src/utilities/pdf-helper.js` to obtain the page content array; each item has `str`, `x`, `y`, `width`, and `height` properties
- The matcher must validate the establishment number using the model regex; restrict the search to a coordinate region when needed to distinguish it from other page content
- Use `discoverHeaderBoundaries` to discover required column boundaries from header text and `mapPdfDynamicHeaderParser` to extract rows; use `deriveBoundaryFromRegex` for optional headers as appropriate
- Use header-relative offsets only where representative extracted data demonstrates a misalignment. Do not copy offsets from another model; the shared discovery helper does not apply `x1Offset` or `x2Offset`, so the parser must apply any model-specific adjustments explicitly
- Use anchor columns and midpoint expansion or edge padding only where the layout requires them; verify they do not capture neighbouring columns
- If optional columns (`country_of_origin`, `nirms`) may be absent, handle their absence without rejecting the model and retain the expected missing-value behaviour
- If a blanket value needs to be resolved from page content (e.g. `blanketNirmsValue`, `blanketTreatmentTypeValue`), configure it according to the existing shared PDF mapping behaviour
- Model header entry must be added as a `pdf{Trader}Headers` named export in `src/services/model-headers/{trader}.js` and spread into `src/services/model-headers-pdf.js`
- Register the new matcher/parser under the `parsersPdfNonAi` section of `src/services/model-parsers.js`

## Instructions

1. Prompt the user for:
   - Representative, sanitised PDFs, establishment number pattern and expected field mappings
   - Optional columns and blanket values, including their expected behaviour when absent
   - Any missing layout or boundary information that cannot be established from the samples
2. Inspect extracted PDF coordinates and search the codebase for relevant examples before generating any files:
   - `src/services/matchers/giovanni/model3.js`
   - `src/services/parsers/giovanni/model3.js`
   - `src/services/model-headers/giovanni.js` (the `pdfGiovanniHeaders` export)
   - `src/services/parsers/mands/model1.js`
   - `src/services/parsers/greggs/model1.js`
   - `src/services/model-headers/greggs.js`
   - `src/services/parser-map-pdf.js`
   - `src/services/model-headers-pdf.js`
3. Generate the following files:

   **Source files:**

   - Matcher: `src/services/matchers/{trader}/modelN.js`
   - Parser: `src/services/parsers/{trader}/modelN.js`
   - Model header file: `src/services/model-headers/{trader}.js` — add a `pdf{Trader}Headers` named export; if the file already exists for an Excel/CSV model, add the PDF export alongside the existing export without altering it
   - Model header registry: update `src/services/model-headers-pdf.js` — import `pdf{Trader}Headers` and spread it into the registry (same pattern as `pdfGiovanniHeaders`)
   - Registration: update `src/services/model-parsers.js` (under `parsersPdfNonAi`) and `src/services/parser-model.js`

   **Test files:**

   - Matcher unit test: `src/services/matchers/{trader}/modelN.test.js`
   - Parser unit test: `src/services/parsers/{trader}/modelN.test.js`
   - Parser-service integration test: `test/parser-service/{trader}/modelN.test.js` (following `test/parser-service/giovanni/model3.test.js`)
   - Test model data: `test/test-data-and-results/models-pdf/{trader}/modelN.js`
   - Test results data: `test/test-data-and-results/results-pdf/{trader}/modelN.js` (including valid, missing-header, wrong-establishment, and empty-file cases)

## Model Header Structure (PDF-specific)

PDF models use header-text regexes to discover column coordinates. Add fixed coordinates, header-relative offsets or Y bounds only when justified by the PDF layout. The following illustrates a header-based model; exact fields depend on the document:

```js
const pdf{Trader}Headers = {
  {MODEL_KEY}: {
    establishmentNumber: {
      regex: /…/
    },
    headers: {
      description:         { regex: /…/ },
      commodity_code:      { regex: /…/ },
      number_of_packages:  { regex: /…/ },
      total_net_weight_kg: { regex: /…/ }
    },
    country_of_origin: { regex: /…/ }, // optional
    nirms: { regex: /…/ },             // optional
    findUnitInHeader: true,            // when the unit is read from the header
    validateCountryOfOrigin: true       // when country_of_origin and nirms are present
  }
}
```

**Field mapping rules (PDF):**

- Mandatory fields (`description`, `number_of_packages`, `total_net_weight_kg`, and either `commodity_code` or `nature_of_products` and `type_of_treatment`) go into the `headers` object, according to the document
- Optional fields (`country_of_origin`, `nirms`) are root-level properties on the model, each with a header `regex`; add boundary settings only where needed
- Blanket values (NIRMS resolved from page header, treatment type resolved from a fixed cell) go in their own named root-level properties (`blanketNirmsValue`, `blanketTreatmentTypeValue`)
- `validateCountryOfOrigin: true` must be set when both `country_of_origin` and `nirms` are present
- `findUnitInHeader: true` must be set when the net weight unit is read from the header row rather than from each data row

## Key PDF Parser Implementation Patterns

### Establishment number matching (matcher)

Match the establishment number against page content. Where a specific region is needed, filter by the configured `x1`, `x2`, `y1` and `y2` before testing the regex, as in the Giovanni3 matcher; otherwise follow the M&S or Greggs matcher.

### Dynamic header boundary discovery (parser)

```js
// Filter to the header band first if the document requires it.
const headerRowContent = pageContent.filter(
  (item) => item.y >= minHeadersY && item.y <= maxHeadersY
)
const boundaries = discoverHeaderBoundaries(headerRowContent, model.headers)
if (!boundaries) {
  // Return the repository-standard no-match result.
}
```

The optional third argument to `discoverHeaderBoundaries` is a numeric threshold, not a Y-range object. Discover optional column boundaries separately and pass the resulting boundaries to `mapPdfDynamicHeaderParser`. If headers are only present on the first page, reuse the discovered boundaries on subsequent pages.

Derive any necessary offsets from real extracted header and data positions, document why they are needed, and explicitly apply them after discovery. A model's `x1Offset` and `x2Offset` properties do not change shared helper behaviour by themselves. Check each resulting range against nearby columns.

### Anchor columns

When needed, anchor columns (e.g. `gross_weight`) establish midpoints that prevent adjacent columns from bleeding into each other. Follow Giovanni3's discovery and expansion pattern, and remove anchors that are not themselves extracted before mapping. Test the behaviour when an optional anchor is absent.

### Blanket value resolution

The shared PDF mapper applies configured blanket values when mapping rows. See `applyBlanketValues` and `extractBlanketValuesPdf` in `src/services/parser-map-pdf.js` and the Giovanni3 model configuration.

### Validation

- Base fixture coordinates on representative extracted PDFs, not invented header positions. Check the mapped values against the source, including columns adjacent to unextracted fields.
- Cover aligned headers, demonstrated header offsets, horizontal shifts, missing required and optional headers, and multipage layouts as applicable.
- Test row grouping and footer handling with the document's actual row spacing and page structure, including wrapped headers and missing units where relevant.
- Run the focused matcher, parser and parser-service tests, and validate representative PDFs where available. Do not treat skipped tests as passing validation.

## Registration Differences vs Excel/CSV

| Aspect                      | Excel/CSV                                                 | PDF                                       |
| --------------------------- | --------------------------------------------------------- | ----------------------------------------- |
| Header registry file        | `src/services/model-headers.js` or `model-headers-csv.js` | `src/services/model-headers-pdf.js`       |
| Named export prefix         | `{trader}Headers` / `csv{Trader}Headers`                  | `pdf{Trader}Headers`                      |
| Parser registration section | `parsersExcel` / `parsersCsv`                             | `parsersPdfNonAi`                         |
| Test data folder            | `models/` / `models-csv/`                                 | `models-pdf/`                             |
| Test results folder         | `results/` / `results-csv/`                               | `results-pdf/`                            |
| Sheet iteration             | Yes (Excel) / No (CSV)                                    | No — iterate over `pdfJson.pages` instead |
| `sheetName` in results      | String / `null`                                           | `null`                                    |

## Output Requirements

- Output should follow existing PDF matcher and parser patterns appropriate to the document's layout
- Create new files in the appropriate folders with the correct naming convention
- Modify `src/services/model-headers-pdf.js`, `src/services/model-parsers.js`, and `src/services/parser-model.js` as needed
- Use code examples for few-shot learning and to ensure output matches expectations
- All output should be formatted as code blocks, grouped by file path
- **On completion, state the resolved `exporterProperty`** — the uppercase model key added to `src/services/parser-model.js` and the PDF header registry (e.g. `GIOVANNI3`, `GREGGS2`). This is required by the calling orchestrator to proceed.

---
