// Qualità grafica di MogliaGTA: post-elaborazione, ombre negli angoli (AO), cielo a gradiente con
// alone del sole e tre livelli di qualità (Bassa, Media, Alta) scelti dal giocatore.
//
//  - postprocessing (pmndrs): bordi lisci SMAA, bagliore (bloom), tone mapping "Neutral" di Khronos,
//    vignettatura leggera
//  - N8AO: ambient occlusion, le ombre morbide dove muri, marciapiedi e auto si toccano
//  - cielo: una cupola con un gradiente dall'orizzonte (uguale al colore della nebbia, così il
//    paesaggio sfuma senza stacchi) allo zenit, più il disco e l'alone del sole
//
// Se il computer non regge (meno di 24 fotogrammi al secondo per qualche secondo) la qualità
// scende da sola di un livello.
import {
  Mesh, SphereGeometry, ShaderMaterial, BackSide, Color, Vector3, HalfFloatType, NoToneMapping,
} from 'three';
import {
  EffectComposer, RenderPass, EffectPass, SMAAEffect, SMAAPreset, BloomEffect, ToneMappingEffect,
  ToneMappingMode, VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

const EXPOSURE = 1.3;
export const QUALITY_LEVELS = ['bassa', 'media', 'alta'];
const SETTINGS = {
  bassa: { pixelRatio: 1.0, shadow: 1024, ao: false, bloom: false, vignette: false, smaa: SMAAPreset.LOW },
  media: { pixelRatio: 1.25, shadow: 2048, ao: false, bloom: true, vignette: true, smaa: SMAAPreset.MEDIUM },
  alta: { pixelRatio: 1.5, shadow: 2048, ao: true, bloom: true, vignette: true, smaa: SMAAPreset.HIGH },
};

export function savedQuality(isTouch) {
  try { const q = localStorage.getItem('moglia_quality'); if (SETTINGS[q]) return q; } catch (_) {}
  return isTouch ? 'media' : 'alta';
}

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * viewMatrix * vec4((modelMatrix * vec4(position, 1.0)).xyz, 1.0);
  gl_Position = p.xyww; // sempre sul fondo
}`;
const SKY_FRAG = `
uniform vec3 horizon; uniform vec3 zenith; uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunAmount;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(horizon, zenith, pow(h, 0.55));
  float s = max(dot(d, normalize(sunDir)), 0.0);
  col += sunColor * sunAmount * (pow(s, 900.0) * 6.0 + pow(s, 64.0) * 0.35 + pow(s, 6.0) * 0.12);
  gl_FragColor = vec4(col, 1.0);
}`;

export function createGraphics({ renderer, scene, camera, sun, isTouch, onChange }) {
  let level = savedQuality(isTouch);
  let composer = null, aoPass = null, effectPass = null;
  const size = { w: innerWidth, h: innerHeight };

  // ---------- cielo ----------
  const skyMat = new ShaderMaterial({
    uniforms: { horizon: { value: new Color('#a9cbe6') }, zenith: { value: new Color('#5b8fd1') }, sunDir: { value: new Vector3(0, 1, 0) }, sunColor: { value: new Color('#fff1d6') }, sunAmount: { value: 1 } },
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: BackSide, depthWrite: false, depthTest: false, fog: false,
  });
  const sky = new Mesh(new SphereGeometry(3500, 32, 16), skyMat);
  sky.renderOrder = -1000; sky.frustumCulled = false; sky.castShadow = false; sky.receiveShadow = false;
  scene.add(sky);
  const ZENITH_CLEAR = new Color('#3f78c8'), tmp = new Color();
  // horizon: colore della nebbia/orizzonte; day: 0 notte, 1 giorno; cover: 0 sereno, 1 coperto o nebbia
  function updateSky(horizon, sunDir, day, cover) {
    skyMat.uniforms.horizon.value.copy(horizon);
    // zenit: più scuro e più blu dell'orizzonte col sereno, uguale all'orizzonte con nebbia e nuvole
    tmp.copy(horizon).multiplyScalar(0.72).lerp(ZENITH_CLEAR, 0.55 * day);
    skyMat.uniforms.zenith.value.copy(tmp).lerp(horizon, cover);
    skyMat.uniforms.sunDir.value.copy(sunDir);
    skyMat.uniforms.sunColor.value.copy(sun.color);
    skyMat.uniforms.sunAmount.value = day * (1 - cover) * (sunDir.y > -0.05 ? 1 : 0);
    sky.position.copy(camera.position);
  }

  // ---------- post-elaborazione ----------
  function build() {
    const S = SETTINGS[level];
    if (composer) { composer.dispose(); composer = null; aoPass = null; effectPass = null; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, S.pixelRatio));
    renderer.toneMapping = NoToneMapping; // il tone mapping lo fa la post-elaborazione
    renderer.toneMappingExposure = EXPOSURE; // la usa anche ToneMappingEffect: compensa lo scurimento del Neutral
    if (sun.shadow.mapSize.x !== S.shadow) {
      sun.shadow.mapSize.set(S.shadow, S.shadow);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType });
    composer.addPass(new RenderPass(scene, camera));
    if (S.ao) {
      aoPass = new N8AOPostPass(scene, camera, size.w, size.h);
      Object.assign(aoPass.configuration, { aoRadius: 2.2, distanceFalloff: 1.0, intensity: 2.4, halfRes: true, gammaCorrection: false });
      aoPass.setQualityMode('Low');
      composer.addPass(aoPass);
    }
    const effects = [];
    if (S.bloom) effects.push(new BloomEffect({ luminanceThreshold: 0.92, luminanceSmoothing: 0.08, intensity: 0.55, mipmapBlur: true, radius: 0.6 }));
    effects.push(new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }));
    if (S.vignette) effects.push(new VignetteEffect({ offset: 0.32, darkness: 0.42 }));
    effects.push(new SMAAEffect({ preset: S.smaa }));
    effectPass = new EffectPass(camera, ...effects);
    composer.addPass(effectPass);
    composer.setSize(size.w, size.h);
  }

  function setQuality(q, save = true) {
    if (!SETTINGS[q]) return;
    level = q;
    if (save) { try { localStorage.setItem('moglia_quality', q); } catch (_) {} }
    build();
    if (onChange) onChange(q);
  }
  function cycle() { setQuality(QUALITY_LEVELS[(QUALITY_LEVELS.indexOf(level) + 1) % QUALITY_LEVELS.length]); return level; }

  // nebbia: l'AO si attenua, altrimenti scurisce anche quello che la nebbia nasconde
  function setFog(amount) { if (aoPass) aoPass.configuration.intensity = 2.4 * (1 - 0.8 * amount); }

  // ---------- qualità che scende da sola se il computer non regge ----------
  let slowT = 0;
  function watchFps(fps, dt, active) {
    if (!active || document.hidden || level === 'bassa') { slowT = 0; return null; }
    slowT = fps < 24 ? slowT + dt : Math.max(0, slowT - dt * 2);
    if (slowT > 6) { slowT = 0; const i = QUALITY_LEVELS.indexOf(level); setQuality(QUALITY_LEVELS[i - 1]); return level; }
    return null;
  }

  function render(dt) { composer.render(dt); }
  addEventListener('resize', () => { size.w = innerWidth; size.h = innerHeight; if (composer) composer.setSize(size.w, size.h); });

  build();
  return {
    render, setQuality, cycle, updateSky, setFog, watchFps, sky,
    get level() { return level; }, get aoPass() { return aoPass; }, get composer() { return composer; },
  };
}
