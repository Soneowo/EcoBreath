precision highp float;
attribute vec2 a_uv;
uniform mat4 u_matrix;
uniform vec4 u_extent;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  vec2 coordinate = mix(u_extent.xy, u_extent.zw, a_uv);
  gl_Position = u_matrix * vec4(coordinate, 0.0, 1.0);
}
