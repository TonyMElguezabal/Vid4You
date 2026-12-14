## Context

`characterParts` only mentions the main character, and attaches the reference sentence, when the cast marks one as `main`. The new session's cast had none, because the creative direction names the main character without describing him and the rules say to keep a description "the creative direction gives".

## Decisions

1. **Rule in the system message, not in code.** The reasoning model writes the scene, so it must put the main character in it and have them guide the others. Code cannot invent what the main character does. A code-only fix would add a character that has no action.
2. **The main character needs no description from the direction.** The rule tells the model to list him anyway with the description "As in the reference image." With a reference image the description is never sent to the image model (existing behaviour), so it cannot contradict the picture.
3. **Applies to every image**, as the User asked for the main character to guide and assist the others. A scene with a comparison still shows the main character beside the people it involves.
4. **Video unchanged**, per the User's wish to keep video adjustments at minimum.

## Risks

- The model may still skip him in a scene that is only a chart. Accepted; checked on a real script in task 5.
