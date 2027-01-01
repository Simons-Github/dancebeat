import { Color, type MeshStandardMaterial } from "three";

/**
 * Gives the violet parts of the model's picture (jacket, trousers, hair streaks, irises) the
 * color of the song: hue and saturation change, the painted light and shade stay.
 */
const FRAGMENT = /* glsl */ `
#include <map_fragment>
{
  vec3 c = pow(diffuseColor.rgb, vec3(1.0 / 2.2));
  float high = max(c.r, max(c.g, c.b));
  float span = high - min(c.r, min(c.g, c.b));
  if (span > 0.001) {
    float hue = high == c.b ? 4.0 + (c.r - c.g) / span
      : high == c.g ? 2.0 + (c.b - c.r) / span
      : mod((c.g - c.b) / span, 6.0);
    hue /= 6.0;
    float violet = smoothstep(0.66, 0.69, hue) * (1.0 - smoothstep(0.81, 0.84, hue))
      * smoothstep(0.18, 0.3, span / high);
    vec3 pure = clamp(abs(fract(tintHsl.x + vec3(0.0, 2.0, 1.0) / 3.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
    vec3 song = high * mix(vec3(1.0), pure, min(1.0, span / high * tintHsl.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, pow(song, vec3(2.2)), violet);
  }
}
`;

/** Returns a setter for the song color. */
export function tintViolet(material: MeshStandardMaterial): (color: Color) => void {
  const uniform = { value: { x: 0.75, y: 1, z: 0 } };
  material.onBeforeCompile = (shader) => {
    shader.uniforms["tintHsl"] = uniform;
    shader.fragmentShader = `uniform vec3 tintHsl;\n${shader.fragmentShader.replace(
      "#include <map_fragment>",
      FRAGMENT,
    )}`;
  };
  material.customProgramCacheKey = () => "coach-tint";
  return (color) => {
    const { h, s } = color.getHSL({ h: 0, s: 0, l: 0 });
    uniform.value.x = h;
    // Full accents keep the picture's saturation, pale ones lower it.
    uniform.value.y = Math.min(1.15, s * 1.25);
  };
}
