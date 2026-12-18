// Cool sky fill and two strips of reflected club light on the skinned normals.
vec3 sky = vec3(.36, .49, .76) * (.7 + .5 * normal.y);
float key = max(0., dot(normal, normalize(vec3(-.6, .8, .7))));
float edge = pow(1. - max(0., dot(normal, viewDir)), 3.);
// Pick out the wine fabric. Preserve the original silver hair and neutral highlights.
float garment = smoothstep(.32, .72, 1. - max(diffuseColor.g, diffuseColor.b) / max(diffuseColor.r, .001));
vec3 cloth = mix(diffuseColor.rgb, diffuseColor.r * coatTint, garment * (1. - min(coatTint.r, min(coatTint.g, coatTint.b))));
outgoingLight = cloth * (sky + vec3(1.15, .81, .59) * key)
  + edge * mix(vec3(.24,.09,.03),vec3(.02,.17,.28), uv.x);
#include <opaque_fragment>
