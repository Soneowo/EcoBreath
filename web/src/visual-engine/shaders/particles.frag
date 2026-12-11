precision highp float;
varying float v_alpha;
varying float v_value;
void main() {
  float radius = length(gl_PointCoord - .5) * 2.0;
  float alpha = (1.0 - smoothstep(.1,1.0,radius)) * v_alpha;
  vec3 color = mix(vec3(.35,.48,.28),vec3(.68,.44,.24),v_value);
  gl_FragColor = vec4(color * alpha,alpha);
}
