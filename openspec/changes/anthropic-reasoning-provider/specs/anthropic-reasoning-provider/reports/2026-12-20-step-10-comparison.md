# Step 10: real comparison

Same real script for all three: the run "Social Security at 62 vs 67 vs 70" (70 fragments, English, the run's own visual style prompt), read from the app database without changing it. Scratch script and full results (not committed): `/private/tmp/claude-501/s/753649708021/scratchpad/compare.ts`, `/private/tmp/claude-501/s/753649708021/scratchpad/result-*.json`. One request per model, no retry.

| Provider | Time | Pairs | Cast | Avg image / video instruction |
|---|---|---|---|---|
| OpenAI gpt-6-astra (current) | 147 s | 70 | Warry, Paul, Karen, Historical Recipient, Adult Daughter | 499 / 111 chars |
| Claude Sonnet 5.5 | 119 s | 70 | Warry, Paul, Karen | 321 / 75 chars |
| Claude Opus 5.5 | 141 s | 70 | Warry, Paul, Karen, Pioneer Retiree | 352 / 69 chars |

All three returned the right number of pairs and kept Warry as the main character. Token usage and cost were not recorded (the adapter does not read usage); the spend is one request per model, on the order of cents to under a dollar in total.

Observations (mine, not a verdict): OpenAI's instructions are the longest and repeat the style lock and palette on every scene; Opus repeats a shorter style lock; Sonnet leaves it out, which relies on the run's style prompt reaching the image generator separately. Sonnet and Opus keep each scene to one clear visual idea; OpenAI packs more into each.

## Images (10.2)

The User flagged scenes 9, 16, 33, 35, 39, 40 and 43 of that run as mismatched. Each was rendered from each model's instruction through the real image provider (Fal.ai, with the run's reference image and the pipeline's prompt composition: 21 images, no failures) and compared with the original image.

**Verdict (the User): Claude Sonnet 5.5 is the winner.** Its instructions, shorter and built on one concrete object per scene (jar, scale, coins, track), gave the images that matched the narration.

Decision: use Claude Sonnet 5.5 (`claude-sonnet-5-5`) as the reasoning provider. The shipped default is unchanged by this change; the User activates the profile on `/admin` (Providers: add Anthropic with the model `claude-sonnet-5-5`, then choose it under Active providers). `ANTHROPIC_KEY` is already in place.
