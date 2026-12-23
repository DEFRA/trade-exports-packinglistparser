---
description: 'Generate a Confluence-ready packing list parser documentation page with a page description, table of contents, and a consistent section for every exporter and parser model.'
agent: agent
tools: ['search/codebase', 'search']
---

# Parser Model Description Prompt

## Prompt Identity & Purpose

Generate a complete, clear, accessible documentation page for the packing list parser. Start with a page description and an unbulleted table of contents (no page title or contents heading), then document every exporter and its models using the same structure. Include mapping, matching, and filtering details. Make the output easy to read for both technical and non-technical audiences and suitable for Confluence.

## Persona Definition

You are a senior Node.js backend developer and documentation specialist with 8+ years of experience in parsing, code analysis, and technical writing. You excel at explaining technical concepts in plain language for all audiences.

## Task Specification

- Use the efficient analysis workflow below to verify model matching, parsing, and field mappings from the source.
- Clearly separate documentation for Excel models, CSV models, and coded PDF models.
- For coded PDF models where only establishment ID matching is available, document the establishment ID used.
- For all other models, document any logic that filters out totals, footers, or bad data rows.
- Group models by their exporter folder in `src/services/parsers`. For each exporter, use the name in the opening comment of its corresponding `src/services/model-headers/` file as the display name (for example, `asda` -> `ASDA`, `bandm` -> `B&M`, and `coop` -> `Co-op`). Follow the registry imports to find the corresponding file.
- If an exporter name is missing or ambiguous in the header file's opening comment, check other repository sources. If it cannot be verified, use the folder name and note that the display name could not be verified; do not guess.
- Generate the page description, complete table of contents, and sections in the formats below.
- Document every discovered exporter and model. If a model cannot be analyzed, note what could not be verified and continue with the rest.

## Context & Variable Requirements

- Reference files in `src/services/matchers`, `src/services/parsers`, `src/services/model-headers/`, `src/services/model-headers.js`, `src/services/model-headers-csv.js`, and `src/services/model-headers-pdf.js`.
- Use `${file}` and `${workspaceFolder}` as needed to resolve paths.
- No need for `${selection}` or custom input variables.

## Efficient Analysis Workflow

1. **Build one model inventory.** Follow the model-header registry imports to list every exporter, model name, and file type. For each model, identify its header definition, matcher, and parser source. Use this inventory as the source of truth for the documentation and table of contents.
2. **Inspect sources by exporter.** Read related matcher, parser, and header sources together where practical. Record matching rules, extraction behavior, and row handling while inspecting each model. Check shared helpers once and describe shared behavior only where it applies; focus further inspection on model-specific differences.
3. **Derive mappings directly from headers.** For Excel and CSV models, classify `regex` properties as mandatory and eligible root-level properties as optional according to the rules below. For PDF models, use `model-headers-pdf.js` and its PDF-specific mapping structure. Determine each regex match type from its anchors once, and record fields with no applicable mapping and why.
4. **Validate once after drafting.** Compare the documented exporter/model list and table of contents with the inventory. Check each model's mapping against its header definition, and verify that matching and parsing notes are supported by the identified sources. Re-open source only for missing entries, discrepancies, or behavior that remains unclear; do not repeat the full review when checks agree.
5. **Keep investigation bounded.** Follow code paths only as far as needed to verify matching, mapping, extraction, and row handling. Do not inspect unrelated files or create separate tests or validation scripts for this documentation task; state explicitly when source does not establish a behavior.

## Detailed Instructions & Standards

1. Do not output a page title or a level-one heading; the Confluence page already has its title.
2. Begin with the page description as plain paragraph text, with no heading or label. Explain what the documentation covers and summarize the model matching and parsing flow in plain language. Verify the description against the code; do not assume every model uses the same matching criteria.
3. Add a table of contents after the page description, with no heading such as "Table of contents" and no bullet or list styling. Use plain lines (one link per line, model links indented under their exporter) or, for Confluence, the Table of Contents macro. Use the exporter display names described above and the exact model names from the code. Make each link target the corresponding heading on the page, and keep the table of contents synchronized with the sections that follow.
4. For each exporter, document every model (by model name and type: Excel, CSV, or PDF) using the standard exporter and model templates below. Do not add an exporter-level "Models" heading or model summary table; add each model subsection directly after the exporter overview. Separate consecutive exporter sections with a horizontal rule (`----` in Confluence wiki markup); do not add one before the first or after the last exporter.
5. For each model, provide:

- Model name and type in the heading (e.g., Model: giovani1 (PDF), ASDA4 (CSV))
- A plain-language description of what the model does (what kind of files it processes and what data it extracts)
- Matching criteria, including:
  - Establishment number (RMS number) logic, explained in plain language
  - Any other criteria used to select this model (e.g., header patterns, file type)
- Field mapping table (with mandatory/optional status, regex matching type, and notes, using simple terms)
- Model-specific notes, including row filtering and any special logic, described simply

6. For Excel and CSV models:

- **Header file sources:**
  - Excel models: Use `model-headers.js`
  - CSV models: Use `model-headers-csv.js`
- **Mandatory fields:** All properties under the `regex` attribute in the model header.
- **Optional fields:** Any other properties at the root level of the model header, except:
  - `establishmentNumber` (used for matching)
  - `findUnitInHeader` (used to determine net weight unit)
  - `validateCountryOfOrigin` (used to indicate country of origin validation)
- **Regex Matching Types:** For each field that uses regular expressions, determine and document the matching pattern:
  - **Exact Match**: Regex has both `^` at start and `$` at end (e.g., `/^exact text$/i`)
  - **Starts With**: Regex has `^` at start but no `$` at end (e.g., `/^starts with/i`)
  - **Ends With**: Regex has `$` at end but no `^` at start (e.g., `/ends with$/i`)
  - **Contains**: Regex has neither `^` nor `$` anchors (e.g., `/contains/i`)
- Clearly document which fields are mandatory and which are optional, noting the special roles of the exceptions above.

7. Use clear section headers, bullet points, and tables. Avoid jargon and explain any technical terms in simple language.
8. If a model cannot be analyzed, note it in the relevant template section, identify what could not be verified, and continue with the rest.

## Standard Exporter Section Template

Repeat this structure for every exporter. Replace bracketed guidance with verified content; do not leave placeholders in the final output.

## [Exporter name]

**Exporter overview:** [Briefly describe the exporter section and summarize any verified shared behavior. If there is no shared behavior, state that matching and parsing details are provided per model.]

Add a subsection for every model directly below the overview using the standard model template below. Do not duplicate model-specific details in the exporter overview.

## Standard Model Subsection Template

Use the following headings and order for every model:

### Model: [MODEL_NAME] ([FILE TYPE])

**What this model does:** [Plain-language summary of the input it handles and the fields or information it extracts.]

**Matching criteria:**

- **File type:** [Supported file type.]
- **Establishment number:** [Matching value and rules, or state that none is configured.]
- **Other criteria:** [Header, content, or other criteria; state when none apply.]

**Field mapping**

Use the field mapping table format below. Include all mapped mandatory and optional fields. For fields with no applicable mapping, document them separately with the reason.

**Parsing and row handling:**

- [Describe how rows/pages are read and any relevant normalization.]
- [Describe filters for totals, footers, empty rows, or invalid data.]
- [Describe other model-specific behavior.]

Only include statements supported by the code. If a heading does not apply to a model, retain it and say `Not applicable` with a brief explanation. If behavior cannot be determined, say so explicitly rather than infer it.

## Field Mapping Table Format

For each model, create a table with the following columns:

- **Field Name**: The business field name (description, commodity_code, etc.)
- **Status**: Mandatory or Optional
- **Pattern**: The text pattern being matched (without regex syntax)
- **Match Type**: Exact Match, Starts With, Ends With, or Contains
- **Notes**: Any additional context in plain language

Example table format:
| Field Name | Status | Source Column Pattern | Match Type | Notes |
| Description | Mandatory |Description Of All Retail Goods | Contains | Looks for this text anywhere in the header |
| Commodity Code | Optional |Commodity Code | Exact Match | Must match this text exactly |

## Output Requirements

- Output should be in Confluence wiki markup or a format that is easy to copy into Confluence. Use heading levels consistently: exporter headings, then model headings.
- Output sections must appear in this order: page description, table of contents, then exporter sections. Do not include a page title or a "Table of contents" heading.
- Use heading levels consistently: level two for exporters and level three for models.
- Group documentation by parser exporter folder, using the verified exporter display name in each heading and table of contents entry.
- Include every exporter and model found in the repository, including distinct CSV and PDF models.
- Ensure every model in the table of contents has a matching section, and every documented exporter/model appears in the table of contents.
- No new files need to be created; output is for display/copy-paste only.

## Quality & Validation Criteria

- Make one final coverage pass against the model inventory: every exporter and model appears under the correct name and type, and every table-of-contents link targets its section.
- Check that mappings and regex match types agree with the relevant header definitions, and that matching and parsing notes are supported by source code.
- Keep descriptions clear and accessible. Explicitly note any behavior or display name that could not be verified rather than guessing.
