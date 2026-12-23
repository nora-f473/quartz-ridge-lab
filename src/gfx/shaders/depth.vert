precision highp float;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in mat4 instanceMatrix;
void main() {
  gl_Position = projectionMatrix * viewMatrix * (instanceMatrix * vec4(position, 1.0));
}
