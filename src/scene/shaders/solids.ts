/** shards: navy faces, ice edges (an engraved, hard-edged look; no glow) */
export const shardVert = /* glsl */ `
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const shardFrag = /* glsl */ `
uniform vec3 uFace, uEdge;
uniform float uOpacity;
varying vec3 vN;
varying vec2 vUv;
void main() {
  float l = 0.35 + 0.65 * max(0.0, dot(normalize(vN), normalize(vec3(0.4, 0.8, 0.6))));
  vec2 e = abs(vUv - 0.5) * 2.0;
  float m = max(e.x, e.y);
  float w = fwidth(m) * 1.5;
  float edge = smoothstep(1.0 - w - 0.04, 1.0 - 0.04, m);
  float hatch = step(0.5, fract((vUv.x + vUv.y) * 18.0)) * 0.08;
  vec3 c = mix(uFace * (0.75 + 0.5 * l) + hatch, uEdge, edge);
  gl_FragColor = vec4(c, uOpacity * mix(0.88, 1.0, edge));
}`;

/** lattice struts: drawn on from the centre outward by uDraw */
export const lineVert = /* glsl */ `
attribute float aT;
uniform float uScale;
varying float vT;
void main() {
  vT = aT;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position * uScale, 1.0);
}`;

export const lineFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uDraw, uOpacity;
varying float vT;
void main() {
  if (vT > uDraw) discard;
  gl_FragColor = vec4(uColor, uOpacity * smoothstep(uDraw, uDraw - 0.05, vT));
}`;
