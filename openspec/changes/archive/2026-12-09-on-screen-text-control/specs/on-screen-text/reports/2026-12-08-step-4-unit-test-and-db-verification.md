# Step 4: unit tests and database state

## Commands

In `backend/`: `npm test`, `npm run typecheck`, `npm run lint`.

## Results

- Tests: 3289 passed, 11 skipped, 0 failed (243 files passed, 5 skipped).
- Typecheck and lint: clean.
- New cases in `prompt-composition.test.ts`, `visual-instructions.test.ts` and `character-consistency-pipeline.test.ts`.
- Updated: two request tests in `image-stage.test.ts` and the instruction lookup in `image-sweep.test.ts`.

## Database (`backend/data/skeleton.sqlite`, the test database)

| Table | Before | After |
| -- | -- | -- |
| runs | 0 | 1 |
| scenes | 0 | 2 |
| app_settings | 1 | 1 |
| schema_migrations | 29 (newest 30) | 29 (newest 30) |

Deviation: the counts were taken before the second full run, so migration 30 was already applied. The suite resets this
database by design; the application's own database is not used.
