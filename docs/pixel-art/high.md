# Large trays (longest edge 33–60 dots)

The large-grid candidate keeps every occupied position from the planner’s
alpha mask. It can combine each linear-light average with the average of four
[OKLab](https://bottosson.github.io/posts/oklab/) subcells. This gives dark
strokes a little more influence where averaging with a bright background would
otherwise wash them out. At less than two source pixels per shot, or if any
subcell is empty, it keeps the original sample. [Kopf, Shamir and Peers,
*Content-Adaptive Image Downscaling* (2013)](https://johanneskopf.de/publications/downscaling/paper/downscaling.pdf)
explain the sharpness and aliasing tradeoff in downscaling. Their optimized
moving kernels would be much more involved than this fixed grid.

[Orchard and Bouman, *Color Quantization of Images* (1991)](https://charlesbouman.org/publications/orig-pdf/sp1.pdf)
describe allocating extra palette entries to regions of color space with
high variation. The planner’s shared palette fitter tests a related recursive
split against farthest-first seeds. Gelatin mode always chooses from the
recipe colors.

## Choosing a color for each shot

[Huang et al., *Efficient, Edge-Aware, Combined Color Quantization and Dithering*
(2016)](https://pubmed.ncbi.nlm.nih.gov/26731765/)
use an edge-aware filter and iterative label changes to reduce visible
quantization artifacts. For a preview with at most 2,400 shots, we keep a
fixed palette and try up to two alternating sweeps. The residual at a shot is
its chosen color minus its target color in OKLab.

- With dithering off, penalize differences between adjacent color errors.
  This helps similar regions stay together and keeps abrupt changes where
  the original also had them.
- With dithering on, start from Floyd–Steinberg error diffusion. Adjust
  each shot to offset nearby residuals using a 5 × 5 kernel. The weights
  come from sliding the 1, 2, 1 blur over itself and dividing by the
  central value. That gives 1, 2/3 and 1/6 at distances 0, 1 and 2 along
  each axis. Multiply the horizontal and vertical weights and skip the
  center. Starting from nearest colors alone caused banding in two-color
  ramps during development.

Both corrections weaken as the underlying colors diverge. Empty positions
contribute nothing. Dithering can increase error at an individual shot even
when it improves the color of a group seen from a distance. The search
used a minimum dither strength of 0.85 after lower values caused banding
on near-black and near-white patches in a two-color gradient.
