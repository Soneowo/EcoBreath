precision highp float;
attribute vec3 a_seed;
uniform mat4 u_matrix;
uniform vec4 u_extent;
uniform sampler2D u_field;
uniform sampler2D u_flow;
uniform sampler2D u_previous_field;
uniform sampler2D u_previous_flow;
uniform float u_morph;
uniform float u_time;
uniform float u_pixel_ratio;
varying float v_alpha;
varying float v_value;
void main() {
  vec4 wind = mix(texture2D(u_previous_flow,a_seed.xy),texture2D(u_flow,a_seed.xy),u_morph);
  vec2 direction = wind.gb * 2.0 - 1.0;
  // Encoded wind gives heading and speed. The scale is visual, not a trajectory model.
  vec2 position = fract(a_seed.xy + direction * wind.a * u_time * .022);
  vec4 current = mix(texture2D(u_previous_flow,position),texture2D(u_flow,position),u_morph);
  v_value = mix(texture2D(u_previous_field,position).r,texture2D(u_field,position).r,u_morph);
  float edge = smoothstep(0.0,.025,position.x) * (1.0-smoothstep(.975,1.0,position.x)) * smoothstep(0.0,.025,position.y) * (1.0-smoothstep(.975,1.0,position.y));
  v_alpha = current.r * min(1.0,wind.a * 12.0) * edge * (.12 + v_value * .38) * (.45 + a_seed.z * .55);
  gl_Position = u_matrix * vec4(mix(u_extent.xy,u_extent.zw,position),0.0,1.0);
  gl_PointSize = (1.2 + a_seed.z * 1.1 + v_value * .6) * u_pixel_ratio;
}
