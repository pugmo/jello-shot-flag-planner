# Photo to shot grids

The planner chooses a filter from the **longest grid edge**, after fitting
the shot limit and crop. A 15 × 10 tray gets the small profile. A 32 × 21
tray gets the medium one. These dimensions count cups. Palette size remains
a separate choice of 2–12 colors.

| Grid edge | Sampling at each occupied shot | How the colors are assigned |
| --- | --- | --- |
| [1–16](low.md) | 4 × 4 perceptual samples with extra weight on detail near the center | Stronger agreement between neighboring errors |
| [17–32](mid.md) | 4 × 4 samples with gentler detail and center weighting | Weaker agreement so outlines can cross several cups |
| [33–60](high.md) | 2 × 2 perceptual samples with mild sharpening | Stronger agreement, with less influence across sharp edges |

All three preserve the original alpha coverage test. A shot stays empty if
the original crop, mask and coverage calculation left it empty. Fine samples
are cached for the current preview. Changing colors or vibrance can reuse
them. The planner never runs a search over settings on a user's photo.

The design draws on [detail-preserving downscaling](https://www.mergian.de/2016/siggraphasia-dpid/),
[superpixel abstraction](https://gfx.cs.princeton.edu/pubs/Gerstner_2012_PIA/Gerstner_2012_PIA_full.pdf)
and [edge-aware quantization](https://pubmed.ncbi.nlm.nih.gov/26731765/).
The linked size notes explain which parts were adapted and which were
left out. Fixed cup positions, a strict shot budget, small palettes and
fast preview updates shaped those choices.

## Results on held-out images

These results compare the previous planner at `ffc6d67` with the selected
profiles in [app.js](../../app.js). Lower scores are better. Each case is one
scene, size and settings combination. The 124 cases reuse five photos and
two synthetic scenes. The photos were excluded from hill climbing, although
an existing local copy of Chelsea appeared in an early smoke check.

| Edge | Cases improved | Previous loss | New loss | Reduction | Reduction with vibrance off for both |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1–16 | 42/42 | 0.11030 | 0.05195 | 52.9% | 25.9% |
| 17–32 | 41/42 | 0.09878 | 0.05140 | 48.0% | 22.7% |
| 33–60 | 40/40 | 0.08925 | 0.05107 | 42.8% | 15.3% |
| All | 123/124 | 0.09961 | 0.05148 | 48.3% | 21.6% |

The 88 photo cases all improved, with 48.6% lower mean loss. The exception
was the synthetic 18 × 12 rings with four gelatin colors. Two inner outlines
lost continuity and loss rose from 0.08851 to 0.09609. The viewer includes
this case. No parameters were adjusted to fit this result.

**What the score means.** This measures fidelity to the image at cup scale.
It cannot tell whether guests will recognize a face, how translucent a
batch will be, or which version looks better across a table. It favors
moderate contrast. At the default 30% slider setting the new tone adjustment
uses 9% of its full strength (a quadratic response) and suppresses aggressive
sharpening. The previous version can look bolder. The neutral comparison
reruns both converters at zero vibrance to isolate the other changes.

On the held-out large grids the medium filter scored 0.04911 versus 0.05107
for the selected large profile. The large profile uses a quarter as many fine
samples, at most 9,600 for 2,400 cups, avoiding the weighted 4 × 4 pass.
The size thresholds are engineering choices. The experiment did not
establish universal optimal boundaries.

## Reproduce the comparison

Run from the project root with Node 22.13+ and no additional packages.

```sh
node bench/compare.cjs
node bench/compare.cjs test --json
node bench/compare.cjs train
node bench/preview.cjs
node --test tests/photo.test.cjs tests/photo-dither.test.cjs
```

Open `.qa/photo-comparison.html` locally. The self-contained viewer shows
the source, previous dots and new dots for each held-out case. Choose square
pixels to inspect boundaries. The scored reference is independent of this
display choice.

In the tables, `classic` reproduces the old converter, `low` isolates the
4 × 4 detail filter, `mid` is the 3 × 3 superpixel experiment, `high` uses
the 2 × 2 sampling and spatial corrections, and `hybrid` runs the tuned
medium combination at every size. `auto` is the actual dispatch in the app.
The benchmark uses the same functions and color conversion as the planner.
Set `PHOTO_REF=ffc6d67` before running the photo tests to compare the reference
against that revision's actual cells. The regular tests also check the
historical means to catch changes to shared helpers.

## How grading works

[grade.cjs](../../bench/grade.cjs) computes an independent reference from
every source pixel, weighted by alpha and the exact area inside each cup.
It averages perceptual OKLab coordinates, while the fast browser path starts
with linear-light integrals and only samples a finite number of subdivisions.
The comparison uses final 8-bit hex colors. The grade rejects changed masks,
invalid colors, excess palette entries or unexpected gelatin colors.

| Error term | How it is measured | Regular | Dithered |
| --- | --- | ---: | ---: |
| Color | Root mean squared OKLab distance over occupied shots | 35% | 20% |
| Blend | Same distance after a normalized 3 × 3 binomial blur of both grids | 25% | 65% |
| Structure | Local lightness error variance divided by the sum of the two local variances plus 0.0025 | 25% | 10% |
| Edge | Squared difference of signed lightness steps divided by their summed squares plus 0.01 | 15% | 5% |

Structure uses the contrast and structure factor of
[Wang et al. (2004)](https://ece.uwaterloo.ca/~z70wang/publications/ssim.pdf)
with a smaller window and an adjusted stability constant.
[Xue et al. (2014)](https://arxiv.org/abs/1308.3052) motivate comparing
gradients. Here retaining the sign penalizes a reversed edge. The score
is a custom weighted loss. We count horizontal and vertical pairs once and
renormalize around holes. Dither gets a higher blend weight because adjacent
colors should combine at a distance. The [two-tone regression test](../../tests/photo-dither.test.cjs)
checks larger 7 × 7 neighborhoods independently.

The long-edge requests are 10, 14, 16, 18, 24, 32, 34, 40 and 60. The
planner clamps them to 60 × 40, preserves aspect ratio and skips duplicate
sizes. Each grid gets the six-color default at 30% vibrance and one rotating
alternative. The alternatives are four gelatin colors, five colors with
dither, and nine colors at zero vibrance. Each case has equal weight.
These fixtures start after image decoding. Browser workflow tests cover
upload and application separately.

## Repeat the hill climbs

```sh
node bench/climb.cjs low
node bench/climb.cjs mid
node bench/climb.cjs high
node bench/climb.cjs low 5 2027 hybrid
node bench/climb.cjs mid 5 2027 hybrid
```

The arguments are size band, number of starts, seed and optional method.
Each command prints JSON with the baseline, initial and best scores plus
the accepted parameter changes for each start. The search never edits the
app. Only training scenes enter [climb.cjs](../../bench/climb.cjs).

The first start uses fixed settings. The rest start at seeded random points
inside bounded ranges. Each sweep tries both directions of every coordinate,
accepts improvements greater than 1e-9, and caches repeated trials. Four step
sizes run from twice the nominal increment down to one quarter. Each level
ends after a sweep without improvement or twelve sweeps. The strongest
result across starts wins the numerical comparison.

| Training search | Distinct trials within run | Accepted steps | Initial loss | Best loss |
| --- | ---: | ---: | ---: | ---: |
| Small detail filter | 306 | 54 | 0.06762 | 0.06036 |
| Medium superpixel filter | 392 | 87 | 0.07409 | 0.06237 |
| Large spatial filter | 333 | 74 | 0.06567 | 0.06204 |
| Small combined filter | 460 | 67 | 0.05963 | 0.05948 |
| Medium combined filter | 487 | 80 | 0.06062 | 0.06002 |

The five searches evaluated 1,978 parameter sets across runs, with 42
training cases per trial for small and medium grids and 36 for large grids.
A separate seven-start run of the medium superpixel filter with seed 2028
tried another 601 sets without improving its best score.

The selected small profile keeps the starting combination. Its pupil
contrast on the independent 15 × 10 face test was 0.227. The numerical
winner dropped to 0.170 for only 0.26% less training loss. The previous
converter scored 0.219. The selected medium and large profiles use the
best combined and large settings respectively. Keep a fresh set of images
apart when tuning again, as these evaluation results are now known.

## Sample credits

The repository contains only resized 192-pixel-long-edge thumbnails in
[bench/photos](../../bench/photos), stored as gzip-compressed, 8-bit sRGB
P6 images. The viewer and benchmark run offline. The test fixtures are
never requested by the planner.

- [scikit-image 0.24 sample data and credits](https://scikit-image.org/docs/0.24.x/api/skimage.data.html)
  and [original files](https://github.com/scikit-image/scikit-image/tree/v0.24.0/skimage/data)
  supply the astronaut and Hubble field (NASA, public domain), rocket (SpaceX,
  public domain), camera (Lav Varshney, CC0), coffee (Rachel Michetti, CC0),
  Chelsea (Stefan van der Walt, CC0), and clock (Stefan van der Walt, public domain).
- Wikimedia Commons supplies the [macaw](https://commons.wikimedia.org/wiki/File:Ara_Ararauna_close_up.jpg),
  [portrait by Brooke Cagle](https://commons.wikimedia.org/wiki/File:Laughing_woman_in_jean_jacket_%28Unsplash%29.jpg)
  and [glacier](https://commons.wikimedia.org/wiki/File:Mountain_Glacier_Landscape_%28from_AvoPix%29.jpg),
  all marked CC0.

Training uses the astronaut, camera, coffee, macaw and rocket plus the
synthetic badge and face. Evaluation uses the other five photos, mountains
and rings. [scenes.cjs](../../bench/scenes.cjs) defines the split and draws
the synthetic artwork.
