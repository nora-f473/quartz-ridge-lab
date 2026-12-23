precision highp float;
uniform mat4 uInvPV;
in vec3 position;
out vec3 vRay;
void main() {
  vec4 a = uInvPV * vec4(position.xy, 1.0, 1.0);
  vec4 b = uInvPV * vec4(position.xy, -1.0, 1.0);
  vRay = a.xyz / a.w - b.xyz / b.w;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
