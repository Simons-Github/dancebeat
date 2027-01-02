import {
  DataTexture,
  HalfFloatType,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RGFormat,
  DataUtils,
  ShaderMaterial,
  Vector3,
} from "three";

import { FONTS } from "@/theme";
import { CHROME_GLSL, type ChromeColors } from "./chrome";

const W = 768;
const H = 320;
/** Roundness of the letters (share of the plane width). */
const ROUND = 0.045;
const BLOBS = 7;
/** Half width of the smoothing of the ridges (pixels). */
const SOFTEN = 4;
/** Letters this large if the line is short enough (pixels), and the line they stand on. */
const SIZE = 250;
const BASE_LINE = 188;
/** Free space above dots and umlauts (pixels): the chrome swells and sways a little. */
const TOP = 16;

const noise = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

/** Distance to the nearest pixel of the other kind (two-pass chamfer, in pixels). */
function distances(inside: Uint8Array, want: number): Float32Array {
  const d = new Float32Array(W * H);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] === want ? 1e5 : 0;
  const pass = (from: number, to: number, step: number) => {
    for (let y = from; y !== to; y += step)
      for (let n = 0, x = step > 0 ? 0 : W - 1; n < W; n++, x += step) {
        const i = y * W + x;
        if (!d[i]) continue;
        const ax = x - step;
        const ay = y - step;
        const okX = ax >= 0 && ax < W;
        const okY = ay >= 0 && ay < H;
        let m = d[i]!;
        if (okX) m = Math.min(m, d[y * W + ax]! + 1);
        if (okY) {
          m = Math.min(m, d[ay * W + x]! + 1);
          if (okX) m = Math.min(m, d[ay * W + ax]! + 1.4142);
          const bx = x + step;
          if (bx >= 0 && bx < W) m = Math.min(m, d[ay * W + bx]! + 1.4142);
        }
        d[i] = m;
      }
  };
  pass(0, H, 1);
  pass(H - 1, -1, -1);
  return d;
}

const line = new Float32Array(Math.max(W, H));

/** Moving average along one row or column, in place. */
function soften(data: Float32Array, start: number, step: number, n: number) {
  for (let i = 0; i < n; i++) line[i] = data[start + i * step]!;
  let sum = 0;
  for (let i = 0; i < SOFTEN; i++) sum += line[i]!;
  for (let i = 0; i < n; i++) {
    sum += (i + SOFTEN < n ? line[i + SOFTEN]! : 0) - (line[i - SOFTEN - 1] ?? 0);
    data[start + i * step] = sum / (2 * SOFTEN + 1);
  }
}

/** One line of lettering with drips as a field: signed distance (r) and rounded height (g). */
export function letterField(text: string, seed: number) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  let size = SIZE;
  c.font = `800 ${size}px ${FONTS.chrome}`;
  const box = c.measureText(text);
  size *= Math.min(1, (W - 70) / box.width, (BASE_LINE - TOP) / box.actualBoundingBoxAscent);
  c.font = `800 ${size}px ${FONTS.chrome}`;
  c.textAlign = "center";
  const base = BASE_LINE;
  c.fillText(text, W / 2, base);
  const shot = c.getImageData(0, 0, W, H).data;
  for (let k = 0; k < 9; k++) {
    const x = Math.round(50 + noise(k + seed * 17) * (W - 100));
    let y = base + 6;
    while (y > 90 && shot[(y * W + x) * 4 + 3]! < 200) y--;
    if (y < 100) continue;
    const len = 14 + noise(k + 50 + seed) ** 2 * 80;
    const r = 5 + noise(k + 90 + seed) * 5;
    c.beginPath();
    c.moveTo(x - r * 2.6, y - 8);
    c.quadraticCurveTo(x - r * 0.7, y + 4, x - r * 0.6, y + len * 0.6);
    c.arc(x, y + len, r, Math.PI, 0, true);
    c.quadraticCurveTo(x + r * 0.7, y + 4, x + r * 2.6, y - 8);
    c.fill();
  }
  const data = c.getImageData(0, 0, W, H).data;
  const inside = new Uint8Array(W * H);
  for (let i = 0; i < inside.length; i++) inside[i] = data[i * 4 + 3]! > 127 ? 1 : 0;
  const din = distances(inside, 1);
  const dout = distances(inside, 0);
  const round = ROUND * W;
  const height = new Float32Array(W * H);
  for (let i = 0; i < height.length; i++) {
    const q = Math.min(1, din[i]! / round);
    height[i] = Math.sqrt(1 - (1 - q) ** 2) * round * 0.9;
  }
  // Soften the ridges, like surface tension does.
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < H; y++) soften(height, y * W, 1, W);
    for (let x = 0; x < W; x++) soften(height, x, W, H);
  }
  const out = new Uint16Array(W * H * 2);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const o = ((H - 1 - y) * W + x) * 2;
      const sub = (data[i * 4 + 3]! - 127.5) / 255;
      const edge = din[i]! + dout[i]! <= 1.01;
      out[o] = DataUtils.toHalfFloat((edge ? sub : din[i]! - dout[i]!) / W);
      out[o + 1] = DataUtils.toHalfFloat(height[i]! / W);
    }
  const tex = new DataTexture(out, W, H, RGFormat, HalfFloatType);
  tex.minFilter = tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Lettering of liquid chrome. Two fields blend, so one word flows into the next. */
export class Title {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly blobs = Array.from({ length: BLOBS }, () => new Vector3(0, 0, -1));
  private readonly u;

  constructor(chrome: ChromeColors, lift: number) {
    this.u = {
      uA: chrome.uA,
      uB: chrome.uB,
      uFrom: { value: null as DataTexture | null },
      uTo: { value: null as DataTexture | null },
      uMix: { value: 1 },
      /** 0 = full letters, 1 = melted away. */
      uMelt: { value: 1 },
      uTime: { value: 0 },
      /** Tips flat faces up, so they mirror the bright sky and not the dark horizon. */
      uLift: { value: lift },
      uBlobs: { value: this.blobs },
    };
    const m = new ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vP;
        varying mat3 vFrame;
        void main() {
          vUv = uv;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vP = w.xyz;
          vFrame = mat3(normalize(modelMatrix[0].xyz), normalize(modelMatrix[1].xyz), normalize(modelMatrix[2].xyz));
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uFrom;
        uniform sampler2D uTo;
        uniform float uMix;
        uniform float uMelt;
        uniform float uTime;
        uniform float uLift;
        uniform vec3 uBlobs[${BLOBS}];
        varying vec2 vUv;
        varying vec3 vP;
        varying mat3 vFrame;
        ${CHROME_GLSL}
        const float RATIO = ${(H / W).toFixed(5)};
        const float BASE = ${((H - BASE_LINE) / W).toFixed(5)};
        float smax(float a, float b, float k) {
          float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
          return mix(b, a, h) + k * h * (1.0 - h);
        }
        // Signed distance and height at p (units: plane width).
        vec2 field(vec2 p) {
          float flow = sin(p.x * 23.0 + uTime * 1.1) * sin(p.x * 11.0 - uTime * 0.7);
          float under = min(0.0, p.y - BASE);
          vec2 q = vec2(p.x + 0.0035 * sin(p.y * 24.0 + uTime * 1.4), p.y - under * 0.3 * (flow - 0.2));
          q.y += 0.003 * sin(p.x * 14.0 + uTime);
          vec2 uv = vec2(q.x, q.y / RATIO);
          vec2 f = mix(texture2D(uFrom, uv).rg, texture2D(uTo, uv).rg, uMix);
          float between = uMix * (1.0 - uMix) * 4.0;
          float sd = f.x - between * 0.042 - uMelt * 0.075;
          float h = f.y * smoothstep(0.0, 0.02, sd) / max(0.001, smoothstep(0.0, 0.02, max(f.x, 0.001)));
          h = min(h, 0.06);
          for (int i = 0; i < ${BLOBS}; i++) {
            vec3 b = uBlobs[i];
            if (b.z <= 0.0) continue;
            float d = b.z - distance(p, b.xy);
            sd = smax(sd, d, 0.03);
            h = smax(h, sqrt(max(0.0, d * (2.0 * b.z - d))), 0.012) - 0.003 * step(d, 0.0);
          }
          return vec2(sd, max(h, 0.0));
        }
        void main() {
          vec2 p = vec2(vUv.x, vUv.y * RATIO);
          vec2 f = field(p);
          float w = max(fwidth(f.x), 0.0006);
          float alpha = smoothstep(-0.6 * w, 0.9 * w, f.x);
          if (alpha < 0.01) discard;
          float e = 0.0016;
          float dx = field(p + vec2(e, 0.0)).y - field(p - vec2(e, 0.0)).y;
          float dy = field(p + vec2(0.0, e)).y - field(p - vec2(0.0, e)).y;
          vec3 n = normalize(vFrame * normalize(vec3(-dx, -dy + 2.0 * e * uLift, 2.0 * e * 0.9)));
          gl_FragColor = vec4(chrome(n, normalize(cameraPosition - vP), vec3(1.0), 1.0), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(1, H / W), m);
  }

  /** Flows into `field`. Textures belong to the caller. */
  show(field: DataTexture) {
    this.u.uFrom.value = this.u.uTo.value ?? field;
    this.u.uTo.value = field;
    this.u.uMix.value = this.u.uFrom.value === field ? 1 : 0;
  }

  step(dt: number, now: number, melt: number) {
    this.u.uTime.value = now;
    this.u.uMix.value = Math.min(1, this.u.uMix.value + dt / 0.9);
    this.u.uMelt.value += (melt - this.u.uMelt.value) * (1 - Math.exp(-dt * (melt ? 5 : 2.6)));
    this.mesh.visible = this.u.uMelt.value < 0.97 || this.blobs.some((b) => b.z > 0);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
