// Broad sky fill and a restrained grazing highlight. Keep the tint stable
// as the camera moves past a pane, even at the edge of the screen.
vec3 vehicleGlass(vec3 cabin, vec3 n, vec3 eye) {
    float grazing = 1. - clamp(dot(n, eye), 0., 1.);
    float sky = smoothstep(-.2, .8, n.y);
    return cabin + vec3(.032, .055, .082) * (.21 + .36 * sky + .43 * grazing * grazing);
}
