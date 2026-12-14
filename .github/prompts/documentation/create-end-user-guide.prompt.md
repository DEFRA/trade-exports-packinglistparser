# Prompt: Create an end-user guide for packing-list checks

You are an experienced technical writer creating guidance for non-technical system end users.

## Task

Create a Markdown document explaining how Defra's packing-list parser service checks a packing list and how users should read the result.

Use the repository documentation in `docs/` as the source of truth. In particular, reconcile:

- `.github/prompts/documentation/parser-rules-operation-template.md`
- `docs/packing-list-process/validation-rules.md`
- `docs/packing-list-process/packing-list-validation.md`
- `docs/packing-list-process/parser-model-rules-flow.md`
- `docs/packing-list-process/source.md`
- `docs/packing-list-process/tester.md`
- `docs/C4-SYSTEM-CONTEXT.md`
- `docs/ISO-CODES-CACHE.md`
- `docs/INELIGIBLE-ITEMS-CACHE.md`

The parser-rules-operation template is the best example of the required format and level of detail. Follow its structure and style, but verify and correct its rules against the repository documentation.

## Required format

Produce approximately 1000–1200 words, suitable for approximately two sides of A4 at normal 11pt or 12pt print sizing.

Use:

- the title “Defra — Packing list checks”
- plain, direct language
- short paragraphs
- concise tables
- the same numbered, question-led section style as the template
- the following main sections:
  1. “How packing list checks work”
  2. “1.0 Review and clean up the data”
  3. “2.0 Run basic validation checks”
  4. “3.0 Check for ineligible goods”
  5. “How treatment affects the decision”
- a “Power BI Monitoring” section if it can be kept concise

Do not include source-file names, internal class names, function names or implementation pseudocode.

## Required content

Explain:

- the purpose of each stage
- parser and RMS selection
- which packing-list fields are extracted
- completely empty rows and the handling of missing, empty-string and whitespace-only values
- core registration, product, package, weight and net-weight-unit checks
- what each check verifies and does not verify
- NIRMS and country-of-origin checks
- when those checks apply and when they do not
- recognised NIRMS and non-NIRMS values
- valid country-code formatting and multiple-country separators
- the prerequisites for the ineligible-goods assessment
- country and commodity-code prefix matching
- treatment and exception matching
- live MDM data and static JSON emergency fallback data
- the overall pass/fail result

## Rules that must be correct

- An empty row is removed only when every mapped product field except row location is `null` or `undefined`.
- An empty string remains for validation but counts as empty for applicable presence checks.
- Whitespace-only strings are not empty for presence checks.
- A supplied commodity code contains digits only after whitespace is removed.
- Zero and decimal package counts and weights are accepted.
- Missing and invalid numeric values are different failure types.
- Nature and treatment must both be present only as an alternative identifier when no commodity code is supplied.
- NIRMS and country checks run only when the selected layout enables country validation.
- Country codes are checked for recognised NIRMS rows only.
- Non-NIRMS rows do not receive the country or ineligible-goods assessment.
- Ineligible-goods assessment requires country validation, NIRMS, a present and valid country, and a commodity code.
- Missing prerequisites mean “not assessed”, not passed.
- Matching exception rules take precedence over standard rules.
- Treatment comparisons ignore case and surrounding spaces, but do not correct spelling or match synonyms.
- In live environments, MDM is the source of truth.
- S3 and memory caches contain MDM-derived copies.
- Static JSON files are emergency fallback data only.
- A packing list fails if no product row remains or more than one establishment number is listed.
- A pass does not verify actual origin, the official register or the accuracy of declarations.

Briefly explain model coverage if it adds useful end-user context. Do not include a full layout inventory unless it is necessary to keep the explanation accurate.

## Output

Return only the completed Markdown document.

Before returning it:

- use the parser-rules-operation template for structure and tone
- reconcile every rule with the repository documentation
- confirm that the source documentation still matches the implementation in `src/`; if there is a mismatch, follow the code as the implementation source of truth and make the guide accurate to the code
- remove review comments and unresolved questions
- ensure pass, failed, not-assessed and not-validated outcomes are distinct
- keep the document to approximately two sides of A4
