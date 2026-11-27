/**
 * The one post pass: chromatic aberration, plus the scrubbed act transition
 * (1 dissolve, 2 displacement, 3 scanline wipe). uMix never reaches 1, so no frame is ever empty.
 */
export const postVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const postFrag = /* glsl */ `
uniform sampler2D tScene;
uniform float uCA, uMix, uFx, uTime;
uniform vec3 uBg, uInk;
uniform vec2 uRes;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  vec2 uv = vUv;
  float band = 0.0;
  if (uFx > 1.5 && uFx < 2.5) uv += (vec2(noise(uv * 9.0 + uTime * 0.2), noise(uv * 9.0 + 7.3)) - 0.5) * 0.07 * uMix;
  if (uFx > 2.5) {
    float y = 1.15 - uMix * 1.6;
    band = smoothstep(0.14, 0.0, abs(uv.y - y));
    uv.x += band * 0.05 * sin(uv.y * 380.0);
  }
  vec2 c = uv - 0.5;
  float ca = uCA * (1.0 + 2.5 * dot(c, c));
  vec3 col = vec3(texture2D(tScene, uv + c * ca).r, texture2D(tScene, uv).g, texture2D(tScene, uv - c * ca).b);
  if (uFx > 0.5 && uFx < 1.5) {
    vec2 q = uv * vec2(uRes.x / uRes.y, 1.0);
    float n = noise(q * 22.0) * 0.6 + noise(q * 70.0) * 0.4;
    float edge = smoothstep(0.014, 0.0, abs(n - uMix)) * step(0.01, uMix);
    col = mix(uBg, col, smoothstep(uMix - 0.02, uMix, n));
    col = mix(col, uInk, edge * 0.4);
  }
  if (uFx > 2.5) {
    col = mix(col, uInk, band * 0.22 * uMix);
    col *= 1.0 - 0.07 * uMix * step(0.5, fract(gl_FragCoord.y / 3.0));
  }
  gl_FragColor = vec4(col, 1.0);
}`;
