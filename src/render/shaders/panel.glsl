// Panel data shared by both sign programs (kanji.glsl and billboard.glsl).
// Layers above 0 are culled beyond the parallax LOD distance. settings = (seed,
// broken intensity, glyph columns, emission strength), written per instance by
// signage.ts.
varying vec2 UV;
flat in vec4 settings;
flat in vec3 primary_color, secondary_color;
flat in float layer;
#define sign_color primary_color
#define emission_strength settings.w
#define current_layer int(layer)
#define glyph_columns int(settings.z)
#define broken_intensity settings.y
#define is_broken (settings.y > 0.)
#define glyph_seed (settings.x + 1000. * layer)
#define billboard_seed (settings.x + 500. * layer)
#define flicker_pattern (int(settings.x) % 6)
#define animation_style (int(settings.x) % 5)

// Hashes from Dave Hoskins' "Hash without Sine", returning values in [0, 1).
float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}

float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
