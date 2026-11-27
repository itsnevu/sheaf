/** the particles: one instanced quad each, moved between point sets by weights (one draw call) */
export const particleVert = /* glsl */ `
attribute vec3 aField;
attribute vec3 aMono;
attribute vec3 aLat;
attribute vec3 aWord;
attribute vec4 aRand;
uniform float uVortex, uSpin;
uniform float uTime, uSize, uConverge, uFracture, uBlow, uScatter, uLattice, uCollapse, uWord, uSettle;
uniform mat4 uLatRot;
uniform float uLatScale;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vec3 field = aField + vec3(sin(uTime * 0.21 + aRand.x * 6.28), cos(uTime * 0.17 + aRand.y * 6.28), 0.0) * 0.35;
  vec3 dir = normalize(aMono + (aRand.xyz - 0.5) * 0.8);
  vec3 mono = aMono + dir * (uFracture * 1.5 + uBlow * 3.6 + uScatter * 10.0) + (aRand.xyz - 0.5) * uFracture * 0.7;
  vec3 p = mix(field, mono, uConverge);
  vec3 lat = (uLatRot * vec4(aLat * uLatScale, 1.0)).xyz;
  p = mix(p, lat, uLattice);
  // the vortex: a funnel of rings, inner ones turning faster
  float vy = aRand.z * 7.0 - 3.5;
  float vr = 0.7 + (vy + 3.5) * 0.62 + aRand.w * 0.5;
  float va = aRand.x * 6.2832 + uTime * uSpin * (2.6 / vr) + vy * 0.35;
  vec3 vortex = vec3(cos(va) * vr, vy, sin(va) * vr);
  p = mix(p, vortex, uVortex);
  float swirl = uWord * (1.0 - uWord) * 4.0;
  vec3 word = aWord + vec3(sin(uTime * 0.7 + aRand.w * 6.28), cos(uTime * 0.6 + aRand.x * 6.28), 0.0) * 0.02 * (1.0 - uSettle * 0.7);
  p = mix(p, word, uWord) + vec3(sin(aRand.y * 31.0 + uTime), cos(aRand.z * 27.0 + uTime), sin(aRand.x * 23.0)) * swirl;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float size = uSize * (0.55 + aRand.w * 0.9) * (1.0 + uWord * 0.25);
  mv.xy += position.xy * size;
  gl_Position = projectionMatrix * mv;
  vUv = uv;
  vAlpha = mix(0.6, 0.95, uConverge) * (1.0 - uLattice * 0.35) * (1.0 - uCollapse * 0.6);
  vAlpha = mix(vAlpha, 0.9, uVortex);
  vAlpha = mix(vAlpha, 0.95, uWord);
}`;

export const particleFrag = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float d = length(vUv - 0.5);
  float a = smoothstep(0.5, 0.12, d) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`;
