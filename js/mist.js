import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { lin } from './palette.js';

// Look v2: haze. Rebuilds each pixel's world height from the ASCII pass's
// depth texture and lays a blue-grey haze over the frame: a low mist that is
// thickest near the ground and far away, plus a thinner veil with distance
// alone. It lifts the dark rather than dimming the light (a screen blend:
// darks rise towards the haze colour, bright glyphs and lanterns keep their
// level), so the far valley reads as cool air instead of a black void, and the
// near hero stays crisp. Smooth, with no ordered dither (it showed as a
// screen-door over the dark). One full-screen pass, two texture reads.
const MistShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
    uCol: { value: lin('haze').multiplyScalar(1.9) },   // palette haze (?haze=r,g,b overrides, linear)
    uBase: { value: 0.0 }, uFall: { value: 0.55 }, uDen: { value: 0.045 }, uAmt: { value: 1 },
    uVeil: { value: 0.45 }, uVeilDen: { value: 0.03 }, uNear: { value: 7 },
    uSkyOff: { value: 0 },   // 1: leave the sky (no depth) alone (Runemere's sky draws its own haze)
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uInvProj, uCamWorld; uniform vec3 uCol;
    uniform float uBase, uFall, uDen, uAmt, uVeil, uVeilDen, uNear, uSkyOff; varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float d = texture2D(tDepth, vUv).x;
      vec4 vp = uInvProj * vec4(vUv * 2.0 - 1.0, min(d, 0.9999) * 2.0 - 1.0, 1.0);
      vp /= vp.w;
      float dist = min(length(vp.xyz), 80.0);
      vec3 wp = (uCamWorld * vec4(vp.xyz * (dist / max(length(vp.xyz), 1e-4)), 1.0)).xyz;
      float h = exp(-max(wp.y - uBase, 0.0) * uFall);
      float near = max(dist - uNear, 0.0);                                 // clear around the hero (v4: 12 m)
      float f = h * (1.0 - exp(-near * uDen));                             // low mist
      f = 1.0 - (1.0 - f) * (1.0 - uVeil * (1.0 - exp(-near * uVeilDen)));  // plus the distance veil
      f = clamp(f * uAmt, 0.0, 1.0) * (1.0 - uSkyOff * step(0.99999, d));
      // screen blend towards the haze: lifts the darks, leaves the bright ink
      vec3 hz = uCol * f;
      gl_FragColor = vec4(col + hz * max(1.0 - col / max(uCol * 6.0, 1e-3), 0.0), 1.0);
    }`,
};

export class MistPass extends ShaderPass {
  constructor(camera, depthTexture) {
    super(MistShader);
    this.camera = camera;
    this.uniforms.tDepth.value = depthTexture;
  }
  render(renderer, writeBuffer, readBuffer, dt, mask) {
    this.uniforms.uInvProj.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.uCamWorld.value.copy(this.camera.matrixWorld);
    super.render(renderer, writeBuffer, readBuffer, dt, mask);
  }
}
