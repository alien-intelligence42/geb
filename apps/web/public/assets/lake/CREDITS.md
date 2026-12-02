# Lake photography assets

These locally bundled photographs and surface maps are from [Poly Haven](https://polyhaven.com/). Its [asset license](https://polyhaven.com/license) is [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

| Local files | Original asset | Authors | Use |
| --- | --- | --- | --- |
| `concrete-*.jpg` | [Concrete Floor Worn 001](https://polyhaven.com/a/concrete_floor_worn_001) | Dimitrios Savva, Rico Cilliers | Inspection pier and equipment bases; 3 m scan |
| `ground-*.jpg` | [Brown Mud Leaves 01](https://polyhaven.com/a/brown_mud_leaves_01) | Rob Tuytel | Camp soil and leaf litter; 1.3 m scan |
| `wood-*.jpg` | [Weathered Planks](https://polyhaven.com/a/weathered_planks) | Dimitrios Savva, Dario Barresi | Cabin, bridges and boat timber; 2 m scan |
| `metal-*.jpg` | [Rusty Metal 02](https://polyhaven.com/a/rusty_metal_02) | Rob Tuytel | Painted metal hulls, rails and equipment; 1 m scan |
| `rock-*.jpg` | [Mossy Rock](https://polyhaven.com/a/mossy_rock) | Rob Tuytel | Shore banks and navigation rocks; 3 m scan |
| `overcast-sky.hdr` | [Overcast Soil (Pure Sky)](https://polyhaven.com/a/overcast_soil_puresky) | Jarod Guest, Sergej Majboroda | Visible sky, environment lighting and lake reflections |

Downloaded on 2026-12-02. Surface images are the original 1K JPEG colour, OpenGL normal and roughness maps; the environment is the original 1K HDR. Source download URLs, upstream checksums, local SHA-256 hashes and byte sizes are recorded in [manifest.json](manifest.json). Files were renamed without altering their contents. No external image server is needed during play.

Colour maps use sRGB; normal/roughness maps remain linear data. The game adds material tint, UV scaling and lighting at render time. Neutral fallback maps and the original procedural sky keep the scene usable if a local asset fails to load. Scene models and gameplay rules remain part of GEB.
