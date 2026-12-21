# Upload the trained Nimbus model here

Upload the files Claude generated directly into this folder. Do not put them inside another nested folder.

Required runtime files:
- `nimbus-model.bin`
- `model-config.json`
- `anime-mapping.json`
- `inference.js`

Optional documentation file:
- `evaluation.json`

After uploading, commit the files to GitHub. Cloudflare Workers Builds will deploy them automatically.

The application loads the model from `/model/` and expects `inference.js` to export `loadModel(buffer, config, mapping)` and `predict(model, profile)`.
