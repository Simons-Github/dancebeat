import {
  ACESFilmicToneMapping,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  RingGeometry,
  Scene,
  ShadowMaterial,
  SpotLight,
  Vector3,
  VSMShadowMap,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

import { COACH3D } from "@/theme";
import { Figure, type FigureColors } from "./figure";
import type { MotionSample } from "./motion";
import { prepareBody } from "./sharedBody";

export interface StageOptions {
  colors: FigureColors;
  /** Draw the round stage; without it only the shadow lies on the page. */
  floor?: boolean;
  /** Upper limit of the device pixel ratio. */
  maxPixelRatio?: number;
  /** Second figure (the player) next to the coach, in the swapped colors. */
  partner?: boolean;
}

// Await it before creating a stage: the constructor would build the figure on the main thread.
export { prepareBody };

/** Scene, lights and camera around the figure. Draws only when `render` is called. */
export class CoachStage {
  readonly figure: Figure;
  readonly partner: Figure | null;
  private readonly places = [new Group(), new Group()] as const;
  private readonly stageScale: number;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(28, 1, 0.1, 30);
  private readonly rim: SpotLight;
  private readonly ring: Mesh<RingGeometry, MeshBasicMaterial> | null = null;
  private floorMaterial: MeshStandardMaterial | null = null;
  private readonly own: { dispose(): void }[] = [];
  private readonly center = new Vector3(0, 0.9, 0);
  private yaw = 0;
  private pitch = 0.07;
  private maxPixelRatio: number;

  /** Throws if the browser offers no WebGL 2; the caller then keeps the 2D coach. */
  constructor(canvas: HTMLCanvasElement, opts: StageOptions) {
    this.maxPixelRatio = opts.maxPixelRatio ?? 2;
    this.stageScale = opts.partner ? COACH3D.pair.stage : 1;
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = COACH3D.exposure;
    this.renderer.shadowMap.enabled = true;
    // PCF turns the whole floor dark in Safari (seen in the iOS 27 simulator).
    this.renderer.shadowMap.type = VSMShadowMap;
    const pmrem = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04);
    this.scene.environment = env.texture;
    this.scene.environmentIntensity = COACH3D.ambient;
    room.dispose();
    pmrem.dispose();
    this.own.push(env);

    const key = new DirectionalLight(0xffffff, COACH3D.key);
    key.position.set(-1.6, 3.4, 2.6);
    key.target.position.set(0, 0.8, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 5;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, {
      left: -1.6 * this.stageScale,
      right: 1.6 * this.stageScale,
      top: 1.8,
      bottom: -1.6,
      near: 1,
      far: 8,
    });
    this.rim = new SpotLight(0xffffff, COACH3D.rim, 0, 0.7, 0.8);
    this.rim.position.set(1.9, 2.4, -2.6);
    this.rim.target.position.set(0, 1, 0);
    this.scene.add(
      key,
      key.target,
      this.rim,
      this.rim.target,
      new HemisphereLight(0xffffff, 0xffffff, 0.25),
    );

    const disc = new CircleGeometry(1.25, 64).rotateX(-Math.PI / 2);
    const shadow = new ShadowMaterial({ opacity: COACH3D.shadow });
    const ground = new Mesh(disc, shadow);
    ground.position.y = 0.002;
    ground.scale.setScalar(this.stageScale);
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.own.push(disc, shadow);
    if (opts.floor) {
      const mat = new MeshStandardMaterial({
        color: COACH3D.floor,
        roughness: 0.28,
        metalness: 0.2,
      });
      this.floorMaterial = mat;
      const floor = new Mesh(disc, mat);
      floor.receiveShadow = true;
      floor.scale.setScalar(this.stageScale);
      const ringShape = new RingGeometry(1.2, 1.25, 96).rotateX(-Math.PI / 2);
      this.ring = new Mesh(ringShape, new MeshBasicMaterial({ toneMapped: false }));
      this.ring.position.y = 0.004;
      this.scene.add(floor, this.ring);
      this.own.push(mat, ringShape, this.ring.material);
    }

    this.figure = new Figure(opts.colors);
    this.partner = opts.partner ? new Figure(opts.colors) : null;
    const [left, right] = this.places;
    left.add(this.figure.group);
    this.scene.add(left);
    if (this.partner) {
      right.add(this.partner.group);
      left.position.x = -COACH3D.pair.offset;
      right.position.x = COACH3D.pair.offset;
      this.scene.add(right);
    }
    this.setColors(opts.colors);
  }

  setColors(colors: FigureColors) {
    this.figure.setColors(colors);
    this.partner?.setColors({ accent: colors.secondary, secondary: colors.accent });
    this.rim.color = new Color(colors.secondary).lerp(new Color(0xffffff), 0.35);
    this.ring?.material.color.set(colors.accent);
    this.floorMaterial?.color.set(COACH3D.floor).lerp(new Color(colors.accent), COACH3D.floorTint);
  }

  /** Size in CSS pixels. */
  resize(width: number, height: number) {
    if (width < 1 || height < 1) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPixelRatio));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Cheaper picture for slow devices: one pixel per CSS pixel and no shadows. */
  simplify(width: number, height: number) {
    this.maxPixelRatio = 1;
    this.renderer.shadowMap.enabled = false;
    this.scene.traverse((o) => {
      if (o instanceof DirectionalLight) o.castShadow = false;
    });
    this.resize(width, height);
  }

  /** Orbit around the figure in radians; 0 is the front. */
  orbit(yaw: number, pitch = this.pitch) {
    this.yaw = yaw;
    this.pitch = Math.max(-0.02, Math.min(0.9, pitch));
  }

  /** Strength of the beat light, 0..1. */
  pulse(level: number) {
    this.rim.intensity = COACH3D.rim * (1 + level * 1.4);
    if (this.ring) this.ring.scale.setScalar(this.stageScale * (1 + level * 0.025));
  }

  /** `partner`: null while the player was not seen; the place then stays empty. */
  render(sample: MotionSample, partner: MotionSample | null = null) {
    this.figure.update(sample);
    if (this.partner) {
      this.partner.group.visible = partner !== null;
      if (partner) this.partner.update(partner);
    }
    // Follow the dancer sideways a little, so steps stay visible as steps.
    this.center.x += (sample.pelvis[0] * 0.5 - this.center.x) * 0.06;
    // Raised arms reach 2.1 m, outstretched ones 1.9 m: fit whichever side is tighter.
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const wide = 1.75 + (this.partner ? 2 * COACH3D.pair.offset : 0);
    const dist = Math.max(2.35 / 2 / half, wide / 2 / (half * this.camera.aspect));
    const flat = Math.cos(this.pitch) * dist;
    this.camera.position.set(
      this.center.x + Math.sin(this.yaw) * flat,
      1.0 + Math.sin(this.pitch) * dist,
      Math.cos(this.yaw) * flat,
    );
    this.camera.lookAt(this.center.x, 0.98, 0);
    this.renderer.render(this.scene, this.camera);
  }

  /** For tests and the contact sheet. */
  get info() {
    return this.renderer.info.render;
  }

  dispose() {
    this.figure.dispose();
    this.partner?.dispose();
    for (const o of this.own) o.dispose();
    this.renderer.dispose();
    // Browsers allow only a few contexts at once, and the pose detection needs one too.
    this.renderer.forceContextLoss();
  }
}
