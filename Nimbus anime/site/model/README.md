# nimbus-model

A collaborative denoising autoencoder trained on real anime ratings (`ratings.csv`, userID, animeID, rating).

## Files
- `nimbus-model.bin`: trained weights, float32 little-endian, 24.6 MB
- `model-config.json`: tensor offsets, preprocessing, forward pass
- `anime-mapping.json`: model index <-> anime ID (animeID from the CSV, treated as the MAL ID)
- `evaluation.json`: measured results and loss history
- `inference.js`: dependency-free browser/Node inference, checked against the Python forward pass
- `training_code.zip`: the parsing, preprocessing, training and evaluation code

## Data
148,170,496 rows, 1,774,522 users, 20,237 anime. No invalid rows. 3,390,648 duplicate user-anime pairs removed
(highest rating kept). Rating 0 is assumed to mean "watched, not rated". Catalogue: the 6,000 anime with the most
training users. Users with fewer than 5 catalogue entries were dropped, leaving 1,769,950 (1,592,887 train,
88,580 validation, 88,483 test). 141.6M interactions used, 127.5M of them for training.

## Model and training
Input: watched flags and centred ratings for a user's list, randomly corrupted (10-70% dropped).
One tanh hidden layer of 256 units, two output heads:
watched probability (binary cross-entropy over all 6,000 items) and rating (squared error on rated items only).
Adam, batch 512, one CPU core, no GPU. 9 complete epochs used (lowest validation loss).
Validation loss was still slowly falling when training was stopped, so early stopping did not trigger.

## Test results (users never seen in training, 20% of each list held out)
| Ranking | Model | Popularity |
|---|---|---|
| Recall@10 | 0.569 | 0.264 |
| Recall@20 | 0.612 | 0.319 |
| NDCG@10 | 0.536 | 0.227 |

| Rating | MAE | RMSE |
|---|---|---|
| Model | 0.887 | 1.234 |
| Item mean + user offset | 1.023 | 1.401 |
| Item mean | 1.273 | 1.696 |
| Global mean | 1.442 | 1.857 |

## Usage
```js
import { loadModel, predict } from './inference.js';
const [buf, config, mapping] = await Promise.all([
  fetch('nimbus-model.bin').then(r => r.arrayBuffer()),
  fetch('model-config.json').then(r => r.json()),
  fetch('anime-mapping.json').then(r => r.json())]);
const model = loadModel(buf, config, mapping);
const out = predict(model, [{ id: 20, rating: 9 }, { id: 726, rating: 0 }]);
const recs = out.filter(o => !o.seen).sort((a, b) => b.watched - a.watched).slice(0, 20);
```
Input: `{id, rating}` per anime (rating 1-10, or 0 if unrated). Output for all 6,000 anime:
`watched` (0-1), `rating` (1-10), `seen`.

## Limitations
- The data has no timestamps, so the holdout is random rather than "predict the future". Real use will likely score lower.
- Anime outside the 6,000 cannot be used as input or recommended.
- Calibration of the watched probability was not checked.
- Rank by `watched`. Sorting by predicted rating alone was not evaluated.
- Related entries (sequels etc.) are not filtered out.
- The validation RMSE in the loss history includes input items, so use the test table above.
