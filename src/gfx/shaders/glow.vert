precision highp float;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform float uFog;
in vec3 position;
in vec4 aPos;
in vec4 aCol;
out vec2 vUv;
out vec3 vCol;
void main() {
  vec4 v = viewMatrix * vec4(aPos.xyz, 1.0);
  float dist = length(v.xyz);
  // Pull the sprite towards the camera so the lamp it belongs to does not hide it.
  v.xyz *= 1.0 - min(0.6 / max(dist, 0.6), 0.5);
  v.xy += position.xy * aPos.w;
  vUv = position.xy;
  float x = dist * uFog;
  vCol = aCol.rgb * aCol.a * exp(-x * sqrt(x));
  gl_Position = projectionMatrix * v;
}
