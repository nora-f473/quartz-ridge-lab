precision highp float;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform float uTime;
in vec3 position;
in vec3 aSeed;
out float vA;
void main() {
  vec3 box = vec3(34.0, 22.0, 34.0);
  vec3 p = aSeed * box;
  p.y -= uTime * (24.0 + aSeed.x * 9.0);
  p.x += uTime * 3.0;
  p = mod(p - cameraPosition, box) - box * 0.5 + cameraPosition;
  vec3 side = normalize(cross(p - cameraPosition, vec3(-0.12, 1.0, 0.0)));
  p += side * position.x * 0.012 + vec3(-0.12, 1.0, 0.0) * position.y * 0.5;
  vA = 0.2 * smoothstep(17.0, 9.0, length(p - cameraPosition));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
