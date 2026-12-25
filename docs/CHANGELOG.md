# Changelog

Every correction to a fact is listed here: the fact path (`file.recordId.field`), the old value,
the new value, the source and the reason. Changes to the tooling are listed too. Versions follow
semantic versioning from `data-v1.0.0`; before that, consumers pin commits of `main`.

## Unreleased

### Added
- The repository, split out of the 3D app (`MentalGear/raschpetzer-model-digital-3d`) with
  `git filter-repo`: the nine fact files, the facts validator, `DATA_CREDIBILITY.md` and the
  generated `RASCHPETZER_DATA.md`, with their full history.
- JSON Schemas (2020-12) for every data file in `schema/`, checked with ajv.
- Citation rules: every documented number needs a source and, from a paginated document, a
  locator; locators follow one format; pages are checked against the source's page count. The
  gaps found when the rules were introduced are listed in `scripts/citation-exceptions.json`
  (17 entries: 7 locator formats, 10 numbers without a locator).
- `tests/`: fixtures that must fail validation, and their runner (`npm test`).
- `scripts/build-docs.mjs`: generates `docs/RASCHPETZER_DATA.md` (moved from the 3D app's
  `bake.mjs`; the output is unchanged apart from its header line).
- README, licences (CC-BY-4.0 for the data, MIT for the scripts), CODEOWNERS, CI.

### Fact corrections
- None. The data is exactly as it was in the 3D app at the split (its commit `2943dce`).
