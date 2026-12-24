/** ORBIT Liquid Light Orb V1 — original procedural glass/light renderer.
 * No external textures, extra audio contexts, or microphone requests.
 */
export const ORB_MODES = Object.freeze({
  idle:         {speed: .55, glow: .98, bias: .43},
  listening:    {speed: .85, glow: 1.10, bias: .72},
  thinking:     {speed: 1.4, glow: .90, bias: .35},
  speaking:     {speed: 1.05, glow: 1.16, bias: .50},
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
float sq(float v){return v*v;}
vec3 ribbon(vec2 p,float y,float width,vec3 tint,float gain){
  float d=(p.y-y)/width;
  float soft=exp(-d*d*0.72);
  float body=exp(-d*d*2.7);
  float edge=exp(-sq((d-.58)*5.))+exp(-sq((d+.58)*5.))*.28;
  return gain*(tint*(soft*.21+body*.69)+mix(tint,vec3(.87,.93,1.),.51)*edge*.95);
}
void main(){
  vec2 p=(gl_FragCoord.xy-uSize*.5)/min(uSize.x,uSize.y)*2.65;
  float radius=0.88+uLevel*.045;
  p/=radius;
  float r=length(p);
  vec3 pink=vec3(1.,.075,.73), blue=vec3(.035,.48,1.), cyan=vec3(.04,.91,1.);
  vec3 side=mix(pink,cyan,smoothstep(-.68,.78,p.x));
  float halo=exp(-max(0.,r-1.)*7.)*.28*uGlow;
  vec3 haloColor=mix(vec3(.47,.025,.94),vec3(.015,.37,.9),smoothstep(-.7,.8,p.x));
  if(r>1.003){gl_FragColor=vec4(haloColor,halo);return;}
  float z=sqrt(max(0.,1.-r*r));
  float fres=pow(1.-z,2.1);
  float time=uTime;
  vec2 q=p;
  float turn=.13*sin(time*.45);
  q=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*q;
  vec3 col=vec3(.031,.025,.123)+vec3(.04,.039,.18)*z;
  col+=haloColor*.16*exp(-sq((r-.78)*5.));
  // Three broad, folded liquid ribbons, not mechanical rings. Their widths
  // follow the implied curvature of a transparent sphere.
  float a=.39*sin(q.x*3.35+time*.38)+.12*q.x+.035*sin(time);
  float b=-.40*sin(q.x*3.05+time*.38+.60)+.11*q.x-.12;
  float c=.32*sin(q.x*2.8+time*.30+1.9)+.35;
  float width=(.15+.09*z)*(1.+uBass*.15);
  vec3 tint=mix(vec3(.82,.05,.97),blue,smoothstep(-.8,.45,q.x+uBias*.22-.1));
  col+=ribbon(q,c,width*.88,mix(pink,blue,smoothstep(-1.,1.,q.x)),.62);
  col+=ribbon(q,b,width*1.14,mix(vec3(.60,.17,1.),cyan,smoothstep(-.65,.88,q.x)),.94);
  col+=ribbon(q,a,width,tint,1.10);
  col+=ribbon(q,a+.025,width*.25,mix(pink,cyan,smoothstep(-.63,.65,q.x)),.32);
  // Glossy glass specular crescent and cyan/pink Fresnel rim.
  float rim=exp(-sq((r-.969)*30.));
  float highlight=exp(-sq((p.x+.54)*3.9)-sq((p.y-.65)*4.7));
  float rimLight=.50+.5*max(0.,dot(normalize(p+vec2(.0001)),normalize(vec2(-.65,.9))));
  col+=side*(fres*.48+rim*.70);
  col+=vec3(.91,.87,1.)*(rim*rimLight*.61+highlight*.82);
  col+=mix(pink,cyan,smoothstep(-.3,.3,q.x))*exp(-sq(q.x*4.)-sq((q.y-a)*8.))*.28;
  col+=cyan*exp(-sq((p.x-.70)*4.)-sq((p.y+.15)*3.))*.25;
  col*=uGlow*(.90+.23*uLevel);
  col=1.-exp(-col*1.35);
  float edge=1.-smoothstep(.987,1.003,r);
  gl_FragColor=vec4(mix(haloColor,col,edge),mix(halo,1.,edge));
}`;

export class LiquidLightOrb extends (globalThis.HTMLElement || class {}) {
  constructor() {
    super();
    this.attachShadow({mode:'open'});
    this.shadowRoot.innerHTML = `<style>
      :host{display:block;width:min(78vw,340px);aspect-ratio:1;position:relative;contain:layout paint style}
      canvas,.fallback{position:absolute;inset:0;width:100%;height:100%}
      canvas{display:block}
      .fallback{display:grid;place-items:center;filter:brightness(var(--glow,1))}
      .glass{width:66%;aspect-ratio:1;border-radius:50%;overflow:hidden;position:relative;
        background:radial-gradient(ellipse at 32% 17%,#ac5dff 0%,transparent 23%),
        radial-gradient(ellipse at 74% 59%,#067cf0 0%,transparent 42%),#19103e;
        box-shadow:inset 4px 3px 12px #f4a5ff,inset -5px -5px 16px #03cbff,0 0 42px #6529eb88,12px 0 34px #007bff55;
        transform:scale(var(--pulse,1))}
      .ribbon{position:absolute;left:-9%;width:118%;height:47%;border-radius:50%;top:24%;
        background:linear-gradient(112deg,#ff42e999,#7336fa55 45%,#00e7ffab);
        box-shadow:inset 0 4px 10px #e4a5ffba,0 7px 14px #643afb88;transform:rotate(calc(-32deg + var(--flow,0deg)))}
      .ribbon.two{top:38%;transform:rotate(calc(31deg - var(--flow,0deg)));background:linear-gradient(90deg,#ff4acfa0,#4b54ff45,#00d9ffac)}
      .wave{position:absolute;bottom:1%;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:3px;height:24px}
      .wave i{width:3px;height:18px;border-radius:5px;background:linear-gradient(#b29bff,#6948e9);transform:scaleY(.16)}
      :host([data-gl]) .fallback{display:none}
      :host(:not([data-gl])) canvas{visibility:hidden}
      @media(prefers-reduced-motion:reduce){.glass{transform:none}}
    </style><div class="fallback"><div class="glass"><div class="ribbon"></div><div class="ribbon two"></div></div></div><canvas aria-hidden="true"></canvas><div class="wave" aria-hidden="true">${'<i></i>'.repeat(17)}</div>`;
    this.canvas=this.shadowRoot.querySelector('canvas');
    this.bars=[...this.shadowRoot.querySelectorAll('i')];
    this._mode='disconnected'; this.level=0; this.phase=0; this.quality=1;
    this.last=0; this.lastFrame=0; this.slow=0; this.fast=0; this.frame=0;
    this.glow=ORB_MODES.disconnected.glow; this.bias=.43;
    this.motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    this.tick=this.tick.bind(this);
    this.visibility=()=>{if(document.hidden)this.pause();else this.start();};
    this.lost=e=>{e.preventDefault();this.removeAttribute('data-gl');this.gl=null;this.program=null;this.buffer=null;};
    this.restored=()=>this.initGL();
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
    document.addEventListener('visibilitychange',this.visibility);
    this.initGL();this.start();
  }
  disconnectedCallback(){
    this.pause();document.removeEventListener('visibilitychange',this.visibility);
    this.canvas.removeEventListener('webglcontextlost',this.lost);
    this.canvas.removeEventListener('webglcontextrestored',this.restored);
    this.inputMeter?.dispose();this.outputMeter?.dispose();this.inputMeter=this.outputMeter=null;
    this.releaseGL();
  }
  releaseGL(){
    if(this.gl){if(this.buffer)this.gl.deleteBuffer(this.buffer);if(this.program)this.gl.deleteProgram(this.program);}
    this.gl=this.buffer=this.program=null;this.removeAttribute('data-gl');
  }
  initGL(){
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
    this.glow+=(mode.glow-this.glow)*mix;this.bias+=(mode.bias-this.bias)*mix;
    if(!this.motion.matches)this.phase=(this.phase+dt*mode.speed)%2000;
    const bins=meter?.bins;
    let bass=0;if(bins)for(let i=0;i<5;i++)bass+=bins[i]/(255*5);
    for(let i=0;i<this.bars.length;i++){
      const bin=bins?.[Math.min(bins.length-1,Math.abs(i-8)*3)]||0;
      const height=.14+(this.motion.matches?0:this.level*(.20+bin/255)*(.55+.45*Math.sin((i+1)*1.8)**2));
      this.bars[i].style.transform='scaleY('+Math.min(1,height)+')';
    }
    this.style.setProperty('--glow',String(this.glow));
    this.style.setProperty('--flow', (this.motion.matches?0:Math.sin(this.phase*.5)*7)+'deg');
    this.style.setProperty('--pulse',String(1+(this.motion.matches?0:this.level*.05)));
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
