# Preserving edges at medium grid sizes

[Gerstner et al., *Pixelated Image Abstraction with Integrated User Constraints*
(2013), §§4.1–4.3](https://cragl.cs.gmu.edu/pixelate/pixelated_image_abstraction-journal-300dpi.pdf)
show why palette selection and sampling interact. If a boundary splits a
cell, the average of its colors can cost a palette entry and soften the
outline. Their method alternates between grouping source pixels into regions
and revising the available colors. Their 22 × 32 portrait example is close
to the scale of a medium tray.

[Achanta et al., *SLIC Superpixels Compared to State-of-the-Art Superpixel
Methods* (2012)](https://infoscience.epfl.ch/entities/publication/605ab010-dcfa-4dcf-bb55-ddf0eda015ba)
assign pixels within a local neighborhood using color and position. Keeping
the search local makes that idea practical in a live preview.

## Experimental method in [bench/superpixel.js](../../bench/superpixel.js)

- Sample a 3 × 3 grid inside each shot and average those samples in OKLab.
  This reduces the influence of bright backgrounds on dark strokes. Seed a
  small provisional palette from these means. Each shot's nearest
  provisional color guides the next pass.
- Revisit the same samples. The center stays put. An outer sample
  may contribute to a neighboring shot across a shared edge if doing so
  reduces squared OKLab error by more than the spatial penalty. For a move
  from ⅓ to ⅔ of one grid spacing, that penalty is compactness² × ⅓.
- Blend the resulting mean with the original 3 × 3 mean. Refit the final
  palette, optionally restricting it to the recipe colors. Keep the original
  transparency mask, crop and shot count throughout.

This uses one reassignment pass and fixed cup centers. The paper optimizes
moving regions and a palette over many iterations. A single pass limits
preview work to two visits per subcell and keeps an edge local.
If an accent has no representative in the provisional palette, it can still
disappear. Blending back the original sample reduces this risk.

## What the planner uses at 17–32 dots

The superpixel experiment reduced training loss from 0.09390 to 0.06237.
Combining the [4 × 4 detail filter](low.md) with [neighboring color
corrections](high.md#choosing-a-color-for-each-shot) brought it to 0.06002
on the same cases. The planner uses this combination. The medium profile
has a lower detail exponent (0.15), less center weighting (0.125), and
less smoothing (0.1772) than the small profile. These choices help a
longer outline cross several shots. The superpixel version remains available
as `mid` in the benchmark so future experiments can compare it directly.
