# Step 7: manual API test

Server on port 3192 (not the app's 3100) with an isolated `DB_PATH`, `PROJECTS_ROOT`, `PROVIDER_KEY_PATH` and an empty `SECRETS_PATH` in a temporary folder, an administrator password, and neither `ANTHROPIC_KEY` nor `OPENAI_KEY` in the environment. The folder was removed afterwards. No request left the machine: the connection test was run only with no key (no request is made), and the fake key was never used for a test.

- `GET /admin/provider-types`: the reasoning stage lists `openai-reasoning` and `anthropic-reasoning`.
- `POST /admin/provider-profiles` with the new type, model `claude-sonnet-5-5` and no key: 201, `keyStatus: "missing"`, `usable: false`, with the problem "no API key is stored or found for this provider".
- The same with the model `https://example.com/m`: 400 naming `model` ("must be a model identifier, not a URL"). With an extra `baseUrl` field: 400 naming `baseUrl` ("unknown parameter"). Nothing was stored for either.
- `POST /admin/provider-profiles/:id/test` with `{}` and no key: 200, `outcome: "no-key"`.
- Activating the profile without a key: 409 `not-usable`.
- A second profile (model `claude-opus-5-5`) created with a made-up key: 201, `keyStatus: "stored"`, `keyHint: "0000"`; activating it: 200, and `GET /admin/providers` showed it as the active reasoning provider with the OpenAI profile and both Claude profiles selectable.
- Switching back to the OpenAI profile: 409 `not-usable`, only because this isolated environment has no OpenAI key (the profile has none stored or in the environment).
- The made-up key appears in no profile listing and not in the server log. The database had 0 runs.
