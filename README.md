# raschpetzer-database

The facts about the **Raschpëtzer**, the Roman qanat at Walferdange (Luxembourg), each with
its source. It is one cited, validated dataset, the single source of truth for every
Raschpëtzer project:

- the 3D app ([raschpetzer-model-digital-3d](https://github.com/MentalGear/raschpetzer-model-digital-3d));
- the visitor guide;
- the public demo.

Each fact is stated once here, and the projects read it from here instead of keeping copies.

## Scope

| In this repo | Not in this repo |
|---|---|
| Facts: shafts, gallery, geology, hydrology, the site and its timeline, places (POIs), the OSM shaft nodes | **Render config** (camera, colours, board look, tour paths, icons, photos): it stays in each app, e.g. the 3D app's `data/render/` |
| Sources, with locators | **Prose, translations and media** (long texts, photos, figure scans, editorial approval): they stay in the guide, which cites the ids here |
| Paradata: the reasoning behind every modelled, inferred or reconstructed value | The guide's private material |
| The schemas, the validator and the credibility invariants | |

The repo is public, so it holds only the public, factual layer.

## Layout

```
data/      shafts, gallery, geology, hydrology, site, poi, osm-shafts, sources, paradata (*.json)
schema/    JSON Schema 2020-12, one per data file, plus defs.schema.json (shared definitions)
scripts/   validate.mjs            schemas (ajv) + citation rules + invariants; exports validateFacts()
           citation-exceptions.json  known citation gaps, each with a reason
           build-docs.mjs          generates docs/RASCHPETZER_DATA.md
docs/      DATA_CREDIBILITY.md (which source is trusted for what), CHANGELOG.md,
           RASCHPETZER_DATA.md (generated, do not edit)
tests/     fixtures/ (edits that must fail validation) and run.mjs
```

```
npm ci
npm run validate     # the facts: schemas, citations, invariants
npm test             # the validator's tests
npm run docs         # regenerate docs/RASCHPETZER_DATA.md after a data change
```

## Addressing facts

A fact is addressed as **`file.recordId.field`**, never by its position in an array:

- `shafts.P5.depthM` is the depth of shaft P5 (36);
- `site.site.servicePeriod` is the service period;
- `geology.li2Base.masl` is the base of the Luxembourg sandstone at each shaft.

Records in arrays have a stable `id`. Changelog entries, the guide's citations and other
consumers all use these paths.

## Provenance

- **Sources:** every record names a `source`, an id from `data/sources.json`. Each field can
  override it in `_prov.<field>`: `{ source, loc, status, note }`.
- **Status:** `status` is one of `documented`, `inferred`, `reconstructed`, `modeled`,
  `estimated`, `schematic` or `hypothetical`. A field inherits its record's status unless its
  `_prov` entry overrides it.
- **Paradata:** a value that is not documented points to its reasoning with
  `paradataRef: ["pd-…"]` (see `data/paradata.json`).
- **Conflicting values:** they go in `_prov.<field>.alt`, with a `resolution` naming the
  paradata entry that settles them. A range states what it applies to (its scope).

### Citations

`scripts/validate.mjs` enforces two rules:

1. **Every documented number has a source and a locator.** This covers a number, a
   `[min, max]` range, or a map of numbers, on any record, with status `documented`.
   - **Source:** the number needs a resolvable source.
   - **Locator:** when that source is a paginated document (a book, article or leaflet), the
     number also needs `_prov.<field>.loc`. Figures carry their own locator in
     `sources.json`. Datasets and field surveys have no page, so they need no locator.
   - **Exempt:** `order`, the record's place in its list, and `modelPos`, the schematic layout,
     which makes no physical claim.
2. **Locators follow one format.** A locator is one or more parts joined by `; `, or by `, `
   inside one reference. Each part is one of `p.N`, `p.N-M`, `fig.N-M`, `fig.N-M legend` or
   `table N-M`. For example: `p.14`, `p.26-27`, `fig.4-2`, `p.14; fig.4-2`,
   `p.30, table 6-1`. Pages are checked against the source's page count.

Gaps that existed when these rules were introduced are listed, each with its reason, in
`scripts/citation-exceptions.json`.

- **Never invent a source to clear a gap.** Fix the data, or leave the exception in the list.
- **The list can only shrink.** An exception that no longer matches fails validation, so it
  must be removed once its gap is fixed.

### Changing a fact

- **The pull request:** it must cite the source and locator, and update `docs/CHANGELOG.md`
  with the fact path, the old value, the new value, the source and the reason.
- **Checks:** run `npm run validate`, `npm test` and `npm run docs`. CI runs the same three
  checks on every pull request and on every push to `main`.

## Roles

- **The scientific advisor** has a veto on truth: what is documented, what is inferred, and how
  certain a statement may sound.
- **The pedagogy owner** owns the visitor wording ("simplify, don't falsify"). The wording lives
  in the consumers and, later, in this repo's claims.
- **The repository owner** (`CODEOWNERS`) reviews and merges. The advisor and the pedagogy owner
  are added as code owners once they have GitHub accounts.

## Using the data

**Before v1** (now), consumers add this repo as a **git submodule pinned to a commit** on
`main`, e.g. at `vendor/raschpetzer-database`:

```
git submodule add https://github.com/MentalGear/raschpetzer-database vendor/raschpetzer-database
git submodule update --init          # contributors, after cloning the consumer
```

- **Which commits are safe:** every commit on `main` has passed this repo's CI, so any pinned
  commit is a validated one.
- **Moving the pin:** moving to a newer commit is a deliberate pull request in the consumer.
- **What each consumer's CI does:**
  - checks out with `submodules: true`;
  - fails if the submodule is dirty or not at the recorded commit (`git submodule status`
    shows `+` or `-`);
  - runs `node vendor/raschpetzer-database/scripts/validate.mjs`. The validator needs `ajv`,
    which Node also finds in the consumer's own `node_modules`.
- **Importing the validator:** a consumer can call `validateFacts()` from `scripts/validate.mjs`
  to build its own checks on top, as the 3D app does.

**From v1.0.0,** tagged releases (`data-vX.Y.Z`) publish the merged data, the schemas and a
`manifest.json` with sha256 checksums. Consumers then pin a release and verify its checksum.
The submodule path can stay; only how it is updated changes.

Claims, errata, `lint-facts` and the release pipeline come with v1.

## Licence

- **Data** (`data/`, `schema/`, `docs/`): [CC-BY-4.0](LICENSE). Cite this dataset, and cite
  the primary sources in `data/sources.json` for individual facts.
- **Not included:** figures, photographs and scans from the sources. They remain under their
  owners' rights.
- **Scripts and tests:** [MIT](LICENSE-CODE).

## History

This repo was split out of the 3D app with `git filter-repo`. The history of every fact file
goes back to its first commit there and is kept as provenance. `scripts/validate.mjs` was
the facts part of the app's validator, `scripts/validate-facts.mjs`, cut out of its combined
`validate.mjs`. Both histories are here.
