## Context

The first rule worked on an explainer script and failed on a story script: "list the main character the direction names" lost against a script whose subject is another person. The User asked for more and stronger information in the prompt, not for a code guard.

## Decisions

1. **State the priority.** The rule says it wins over how the script presents its people, names where the main character can be found in the direction, and says a story's protagonist is a secondary character the main one accompanies.
2. **Repeat it at the end.** Models weigh the last message heavily and a long creative direction dilutes an early rule, so a short system message after the user message repeats the rule. Only sent with a creative direction: without one nobody is named.
3. **No hard-coded name.** The rule describes the role, never "Warry".
4. **No code guard.** A cast without a main character is legitimate for a style that names none, and code does not know the name. A guard can be added later if the prompt is not enough.
5. **Video and images unchanged.**

## Risks

- Still not guaranteed: a prompt is advice. Checked on a real story script in task 5.
