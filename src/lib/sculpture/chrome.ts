import { Color, ShaderMaterial, type IUniform } from "three";

/** Colors of the painted surroundings; one set per stage, mirrored by all chrome in it. */
export type ChromeColors = { uA: IUniform<Color>; uB: IUniform<Color> };
export const createChromeColors = (): ChromeColors => ({
  uA: { value: new Color() },
  uB: { value: new Color() },
});

/** Mirrored surroundings: bright sky, dark horizon, warm ground, and a few studio lamps. */
export const CHROME_GLSL = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
float lamp(vec3 r, vec3 dir, vec3 up, vec2 size) {
  vec3 side = normalize(cross(up, dir));
  vec3 top = cross(dir, side);
  float d = dot(r, dir);
  vec2 p = vec2(dot(r, side), dot(r, top)) / max(d, 0.001);
  vec2 q = smoothstep(size, size * 0.82, abs(p));
  return d > 0.0 ? q.x * q.y : 0.0;
}
vec3 surroundings(vec3 r) {
  float v = acos(clamp(r.y, -1.0, 1.0)) / 3.14159265;
  vec3 dark = mix(uA, vec3(0.006, 0.0, 0.02), 0.86);
  vec3 c = mix(vec3(1.0), mix(uA, vec3(1.0), 0.7), smoothstep(0.0, 0.22, v));
  c = mix(c, mix(uA, vec3(1.0), 0.12), smoothstep(0.2, 0.41, v));
  c = mix(c, vec3(1.15), smoothstep(0.41, 0.485, v));
  c = mix(c, dark, smoothstep(0.487, 0.505, v));
  c = mix(c, mix(uA, dark, 0.5), smoothstep(0.54, 0.64, v));
  c = mix(c, uB, smoothstep(0.62, 0.76, v));
  c = mix(c, vec3(1.1), smoothstep(0.78, 0.95, v));
  float l = lamp(r, normalize(vec3(-0.7, 0.55, 0.6)), vec3(0.0, 1.0, 0.0), vec2(0.34, 0.1));
  l += lamp(r, normalize(vec3(0.75, 0.15, 0.6)), vec3(0.0, 1.0, 0.0), vec2(0.06, 0.45));
  l += lamp(r, normalize(vec3(0.1, 0.95, 0.3)), vec3(0.0, 0.0, 1.0), vec2(0.5, 0.12));
  return c + l * 1.6;
}
vec3 chrome(vec3 n, vec3 view, vec3 tint, float shine) {
  vec3 c = surroundings(reflect(-view, n));
  float edge = pow(1.0 - clamp(dot(n, view), 0.0, 1.0), 3.0);
  c *= mix(vec3(1.0), tint * 1.25, 0.62 * (1.0 - edge));
  // Thin-film shimmer towards the rim.
  c *= 1.0 + 0.16 * cos(6.2831 * (edge * 1.4 + vec3(0.0, 0.33, 0.67)));
  // At the very rim the mirror image is squeezed into a pixel and would flicker.
  float rim = smoothstep(0.24, 0.02, abs(dot(n, view)));
  c = mix(c, mix(tint, uA, 0.35) * 0.8 + 0.12, rim);
  // Missed moves: the metal goes dull.
  vec3 dull = tint * (0.16 + 0.34 * clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
  return mix(dull, c, shine);
}
`;

/** Chrome for the ribbon and the drops. `tint` (rgb) and `shine` come per vertex or instance. */
export function chromeMaterial(colors: ChromeColors): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uA: colors.uA, uB: colors.uB },
    vertexShader: /* glsl */ `
      attribute vec4 tint;
      varying vec3 vN;
      varying vec3 vP;
      varying vec4 vTint;
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          n = mat3(instanceMatrix) * n;
        #endif
        vec4 w = modelMatrix * p;
        vP = w.xyz;
        vN = mat3(modelMatrix) * n;
        vTint = tint;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vP;
      varying vec4 vTint;
      ${CHROME_GLSL}
      void main() {
        gl_FragColor = vec4(chrome(normalize(vN), normalize(cameraPosition - vP), vTint.rgb, vTint.a), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
