Only promoted, reviewed artifacts belong here, named `<model_version>.json`.
The serving loader reads a file only when its version and hashes are pinned in
`../model-registry.json`. The registry is intentionally empty: this change does
not promote any model. Never copy the documentation's synthetic artifact here.
See `docs/ml/model-serving.md` for promotion and rollback.
