# Step 5: unit tests and database state

## Commands

In `backend/`: `npm test`, `npm run typecheck`, `npm run lint`.

## Results

- Tests: 3282 passed, 11 skipped, 0 failed (243 files passed, 5 skipped).
- Typecheck and lint: clean.
- New: `prompt-composition.test.ts` (13), `character-consistency-pipeline.test.ts` (8), cast cases in `visual-instructions.test.ts`.
- Updated: the old contract and byte-identical-request tests in `visual-instructions.test.ts`, the reasoning answer in `adapter-contract.test.ts`, the `generated-texts.json` shape in `scene-registration.test.ts`.

## Database (`backend/data/skeleton.sqlite`, the test database)

| Table | Before | After |
| -- | -- | -- |
| runs | 1 | 1 |
| scenes | 2 | 2 |
| app_settings | 1 | 1 |
| schema_migrations | 27 | 28 (migration 29 applied) |

The suite resets this database by design; the application's own database is not used.
