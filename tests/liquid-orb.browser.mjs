import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
// Use an installed Chromium for local verification, or the existing CI binary.
const chromium=process.env.CHROMIUM_PATH?null:(await import('@sparticuz/chromium')).default;
const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||await chromium.executablePath(),headless:true,args:[...(chromium?.args||['--no-sandbox','--disable-dev-shm-usage']),'--enable-unsafe-swiftshader']});
const page=await browser.newPage();
await page.setViewport({width:390,height:844,deviceScaleFactor:1,isMobile:true,hasTouch:true});
const errors=[];page.on('pageerror',err=>errors.push(String(err)));page.on('console',m=>{if(m.type()==='error'||m.type()==='warn') console.log(m.type(),m.text())});
await page.evaluateOnNewDocument(()=>{
  window.__messages=[];window.__sockets=[];
  class MockSocket {
    static OPEN=1;
    constructor(){this.readyState=1;window.__sockets.push(this);setTimeout(()=>this.onopen?.(),0)}
    send(raw){const msg=JSON.parse(raw);window.__messages.push(msg);if(msg.type==='connect_live')setTimeout(()=>this.onmessage?.({data:JSON.stringify({type:'connected'})}),0)}
    close(){this.readyState=3;this.onclose?.({code:1000,reason:'mock close'})}
  }
  window.WebSocket=MockSocket;
});
await page.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle0'});

await page.waitForFunction(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('.connection.live'));
await new Promise(r=>setTimeout(r,1400));
const initial=await page.evaluate(()=>{const app=document.querySelector('gdm-live-audio'),r=app.shadowRoot,o=r.querySelector('orbit-liquid-orb');return {gl:o.hasAttribute('data-gl'),canvas:o.canvas.width,mode:o.mode,scroll:document.documentElement.scrollHeight,viewport:innerHeight,mic:r.querySelector('#micButton').disabled}});
console.log(initial);assert.equal(initial.mode,'idle');assert.equal(initial.gl,true);assert.equal(initial.mic,false);assert.ok(initial.scroll<=initial.viewport+2);
await page.screenshot({path:'/tmp/orbit-mobile.png'});
// Sample the actual WebGL framebuffer immediately after drawing at controlled
// time/energy values. No microphone capture or audible output is needed.
const optics=await page.evaluate(()=>{
  const o=document.querySelector('gdm-live-audio').shadowRoot.querySelector('orbit-liquid-orb');
  o.pause();
  try{
    const gl=o.gl,u=o.uniforms,n=o.canvas.width;
    gl.uniform2f(u.uSize,n,n);
    gl.uniform1f(u.uGlow,.98);gl.uniform1f(u.uBias,.43);gl.uniform1f(u.uBass,0);
    const sample=(time,level)=>{
      gl.uniform1f(u.uTime,time);gl.uniform1f(u.uLevel,level);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      const pixels=new Uint8Array(n*n*4);
      gl.readPixels(0,0,n,n,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return pixels;
    };
    const idle=sample(.4,0),moving=sample(2.4,0),loud=sample(.4,1);
    let clear=0,interior=0,motion=0,idleRadius=0,loudRadius=0;
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const i=4*(y*n+x),r=Math.hypot(x+.5-n/2,y+.5-n/2)/n;
      if(r<.2){
        interior++;
        if(idle[i+3]<115)clear++;
        if(Math.abs(idle[i+3]-moving[i+3])>16)motion++;
      }
      if(idle[i+3]>128)idleRadius=Math.max(idleRadius,r);
      if(loud[i+3]>128)loudRadius=Math.max(loudRadius,r);
    }
    return {clearFraction:clear/interior,motionFraction:motion/interior,idleRadius,loudRadius,error:gl.getError(),size:n};
  }finally{o.start();}
});
console.log('Orb optics:',optics);
assert.equal(optics.error,0);
assert.ok(optics.clearFraction>.35,'glass must retain transparent interior');
assert.ok(optics.motionFraction>.12,'internal ribbons must move with phase');
assert.ok(optics.idleRadius>.31&&optics.idleRadius<.35,'idle silhouette preserved');
assert.ok(optics.loudRadius>optics.idleRadius+.035&&optics.loudRadius<.41,'audio pulse expands original silhouette');
assert.ok(optics.size<=520,'mobile resolution remains bounded');
await page.evaluate(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('[aria-label="صفحه‌کلید"]').click());
await page.evaluate(()=>{const i=document.querySelector('gdm-live-audio').shadowRoot.querySelector('input');i.value='سلام ORBIT';i.dispatchEvent(new Event('input',{bubbles:true}))});
await page.evaluate(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('form button').click());
await page.waitForFunction(()=>window.__messages.some(m=>m.type==='sendClientContent'));
assert.equal(await page.evaluate(()=>window.__messages.find(m=>m.type==='sendClientContent').params.turns[0].parts[0].text),'سلام ORBIT');
await page.waitForFunction(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('orbit-liquid-orb').mode==='thinking');
await page.evaluate(()=>{const s=window.__sockets.at(-1);s.onmessage({data:JSON.stringify({type:'message',data:{serverContent:{turnComplete:true}}})})});
await page.waitForFunction(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('orbit-liquid-orb').mode==='idle');
// Silent PCM tests the existing playback scheduler without generating audible sound.
await page.evaluate(()=>{const s=window.__sockets.at(-1);const data=btoa('\0'.repeat(24000));s.onmessage({data:JSON.stringify({type:'message',data:{serverContent:{modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data}}]}}}})})});
await page.waitForFunction(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('orbit-liquid-orb').mode==='speaking');
await page.waitForFunction(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('orbit-liquid-orb').mode==='idle');
await page.evaluate(()=>{const s=window.__sockets.at(-1);s.onmessage({data:JSON.stringify({type:'message',data:{serverContent:{interrupted:true}}})})});
await page.waitForFunction(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('orbit-liquid-orb').mode==='interrupted');
await page.evaluate(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('[aria-label="لغو و بازنشانی مکالمه"]').click());
await page.waitForFunction(()=>window.__sockets.length===2);
await page.waitForFunction(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('.connection.live'));
await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Mock denied','NotAllowedError')};document.querySelector('gdm-live-audio').shadowRoot.querySelector('#micButton').click()});
await page.waitForFunction(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('#status').textContent.includes('get-user-media'));
assert.equal(await page.evaluate(()=>document.querySelector('gdm-live-audio').shadowRoot.querySelector('#micButton').disabled),false);
const fallback=await browser.newPage();
await fallback.evaluateOnNewDocument(()=>{const orig=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){if(type==='webgl')return null;return orig.call(this,type,...args)}});
await fallback.goto('http://127.0.0.1:4173/',{waitUntil:'networkidle0'});
assert.equal(await fallback.evaluate(()=>{const o=document.querySelector('gdm-live-audio').shadowRoot.querySelector('orbit-liquid-orb');return !o.hasAttribute('data-gl')&&getComputedStyle(o.shadowRoot.querySelector('.fallback')).display==='grid'}),true);
assert.deepEqual(errors,[]);
console.log('PASS mobile viewport, WebGL optics/alpha/pulse, keyboard real proxy command (mock transport), thinking, completion, interruption, cancel reconnect, silent PCM playback, permission diagnostic, CSS fallback');
await browser.close();
