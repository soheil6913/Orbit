import test from 'node:test';
import assert from 'node:assert/strict';
import {ORB_MODES,selectOrbMode, audioEnergy,smoothEnergy,PassiveMeter} from '../liquid-orb.js';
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
