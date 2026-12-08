// Engine, shared uniforms, materials, shadow map and post-processing.
import { Engine, Scene, FreeCamera, Vector3, Vector4, Matrix, Color3, Color4, ShaderMaterial, RenderTargetTexture, PostProcess, Texture } from './bjs.js';
import * as S from './shaders.js';
import { detailTexture, atlasTexture } from './models.js';
import { Effect } from '@babylonjs/core/Materials/effect';

export const QUALITY = {
  low:    { label: 'Low',    buildingDetail: 'low', scale: 0.7,  msaa: 1, post: false, shadow: 0,    grass: 6000,  grassR: 28, split: 1.05, near: 28, mid: 75,  far: 300,  small: 45, cloudOct: 3, precip: 1500 },
  medium: { label: 'Medium', scale: 0.85, msaa: 1, post: true,  shadow: 1024, grass: 16000, grassR: 38, split: 1.3,  near: 38, mid: 105, far: 480,  small: 60, cloudOct: 4, precip: 3000 },
  high:   { label: 'High',   scale: 1,    msaa: 2, post: true,  shadow: 2048, grass: 32000, grassR: 50, split: 1.6,  near: 52, mid: 145, far: 700,  small: 80, cloudOct: 5, precip: 5000 },
  ultra:  { label: 'Ultra',  scale: 1,    msaa: 4, post: true,  shadow: 4096, grass: 60000, grassR: 66, split: 2.1,  near: 75, mid: 220, far: 1050, small: 100, cloudOct: 5, precip: 8000 },
};

export function createRenderer(canvas, q) {
  const engine = new Engine(canvas, false, { stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }, false);
  if (engine.webGLVersion < 2) throw new Error('This game needs WebGL2, which this browser or device does not provide.');
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.4, 0.55, 0.7, 1);
  scene.skipPointerMovePicking = true; scene.autoClear = true;
  scene.imageProcessingConfiguration.isEnabled = false;
  const camera = new FreeCamera('cam', new Vector3(0, 100, 0), scene);
  camera.minZ = 0.12; camera.maxZ = 11000; camera.inputs.clear(); scene.activeCamera = camera;

  const g = {
    uSunDir: new Vector3(0, 1, 0), uSunColor: new Color3(1, 1, 1), uSkyZenith: new Color3(), uSkyHorizon: new Color3(), uAmbSky: new Color3(), uAmbGround: new Color3(),
    uCamPos: camera.position, uTime: 0, uFog: 0.0003, uWet: 0, uSnow: 0, uLDR: q.post ? 0 : 1, uFlash: 0, uNight: 0, uCloud: 0.2, uShadowOn: 0, uShadowTexel: 1 / (q.shadow || 1024),
    uWind: new Vector4(0.8, 0.6, 0.3, 0), uMoonDir: new Vector3(0, -1, 0), uPlayer: new Vector3(),
    lightPos: [0, 1, 2, 3].map(() => new Vector4(0, 0, 0, 0)), lightCol: [0, 1, 2, 3].map(() => new Color3()),
    uShadowVP: Matrix.Identity(),
  };
  const textures = { detail: detailTexture(scene), atlas: atlasTexture(scene) };
  const materials = [];
  const FLOATS = ['uTime', 'uFog', 'uWet', 'uSnow', 'uLDR', 'uFlash', 'uNight', 'uShadowOn', 'uShadowTexel', 'uCloud'];
  const VEC3 = ['uSunDir', 'uCamPos', 'uMoonDir', 'uPlayer'], COL = ['uSunColor', 'uSkyZenith', 'uSkyHorizon', 'uAmbSky', 'uAmbGround'];
  const GLOBAL_NAMES = [...FLOATS, ...VEC3, ...COL, 'uWind', 'uShadowVP', 'uLightPos', 'uLightCol', 'viewProjection', 'world'];
  let shadow = null;

  function material(name, vs, fs, { attributes, uniforms = [], samplers = [], defines = [], blend = false, cull = true, depth = false, depthWrite = true } = {}) {
    const m = new ShaderMaterial(name, scene, { vertexSource: vs, fragmentSource: fs }, {
      attributes, uniforms: [...GLOBAL_NAMES, ...uniforms], samplers: [...samplers, 'uShadowTex'],
      defines: defines.map(d => '#define ' + d), needAlphaBlending: blend,
    });
    m.backFaceCulling = cull; if (blend || !depthWrite) m.disableDepthWrite = true;
    materials.push({ m, depth });
    for (const s of samplers) if (s === 'uDetail') m.setTexture(s, textures.detail); else if (s === 'uAtlas') m.setTexture(s, textures.atlas);
    m.onError = (_e, err) => console.error('Shader ' + name + ': ' + err);
    return m;
  }

  function apply() {
    for (const { m, depth } of materials) {
      for (const k of FLOATS) m.setFloat(k, g[k]);
      for (const k of VEC3) m.setVector3(k, g[k]);
      for (const k of COL) m.setColor3(k, g[k]);
      m.setVector4('uWind', g.uWind); m.setMatrix('uShadowVP', g.uShadowVP);
      m.setArray4('uLightPos', g.lightPos.flatMap(v => [v.x, v.y, v.z, v.w]));
      m.setColor3Array('uLightCol', g.lightCol);
      if (shadow && !depth) m.setTexture('uShadowTex', shadow);
    }
  }

  // ----- sun shadow map -----
  const casters = new Map(); // mesh -> depth material
  const blank = textures.detail;
  for (const x of materials) x.m.setTexture('uShadowTex', blank);
  function makeShadow(size) {
    if (shadow) { scene.customRenderTargets.splice(scene.customRenderTargets.indexOf(shadow), 1); shadow.dispose(); shadow = null; }
    for (const { m } of materials) m.setTexture('uShadowTex', blank);
    g.uShadowOn = 0;
    if (!size || !engine.getCaps().textureFloatRender) return;
    shadow = new RenderTargetTexture('shadow', size, scene, false, true, 1 /* float */, false, Texture.NEAREST_SAMPLINGMODE);
    shadow.wrapU = shadow.wrapV = Texture.CLAMP_ADDRESSMODE;
    shadow.clearColor = new Color4(1, 1, 1, 1);
    shadow.renderList = [];
    shadow.activeCamera = camera;
    g.uShadowTexel = 1 / size;
    for (const [mesh, dm] of casters) { shadow.setMaterialForRendering(mesh, dm); shadow.renderList.push(mesh); }
    scene.customRenderTargets.push(shadow);
  }
  function addCaster(mesh, dm) { casters.set(mesh, dm); if (shadow) { shadow.setMaterialForRendering(mesh, dm); shadow.renderList.push(mesh); } mesh.onDisposeObservable.add(() => { casters.delete(mesh); if (shadow) { const i = shadow.renderList.indexOf(mesh); if (i >= 0) shadow.renderList.splice(i, 1); } }); }
  const _t = new Vector3(), _e = new Vector3(), UP = Vector3.Up(), FWD = new Vector3(0, 0, 1);
  function updateShadow(focus, lightDir, strength) {
    if (!shadow) { g.uShadowOn = 0; return; }
    const span = q.shadow >= 4096 ? 90 : q.shadow >= 2048 ? 65 : 42, texel = (span * 2) / shadow.getSize().width;
    const view0 = Matrix.LookAtLH(Vector3.Zero(), lightDir.scale(-1), Math.abs(lightDir.y) > 0.99 ? FWD : UP);
    Vector3.TransformCoordinatesToRef(focus, view0, _t);
    _t.x = Math.round(_t.x / texel) * texel; _t.y = Math.round(_t.y / texel) * texel;
    const snapped = Vector3.TransformCoordinates(_t, Matrix.Invert(view0));
    lightDir.scaleToRef(300, _e); _e.addInPlace(snapped);
    const view = Matrix.LookAtLH(_e, snapped, Math.abs(lightDir.y) > 0.99 ? FWD : UP);
    view.multiplyToRef(Matrix.OrthoOffCenterLH(-span, span, -span, span, 20, 620, engine.isNDCHalfZRange), g.uShadowVP);
    g.uShadowOn = strength > 0.02 ? 1 : 0;
  }

  // ----- post processing: bloom, light shafts, tone mapping, grade -----
  const post = { passes: [], sun: { x: 0.5, y: 0.5, k: 0 }, underwater: 0 };
  function makePost() {
    for (const p of post.passes) p.dispose(camera);
    post.passes.length = 0;
    g.uLDR = q.post ? 0 : 1;
    if (!q.post) return;
    const reg = (name, src, uniforms, samplers, ratio) => { const p = new PostProcess(name, name, uniforms, samplers, ratio, camera, Texture.BILINEAR_SAMPLINGMODE, engine, false, null, 2 /* half float */, undefined, null, false); post.passes.push(p); return p; };
    const store = Effect.ShadersStore;
    store.brightFragmentShader = `precision highp float; varying vec2 vUV; uniform sampler2D textureSampler; uniform vec2 px;
      void main(){ vec3 c=vec3(0.0); for(int i=0;i<4;i++){ vec2 o=vec2(mod(float(i),2.0)*2.0-1.0, float(i/2)*2.0-1.0)*px; c+=min(texture2D(textureSampler,vUV+o).rgb,vec3(20.0)); }
        c*=0.25; float l=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(c*max(l-1.05,0.0)/max(l,0.001),1.0); }`;
    store.blurFragmentShader = `precision highp float; varying vec2 vUV; uniform sampler2D textureSampler; uniform vec2 dir;
      void main(){ vec3 c=texture2D(textureSampler,vUV).rgb*0.227;
        c+=(texture2D(textureSampler,vUV+dir*1.385).rgb+texture2D(textureSampler,vUV-dir*1.385).rgb)*0.316;
        c+=(texture2D(textureSampler,vUV+dir*3.231).rgb+texture2D(textureSampler,vUV-dir*3.231).rgb)*0.070;
        gl_FragColor=vec4(c,1.0); }`;
    store.gradeFragmentShader = `precision highp float; varying vec2 vUV; uniform sampler2D textureSampler, sceneTex; uniform vec4 sun; uniform float uTime, flash, under;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
      void main(){
        vec2 uv=vUV; if(under>0.5) uv+=vec2(sin(uv.y*18.0+uTime*2.0),cos(uv.x*16.0+uTime*1.7))*0.004;
        vec3 c=texture2D(sceneTex,uv).rgb;
        c+=texture2D(textureSampler,uv).rgb*0.55;
        if(sun.z>0.01){ vec2 d=(sun.xy-uv)/20.0; vec2 p=uv; vec3 shaft=vec3(0.0); float w=1.0;
          for(int i=0;i<20;i++){ p+=d*0.9; shaft+=texture2D(textureSampler,p).rgb*w; w*=0.92; }
          c+=shaft*0.055*sun.z; }
        if(under>0.5) c=mix(c,c*vec3(0.35,0.75,0.8)+vec3(0.0,0.025,0.035),0.8);
        c=aces(c*1.05);
        c=pow(c,vec3(1.0/2.2));
        float l=dot(c,vec3(0.299,0.587,0.114));
        c=mix(vec3(l),c,1.1);
        c=mix(c,c*c*(3.0-2.0*c),0.18);
        c*=mix(vec3(0.97,0.99,1.05),vec3(1.04,1.0,0.95),smoothstep(0.15,0.75,l));
        vec2 v=vUV-0.5; c*=1.0-dot(v,v)*0.38;
        c+=(fract(sin(dot(vUV*(uTime+1.0),vec2(12.9898,78.233)))*43758.5453)-0.5)/255.0;
        gl_FragColor=vec4(c+flash*0.12,1.0); }`;
    const bright = reg('bright', null, ['px'], [], 1.0);
    bright.samples = q.msaa;
    const bh = reg('blur', null, ['dir'], [], 0.25);
    const bv = new PostProcess('blurV', 'blur', ['dir'], [], 0.25, camera, Texture.BILINEAR_SAMPLINGMODE, engine, false, null, 2); post.passes.push(bv);
    const grade = reg('grade', null, ['sun', 'uTime', 'flash', 'under'], ['sceneTex'], 0.25);
    bright.onApply = e => e.setFloat2('px', 1 / bright.width, 1 / bright.height);
    bh.onApply = e => e.setFloat2('dir', 1 / bh.width, 0);
    bv.onApply = e => e.setFloat2('dir', 0, 1 / bv.height);
    grade.onApply = e => { e.setTextureFromPostProcess('sceneTex', bright); e.setFloat4('sun', post.sun.x, post.sun.y, post.sun.k, 0); e.setFloat('uTime', g.uTime % 100); e.setFloat('flash', g.uFlash); e.setFloat('under', post.underwater); };
  }

  const R = { engine, scene, camera, g, q, textures, material, apply, makeShadow, addCaster, updateShadow, makePost, post };
  return R;
}
