# Small trays (longest edge up to 16 dots)

An eye or a stroke can occupy a fraction of a single cup. Once the cell
average resembles its background, sharpening the grid has little to work
with. The small-tray converter measures detail before palette fitting.

## Sources and choices

- [Weber et al., *Rapid, Detail-Preserving Image Downscaling* (2016)](https://doi.org/10.1145/2980179.2980239)
  give unusual colors in a local neighborhood more weight. Their
  [comparisons](https://download.hrz.tu-darmstadt.de/media/FB20/GCC/dpid/)
  illustrate the tradeoff between retaining thin marks and exaggerating
  texture. This is the basis of the small-grid filter.
- [Kopf et al., *Content-Adaptive Image Downscaling* (2013)](https://johanneskopf.de/publications/downscaling/paper/downscaling.pdf)
  adapt sampling kernels to linework and edges. Here each cup stays fixed
  and samples only its own area, with a tunable preference for its center.
  This keeps edits aligned to the crop and the budget preview.
- [Gerstner et al., *Pixelated Image Abstraction* (2012)](https://gfx.cs.princeton.edu/pubs/Gerstner_2012_PIA/Gerstner_2012_PIA_full.pdf)
  optimize superpixels and palette together. At this size, a simpler
  separate palette search makes it easy to use the same filter with a
  free palette or a fixed list of gelatin colors.

## Implementation in [app.js](../../app.js)

For each occupied dot, blur the surrounding 3 × 3 OKLab grid with separable
weights 1, 2, 1. Renormalize around holes and borders. Sample a 4 × 4 grid
inside the dot using the same linear-light area integrals and crop. A
16 × 16 tray needs 4,096 fine samples. Weight each sample by its distance
from the blurred guide raised to the detail exponent. A 0.03 OKLab noise
floor softens the response in flat regions.

The tuned exponent of 0.218 gently favors local differences. The spatial
weight at the corners of a dot is about 68% of the central weight. Blend
the weighted mean into the original dot as the scale increases, reaching
full strength at two source pixels per dot. The default filter leaves
additional sharpening off, then applies vibrance, fits the palette and
[refines assignments](high.md#choosing-a-color-for-each-shot).
The coarse grid alone determines occupancy. At or below one source pixel
per dot, skip this pass so enlarging a tiny icon keeps area interpolation.

This filter can thicken a thin mark or pick up background texture. It
cannot recover a feature lost during initial resizing or fill a cell
discarded by the alpha mask. Cropping closer gives the subject more dots.
