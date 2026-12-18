# Reference: sample practicum report

`sample-report.pdf` is a real, finished report (2 students, 79 pages) that the Practicum Portal must be able to reproduce.

- `assets/header/`  : the two logos printed in the page header on every page.
  - `header-left-school-crest.jpg`  (97x98 px, left)  - Immaculate Conception I - College of Arts and Technology
  - `header-right-csit.jpg`        (130x129 px, right) - CSIT department
  - Low resolution. Replace with higher-resolution originals when available.
- `assets/content/` : every unique content image in the PDF, named `p<page>_<section>_x<id>`.
  The `<section>` word matches a `key` in `src/domain/reports/model.ts` `sectionTemplates`.
- `assets/manifest.json` : file, role, section, size and source pages for each image.

These are DEMO / TEST assets only. Do not ship real student documents (signed forms, IDs, certificates) to production.
