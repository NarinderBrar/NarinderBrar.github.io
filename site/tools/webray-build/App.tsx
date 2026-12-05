import React, { useEffect, useRef, useState } from 'react';
import { WebGPUEngine } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import '@babylonjs/loaders/OBJ';
import SceneManager from './webray/SceneManager';
import { WebRay } from './webray';
import './App.css';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    let cancelled = false;
    let engine: WebGPUEngine | undefined;
    let ray: WebRay | undefined;
    const resize = () => engine?.resize();
    const dispose = () => {
      window.removeEventListener('resize', resize);
      ray?.dispose();
      ray = undefined;
      engine?.dispose();
      engine = undefined;
    };
    const start = async () => {
      try {
        if (!window.isSecureContext || !(await WebGPUEngine.IsSupportedAsync)) {
          if (!cancelled) setStatus('unsupported');
          return;
        }
        if (cancelled) return;
        engine = new WebGPUEngine(canvasRef.current!);
        const asset = (path: string) => new URL(`assets/${path}`, document.baseURI).href;
        await engine.initAsync(
          { jsPath: asset('glslang/glslang.js'), wasmPath: asset('glslang/glslang.wasm') },
          { jsPath: asset('twgsl/twgsl.js'), wasmPath: asset('twgsl/twgsl.wasm') },
        );
        if (cancelled) { dispose(); return; }
        engine.onContextLostObservable.add(() => {
          engine?.stopRenderLoop();
          if (!cancelled) setStatus('error');
        });
        const manager = new SceneManager(engine, canvasRef.current!);
        ray = new WebRay({ scene: manager.getScene(), light: manager.getLight() });
        await ray.init();
        if (cancelled) { dispose(); return; }
        ray.start();
        engine.runRenderLoop(() => manager.getScene().render());
        window.addEventListener('resize', resize);
        setStatus('ready');
      } catch (error) {
        console.error('WebRay could not start:', error);
        dispose();
        if (!cancelled) setStatus('error');
      }
    };
    start();
    return () => { cancelled = true; dispose(); };
  }, []);

  return <div className="App">
    <canvas ref={canvasRef} id="gameCanvas" aria-label="Interactive WebRay scene. Drag to orbit; scroll to zoom." />
    {status !== 'ready' && <section className="demo-status" aria-live="polite">
      <p className="demo-eyebrow">WebGPU · Interactive demo</p>
      <h1>WebRay</h1>
      <p>{status === 'loading' ? 'Preparing the scene and GPU shaders…' : status === 'unsupported' ? 'WebGPU is unavailable in this browser or on this device. Open this page in a browser with WebGPU enabled to explore the live demo.' : 'The graphics renderer could not start. Try reloading the page or using another WebGPU-capable device.'}</p>
      {status !== 'loading' && <p><a href="../../projects/webray.html">Explore the project</a><a href="https://www.youtube.com/watch?v=pD5-2i3NgcU" target="_blank" rel="noopener">Watch the demo ↗</a></p>}
      {status === 'error' && <button type="button" onClick={() => window.location.reload()}>Try again</button>}
    </section>}
    <nav className="demo-nav" aria-label="Demo navigation">
      <a href="../../index.html#p/webray">← Portfolio</a>
      <a href="../../projects/webray.html">About WebRay</a>
    </nav>
  </div>;
}
