# Third-party notices

## Free Exercise DB

Thanks to yuhonas and the contributors to Free Exercise DB and wrkout/exercises.json. We reviewed the exercise metadata and candidate photo pairs at revision `a304abf2afcf2d2e89db658431f2a1ae52b5ebf1`. The project releases its exercise JSON into the public domain under the Unlicense. [Free Exercise DB license and attribution](https://github.com/yuhonas/free-exercise-db/blob/a304abf2afcf2d2e89db658431f2a1ae52b5ebf1/README.md#license--attribution)

The upstream project documents third-party ownership of the scraped photos, and Free Exercise DB has an open provenance review for those images. Photo redistribution rights could not be verified. FitLog currently bundles zero photos from this source. [Original upstream notice](https://github.com/wrkout/exercises.json#exercisesjson) · [Photo provenance discussion](https://github.com/yuhonas/free-exercise-db/issues/13)

Run `node scripts/sync-exercise-media.mjs` to regenerate the bundled photo map from individually reviewed entries. To add an entry, verify the exercise variant and frame order, and document the creator, asset link and redistribution license here. The script uses Git and Python with Pillow when at least one approved entry is present. Set `FITLOG_MEDIA_PYTHON` if the Python executable has a different name.
