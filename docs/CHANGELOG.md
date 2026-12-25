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
- `shafts.P-5.notes`: old "… channel floor breached, water lost into limestone fissures;
  rebuilt in concrete." New: "Yellow-sand filled; channel found at 10 m. Site of the 'geological
  accident': the channel floor is breached and the water is lost into limestone fissures, as it
  still is today. When the breach happened is unclear, possibly already in Roman times (p.12,
  p.23); remains of a presumed attempted Roman repair are on show at the spot (p.32). All the
  concrete here is modern: a structure protecting the breach area, the shaft rebuilt in concrete
  elements, and the 17 m visitor gallery (p.20-21, p.32). It is not a Roman repair." Source:
  `brochure2018`, locator now `p.12; p.20-21; p.23; p.32`. Reason: the old wording read as a
  Roman repair of the channel in concrete (SSOT plan conflict 9); wording reviewed by the
  scientific advisor.
- `shafts.P-5.surfaceState`: old "channel rebuilt in concrete below the geological-accident
  point"; new "shaft rebuilt in modern concrete elements, breach area protected by a modern
  concrete structure". Same source and reason.
- `geology.raschpetzer-geology.strata[li2]._prov.thicknessRangeM.scope` (new): the 30-80 m range
  is the formation on the plateaux around Walferdange (`brochure2018` p.6), not the qanat site,
  where the sandstone reaches about 20 m deep (p.14, fig.4-2). The value is unchanged. Reason:
  consumers quoted the range as the thickness under the Pëtschend plateau (SSOT plan conflict 5).
- Chronicle locators (values unchanged). The chronicle of the excavations is on p.7-12 of the
  English brochure (p.11 holds only photos); the 1913-1986 events are on p.7-9, not p.11-12:
  - `site.timeline.first-excav` `_prov.fromAD.loc`: `p.11` → `p.7` (1913, P1 and P5 cleared to
    about 10 m);
  - `site.timeline.speleo` `_prov.fromAD.loc`: `p.11` → `p.8` (1964 GSL descent, 1967 GSL
    clearance, 1968-70 SIT to 25.5 m; note expanded);
  - `site.timeline.rediscovery` `_prov.fromAD.loc`: `p.11-12` → `p.8-9`;
  - `site.timeline.dormant` `_prov.fromAD.loc`: `p.4; p.11` → `p.4; p.7`;
  - `shafts.P1._prov.dates.loc`: `p.11` → `p.7`; `shafts.P5._prov.dates.loc`: `p.9; p.11-12`
    → `p.7; p.8-9`.
  - `site.timeline.explore-east` `_prov.fromAD.loc`: `p.12; fig.3-1` → `p.10-11; fig.3-1`
    (1987-1991, P8 oak beam: p.10; the 1987 P4 tunnel: fig.3-12, p.11);
  - `site.timeline.explore-west` `_prov.fromAD.loc`: `p.12; fig.3-1` → `p.10; p.12; fig.3-1`
    (1992 and 1994: p.10; 1996 P-4, P-5A, P-7A: p.12).

### Tooling
- `schema/defs.schema.json`: `provEntry` gains an optional `scope` string.
- `scripts/build-docs.mjs`: prints a strata thickness range's scope.
