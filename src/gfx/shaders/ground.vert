precision highp float;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec4 aNor;
in vec2 aMid;
out vec3 vWorld;
out vec3 vNor;
out vec2 vTile;
flat out float vKind;
void main() {
  vWorld = position;
  vNor = aNor.xyz;
  vTile = position.xz + sign(aMid - position.xz) * 0.004;
  vKind = aNor.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}
