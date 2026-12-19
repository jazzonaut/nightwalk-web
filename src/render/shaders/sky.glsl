// Adapted from Nightwalk sky_dome.gdshader and noise_functions.gdshaderinc
uniform bool aurora_enabled;
uniform vec3 aurora_primary_color;
uniform vec3 aurora_secondary_color;
uniform float aurora_intensity;
uniform float aurora_speed;
uniform float aurora_band_count;
uniform bool light_pollution_enabled;
uniform float light_pollution_intensity;
uniform vec3 light_pollution_warm_color;
uniform vec3 light_pollution_cool_color;
uniform float light_pollution_height;
uniform float light_pollution_fade_up;
uniform float light_pollution_fade_down;
uniform float light_pollution_edge_noise;
vec3 permute(vec3 x) { return mod(((x*34.0)+1.0)*x, 289.0); }

float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                       -0.577350269189626, 0.024390243902439);
    vec2 i  = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0))
                           + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy),
                           dot(x12.zw,x12.zw)), 0.0);
    m = m*m;
    m = m*m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0*a0 + h*h);
    vec3 g;
    g.x  = a0.x  * x0.x  + h.x  * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
}

// Fractal Brownian Motion
float fbm(vec2 p, int octaves, float lacunarity, float gain) {
    float value = 0.0;
    float amplitude = 0.5;
    float frequency = 1.0;

    for (int i = 0; i < octaves; i++) {
        value += amplitude * snoise(p * frequency);
        frequency *= lacunarity;
        amplitude *= gain;
    }

    return value;
}

// Simple FBM with default parameters
float fbm3(vec2 p) {
    return fbm(p, 3, 2.0, 0.5);
}
// GLSL leaves smoothstep undefined when the edges descend.
float reverseStep(float high,float low,float value){return 1.-smoothstep(low,high,value);}

vec3 light_pollution(vec2 uv, float time) {
    if (!light_pollution_enabled) return vec3(0.0);

    float sky_height = 1.0 - uv.y;

    // Add noise to break up the horizontal edge
    float edge_noise = snoise(vec2(uv.x * 8.0 + time * 0.01, time * 0.02)) * light_pollution_edge_noise * 0.67;
    edge_noise += snoise(vec2(uv.x * 20.0, time * 0.03)) * light_pollution_edge_noise * 0.33;

    // Light pollution band centered on configurable height with soft fades
    float center = light_pollution_height + edge_noise;
    float below = smoothstep(center - light_pollution_fade_down, center, sky_height);
    float above = reverseStep(center + light_pollution_fade_up, center, sky_height);
    float horiz_band = below * above;

    // Subtle glow at the center
    float horizon_mask = 1.0 - abs(sky_height - center) / max(light_pollution_fade_up, 0.01);
    horizon_mask = clamp(horizon_mask, 0.0, 1.0);
    horizon_mask = horizon_mask * horizon_mask * 0.3;

    // Skip colour noise where both the glow and its soft edge have faded.
    if (horiz_band == 0.0 && horizon_mask == 0.0) return vec3(0.0);

    // Warm city glow
    vec3 warm_glow = light_pollution_warm_color * 0.18;

    // Cool cyberpunk tint with variation
    float pollution_wave = snoise(vec2(uv.x * 2.0 + time * 0.02, time * 0.01));
    vec3 cool_tint = light_pollution_cool_color * 0.10 * (pollution_wave * 0.5 + 0.5);

    // Variation across horizon
    float variation = snoise(vec2(uv.x * 4.0, time * 0.03)) * 0.2 + 0.8;

    // Combine
    float intensity = (horiz_band + horizon_mask * 0.5) * light_pollution_intensity;

    return (warm_glow + cool_tint) * intensity * variation;
}

// ==================== AURORA ====================
vec3 aurora_effect(vec2 uv, float time) {
    if (!aurora_enabled) return vec3(0.0);

    // UV.y on SphereMesh: 0 = top (zenith), 0.5 = equator (horizon), 1 = bottom
    // sky_height: 0 = below horizon, 0.5 = horizon, 1.0 = zenith
    float sky_height = 1.0 - uv.y;

    // Aurora lives NEAR the horizon, fading as it rises
    float horizon_glow = smoothstep(0.48, 0.54, sky_height);
    float upper_fade = reverseStep(0.80, 0.65, sky_height);
    float vert_mask = horizon_glow * upper_fade;
    if (vert_mask < 0.01) return vec3(0.0);

    // Horizontal angle around the dome
    float angle = uv.x * 6.28318;

    // Time components: slow drift vs fast shimmer
    float slow_time = time * aurora_speed;
    float fast_time = time * aurora_speed * 8.0;

    vec3 color = vec3(0.0);

    // === THE ARC: broad glowing band near horizon ===
    float arc_center = 0.55;
    float arc_dist = abs(sky_height - arc_center);
    float arc_glow = reverseStep(0.08, 0.0, arc_dist) * 0.4;
    float arc_wave = snoise(vec2(angle * 0.5 + slow_time * 0.1, slow_time * 0.05)) * 0.02;
    arc_glow *= reverseStep(0.06, 0.0, abs(sky_height - (arc_center + arc_wave)));
    color += mix(aurora_primary_color, aurora_secondary_color, 0.3) * arc_glow * aurora_intensity;

    // === CURTAINS: ribbons rising from the arc ===
    const float curtain_cutoff = 0.01;
    for (float i = 0.0; i < aurora_band_count; i++) {
        float idx = i / aurora_band_count;

        // === HERO CURTAINS: band 0 is the star, others are supporting ===
        bool is_hero = (i < 0.5);
        float hero_boost = is_hero ? 1.4 : 0.8;  // Subtler difference

        // Diagonal drift - curtains aren't perfectly vertical
        float drift = snoise(vec2(angle * 0.2 + idx * 3.0, slow_time * 0.05)) * 0.1;
        float curtain_phase = angle + idx * 2.1 + slow_time * 0.15 + drift;

        // Curtain base position
        float base_wave = fbm3(vec2(curtain_phase * 0.3, slow_time * 0.08 + idx * 5.0));
        float curtain_base = 0.54 + idx * 0.04 + base_wave * 0.03;

        // The top fade can only reduce coverage. Skip its three noise
        // octaves when the base alone is below the existing cutoff.
        float base_mask = smoothstep(curtain_base - 0.02, curtain_base + 0.02, sky_height);
        if (base_mask < curtain_cutoff) continue;

        // Curtain height - heroes slightly taller
        float fold_noise = fbm3(vec2(curtain_phase * 0.8 + idx * 3.0, slow_time * 0.12));
        float base_height = is_hero ? 0.14 : 0.12;
        float curtain_top = curtain_base + base_height + fold_noise * 0.08;

        // Inside curtain check
        float in_curtain = base_mask *
                          reverseStep(curtain_top + 0.03, curtain_top - 0.02, sky_height);
        if (in_curtain < curtain_cutoff) continue;

        // === VERTICAL RAYS (original visibility) ===
        float ray_freq = 25.0 + idx * 10.0;
        float ray_phase = angle * ray_freq + slow_time * 0.5;
        float ray_pattern = sin(ray_phase) * 0.5 + 0.5;
        ray_pattern = pow(ray_pattern, 1.5);  // Original sharpening

        // Fast shimmer/flicker
        float shimmer = snoise(vec2(ray_phase * 0.5, fast_time + idx * 10.0));
        shimmer = 0.6 + shimmer * 0.4;
        ray_pattern *= shimmer;

        // === STRIATIONS (original subtlety) ===
        float striation_freq = 40.0;
        float striation = sin((sky_height - curtain_base) * striation_freq + slow_time * 2.0) * 0.5 + 0.5;
        striation = mix(0.7, 1.0, striation);  // Original subtle banding

        // === FOLDS ===
        float fold = fbm3(vec2(curtain_phase * 1.5 + slow_time * 0.2, sky_height * 3.0 + idx * 7.0));
        fold = fold * 0.5 + 0.5;
        float crease = smoothstep(0.7, 0.85, fold);
        fold = mix(fold, 1.0, crease * 0.5);

        // === TRAVELING PULSE ===
        float pulse_pos = fract(slow_time * 0.3 + idx * 0.33);
        float pulse_angle = pulse_pos * 6.28318;
        float pulse_dist = abs(angle - pulse_angle);
        pulse_dist = min(pulse_dist, 6.28318 - pulse_dist);
        float pulse = reverseStep(0.8, 0.0, pulse_dist) * 0.5;

        // === COLOR gradient ===
        float height_in_curtain = (sky_height - curtain_base) / max(curtain_top - curtain_base, 0.01);
        float color_blend = clamp(height_in_curtain, 0.0, 1.0);
        color_blend += snoise(vec2(curtain_phase * 0.3, slow_time * 0.1)) * 0.3;
        vec3 curtain_color = mix(aurora_primary_color, aurora_secondary_color, clamp(color_blend, 0.0, 1.0));

        // Combine all factors with hero boost
        float intensity = in_curtain * ray_pattern * striation * fold * (1.0 + pulse);
        intensity *= aurora_intensity / aurora_band_count;
        intensity *= hero_boost;

        // Brighter at base, fading upward
        float vert_falloff = reverseStep(curtain_top, curtain_base, sky_height);
        intensity *= mix(0.4, 1.0, vert_falloff);

        color += curtain_color * intensity * 1.5;
    }

    // === SOFT BLOOM underneath ===
    float bloom_zone = smoothstep(0.45, 0.55, sky_height) * reverseStep(0.65, 0.55, sky_height);
    vec3 bloom_color = mix(aurora_primary_color, aurora_secondary_color, 0.2) * 0.08;
    color += bloom_color * bloom_zone * aurora_intensity;

    return color * vert_mask;
}

uniform float time;
varying vec2 tex;
void main(){
    vec2 uv=vec2(tex.x,1.-tex.y);
    vec3 color=light_pollution(uv,time)+aurora_effect(uv,time);
    // Blend the wrap seam over a narrow strip of sky.
    if(uv.x>.97){
        uv.x-=1.;
        color=mix(color,light_pollution(uv,time)+aurora_effect(uv,time),smoothstep(-.03,0.,uv.x));
    }
    gl_FragColor=vec4(color*clamp(max(color.r,max(color.g,color.b)),0.,1.),1.);
}
