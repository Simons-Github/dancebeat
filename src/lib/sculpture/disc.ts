import {
  CanvasTexture,
  Color,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  RingGeometry,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";

import { FONTS, SCULPTURE } from "@/theme";

/** Side of the print texture and of the mirror image, in pixels. */
const PRINT_PX = 2048;
const MIRROR_PX = 512;
/** Below the floor plane that carries the shadow, so the two never fight for a pixel. */
const BELOW_M = 0.006;
/** The title is engraved just outside the hub, small like on a real disc (shares of the radius). */
const PRINT = { radius: 0.475, size: 0.066, spacing: 0.06, maxArc: 2.6 };

/** The title twice around the middle, so one of them faces the viewer more often. */
function drawPrint(canvas: HTMLCanvasElement, title: string) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const half = PRINT_PX / 2;
  const r = half * PRINT.radius;
  c.clearRect(0, 0, PRINT_PX, PRINT_PX);
  c.fillStyle = "#fff";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const font = (px: number) => {
    c.font = `600 ${px}px ${FONTS.title}`;
    c.letterSpacing = `${px * PRINT.spacing}px`;
  };
  let px = half * PRINT.size;
  font(px);
  const wide = c.measureText(title).width;
  px *= Math.min(1, (PRINT.maxArc * r) / Math.max(1, wide));
  font(px);
  const total = c.measureText(title).width;
  for (const start of [0, Math.PI]) {
    let before = "";
    for (const letter of title) {
      // Measured from the start of the line: keeps the kerning of the font.
      const from = c.measureText(before).width;
      before += letter;
      const mid = (from + c.measureText(before).width) / 2 - total / 2;
      c.save();
      c.translate(half, half);
      c.rotate(start - mid / r);
      c.fillText(letter, 0, r);
      c.restore();
    }
  }
}

/**
 * The stage: a CD lying on the floor. Its rainbow comes from where lamps, disc and camera are, as
 * on a real one, so it moves with every cut. The dancer is mirrored in it, and the title of the
 * song is engraved in it.
 */
export class Disc {
  readonly mesh: Mesh<RingGeometry, ShaderMaterial>;
  private readonly canvas = document.createElement("canvas");
  private readonly print: CanvasTexture;
  private readonly mirror = new WebGLRenderTarget(MIRROR_PX, MIRROR_PX);
  private readonly eye = new PerspectiveCamera();
  private readonly toMirror = new Matrix4();
  private readonly look = new Vector3();
  private title: string | null = null;

  constructor() {
    this.canvas.width = this.canvas.height = PRINT_PX;
    this.print = new CanvasTexture(this.canvas);
    this.print.minFilter = LinearMipmapLinearFilter;
    this.print.magFilter = LinearFilter;
    this.print.anisotropy = 8;
    const look = new ShaderMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uPrint: { value: this.print },
        uMirror: { value: this.mirror.texture },
        uToMirror: { value: this.toMirror },
        uReflect: { value: 0 },
        uInk: { value: new Color(SCULPTURE.ink).convertLinearToSRGB() },
        uSong: { value: new Color() },
        uPage: { value: new Color() },
        uShine: { value: 1 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 uToMirror;
        varying vec2 vQ;
        varying vec3 vP;
        varying vec4 vM;
        void main() {
          vQ = vec2(position.x, -position.z);
          vec4 p = modelMatrix * vec4(position, 1.0);
          vP = p.xyz;
          vM = uToMirror * p;
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
      // Colors here are display values: the disc is lit by nothing but its own lamps.
      fragmentShader: /* glsl */ `
        uniform sampler2D uPrint;
        uniform sampler2D uMirror;
        uniform float uReflect;
        uniform vec3 uInk;
        uniform vec3 uSong;
        uniform vec3 uPage;
        uniform float uShine;
        varying vec2 vQ;
        varying vec3 vP;
        varying vec4 vM;
        vec3 spectrum(float x) {
          return clamp(1.0 - abs(x - vec3(0.82, 0.5, 0.2)) * 3.2, 0.0, 1.0);
        }
        vec3 rays(vec3 lamp, vec3 view, vec3 along, vec3 across, float r) {
          vec3 h = normalize(lamp - vP) + view;
          float a = dot(h, across);
          vec3 c = exp(-a * a * 9.0) * (spectrum(fract(abs(dot(h, along)) * 1.25 + r * 0.35)) * 0.55 - 0.16);
          return c + exp(-a * a * 160.0) * 0.32;
        }
        void main() {
          float r = length(vQ);
          vec3 view = normalize(cameraPosition - vP);
          // Directions on the floor as the disc lies in the world: the glints stay while it turns.
          vec3 along = normalize(vec3(vP.x, 0.0, vP.z));
          vec3 across = vec3(-along.z, 0.0, along.x);
          float turn = atan(vP.z, vP.x);
          vec3 c = mix(vec3(0.80, 0.74, 0.98), vec3(0.96, 0.84, 0.97), 0.5 + 0.5 * sin(turn * 2.0 + 1.0));
          c = mix(c, uSong, 0.14);
          c += rays(vec3(-2.5, 3.0, 2.0), view, along, across, r);
          c += rays(vec3(3.0, 2.4, -1.5), view, along, across, r);
          c += rays(vec3(0.5, 4.0, -3.0), view, along, across, r);
          c += rays(vec3(-0.5, 2.0, 4.0), view, along, across, r);
          c = mix(c, vec3(1.0), 0.1);
          // Quiet: the page color with a hint of the rainbow left.
          c = mix(mix(uPage, vec3(1.0), 0.42) + (c - vec3(0.9, 0.86, 0.95)) * 0.26, c, uShine);
          float px = max(fwidth(r), 0.0015);
          c = mix(c, mix(uPage * 0.86, vec3(0.55, 0.58, 0.95), uShine), 0.45 * (1.0 - smoothstep(0.4 - px, 0.4 + px, r)));
          vec4 line = 1.0 - smoothstep(vec4(0.004), vec4(0.004 + px * 1.5), abs(r - vec4(0.21, 0.33, 0.4, 0.985)));
          c = mix(c, vec3(1.0), mix(0.55, 0.8, uShine) * max(max(line.x, line.y), max(line.z, line.w)));
          if (uReflect > 0.0) {
            vec2 m = vM.xy / vM.w;
            vec4 s = vec4(0.0);
            for (int i = -1; i <= 1; i++)
              for (int k = -1; k <= 1; k++) s += texture2D(uMirror, m + vec2(i, k) * 0.0028);
            s /= 9.0;
            vec3 seen = pow(clamp(s.rgb / max(s.a, 0.001), 0.0, 1.0), vec3(1.0 / 2.2));
            c = mix(c, seen, s.a * uReflect * mix(0.3, 1.0, uShine));
          }
          // Engraved: a little darker inside, shade on the edge towards the lamp, light on the other.
          vec2 outward = vQ / max(r, 0.001);
          vec2 lit = normalize(vec2(-0.6, -0.8));
          vec2 lip = (outward * dot(lit, along.xz) + vec2(outward.y, -outward.x) * dot(lit, across.xz)) * 0.0016;
          vec2 uv = vQ * 0.5 + 0.5;
          float cut = texture2D(uPrint, uv).a;
          float edge = texture2D(uPrint, uv + lip).a - texture2D(uPrint, uv - lip).a;
          c = mix(c, mix(c * 0.62, uInk, 0.3), cut * 0.8);
          c += edge * 0.35;
          float rim = smoothstep(1.0, 1.0 - px * 1.5, r) * smoothstep(0.2, 0.2 + px * 1.5, r);
          gl_FragColor = vec4(c, 0.95 * rim);
        }`,
    });
    const shape = new RingGeometry(0.2, 1, 128, 1).rotateX(-Math.PI / 2);
    this.mesh = new Mesh(shape, look);
    this.mesh.position.y = -BELOW_M;
    this.mesh.scale.setScalar(SCULPTURE.disc.radius);
    // Before the shadow on the floor, which is see-through as well.
    this.mesh.renderOrder = -1;
  }

  /** Title and colors of the song. */
  dress(title: string, { accent, page }: { accent: string; page: string }) {
    const { uSong, uPage } = this.mesh.material.uniforms;
    (uSong!.value as Color).set(accent).convertLinearToSRGB();
    (uPage!.value as Color).set(page).convertLinearToSRGB();
    if (title === this.title) return;
    this.title = title;
    drawPrint(this.canvas, title);
    this.print.needsUpdate = true;
  }

  /** 0: a quiet floor in the page color, 1: all its colors. */
  shine(level: number) {
    this.mesh.material.uniforms["uShine"]!.value = level;
  }

  /** Turns the disc by this many radians, like a record under the needle. */
  turn(by: number) {
    this.mesh.rotation.y = (this.mesh.rotation.y + by) % (Math.PI * 2);
  }

  /** The title faces the viewer again. */
  face() {
    this.mesh.rotation.y = 0;
  }

  /** Draws what the disc mirrors: `figure` alone, seen from below the floor. */
  reflect(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, figure: Object3D) {
    const { eye, look } = this;
    const reflect = this.mesh.material.uniforms["uReflect"]!;
    // From below the floor there is nothing to mirror.
    if (!figure.visible || camera.position.y <= 0) {
      reflect.value = 0;
      return;
    }
    reflect.value = SCULPTURE.disc.mirror;
    camera.updateMatrixWorld();
    eye.position.copy(camera.position);
    eye.position.y *= -1;
    eye.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    eye.up.y *= -1;
    camera.getWorldDirection(look).add(camera.position);
    look.y *= -1;
    eye.lookAt(look);
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    eye.updateMatrixWorld();
    this.toMirror
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(eye.projectionMatrix)
      .multiply(eye.matrixWorldInverse);
    const others = scene.children.filter(
      (o) => o !== figure && o.visible && (o as Partial<Mesh>).isMesh,
    );
    for (const o of others) o.visible = false;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.mirror);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = shadows;
    for (const o of others) o.visible = true;
  }

  /** Slow devices: no mirror image. */
  plain() {
    this.mesh.material.uniforms["uReflect"]!.value = 0;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.print.dispose();
    this.mirror.dispose();
  }
}
