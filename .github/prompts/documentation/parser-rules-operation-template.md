# Defra — Packing list checks

## How packing list checks work

The packing list service reads what the trader has entered, checks that the information it needs is present and in the right format, and applies specified rules for ineligible goods where it has enough information to do so.

### The process at a glance

- Review and clean up the data. Choose the reader for the document layout, pull out the relevant information and remove completely empty product rows.

- Run basic validation checks. Check each remaining row for required details and acceptable formats. Where enabled, check the declared NIRMS designation and, for NIRMS rows, the country code.

- Check for ineligible goods. Where the check applies, compare declared country and commodity code with the rules, taking treatment and exceptions into account.

Overall result: The packing list fails if any check on a product row or on the whole list fails. The service still runs the other checks that apply. If none of those checks fails, the list passes. A pass does not confirm that the trader’s declarations are true.

### Power BI Monitoring

We use Power BI to monitor parser outputs, including why packing lists fail and failure rates for a particular check. The reports only show a particular check as failed, if the parser service was able to run that check and found a problem. A check that did not run is neither a pass nor a failure. For example, the service does not check the country code on a non-NIRMS product row, so if that field is blank, this does not count as a failure. “Not assessed” means a check was skipped; “not validated” means the service does not check that aspect at all, such as whether the declared country is the actual country of origin.

## 1.0 Review and clean up the data

Find the right reader. The service looks for a recognised GB establishment registration number (RMS number) before matching the retailer’s layout to a reader. The standard format is RMS-GB-######-### (six digits, then three), though some formats use different matching rules. If there is no matching reader for the layout, the packing list cannot be checked.

Pull out the information. Each reader (called a parser) maps its own layout and column names to a common set of fields. These include the registration approval and establishment numbers, and, for product rows, commodity code, nature of product, treatment type, description, number of packages, total net weight, weight unit, NIRMS designation (i.e. NIRMS or non-NIRMS) and country of origin. Some readers can fill in row values from a header or a statement that applies to several rows. Finding a “Type of Treatment” column tells the reader where to look; it does not check the values in that column.

Remove completely empty product rows. The service ignores row location when deciding if a row is empty. If any data field has a value, the row stays and is checked. For presence checks, a missing value or empty string counts as empty; a value made up only of spaces does not.

## 2.0 Run basic validation checks

The first three checks apply to the whole packing list, whilst the remaining checks focus on particular items.

| Field                | What must pass                                                                                                                                                                                                               | What the check does not verify                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registration         | There must be a registration approval number. If the GB RMS number is missing, the packing list will fail.                                                                                                                   | Whether the RMS number is correct and matches the official register.                                                                                                 |
| Dispatch location    | One GB establishment of despatch number must be present. If there is more than one the PL will fail.                                                                                                                         | Whether the declared dispatch location is correct.                                                                                                                   |
| Product rows         | At least one product row must remain after the service removes empty rows. If there are no rows the packing list can’t be checked and it fails.                                                                              | Whether the service extracted every product in the original document.                                                                                                |
| Product identifier   | Every row needs a commodity code, or both the nature of the product and its treatment type. Otherwise, the row fails.                                                                                                        | Whether the information provided describes the actual goods.                                                                                                         |
| Commodity (CN) code  | If supplied, the CN code must contain only digits after spaces and other whitespace are removed. A CN code may fail (e.g. it contains letters) even if the alternative treatment type/nature of product details are present. | Code length, whether the code exists in a catalogue, or whether it matches the description.                                                                          |
| Nature and treatment | Both must be present if there is no CN code. Treatment is also used in stage 3 where applicable.                                                                                                                             | Whether the nature and treatment types are recognised categories or spelled correctly. It does not check if the treatment of product nature is actually carried out. |
| Product description  | Any value must be present.                                                                                                                                                                                                   | Whether the description is meaningful, accurate or consistent with the code.                                                                                         |
| Number of packages   | A non-negative number must be present (for example, 0 or 1.5).                                                                                                                                                               | Whether it is a whole number or agrees with the document totals.                                                                                                     |
| Total net weight     | A non-negative number must be present (for example, 0 or 1.5).                                                                                                                                                               | Whether the weight is plausible or agrees with the document totals.                                                                                                  |
| Net-weight unit      | The text must contain kg, kgs, kilo, kilos, kilogram or kilograms, regardless of capitalisation. Missing or unmatched units fail.                                                                                            | Whether the full text is an exact unit name or whether it is the correct unit. Matches within longer text count.                                                     |

### Extra checks on some layouts: NIRMS and country of origin

These checks run only if the selected reader has country validation enabled. If it is off, the service skips the NIRMS, country and ineligible goods checks. The core checks still run.

- Is the NIRMS designation recognised? A missing or unrecognised value fails the check. The accepted values listed in the validation notes are:

- NIRMS: yes, nirms, green, y, g, green lane, cafe exempt.

- Non-NIRMS: no, red, n, r, red lane.

The check recognises the declaration; it does not confirm that the goods qualify for it.

If the row is NIRMS, are all country codes valid? Country of origin must be present. Every code must be a recognised two-letter ISO country code. In a live environment, the ISO country-code list comes from MDM and is cached in S3 and memory. Static JSON country-code data is used only as an emergency fallback if MDM-derived and cached data are unavailable. Multiple codes can be separated by a comma or an ampersand (&). A missing or unrecognised code fails. The check does not verify actual origin and does not run on non-NIRMS rows.

## 3.0 Check for ineligible goods

Can the service run the check? It checks a product on a packing list only if:

- country validation is enabled for the reader,

- the item shows as NIRMS,

- the ISO country code is present and valid,

- a commodity (CN) code has been supplied.

If any of these conditions are missing, the check is not assessed against the ineligibility list. Any separate validation failure from section 2 still counts. A row can meet the basic identifier requirement using nature and treatment alone, but without a commodity code it cannot be assessed here.

Does a prohibition apply? In a live environment, the service uses ineligibility rules sourced from MDM through the scheduled MDM-to-S3 and in-memory cache flow. Static JSON ineligibility data is used only as an emergency fallback when MDM-derived and cached rules are unavailable. The check compares the country code, commodity code and treatment type against the applicable rules. If a prohibition applies, the item fails and the output for the whole packing list is ‘fail’. Where there is more than one item failing, each item is listed in the extra information provided to APHA. If items do not match the ineligible-items rules, then the packing list passes (assuming the checks in earlier stages also pass).

### How treatment affects the decision

MDM has pre-set options; Fresh, None, Tinned, Chilled, Not Processed, Not Dried, Frozen, Raw and Unprocessed. This means only these options may be chosen for the ineligibility list, whilst traders may enter any value. The comparison is against the wording, so a simple mis-spelling can mean the item can have a ‘pass’ when a word such as ‘unprocessed’ is mis-spelt. The service does not correct spelling or match synonyms.

Example: If a matching rule prohibits goods declared as “Chilled”, “ chilled ” matches the treatment condition, but “Chiled” can miss it. Other applicable rules or failures may still affect the result.
