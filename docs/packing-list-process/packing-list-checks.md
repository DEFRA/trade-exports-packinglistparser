# Defra — Packing list checks

## How packing list checks work

The packing list service reads the trader’s information, checks that required details are present and in the correct format, and applies ineligible-goods rules where enough information is available.

### The process at a glance

1. Review and clean the data. Identify the document layout, extract the information and remove completely empty product rows.
2. Run basic validation checks. Check the remaining rows for required details and acceptable formats.
3. Run NIRMS and country checks where enabled for the selected layout.
4. Check for ineligible goods where the required information is available.

The packing list fails if any applicable check fails. The service runs the other applicable checks rather than stopping at the first failure. If none fails, the list passes. A pass does not confirm that every declaration is true.

### Power BI monitoring

Power BI shows a check as failed only if the check ran and found a problem. A check that did not run is not a pass or a failure.

- “Not assessed” means the check was skipped because a prerequisite did not apply.
- “Not validated” means the service does not check that aspect of the data.

## 1.0 Review and clean up the data

The service first looks for a recognised GB RMS number and matches the retailer layout. The standard format is `RMS-GB-######-###` (six digits, then three), although some supported formats use special matching rules.

If no recognised RMS number or matching layout is found, the packing list cannot be checked normally.

The parser extracts a common set of fields, including commodity code, nature of products, treatment, description, package count, net weight, weight unit, NIRMS designation and country of origin. It also extracts registration and establishment numbers.

Recognising a column does not validate the value in it. Finding a “Type of Treatment” column identifies where treatment is read, but does not establish that the value is recognised or correct.

A row is removed only when every mapped product field is `null` or `undefined`, excluding the row location. Any row containing data remains for validation.

For presence checks, `null`, `undefined` and an empty string are empty. A value made only of spaces is not empty.

## 2.0 Run basic validation checks

| Field                | What must pass                                                                                                                          | What the check does not verify                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Registration         | A registration approval number must be present and the parser must not report a missing-RMS result.                                     | Whether the RMS number is correct or in an official register.         |
| Dispatch location    | No more than one establishment number may be listed.                                                                                    | Whether the declared dispatch location is correct.                    |
| Product rows         | At least one product row must remain.                                                                                                   | Whether every product in the document was extracted.                  |
| Product identifier   | The row needs a commodity code, or both nature and treatment.                                                                           | Whether the identifier describes the actual goods.                    |
| Commodity (CN) code  | If supplied, remove whitespace and check that the result contains digits only. It fails even if nature and treatment are also supplied. | Code length, catalogue existence or consistency with the description. |
| Nature and treatment | Both are required only if no commodity code is supplied.                                                                                | Whether the values are recognised or treatment occurred.              |
| Product description  | A value must be present.                                                                                                                | Whether it is meaningful or accurate.                                 |
| Number of packages   | The value must be present and convert to a non-negative number. Zero and decimals are accepted.                                         | Whole-number status or agreement with document totals.                |
| Total net weight     | The value must be present and convert to a non-negative number. Zero and decimals are accepted.                                         | Whether the weight is plausible or agrees with totals.                |
| Net-weight unit      | Text must contain `kg`, `kgs`, `kilo`, `kilos`, `kilogram` or `kilograms`, ignoring case.                                               | Exact unit name or whether it is the correct unit.                    |

### Extra checks on some layouts: NIRMS and country of origin

These checks run only when the selected layout enables country validation. If disabled, the service skips NIRMS, country and ineligible-goods checks but still runs core checks.

Country validation is enabled for many supported layouts, including ASDA3 and TESCO3, ASDA4, ICELAND2, SAVERS2, GIOVANNI3, GREGGS1 and MANDS1. It is disabled for BOOTS1, FOWLERWELCH1 and GIOVANNI2 Excel layouts.

#### Is the NIRMS designation recognised?

When enabled, a missing or unrecognised value fails the check.

Recognised NIRMS values include `yes`, `nirms`, `green`, `y`, `g`, values beginning `green lane`, and café-exempt variants. Recognised non-NIRMS values include `no`, `red`, `n`, `r`, values beginning `red lane`, and non-NIRMS variants.

The check recognises the declaration; it does not confirm that the goods qualify for NIRMS or non-NIRMS status.

#### Are the country codes valid?

A recognised NIRMS row must have a country of origin. Every supplied code must be a recognised two-letter ISO code.

Multiple codes may be separated by commas or ampersands. `GB, FR` contains two valid codes. `GB FR` is one invalid code, and `GB,` has an empty second code.

Country of origin is not checked on non-NIRMS rows or layouts with country validation disabled. This check does not verify actual origin.

In a live environment, ISO codes come from MDM and are cached in S3 and memory. Static JSON data is an emergency fallback only.

## 3.0 Check for ineligible goods

An assessment runs only if country validation is enabled, the item is NIRMS, the country is present and valid, and a commodity code is supplied.

If a prerequisite is missing, the assessment is **not assessed**. A separate missing or invalid-field failure still counts. Nature and treatment without a commodity code cannot be assessed here.

In a live environment, ineligible-goods rules come from MDM and are cached in S3 and memory. Static JSON rules are an emergency fallback only.

The service compares the country, commodity-code prefix and treatment with the rules. If a rule prohibits the goods, the packing list fails and the affected row is reported.

### How treatment affects the decision

Treatment is trimmed and compared ignoring case, but spelling and synonyms are not corrected. `chilled` matches `Chilled`; `Chiled` does not.

Exception rules begin with `!` and take precedence over standard rules. The goods are allowed only if treatment matches the text after `!` in a matching exception.

## Overall result

The packing list fails if any applicable product or packing-list check fails. It also fails if no product row remains or more than one establishment number is listed.

Invalid package counts and net weights are cleaned from the returned data after their failures are recorded.

A pass does not prove that every product was extracted or that the RMS number, dispatch location, country of origin or trader declarations are accurate.
