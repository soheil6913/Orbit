import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';
const browser=await puppeteer.launch({executablePath:await chromium.executablePath(),headless:true,args:[...chromium.args,'--enable-unsafe-swiftshader']});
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
console.log('PASS mobile viewport, WebGL, keyboard real proxy command (mock transport), thinking, completion, interruption, cancel reconnect, silent PCM playback, permission diagnostic, CSS fallback');
await browser.close();
