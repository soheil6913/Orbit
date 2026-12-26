// Optional desktop smoke test. Install chromium/puppeteer/pngjs outside ORBIT.
// Requires the private reference image at public/orbit-reference.webp and
// a production preview on 127.0.0.1:4173. No external Gemini connection.
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import {PNG} from 'pngjs';
import assert from 'node:assert/strict';

const browser=await puppeteer.launch({
  executablePath:await chromium.executablePath(),headless:true,
  args:[...chromium.args,'--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'],
});
const url='http://127.0.0.1:4173/';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const errors=[];
async function open({webgl=true,reference=true,reduced=false}={}){
  const page=await browser.newPage();
  await page.setViewport({width:390,height:844,deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:reduced?'reduce':'no-preference'}]);
  page.on('pageerror',err=>errors.push(String(err)));
  if(!reference){
    await page.setRequestInterception(true);
    page.on('request',req=>req.url().endsWith('/orbit-reference.webp')?req.respond({status:404,body:''}):req.continue());
  }
  await page.evaluateOnNewDocument((allowWebGL)=>{
    window.getOrb=()=>document.querySelector('gdm-live-audio')?.shadowRoot?.querySelector('orbit-liquid-orb');
    if(!allowWebGL){
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
        if(type==='webgl') return null;
        return original.call(this,type,...args);
      };
    }
    window.__sockets=[];
    class MockSocket{
      static OPEN=1;
      constructor(){this.readyState=1;window.__sockets.push(this);setTimeout(()=>this.onopen?.(),0)}
      send(raw){const msg=JSON.parse(raw);if(msg.type==='connect_live')setTimeout(()=>this.onmessage?.({data:JSON.stringify({type:'connected'})}),0)}
      close(){this.readyState=3;this.onclose?.({code:1000,reason:'mock close'})}
    }
    window.WebSocket=MockSocket;
  },webgl);
  await page.goto(url,{waitUntil:'networkidle0'});
  await page.waitForFunction(()=>window.getOrb()?.mode==='idle');
  return page;
}
async function audio(page,amplitude,duration=3){
  await page.evaluate((amplitude,duration)=>{
    // Exercise the existing real PCM decoder, playback queue and passive
    // output analyser, using a deterministic, non-musical test signal.
    const pcm=new Int16Array(24000*duration);
    for(let i=0;i<pcm.length;i++)pcm[i]=Math.round(amplitude*32767*Math.sin(i*2*Math.PI*220/24000));
    const bytes=new Uint8Array(pcm.buffer);
    let str='';
    for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));
    window.__sockets.at(-1).onmessage({data:JSON.stringify({type:'message',data:{serverContent:{
      modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:btoa(str)}}]}
    }}})});
  },amplitude,duration);
}
async function snapshot(page){
  const orb=(await page.evaluateHandle(()=>window.getOrb())).asElement();
  try{return PNG.sync.read(Buffer.from(await orb.screenshot({type:'png'})));}
  finally{await orb.dispose()}
}
function compare(a,b){
  assert.equal(a.width,b.width);assert.equal(a.height,b.height);
  let internal=0,rim=0,maxRimDelta=0,innerMax=0;
  for(let y=0;y<a.height;y++)for(let x=0;x<a.width;x++){
    const u=(x+.5-a.width/2)/(a.width*1.12)+.5;
    const v=(y+.5-a.height/2)/(a.height*1.12)+.5;
    const r=Math.hypot(u-.5013,v-.4883)/.315;
    const i=(y*a.width+x)*4;
    const d=Math.max(...[0,1,2].map(c=>Math.abs(a.data[i+c]-b.data[i+c])));
    // Waveform is below this shell; ignore any pixel outside the orb rim.
    if(r<.70){if(d>12)internal++;innerMax=Math.max(innerMax,d)}
    if(r>=.97&&r<1.06){if(d>2)rim++;maxRimDelta=Math.max(maxRimDelta,d)}
  }
  return {internal,rim,maxRimDelta,innerMax};
}
try{
  const page=await open();
  await page.waitForFunction(()=>getOrb().getAttribute('data-reference-renderer')==='flow');
  assert.equal(await page.evaluate(()=>getOrb().referenceImage.naturalWidth),1536);
  assert.equal(await page.evaluate(()=>getOrb().hasAttribute('data-reference-flow')),false);
  const idle=await snapshot(page);
  await audio(page,.17,4);
  await page.waitForFunction(()=>getOrb().mode==='speaking'&&getOrb().hasAttribute('data-reference-flow'));
  await sleep(220);
  const first=await snapshot(page);
  await sleep(430);
  const second=await snapshot(page);
  const delta=compare(first,second);
  console.log('PCM movement:',delta);
  assert.ok(delta.internal>100,'interior must actually change');
  assert.equal(delta.rim,0,'rim must remain stationary');
  assert.deepEqual(await page.evaluate(()=>[
    getOrb().style.getPropertyValue('--reference-scale'),getOrb().style.getPropertyValue('--reference-brightness')
  ]),['1','1']);
  await page.waitForFunction(()=>getOrb().mode==='idle'&&!getOrb().hasAttribute('data-reference-flow'),{timeout:10000});
  const settled=compare(idle,await snapshot(page));
  assert.equal(settled.innerMax,0,'original pixels must return at idle');
  assert.equal(settled.maxRimDelta,0);
  console.log('Idle returned:',settled);
  // A silent PCM packet still invokes playback, but must not start flow.
  await audio(page,0,1);
  await page.waitForFunction(()=>getOrb().mode==='speaking');
  await sleep(300);
  assert.equal(await page.evaluate(()=>getOrb().hasAttribute('data-reference-flow')),false);
  await page.waitForFunction(()=>getOrb().mode==='idle');
  // Check actual context-loss handling while image is present.
  const canLose=await page.evaluate(()=>{
    const ext=getOrb().referenceFlow.gl.getExtension('WEBGL_lose_context');
    if(!ext)return false;ext.loseContext();return true;
  });
  if(canLose){
    await page.waitForFunction(()=>getOrb().getAttribute('data-reference-renderer')==='static');
    assert.equal(await page.evaluate(()=>getOrb().hasAttribute('data-reference')),true);
    assert.equal(await page.evaluate(()=>getOrb().hasAttribute('data-reference-flow')),false);
  }
  await page.close();
  const reduced=await open({reduced:true});
  await reduced.waitForFunction(()=>getOrb().getAttribute('data-reference-renderer')==='flow');
  await audio(reduced,.17,2);
  await reduced.waitForFunction(()=>getOrb().mode==='speaking'&&getOrb().level>.1);
  assert.equal(await reduced.evaluate(()=>getOrb().hasAttribute('data-reference-flow')),false);
  await reduced.close();
  const disabled=await open({webgl:false});
  await disabled.waitForFunction(()=>getOrb().getAttribute('data-reference-renderer')==='static');
  assert.equal(await disabled.evaluate(()=>getOrb().hasAttribute('data-reference')),true);
  await disabled.close();
  const absent=await open({reference:false});
  await absent.waitForFunction(()=>getOrb().hasAttribute('data-gl'));
  assert.equal(await absent.evaluate(()=>getOrb().hasAttribute('data-reference')),false);
  await absent.close();
  assert.deepEqual(errors,[]);
  console.log('PASS: mobile viewport, actual decoded PCM, changing inner pixels, fixed rim, exact idle, silence, reduced motion, context loss, missing WebGL and missing reference.');
} finally{await browser.close()}
