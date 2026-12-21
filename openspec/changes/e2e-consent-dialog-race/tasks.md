## 0. Branch
- [x] 0.1 Create `fix/e2e-consent-dialog-race` from UAT

## 1. Fix
- [x] 1.1 Add `e2e/support/openStartForm.ts`: goto `/`, wait for "Not now" (up to 5 s), click it, expect no dialog, return the "Start a project" form
- [x] 1.2 Use it in `main-flow`, `narration-redo`, `scene-rebuild-clip-only` and `final-video-build-progress`

- [x] 1.3 Give the playback polls of `scene-clips`, `voice-over-player` and `narration-redo` a 20 s timeout

## 2. Verification
- [x] 2.1 Run the full E2E suite 10 times: every run passes; report `reports/YYYY-MM-DD-step-8-e2e-test.md`
- [ ] 2.2 Update docs if they describe the E2E conventions; run `graphify update .`
