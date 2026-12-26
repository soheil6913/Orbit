/** Texture-space flow for the user's local ORBIT reference image.
 * The original image remains behind this transparent interior-only overlay.
 * Coordinates are calibrated to orbit-reference.webp, without altering its bytes.
 */
export function referenceFlowStrength(mode, level, reducedMotion = false) {
  if (reducedMotion || (mode !== 'speaking' && mode !== 'listening')) return 0;
  const energy = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
  return energy < .008 ? 0 : Math.pow(energy, .52) * (mode === 'listening' ? .78 : 1);
}

// All wave rates have a common period. Keeping the phase uniform within
// one rotation avoids visible time quantization on mediump-only mobile GPUs.
export const REFERENCE_FLOW_PERIOD = 200*Math.PI;
export function referenceFlowPhases(phase) {
  const tau=2*Math.PI;
  const t=((phase%REFERENCE_FLOW_PERIOD)+REFERENCE_FLOW_PERIOD)%REFERENCE_FLOW_PERIOD;
  return [2.15,1.80,1.48,2.0].map(rate=>(t*rate)%tau);
}

const vertex = `attribute vec2 aPosition;
varying vec2 vUV;
void main(){
  gl_Position=vec4(aPosition,0.,1.);
  // DOM image rows are uploaded top-first (UNPACK_FLIP_Y_WEBGL=false).
  vUV=vec2(.5+.5*aPosition.x,.5-.5*aPosition.y);
}`;
export const REFERENCE_FLOW_FRAGMENT = `precision mediump float;
varying vec2 vUV;
uniform sampler2D uImage;
uniform vec4 uPhases;
uniform float uStrength;
void main(){
  // The approved 1536px reference has its luminous shell centered at
  // approximately (770,750) with a radius of 484px.
  vec2 q=(vUV-vec2(.5013,.4883))/.315;
  float r=length(q);
  // Keep the entire outer rim, its reflections and black margin untouched.
  float cover=1.-smoothstep(.78,.94,r);
  if(cover<=0.){gl_FragColor=vec4(0.);return;}
  float envelope=1.-smoothstep(.53,.92,r);
  // Counter-moving waves push actual image features around, rather than
  // drawing replacement ribbons or merely changing the image brightness.
  float upper=smoothstep(-.45,.45,-q.y);
  float waveA=sin(4.7*q.x+1.35*q.y-uPhases.x);
  float waveB=sin(4.0*q.x-1.7*q.y+uPhases.y+1.2);
  float vertical=mix(waveB,waveA,upper);
  float horizontal=.55*sin(3.3*q.y+2.1*q.x-uPhases.z)
                   +.45*sin(4.2*q.y-uPhases.w+.8);
  vec2 shift=vec2(horizontal*.125,vertical*.205)
      *envelope*uStrength;
  vec3 rgb=texture2D(uImage,vUV+shift*.315).rgb;
  gl_FragColor=vec4(rgb,cover);
}`;

export class ReferenceFlowRenderer {
  constructor(canvas, image) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', {
      alpha: true, antialias: false, premultipliedAlpha: false,
      powerPreference: 'low-power',
    });
    if (!this.gl) throw Error('Reference WebGL unavailable');
    const gl = this.gl;
    const shaders = [];
    try {
      const compile = (type, source) => {
        const shader = gl.createShader(type);
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        return shader;
      };
      const vs = compile(gl.VERTEX_SHADER, vertex);
      const fs = compile(gl.FRAGMENT_SHADER, REFERENCE_FLOW_FRAGMENT);
      this.program = gl.createProgram();
      gl.attachShader(this.program, vs); gl.attachShader(this.program, fs);
      gl.linkProgram(this.program);
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(this.program));
      gl.useProgram(this.program);
      this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);
      const attr = gl.getAttribLocation(this.program, 'aPosition');
      gl.enableVertexAttribArray(attr); gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
      this.texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      // The source image is 1536px (NPOT for WebGL 1). Use a private,
      // power-of-two working texture and mipmaps to keep fine ribbons smooth
      // at phone resolutions; the visible idle <img> remains byte-original.
      const working = document.createElement('canvas');
      working.width=working.height=1024;
      const context = working.getContext('2d', {alpha:false});
      if(!context)throw Error('Reference texture preprocessing unavailable');
      context.imageSmoothingEnabled=true;
      context.imageSmoothingQuality='high';
      context.drawImage(image,0,0,1024,1024);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,working);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (gl.getError() !== gl.NO_ERROR) throw Error('Reference texture upload failed');
      gl.uniform1i(gl.getUniformLocation(this.program,'uImage'),0);
      this.phases = gl.getUniformLocation(this.program,'uPhases');
      this.strength = gl.getUniformLocation(this.program,'uStrength');
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      for (const shader of shaders) gl.deleteShader(shader);
    }
  }
  draw(phase,strength,px) {
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return false;
    if (this.canvas.width !== px || this.canvas.height !== px) {
      this.canvas.width=px; this.canvas.height=px;
    }
    gl.viewport(0,0,px,px);
    const [a,b,c,d]=referenceFlowPhases(phase);
    gl.uniform4f(this.phases,a,b,c,d);
    gl.uniform1f(this.strength,strength);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    return true;
  }
  dispose() {
    const gl=this.gl;
    if (gl && !gl.isContextLost()) {
      if(this.texture)gl.deleteTexture(this.texture);
      if(this.buffer)gl.deleteBuffer(this.buffer);
      if(this.program)gl.deleteProgram(this.program);
    }
    this.gl=this.texture=this.buffer=this.program=null;
  }
}
