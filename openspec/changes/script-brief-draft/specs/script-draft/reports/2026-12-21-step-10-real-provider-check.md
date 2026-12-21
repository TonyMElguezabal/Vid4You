# Step 10: check with the real provider

Real requests to Anthropic (`claude-sonnet-5-5`, `ANTHROPIC_KEY` from the secrets file) through `createAnthropicScriptWriter`, run by a scratch script outside the repository. One topic for all three: "Why most people underestimate how much a small monthly savings habit grows over 30 years". The User confirmed the spend; no cost figure was recorded (about 3,300 words of output in all).

| Brief | Time | Words | Estimated at 150 wpm | Target |
|---|---|---|---|---|
| A: 8 min, calm teacher, hook "What if $200 a month quietly became six figures?" | 27 s | 1,457 | 9.7 min | 8 min |
| B: 8 min, calm teacher, no hook | 24 s | 1,321 | 8.8 min | 8 min |
| C: 3 min, humorous, no hook | 11 s | 492 | 3.3 min | 3 min |

Checks (script, then reading):
- **Length:** all three overshoot: A by 21%, B by 10%, C by 10%. The word budget in the prompt can be lowered if the User wants tighter lengths; not changed.
- **Hook:** A opens with the User's hook word for word and promises a payoff later. B and C invented their own (B a "guess how much it grows" question, C "the most expensive sandwich you will never eat").
- **Markdown and stage directions:** none in any draft (no headings, lists, bold, backticks, brackets or "(pause)"-style notes). Plain paragraphs only (19, 24 and 9).
- **Invented figures:** none presented as fact. Every figure is spelled out and framed as an illustration (an assumed 4 to 7% return, made-up characters such as Dana and Marcus). The one digit figure, `$200`, is the User's hook. One spot check: $200 a month for 10 years is $24,000 contributed, and the draft's roughly $35,000 matches 7% growth.
- **Tones:** calm teacher in A and B, humorous in C (jokes tied to the math); no blend was tried in this run.

Verdict: the writer works with the real model for the three briefs. The User judges the drafts' quality (the files were given to them); the length overshoot is the one open point.
