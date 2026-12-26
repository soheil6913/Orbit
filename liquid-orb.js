/** ORBIT Liquid Glass Orb — local reference image with interior flow and V2 fallback.
 * The supplied image is private to the installation and is not committed.
 * No extra audio contexts, microphone requests, or audio routing changes.
 */
import {ReferenceFlowRenderer, referenceFlowStrength, REFERENCE_FLOW_PERIOD} from './reference-flow.js';

export const ORB_MODES = Object.freeze({
  idle:         {speed: .55, glow: .98, bias: .43},
  listening:    {speed: .85, glow: 1.10, bias: .72},
  thinking:     {speed: 1.4, glow: .90, bias: .35},
  speaking:     {speed: 1.22, glow: 1.16, bias: .50},
  interrupted:  {speed: .22, glow: .60, bias: .43},
  disconnected: {speed: .15, glow: .37, bias: .40},
});
export function selectOrbMode({connected, error, interrupted, playing, waiting, recording, activeInput}) {
  if (error) return 'disconnected';
  if (interrupted) return 'interrupted';
  if (!connected) return 'disconnected';
  if (playing) return 'speaking';
  if (waiting && !activeInput) return 'thinking';
  return recording ? 'listening' : 'idle';
}
export function audioEnergy(samples) {
  if (!samples.length) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.min(1, Math.sqrt(sum / samples.length) * 5);
}
export function smoothEnergy(previous, next, dt) {
  return previous + (next - previous) * (1 - Math.exp(-dt * (next > previous ? 16 : 5)));
}

// The original reference stays unfiltered and undistorted at rest.
export function referenceAppearance(mode, level, phase=0, reducedMotion=false) {
  const base=mode==='disconnected'?.73:mode==='interrupted'?.88:1;
  const energy=Math.min(1,Math.max(0,Number.isFinite(level)?level:0));
  const pulse=reducedMotion?0:Math.pow(energy,.62);
  const thinking=!reducedMotion&&mode==='thinking'?.02*(1+Math.sin(phase*1.5)):0;
  return {scale:1+.13*pulse,brightness:base*(1+.22*pulse+thinking)};
}

// Tap the existing gain output. The analyser has no destination; audible audio
// still follows the application's original gain -> destination connection.
export class PassiveMeter {
  constructor(node) {
    this.node = node;
    this.analyser = node.context.createAnalyser();
    this.analyser.fftSize = 256;
    this.samples = new Float32Array(this.analyser.fftSize);
    this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    node.connect(this.analyser);
  }
  read() {
    this.analyser.getFloatTimeDomainData(this.samples);
    this.analyser.getByteFrequencyData(this.bins);
    return audioEnergy(this.samples);
  }
  dispose() {
    try { this.node.disconnect(this.analyser); } catch (_) {}
    this.analyser.disconnect();
  }
}

const vertex = `attribute vec2 aPosition;
void main(){gl_Position=vec4(aPosition,0.0,1.0);}`;
const fragment = `precision mediump float;
uniform vec2 uSize;
uniform float uTime,uLevel,uGlow,uBias,uBass;
float sq(float x){return x*x;}
// The accumulation is premultiplied; the canvas uses straight alpha.
vec4 over(vec4 bottom,vec4 top){return top+bottom*(1.-top.a);}
vec4 layer(vec3 color,float opacity){float a=clamp(opacity,0.,1.);return vec4(color*a,a);}
vec4 ribbon(vec2 p,float y,float w,vec3 tint,float opacity,float fold){
  float d=(p.y-y)/max(w,.001);
  float body=1.-smoothstep(.78,1.06,abs(d));
  float edge=exp(-sq((d-.76)*13.));
  float lower=exp(-sq((d+.77)*12.));
  float sheen=exp(-sq((d-.22)*3.7));
  float a=body*opacity*(.45+.22*sheen);
  vec3 rgb=tint*(.58+.34*sheen)*(.76+.24*fold);
  vec4 result=layer(tint,exp(-sq(d*1.25))*.085*opacity);
  result=over(result,layer(rgb,a));
  result=over(result,layer(mix(tint,vec3(.96,.98,1.),.54),edge*.85*opacity));
  return over(result,layer(mix(tint,vec3(.85,.90,1.),.20),lower*.43*opacity));
}
void main(){
  float energy=clamp(uLevel,0.,1.);
  float pulse=pow(energy,.62);
  vec2 p=(gl_FragCoord.xy-uSize*.5)/min(uSize.x,uSize.y)*2.65;
  p/=(.88+.15*pulse);
  float r=length(p);
  vec3 pink=vec3(1.,.07,.72), violet=vec3(.59,.13,1.), blue=vec3(.08,.31,1.), cyan=vec3(.07,.91,1.);
  vec3 side=mix(pink,cyan,smoothstep(-.68,.68,p.x));
  vec3 haloColor=mix(violet,blue,smoothstep(-.65,.65,p.x));
  float glow=clamp(uGlow,.25,1.35);
  float halo=exp(-max(r-1.,0.)*12.)*.17*glow*(1.+.70*pulse);
  halo+=exp(-max(r-1.,0.)*4.7)*.055*glow;
  if(r>1.008){gl_FragColor=vec4(haloColor,clamp(halo,0.,.65));return;}
  float z=sqrt(max(0.,1.-r*r));
  float fres=pow(1.-z,2.4);
  float t=uTime;
  float angle=.20*sin(t*.48)+.06*pulse;
  vec2 q=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*p;
  float edgeFade=1.-smoothstep(.965,1.008,r);
  float ends=1.-smoothstep(.86,1.0,r);
  float phase=t*.53;
  float spread=.035+.13*pulse;
  float a=.38*sin(q.x*3.65+phase)+.11*q.x+spread*sin(q.x*5.2-phase);
  float b=-.37*sin(q.x*3.48+phase+.80)+.10*q.x-.08-spread*sin(q.x*4.3+phase);
  float c=.30*sin(q.x*3.0+phase*.8+2.0)+.41+.035*pulse;
  float w=(.091+.039*z)*(1.+.24*pulse+.20*uBass);
  vec3 tintA=mix(pink,cyan,smoothstep(-.78,.75,q.x+uBias*.15-.08));
  vec3 tintB=mix(violet,blue,smoothstep(-.73,.85,q.x));
  tintB=mix(tintB,cyan,smoothstep(.05,.93,q.x)*.65);
  // Smoked clear glass: keep the interior largely transparent, with the rear ribbon dimmed.
  vec4 col=layer(mix(vec3(.06,.045,.15),haloColor,.15*fres),.12+.17*fres);
  col=over(col,ribbon(q,c,w*.73,mix(violet,blue,smoothstep(-.9,.9,q.x)),ends*.48*glow,.4));
  col=over(col,ribbon(q,b,w*1.05,tintB,ends*.84*glow,.75));
  col=over(col,ribbon(q,a,w*1.16,tintA,ends*.98*glow,1.));
  // Subtle reflected light on the opposite side of the shell.
  float inner=exp(-sq((r-.86)*12.))*smoothstep(.15,.9,-p.y)*.22;
  col=over(col,layer(haloColor,inner*glow));
  vec2 dir=p/max(r,.001);
  float key=smoothstep(.32,.98,dot(dir,normalize(vec2(-.66,.83))));
  float fill=smoothstep(.48,.98,dot(dir,normalize(vec2(.94,-.35))));
  float rim=exp(-sq((r-.974)*38.));
  float outerRim=exp(-sq((r-.993)*85.));
  col=over(col,layer(side,(rim*.63+fres*.16)*glow*(1.+.36*pulse)));
  col=over(col,layer(mix(side,vec3(.94,.97,1.),.81),rim*(.17+.77*key+.32*fill)*glow));
  col=over(col,layer(mix(side,vec3(1.),.48),outerRim*.54*glow));
  float arc=exp(-sq((r-.894)*29.))*key*key;
  float streak=exp(-sq((p.x+.51)*8.4)-sq((p.y-.66)*15.));
  col=over(col,layer(vec3(.91,.89,1.),(.49*arc+.32*streak)*glow));
  float reflected=exp(-sq((r-.91)*22.))*pow(fill,3.)*.27;
  col=over(col,layer(vec3(.37,.87,1.),reflected*glow));
  // Fade to the external glow, without filling the glass's open areas.
  col*=edgeFade;
  col=over(layer(haloColor,halo*.48),col);
  vec3 rgb=col.rgb/max(col.a,.0001);
  rgb=mix(rgb,clamp(rgb*(1.+.44*pulse),0.,1.),.75);
  gl_FragColor=vec4(rgb,col.a);
}`;

export class LiquidLightOrb extends (globalThis.HTMLElement || class {}) {
  constructor() {
    super();
    this.attachShadow({mode:'open'});
    this.shadowRoot.innerHTML = `<style>
      :host{display:block;width:min(78vw,340px);aspect-ratio:1;position:relative;contain:layout paint style}
      .orb-canvas,.fallback{position:absolute;inset:0;width:100%;height:100%}
      .orb-canvas{display:block}
      .reference-stage{display:none;position:absolute;inset:0;overflow:hidden;
        border-radius:50%;pointer-events:none;
        -webkit-mask-image:radial-gradient(circle closest-side,#000 0%,#000 88%,transparent 100%);
        mask-image:radial-gradient(circle closest-side,#000 0%,#000 88%,transparent 100%)}
      .reference,.reference-flow{position:absolute;top:50%;left:50%;width:112%;height:112%;max-width:none;
        object-fit:contain;display:block;transform-origin:center;
        transform:translate(-50%,-50%) scale(var(--reference-scale,1));
        filter:brightness(var(--reference-brightness,1))}
      :host([data-reference]) .reference-stage{display:block}
      .reference-flow{visibility:hidden;pointer-events:none}
      :host([data-reference-flow]) .reference-flow{visibility:visible}
      :host([data-reference]) .orb-canvas,:host([data-reference]) .fallback{display:none}
      .fallback{display:grid;place-items:center;filter:brightness(var(--glow,1))}
      .glass{width:66%;aspect-ratio:1;border-radius:50%;overflow:hidden;position:relative;
        background:radial-gradient(ellipse at 32% 17%,#b58eff44 0%,transparent 20%),
        radial-gradient(ellipse at 74% 59%,#067cf022 0%,transparent 38%),#14102733;
        border:1px solid #aeb2ffaa;box-shadow:inset 2px 2px 5px #f7dbfecc,inset -3px -3px 9px #03cbff88,0 0 22px #6529eb55,9px 0 24px #007bff33;
        transform:scale(var(--pulse,1))}
      .ribbon{position:absolute;left:-9%;width:118%;height:30%;border-radius:50%;top:29%;
        background:linear-gradient(112deg,#ff42e955,#7336fa30 45%,#00e7ff85);
        border-top:1px solid #ffe4ffbb;border-bottom:1px solid #8cf1ff99;box-shadow:inset 0 2px 4px #e4a5ff66,0 4px 9px #643afb44;transform:rotate(calc(-32deg + var(--flow,0deg)))}
      .ribbon.two{top:38%;transform:rotate(calc(31deg - var(--flow,0deg)));background:linear-gradient(90deg,#ff4acf65,#4b54ff25,#00d9ff70)}
      .wave{position:absolute;bottom:1%;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:3px;height:24px}
      .wave i{width:3px;height:18px;border-radius:5px;background:linear-gradient(#b29bff,#6948e9);transform:scaleY(.16)}
      :host([data-gl]) .fallback{display:none}
      :host(:not([data-gl])) .orb-canvas{visibility:hidden}
      @media(prefers-reduced-motion:reduce){.glass{transform:none}}
    </style><div class="fallback"><div class="glass"><div class="ribbon"></div><div class="ribbon two"></div></div></div><canvas class="orb-canvas" aria-hidden="true"></canvas><div class="reference-stage" aria-hidden="true"><img class="reference" alt="" decoding="async" draggable="false"><canvas class="reference-flow" aria-hidden="true"></canvas></div><div class="wave" aria-hidden="true">${'<i></i>'.repeat(17)}</div>`;
    this.canvas=this.shadowRoot.querySelector('.orb-canvas');
    this.flowCanvas=this.shadowRoot.querySelector('.reference-flow');
    this.referenceImage=this.shadowRoot.querySelector('.reference');
    this.bars=[...this.shadowRoot.querySelectorAll('i')];
    this._mode='disconnected'; this.level=0; this.phase=0; this.quality=1; this.referenceMotionStrength=0; this.referencePhase=0;
    this.last=0; this.lastFrame=0; this.slow=0; this.fast=0; this.frame=0;
    this.glow=ORB_MODES.disconnected.glow; this.bias=.43;
    this.motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    this.tick=this.tick.bind(this);
    this.visibility=()=>{if(document.hidden)this.pause();else this.start();};
    this.lost=e=>{e.preventDefault();this.removeAttribute('data-gl');this.gl=null;this.program=null;this.buffer=null;};
    this.restored=()=>{if(!this.hasAttribute('data-reference'))this.initGL();};
    this.referenceLoaded=()=>this.activateReference();
    this.referenceFailed=()=>this.activateFallback();
    this.flowLost=e=>{e.preventDefault();this.releaseReferenceFlow();};
    this.flowRestored=()=>{if(this.hasAttribute('data-reference'))this.initReferenceFlow();};
  }
  set mode(value){this._mode=ORB_MODES[value]?value:'idle';}
  get mode(){return this._mode;}
  set inputNode(node){if(this.inNode===node)return;this.inputMeter?.dispose();this.inputMeter=null;this.inNode=node;if(this.isConnected&&node)this.inputMeter=this.makeMeter(node);}
  set outputNode(node){if(this.outNode===node)return;this.outputMeter?.dispose();this.outputMeter=null;this.outNode=node;if(this.isConnected&&node)this.outputMeter=this.makeMeter(node);}
  makeMeter(node){try{return new PassiveMeter(node);}catch(err){console.warn('ORBIT visual audio meter unavailable',err);return null;}}
  connectedCallback(){
    if(this.inNode&&!this.inputMeter)this.inputMeter=this.makeMeter(this.inNode);
    if(this.outNode&&!this.outputMeter)this.outputMeter=this.makeMeter(this.outNode);
    this.canvas.addEventListener('webglcontextlost',this.lost);
    this.canvas.addEventListener('webglcontextrestored',this.restored);
    this.flowCanvas.addEventListener('webglcontextlost',this.flowLost);
    this.flowCanvas.addEventListener('webglcontextrestored',this.flowRestored);
    document.addEventListener('visibilitychange',this.visibility);
    this.referenceImage.addEventListener('load',this.referenceLoaded);
    this.referenceImage.addEventListener('error',this.referenceFailed);
    if(!this.referenceImage.getAttribute('src'))this.referenceImage.src='/orbit-reference.webp';
    if(this.referenceImage.complete){
      if(this.referenceImage.naturalWidth>0)this.activateReference();else this.activateFallback();
    }
    this.start();
  }
  disconnectedCallback(){
    this.pause();document.removeEventListener('visibilitychange',this.visibility);
    this.canvas.removeEventListener('webglcontextlost',this.lost);
    this.canvas.removeEventListener('webglcontextrestored',this.restored);
    this.flowCanvas.removeEventListener('webglcontextlost',this.flowLost);
    this.flowCanvas.removeEventListener('webglcontextrestored',this.flowRestored);
    this.referenceImage.removeEventListener('load',this.referenceLoaded);
    this.referenceImage.removeEventListener('error',this.referenceFailed);
    this.inputMeter?.dispose();this.outputMeter?.dispose();this.inputMeter=this.outputMeter=null;
    this.releaseReferenceFlow();this.releaseGL();
  }
  activateReference(){
    if(!this.isConnected||!this.referenceImage.naturalWidth)return;
    this.releaseGL();
    this.setAttribute('data-reference','');
    this.initReferenceFlow();
  }
  initReferenceFlow(){
    if(this.referenceFlow||!this.isConnected||!this.flowCanvas)return;
    try{
      this.referenceFlow=new ReferenceFlowRenderer(this.flowCanvas,this.referenceImage);
      this.setAttribute('data-reference-renderer','flow');
    }catch(err){
      console.warn('ORBIT reference flow unavailable; using original image',err);
      this.setAttribute('data-reference-renderer','static');
    }
  }
  releaseReferenceFlow(){
    this.referenceFlow?.dispose();this.referenceFlow=null;
    this.removeAttribute('data-reference-flow');
    this.setAttribute('data-reference-renderer','static');
  }
  activateFallback(){
    if(!this.isConnected)return;
    this.releaseReferenceFlow();
    this.removeAttribute('data-reference');
    this.removeAttribute('data-reference-renderer');
    if(!this.gl)this.initGL();
  }
  releaseGL(){
    if(this.gl){if(this.buffer)this.gl.deleteBuffer(this.buffer);if(this.program)this.gl.deleteProgram(this.program);}
    this.gl=this.buffer=this.program=null;this.removeAttribute('data-gl');
  }
  initGL(){
    if(this.hasAttribute('data-reference'))return;
    this.releaseGL();
    try{
      const gl=this.canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false,powerPreference:'low-power'});
      if(!gl)return;
      this.gl=gl;
      const compile=(type,source)=>{
        const shader=gl.createShader(type);
        gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const log=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw Error(log);}
        return shader;
      };
      let vs,fs;
      try{
        vs=compile(gl.VERTEX_SHADER,vertex);fs=compile(gl.FRAGMENT_SHADER,fragment);
        this.program=gl.createProgram();gl.attachShader(this.program,vs);gl.attachShader(this.program,fs);gl.linkProgram(this.program);
        if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));
      }finally{if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);}
      gl.useProgram(this.program);
      this.buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
      const attr=gl.getAttribLocation(this.program,'aPosition');gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
      this.uniforms=Object.fromEntries(['uSize','uTime','uLevel','uGlow','uBias','uBass'].map(k=>[k,gl.getUniformLocation(this.program,k)]));
      this.setAttribute('data-gl','');
    }catch(err){console.warn('ORBIT WebGL visual unavailable; using CSS fallback',err);this.releaseGL();}
  }
  start(){if(!this.frame&&!document.hidden&&this.isConnected){this.last=this.lastFrame=0;this.frame=requestAnimationFrame(this.tick);}}
  pause(){if(this.frame)cancelAnimationFrame(this.frame);this.frame=0;}
  tick(now){
    this.frame=0;if(!this.isConnected||document.hidden)return;
    const frameGap=this.lastFrame?now-this.lastFrame:16;this.lastFrame=now;
    // Measure RAF cadence, not intentional 30 FPS throttling.
    if(frameGap>25&&frameGap<250){this.slow++;this.fast=0;}else if(frameGap<20){this.fast++;this.slow=Math.max(0,this.slow-1);}
    if(this.slow>20){this.quality=Math.max(.55,this.quality-.15);this.slow=this.fast=0;}
    if(this.fast>240){this.quality=Math.min(1,this.quality+.1);this.fast=0;}
    const period=this.motion.matches?100:33;
    if(!this.last||now-this.last>=period-1){
      const dt=this.last?Math.min(.1,(now-this.last)/1000):.033;this.last=now;
      try{this.draw(dt);}catch(err){console.warn('ORBIT visual draw failed',err);this.releaseGL();}
    }
    this.frame=requestAnimationFrame(this.tick);
  }
  draw(dt){
    const mode=ORB_MODES[this.mode];
    const meter=this.mode==='speaking'?this.outputMeter:this.mode==='listening'?this.inputMeter:null;
    const raw=meter?.read()||0;
    this.level=smoothEnergy(this.level,raw,dt);
    const mix=1-Math.exp(-dt*5);
    const pulse=Math.pow(Math.max(0,this.level),.62);
    this.glow+=(mode.glow-this.glow)*mix;this.bias+=(mode.bias-this.bias)*mix;
    if(!this.motion.matches){
      const advance=dt*mode.speed*(1+1.75*pulse);
      this.phase=(this.phase+advance)%2000;
      this.referencePhase=(this.referencePhase+advance)%REFERENCE_FLOW_PERIOD;
    }
    const bins=meter?.bins;
    let bass=0;if(bins)for(let i=0;i<5;i++)bass+=bins[i]/(255*5);
    for(let i=0;i<this.bars.length;i++){
      const bin=bins?.[Math.min(bins.length-1,Math.abs(i-8)*3)]||0;
      const height=.14+(this.motion.matches?0:this.level*(.20+bin/255)*(.55+.45*Math.sin((i+1)*1.8)**2));
      this.bars[i].style.transform='scaleY('+Math.min(1,height)+')';
    }
    if(this.hasAttribute('data-reference')){
      const target=referenceFlowStrength(this.mode,this.level,this.motion.matches);
      this.referenceMotionStrength=this.motion.matches||this.mode==='disconnected'||this.mode==='interrupted'
        ?0:smoothEnergy(this.referenceMotionStrength,target,dt);
      if(this.referenceMotionStrength<.008)this.referenceMotionStrength=0;
      const strength=this.referenceMotionStrength;
      if(this.referenceFlow){
        // Retain the approved still image and its exact size and palette.
        // Only the interior overlay is animated, using the existing meter.
        this.style.setProperty('--reference-scale','1');
        this.style.setProperty('--reference-brightness',String(referenceAppearance(this.mode,0,0,true).brightness));
        const px=Math.max(96,Math.round(Math.min(520,this.clientWidth*1.12*Math.min(devicePixelRatio||1,1.5))*this.quality));
        let moving=false;
        try{if(strength) moving=this.referenceFlow.draw(this.referencePhase,strength,px);}
        catch(err){console.warn('ORBIT reference flow render failed',err);this.releaseReferenceFlow();}
        this.toggleAttribute('data-reference-flow',moving);
      }else{
        // Preserve the loaded reference instead of reverting to the procedural
        // orb when the separate texture renderer is unavailable.
        const appearance=referenceAppearance(this.mode,this.level,this.phase,this.motion.matches);
        this.style.setProperty('--reference-scale',String(appearance.scale));
        this.style.setProperty('--reference-brightness',String(appearance.brightness));
      }
      return;
    }
    this.style.setProperty('--glow',String(this.glow*(1+(this.motion.matches?0:.48*pulse))));
    this.style.setProperty('--flow', (this.motion.matches?0:Math.sin(this.phase*.5)*(7+14*pulse))+'deg');
    this.style.setProperty('--pulse',String(1+(this.motion.matches?0:pulse*.17)));
    if(!this.gl||!this.program)return;
    const gl=this.gl, u=this.uniforms;
    const px=Math.max(96,Math.round(Math.min(520,this.clientWidth*Math.min(devicePixelRatio||1,1.5))*this.quality));
    if(this.canvas.width!==px||this.canvas.height!==px){this.canvas.width=px;this.canvas.height=px;gl.viewport(0,0,px,px);}
    gl.uniform2f(u.uSize,px,px);gl.uniform1f(u.uTime,this.phase);gl.uniform1f(u.uLevel,this.motion.matches?0:this.level);
    gl.uniform1f(u.uGlow,this.glow);gl.uniform1f(u.uBias,this.bias);gl.uniform1f(u.uBass,this.motion.matches?0:bass);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
}
if(globalThis.customElements&&!customElements.get('orbit-liquid-orb'))customElements.define('orbit-liquid-orb',LiquidLightOrb);
