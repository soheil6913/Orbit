import test from 'node:test';
import {referenceFlowStrength,referenceFlowPhases,REFERENCE_FLOW_PERIOD} from '../reference-flow.js';
import assert from 'node:assert/strict';
import {ORB_MODES,selectOrbMode, audioEnergy,smoothEnergy,PassiveMeter,referenceAppearance,LiquidLightOrb} from '../liquid-orb.js';
const base={connected:true,error:false,interrupted:false,playing:false,waiting:false,recording:false,activeInput:false};
test('six states and priority',()=>{
  const modes=[selectOrbMode(base),selectOrbMode({...base,recording:true}),selectOrbMode({...base,waiting:true}),selectOrbMode({...base,playing:true}),selectOrbMode({...base,playing:true,interrupted:true}),selectOrbMode({...base,connected:false})];
  assert.deepEqual(modes,Object.keys(ORB_MODES));
  assert.equal(selectOrbMode({...base,recording:true,waiting:true,activeInput:true}),'listening');
  assert.equal(selectOrbMode({...base,error:true,playing:true}),'disconnected');
});
test('real PCM RMS normalization and smoothing',()=>{
  assert.equal(audioEnergy(new Float32Array(256)),0);
  assert.ok(Math.abs(audioEnergy(Float32Array.of(.1,-.1))-.5)<1e-6);
  assert.equal(audioEnergy(Float32Array.of(1,-1)),1);
  assert.ok(smoothEnergy(0,1,.1)>smoothEnergy(0,1,.01));
  assert.ok(smoothEnergy(1,0,.1)>0);
});
test('passive meter attaches and removes only its analyser',()=>{
  const calls=[];
  const analyser={fftSize:0,frequencyBinCount:128,
    getFloatTimeDomainData(a){a.fill(.1)},
    getByteFrequencyData(a){a.fill(50)},
    disconnect(){calls.push('analyser disconnected')}};
  const node={context:{createAnalyser(){return analyser}},connect(a){calls.push(['connect',a])},disconnect(a){calls.push(['disconnect',a])}};
  const meter=new PassiveMeter(node);
  assert.ok(Math.abs(meter.read()-.5)<1e-6);
  assert.equal(meter.bins[0],50);
  meter.dispose();
  assert.deepEqual(calls,[['connect',analyser],['disconnect',analyser],'analyser disconnected']);
});

test('reference is unmodified at idle, pulses with real audio and respects reduced motion',()=>{
  assert.deepEqual(referenceAppearance('idle',0),{scale:1,brightness:1});
  assert.deepEqual(referenceAppearance('speaking',0),{scale:1,brightness:1});
  const weak=referenceAppearance('speaking',.15), loud=referenceAppearance('speaking',.85);
  assert.ok(loud.scale>weak.scale&&weak.scale>1&&loud.scale<=1.13);
  assert.ok(loud.brightness>weak.brightness&&weak.brightness>1&&loud.brightness<=1.22);
  assert.deepEqual(referenceAppearance('speaking',1,0,true),{scale:1,brightness:1});
  assert.ok(referenceAppearance('disconnected',0).brightness<1);
  assert.deepEqual(referenceAppearance('idle',NaN),{scale:1,brightness:1});
});
test('loaded local image wins over WebGL; missing image returns to V2 fallback',()=>{
  const attrs=new Set(), calls=[];
  const orb={isConnected:true,referenceImage:{naturalWidth:1536},gl:null,
    releaseGL(){calls.push('release')},initReferenceFlow(){calls.push('flow')},releaseReferenceFlow(){calls.push('release flow')},setAttribute(name){attrs.add(name)},
    removeAttribute(name){attrs.delete(name)},initGL(){calls.push('fallback')}};
  LiquidLightOrb.prototype.activateReference.call(orb);
  assert.ok(attrs.has('data-reference')); assert.deepEqual(calls,['release','flow']);
  LiquidLightOrb.prototype.activateFallback.call(orb);
  assert.ok(!attrs.has('data-reference')); assert.deepEqual(calls,['release','flow','release flow','fallback']);
  orb.isConnected=false;
  LiquidLightOrb.prototype.activateReference.call(orb);
  assert.ok(!attrs.has('data-reference'));
});

test('interior displacement follows measured energy and visual mode',()=>{
  assert.equal(referenceFlowStrength('idle',1),0);
  assert.equal(referenceFlowStrength('thinking',1),0);
  assert.equal(referenceFlowStrength('speaking',0),0);
  assert.equal(referenceFlowStrength('speaking',NaN),0);
  assert.equal(referenceFlowStrength('speaking',1,true),0);
  assert.ok(referenceFlowStrength('speaking',.2) > 0);
  assert.ok(referenceFlowStrength('speaking',.8) > referenceFlowStrength('speaking',.2));
  assert.ok(referenceFlowStrength('listening',.8) < referenceFlowStrength('speaking',.8));
  assert.equal(referenceFlowStrength('speaking',10),1);
});

test('reference wave phases remain precise and continuous through long sessions',()=>{
  const start=referenceFlowPhases(0), end=referenceFlowPhases(REFERENCE_FLOW_PERIOD);
  assert.deepEqual(start,end);
  for(const p of referenceFlowPhases(REFERENCE_FLOW_PERIOD-.0001)){
    assert.ok(p>=0&&p<2*Math.PI);
    assert.ok(Math.abs(Math.sin(p))<.001);
  }
  assert.ok(referenceFlowPhases(10000).every(p=>p>=0&&p<2*Math.PI));
});
