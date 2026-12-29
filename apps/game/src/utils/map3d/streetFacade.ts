import type { MeshLambertMaterial } from "three";

const VERTEX_DECLARATIONS = /* glsl */ `
varying vec3 vStreetPosition;
varying vec3 vStreetNormal;
`;

const VERTEX_ASSIGNMENTS = /* glsl */ `
vStreetPosition = (modelMatrix * vec4(position, 1.0)).xyz;
vStreetNormal = normal;
`;

const FRAGMENT_DECLARATIONS = /* glsl */ `
varying vec3 vStreetPosition;
varying vec3 vStreetNormal;
uniform float uStreetAmount;
float streetHash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
`;

// 벽면에 1.5 x 2.1 간격의 창문을 그린다. 멀어져 창이 뭉개지면 벽 색으로 돌아간다.
const FRAGMENT_FACADE = /* glsl */ `
if (uStreetAmount > 0.0 && abs(vStreetNormal.y) < 0.5) {
  vec3 wallNormal = normalize(vStreetNormal);
  vec2 along = normalize(vec2(-wallNormal.z, wallNormal.x));
  vec2 grid = vec2(
    dot(vStreetPosition.xz, along) / 1.5,
    (vStreetPosition.y - 0.5) / 2.1
  );
  vec2 cell = floor(grid + 0.001);
  vec2 inCell = fract(grid);
  vec2 blur = fwidth(grid) + 0.004;
  float pane =
    smoothstep(0.2 - blur.x, 0.2 + blur.x, inCell.x) *
    smoothstep(0.8 + blur.x, 0.8 - blur.x, inCell.x) *
    smoothstep(0.25 - blur.y, 0.25 + blur.y, inCell.y) *
    smoothstep(0.8 + blur.y, 0.8 - blur.y, inCell.y);
  pane *= 1.0 - smoothstep(0.25, 0.7, max(blur.x, blur.y));
  float facing = 0.55 + 0.45 * abs(dot(wallNormal.xz, vec2(0.349, 0.937)));
  vec3 wall = vec3(0.052, 0.052, 0.06) * facing;
  float seed = streetHash(cell);
  vec3 glass = mix(vec3(0.018, 0.018, 0.022), vec3(0.03, 0.032, 0.038), seed);
  if (seed > 0.965) glass = vec3(0.30, 0.27, 0.22);
  outgoingLight = mix(outgoingLight, mix(wall, glass, pane), uStreetAmount);
}
#include <opaque_fragment>
`;

/** 눈높이 시점에서만 건물 벽에 창문이 보이도록 재질을 확장하고, 표시 정도를 바꾸는 함수를 반환한다. */
export function applyStreetFacade(
  material: MeshLambertMaterial,
): (amount: number) => void {
  const uStreetAmount = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uStreetAmount = uStreetAmount;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${VERTEX_DECLARATIONS}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>${VERTEX_ASSIGNMENTS}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${FRAGMENT_DECLARATIONS}`)
      .replace("#include <opaque_fragment>", FRAGMENT_FACADE);
  };
  material.customProgramCacheKey = () => "street-facade";
  return (amount) => {
    uStreetAmount.value = amount;
  };
}
