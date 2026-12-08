// All GLSL. Shared lighting, sky and fog keep every surface visually consistent.
export const COMMON = `
precision highp float;
uniform vec3 uSunDir, uSunColor, uSkyZenith, uSkyHorizon, uAmbSky, uAmbGround, uCamPos;
uniform float uTime, uFog, uWet, uSnow, uLDR, uFlash, uNight, uShadowOn, uShadowTexel, uCloud;
uniform vec4 uWind;           // dir.xz, strength, gust phase
uniform vec4 uLightPos[4];    // xyz, radius
uniform vec3 uLightCol[4];
uniform mat4 uShadowVP;
`;
const NOISE = `
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x), f.y); }
`;
export const SKYFN = `
vec3 skyBase(vec3 d){
  float h=clamp(d.y,0.0,1.0);
  vec3 c=mix(uSkyHorizon,uSkyZenith,pow(h,0.55));
  float s=max(dot(d,uSunDir),0.0);
  c+=uSunColor*(pow(s,8.0)*0.10+pow(s,64.0)*0.22)*(1.0-uCloud*0.85);
  if(d.y<0.0) c=mix(c,uAmbGround*0.8,clamp(-d.y*5.0,0.0,1.0));
  return c;
}
`;
export const LIGHT = NOISE + SKYFN + `
uniform sampler2D uShadowTex;
float shadowAt(vec3 wp, float ndl){
  if(uShadowOn<0.5) return 1.0;
  vec4 p=uShadowVP*vec4(wp,1.0);
  vec3 q=p.xyz/p.w*0.5+0.5;
  vec2 e=abs(q.xy-0.5)*2.0;
  float edge=max(e.x,e.y);
  if(edge>1.0||q.z>1.0) return 1.0;
  float bias=0.0006+0.0016*(1.0-ndl), s=0.0;
  vec2 f=fract(q.xy/uShadowTexel-0.5), b=(floor(q.xy/uShadowTexel-0.5)+0.5)*uShadowTexel;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 o=b+vec2(float(x),float(y))*uShadowTexel;
    float a=step(q.z-bias, texture2D(uShadowTex,o).r), c=step(q.z-bias, texture2D(uShadowTex,o+vec2(uShadowTexel,0.0)).r);
    float d=step(q.z-bias, texture2D(uShadowTex,o+vec2(0.0,uShadowTexel)).r), g=step(q.z-bias, texture2D(uShadowTex,o+vec2(uShadowTexel)).r);
    s+=mix(mix(a,c,f.x),mix(d,g,f.x),f.y);
  }
  return mix(s/9.0,1.0,smoothstep(0.8,1.0,edge));
}
float cloudShade(vec3 wp){
  vec2 p=wp.xz*0.0021+uWind.xy*uTime*0.012;
  float n=vnoise(p)*0.65+vnoise(p*2.7)*0.35;
  return 1.0-smoothstep(0.72-uCloud*0.5,0.95-uCloud*0.35,n)*0.6;
}
vec3 pointLights(vec3 wp, vec3 n){
  vec3 sum=vec3(0.0);
  for(int i=0;i<4;i++){
    if(uLightPos[i].w<=0.0) continue;
    vec3 L=uLightPos[i].xyz-wp; float d=length(L); float a=clamp(1.0-d/uLightPos[i].w,0.0,1.0);
    sum+=uLightCol[i]*a*a*(0.25+0.75*max(dot(n,L/max(d,0.001)),0.0));
  }
  return sum;
}
vec3 shade(vec3 alb, vec3 n, vec3 wp, float ao, float trans, float indoor){
  float ndl=dot(n,uSunDir);
  float sh=shadowAt(wp,max(ndl,0.0))*cloudShade(wp)*(1.0-indoor);
  vec3 sun=uSunColor*max(ndl,0.0)*sh;
  vec3 amb=mix(uAmbGround,uAmbSky,n.y*0.5+0.5)*ao*(1.0-indoor*0.96);
  vec3 V=normalize(uCamPos-wp);
  vec3 back=uSunColor*trans*pow(max(dot(-V,uSunDir),0.0),3.0)*sh*1.4 + uSunColor*trans*max(-ndl,0.0)*0.35*sh;
  return alb*(sun*mix(1.0,ao,0.4)+amb+back+pointLights(wp,n)+uFlash*vec3(1.2,1.3,1.6)*ao*(1.0-indoor));
}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
vec4 finish(vec3 c, vec3 wp, float alpha){
  vec3 v=wp-uCamPos; float d=length(v); vec3 dir=v/max(d,0.001);
  float hf=exp(-max(wp.y-8.0,0.0)*0.006);
  float f=1.0-exp(-pow(d*uFog*(0.45+0.55*hf),1.35));
  vec3 fc=skyBase(normalize(vec3(dir.x,max(dir.y,0.0)*0.5+0.02,dir.z)));
  c=mix(c,fc,clamp(f,0.0,1.0));
  if(uLDR>0.5) c=pow(aces(c*1.05),vec3(1.0/2.2));
  return vec4(c,alpha);
}
float ripples(vec2 p){
  float s=0.0;
  for(int k=0;k<2;k++){
    vec2 q=p*(1.6+float(k)*0.9)+float(k)*17.3, i=floor(q), f=fract(q)-0.5;
    float h=hash12(i), t=fract(uTime*1.3+h*7.0);
    vec2 o=vec2(hash12(i+3.1),hash12(i+7.7))*0.4-0.2;
    float r=length(f-o);
    s+=sin((r-t*0.55)*42.0)*smoothstep(0.09,0.0,abs(r-t*0.55))*(1.0-t);
  }
  return s;
}
`;
const WIND = `
vec3 windOffset(vec3 base, float flex, float flutter, float h, float stiff, float phase){
  float gust=0.65+0.35*sin(uTime*0.7+dot(base.xz,uWind.xy)*0.06)+0.25*sin(uTime*1.9+dot(base.xz,uWind.xy)*0.17);
  float s=uWind.z*gust;
  vec3 o=vec3(0.0);
  float sway=flex*flex*s*stiff*(0.55+0.45*sin(uTime*1.6+phase))*h*0.09;
  o.xz+=uWind.xy*sway;
  o.x+=sin(uTime*3.1+phase*3.0+base.y*1.7)*flutter*(0.02+s*0.09);
  o.y+=sin(uTime*4.3+phase*5.0+base.x*2.3)*flutter*(0.015+s*0.07);
  o.z+=cos(uTime*2.7+phase*2.0+base.z*1.9)*flutter*(0.02+s*0.07);
  return o;
}
`;

export const terrainVS = COMMON + `
attribute vec3 position; attribute vec3 normal; attribute vec4 color; attribute vec4 mat;
uniform mat4 viewProjection;
varying vec3 vW, vN; varying vec4 vC, vM;
void main(){
  vW=position; vN=normal; vC=color; vM=mat;
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(position-vec3(0.0,0.25,0.0),1.0);
#else
  gl_Position=viewProjection*vec4(position,1.0);
#endif
}`;
export const depthFS = `precision highp float; void main(){ gl_FragColor=vec4(gl_FragCoord.z,0.0,0.0,1.0); }`;
export const terrainFS = COMMON + LIGHT + `
varying vec3 vW, vN; varying vec4 vC, vM;
uniform sampler2D uDetail;
uniform vec4 uCave[8]; uniform vec4 uCaveBound; uniform vec4 uCity;
float segd(vec3 p, vec4 a, vec4 b){ vec3 ab=b.xyz-a.xyz, ap=p-a.xyz; float t=clamp(dot(ap,ab)/max(dot(ab,ab),0.001),0.0,1.0); return length(ap-ab*t)-mix(a.w,b.w,t); }
void main(){
  // the city lays its own ground
  if(uCity.z>0.0 && abs(vW.x-uCity.x)<uCity.z && abs(vW.z-uCity.y)<uCity.z) discard;
  if(uCaveBound.w>0.0 && distance(vW,uCaveBound.xyz)<uCaveBound.w && (vW.y > uCave[0].y - uCave[0].w*0.633 + 0.38 || distance(vW.xz,uCave[0].xz) > 6.0)){
    for(int i=0;i<7;i++){ if(segd(vW,uCave[i],uCave[i+1])<0.0) discard; }
  }
  vec3 n=normalize(vN);
  float dist=distance(vW,uCamPos);
  vec4 a=texture2D(uDetail,vW.xz*0.31), b=texture2D(uDetail,vW.xz*0.047), c=texture2D(uDetail,vW.xz*0.0061);
  vec3 alb=vC.rgb*(0.72+0.34*a.b+0.28*b.a)*(0.82+0.36*c.b);
  float nearK=1.0-smoothstep(30.0,140.0,dist);
  vec2 bump=(a.rg-0.5)*0.9*nearK+(b.rg-0.5)*0.55;
  float rock=vM.x;
  if(rock>0.02){
    vec2 w=abs(n.xz); w/=max(w.x+w.y,0.001);
    vec4 r=texture2D(uDetail,vW.zy*0.065)*w.x+texture2D(uDetail,vW.xy*0.065)*w.y;
    vec4 big=texture2D(uDetail,vW.zy*vec2(0.011,0.0045))*w.x+texture2D(uDetail,vW.xy*vec2(0.011,0.0045))*w.y;
    vec4 huge=texture2D(uDetail,vW.zy*0.0022+0.3)*w.x+texture2D(uDetail,vW.xy*0.0022+0.3)*w.y;
    float strata=0.5+0.5*sin(vW.y*0.21+big.a*9.0+huge.b*14.0);
    float fine=0.5+0.5*sin(vW.y*1.1+r.a*8.0);
    vec3 stone=vC.rgb*(0.4+0.9*r.b)*(0.55+0.85*big.b)*(0.86+0.24*strata)*mix(1.0,0.82+0.3*fine,nearK);
    stone*=mix(vec3(1.0),vec3(1.14,0.98,0.84),smoothstep(0.45,0.75,huge.a));
    alb=mix(alb,stone,rock);
    bump+=((r.rg-0.5)*1.3+(big.rg-0.5)*2.4+(huge.rg-0.5)*1.6)*rock;
  }
  float sand=vM.y, snow=vM.z, soil=vM.w;
  if(sand>0.1){ float rip=sin((vW.x*0.8+vW.z*0.35+b.a*5.0)*3.2); bump.x+=rip*0.14*sand*nearK; }
  float acc=uSnow*smoothstep(0.62,0.88,n.y+(a.b-0.5)*0.25);
  snow=max(snow,acc);
  alb=mix(alb,vec3(0.72,0.77,0.88)*(0.93+0.1*a.b),max(acc,0.0));
  if(vM.z>0.05){ alb*=mix(1.0,0.72+0.42*b.a,vM.z); bump+=(c.rg-0.5)*1.4*vM.z; }
  bump*=1.0-snow*0.6;
  vec3 nn=normalize(n+vec3(bump.x,0.0,bump.y));
  float wet=uWet*(1.0-snow);
  float shore=0.0;
  if(sand>0.3) shore=1.0-smoothstep(0.2,1.1,vW.y);
  wet=max(wet,max(shore,soil*0.25));
  alb*=1.0-0.42*wet*(1.0-rock*0.4);
  float puddle=uWet*(1.0-snow)*smoothstep(0.945,0.99,n.y)*smoothstep(0.63,0.7,c.a*0.6+b.b*0.4)*(1.0-sand*0.8);
  if(puddle>0.0){ nn=normalize(mix(nn,vec3(0,1,0),puddle)); }
  vec3 col=shade(alb,nn,vW,vC.a,0.0,0.0);
  vec3 V=normalize(uCamPos-vW);
  if(snow>0.3){ float sp=step(0.985,hash12(floor(vW.xz*22.0)+floor(V.xz*24.0))); col+=uSunColor*sp*snow*nearK*0.55; }
  if(wet>0.01){
    vec3 rn=nn;
    if(puddle>0.1 && uFlash>=0.0){ float r=ripples(vW.xz)*uCloud; rn=normalize(vec3(r*0.18,1.0,r*0.13)); }
    vec3 R=reflect(-V,rn);
    float fr=0.03+0.97*pow(1.0-max(dot(V,rn),0.0),5.0);
    col=mix(col,skyBase(R)*0.8,clamp(fr*wet*0.2+puddle*(0.07+fr*0.55),0.0,0.75));
    col+=uSunColor*pow(max(dot(R,uSunDir),0.0),80.0)*wet*0.35;
  }
  gl_FragColor=finish(col,vW,1.0);
}`;

export const vegVS = COMMON + WIND + `
attribute vec3 position; attribute vec3 normal; attribute vec2 uv; attribute vec4 color;
attribute vec4 iPos; attribute vec4 iRot;   // x,y,z,scale / sin,cos,tint,stiffness
uniform mat4 viewProjection; uniform vec3 uPlayer;
varying vec3 vW, vN; varying vec2 vU; varying vec4 vC; varying float vTint;
void main(){
  float s=iRot.x, c=iRot.y;
  vec3 p=position*iPos.w;
  p.xz=vec2(c*p.x+s*p.z, -s*p.x+c*p.z);
  vec3 n=normal; n.xz=vec2(c*n.x+s*n.z, -s*n.x+c*n.z);
  float h=max(position.y,0.0)*iPos.w;
  vec3 w=p+iPos.xyz;
  w+=windOffset(w,color.r,color.g,h,iRot.w,iPos.x*0.37+iPos.z*0.53);
  if(h<2.2){
    vec2 d=w.xz-uPlayer.xz; float L=length(d);
    float k=clamp(1.0-L/1.5,0.0,1.0)*step(abs(uPlayer.y-iPos.y),2.5)*min(h*1.4,1.0)*step(0.01,color.g);
    w.xz+=d/max(L,0.05)*k*0.75; w.y-=k*0.25;
  }
  vW=w; vN=n; vU=uv; vC=color; vTint=iRot.z;
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(w,1.0);
#else
  gl_Position=viewProjection*vec4(w,1.0);
#endif
}`;
const TINT = `vec3 tintOf(float t){ if(t>1.2) return vec3(1.25,0.95,0.6); return mix(vec3(0.82,0.95,0.9),vec3(1.22,1.08,0.72),t); }`;
export const vegFS = COMMON + LIGHT + TINT + `
varying vec3 vW, vN; varying vec2 vU; varying vec4 vC; varying float vTint;
uniform sampler2D uAtlas;
void main(){
  vec4 t=texture2D(uAtlas,vU);
  float leaf=vC.a;
  if(t.a<0.42) discard;
  vec3 n=normalize(vN);
  vec3 alb=pow(t.rgb,vec3(2.2));
  if(leaf>0.5) alb*=tintOf(vTint);
  else { if(!gl_FrontFacing) n=-n; }
  alb=mix(alb,vec3(0.8,0.85,0.92),uSnow*smoothstep(0.15,0.75,n.y)*(0.4+0.4*leaf));
  alb*=1.0-0.3*uWet;
  vec3 col=shade(alb,n,vW,vC.b,leaf*0.8,0.0);
  gl_FragColor=finish(col,vW,1.0);
}`;
export const vegDepthFS = `precision highp float; varying vec2 vU; uniform sampler2D uAtlas;
void main(){ if(texture2D(uAtlas,vU).a<0.42) discard; gl_FragColor=vec4(gl_FragCoord.z,0.0,0.0,1.0); }`;

export const impostorVS = COMMON + `
attribute vec3 position; attribute vec2 uv;
attribute vec4 iPos; attribute vec4 iRot;   // x,y,z,height / width, kind, tint, fade
uniform mat4 viewProjection;
varying vec3 vW, vN; varying vec2 vU; varying float vTint, vH;
void main(){
  vec2 to=normalize(uCamPos.xz-iPos.xz);
  vec3 right=vec3(to.y,0.0,-to.x);
  vec3 w=iPos.xyz+right*position.x*iRot.x+vec3(0.0,position.y*iPos.w,0.0);
  w.xz+=uWind.xy*sin(uTime*1.3+iPos.x*0.37+iPos.z)*uWind.z*position.y*position.y*iPos.w*0.025;
  vW=w; vN=normalize(vec3(to.x,0.7,to.y)+right*position.x*1.6);
  vU=vec2((iRot.y+uv.x)/8.0, uv.y); vTint=iRot.z; vH=position.y;
  gl_Position=viewProjection*vec4(w,1.0);
}`;
export const impostorFS = COMMON + LIGHT + TINT + `
varying vec3 vW, vN; varying vec2 vU; varying float vTint, vH;
uniform sampler2D uImp;
void main(){
  vec4 t=texture2D(uImp,vU);
  if(t.a<0.4) discard;
  vec3 n=normalize(vN);
  vec3 alb=pow(t.rgb,vec3(2.2))*tintOf(vTint);
  alb=mix(alb,vec3(0.8,0.85,0.92),uSnow*0.45*vH);
  vec3 col=shade(alb,n,vW,0.55+0.45*vH,0.45,0.0);
  gl_FragColor=finish(col,vW,1.0);
}`;

export const propVS = COMMON + `
attribute vec3 position; attribute vec3 normal; attribute vec4 color;
#ifdef INST
attribute vec4 iPos; attribute vec4 iRot;
#endif
uniform mat4 viewProjection; uniform mat4 world;
varying vec3 vW, vN, vL; varying vec4 vC; varying float vTint;
void main(){
#ifdef INST
  float s=iRot.x, c=iRot.y;
  vec3 p=position*iPos.w; p.xz=vec2(c*p.x+s*p.z,-s*p.x+c*p.z);
  vec3 n=normal; n.xz=vec2(c*n.x+s*n.z,-s*n.x+c*n.z);
  vec3 w=p+iPos.xyz; vTint=iRot.z;
#else
  vec3 w=(world*vec4(position,1.0)).xyz; vec3 n=normalize((world*vec4(normal,0.0)).xyz); vTint=0.0;
#endif
  vW=w; vN=n; vC=color; vL=position;
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(w,1.0);
#else
  gl_Position=viewProjection*vec4(w,1.0);
#endif
}`;
export const propFS = COMMON + LIGHT + `
varying vec3 vW, vN, vL; varying vec4 vC; varying float vTint;
uniform sampler2D uDetail;
void main(){
  vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n;
  vec3 an=abs(n); an/=an.x+an.y+an.z;
  vec4 d=texture2D(uDetail,vW.zy*0.35)*an.x+texture2D(uDetail,vW.xz*0.35)*an.y+texture2D(uDetail,vW.xy*0.35)*an.z;
  vec3 alb=vC.rgb;
#ifdef INST
  if(vTint>1.5) alb=mix(alb,vec3(0.45,0.47,0.52),0.5);
  else if(vTint>0.9) alb*=vec3(1.5,0.85,0.55);
#endif
  float flag=vC.a, emit=0.0, indoor=0.0;
  if(flag>0.9){ emit=1.0; } else if(flag>0.4){ indoor=1.0; }
  alb*=0.62+0.76*d.b;
  vec3 nn=normalize(n+vec3(d.r-0.5,0.0,d.g-0.5)*0.7);
  alb=mix(alb,vec3(0.8,0.85,0.92),uSnow*smoothstep(0.55,0.9,n.y)*(1.0-indoor)*(1.0-emit));
  alb*=1.0-0.35*uWet*(1.0-indoor);
  float ao=1.0;
  vec3 col=shade(alb,nn,vW,ao,0.0,indoor);
  if(emit>0.5) col=vC.rgb*(0.25+3.2*max(uNight,0.0));
  gl_FragColor=finish(col,vW,1.0);
}`;

// Generated buildings: tint and weathering in the vertex colour, the generator's own greyscale
// textures in a 4x4 atlas. uv2 = (atlas cell, surface kind).
export const buildVS = COMMON + `
attribute vec3 position; attribute vec3 normal; attribute vec4 color; attribute vec2 uv; attribute vec2 uv2;
uniform mat4 viewProjection; uniform mat4 world;
varying vec3 vW, vN; varying vec4 vC; varying vec2 vUv; varying vec2 vInfo;
void main(){
  vec3 w=(world*vec4(position,1.0)).xyz;
  vW=w; vN=normalize((world*vec4(normal,0.0)).xyz); vC=color; vUv=uv; vInfo=uv2;
  gl_Position=viewProjection*vec4(w,1.0);
}`;
export const buildFS = COMMON + LIGHT + `
varying vec3 vW, vN; varying vec4 vC; varying vec2 vUv; varying vec2 vInfo;
uniform sampler2D uTex;
void main(){
  float cell=floor(vInfo.x+0.5), kind=floor(vInfo.y+0.5);
  vec2 at=vec2(mod(cell,4.0), floor(cell/4.0));
  vec2 st=(at+clamp(fract(vUv),0.004,0.996))*0.25;
  float t=textureGrad(uTex,st,dFdx(vUv)*0.25,dFdy(vUv)*0.25).r;
  vec3 alb=vC.rgb*pow(t,2.2);
  vec3 n=normalize(vN);
  float inside=step(2.5,kind)*step(kind,3.5);
  float snow=uSnow*smoothstep(0.35,0.8,n.y)*(1.0-inside)*smoothstep(0.5,1.0,shadowAt(vW,1.0));
  alb=mix(alb,vec3(0.8,0.85,0.92),snow);
  alb*=1.0-0.3*uWet*(1.0-inside);
  float alpha=1.0;
  bool pane=kind>3.5||(kind>0.5&&kind<1.5);
  if(pane && dot(n,uCamPos-vW)<0.0) n=-n;
  vec3 col=shade(alb,n,vW,mix(1.0,0.7,inside),0.0,0.0);
  col*=mix(vec3(1.0),vec3(1.12,1.0,0.86),inside);
  if(pane){
    vec3 V=normalize(uCamPos-vW);
    float f=pow(1.0-max(dot(n,V),0.0),4.0);
    if(kind>3.5){ col+=skyBase(reflect(-V,n))*(0.08+0.6*f); alpha=0.45+0.4*f; }
    else {
      float lit=smoothstep(0.05,0.6,uNight);
      vec3 day=alb*0.06+skyBase(reflect(-V,n))*(0.12+0.6*f);
      col=mix(day,vC.rgb*2.2,lit); alpha=mix(0.55,0.95,lit);
    }
  } else if(kind>1.5&&kind<2.5) col=vC.rgb*(0.5+2.5*max(uNight,0.0));
  gl_FragColor=finish(col,vW,alpha);
}`;

export const grassVS = COMMON + NOISE + WIND + `
attribute vec3 position; attribute vec2 uv;   // blade vertex / (height 0..1, blade id)
attribute vec4 iPos;                          // grid x, grid z, rand, rand
uniform mat4 viewProjection;
uniform vec3 uPlayer; uniform float uRadius, uSpacing;
uniform sampler2D uGround; uniform vec4 uGroundInfo;     // x0, z0, 1/span, res
uniform sampler2D uTrample; uniform vec3 uTrampleInfo;   // x0, z0, 1/span
varying vec3 vW, vN; varying vec3 vC; varying float vH;
vec4 ground(vec2 w){
  vec2 g=(w-uGroundInfo.xy)*uGroundInfo.z*uGroundInfo.w; vec2 i=floor(g), f=g-i; float r=uGroundInfo.w;
  vec4 a=texture2D(uGround,(i+0.5)/r), b=texture2D(uGround,(i+vec2(1.5,0.5))/r), c=texture2D(uGround,(i+vec2(0.5,1.5))/r), d=texture2D(uGround,(i+1.5)/r);
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
void main(){
  float span=uRadius*2.0;
  vec2 home=iPos.xy*uSpacing;
  vec2 w=home+floor((uCamPos.xz-home)/span+0.5)*span;
  vec2 cell=floor(w/uSpacing+0.5);
  float r1=hash12(cell), r2=hash12(cell+41.7), r3=hash12(cell+93.1);
  w+=(vec2(r1,r2)-0.5)*uSpacing*1.5;
  float dist=distance(w,uCamPos.xz);
  vec4 g=ground(w);
  float fade=1.0-smoothstep(uRadius*0.68,uRadius*0.97,dist);
  float keep=step(r3,g.y)*fade;
  vec2 gu=(w-uGroundInfo.xy)*uGroundInfo.z;
  if(gu.x<0.0||gu.y<0.0||gu.x>0.99||gu.y>0.99) keep=0.0;
  if(keep<0.02){ gl_Position=vec4(2.0,2.0,2.0,1.0); return; }
  float flower=step(1.0-g.w*0.28,hash12(cell+7.0))*step(uv.y,0.5);
  float patchN=vnoise(w*0.09);
  float height=(0.24+r2*0.3+patchN*0.3)*(0.6+0.4*min(g.y,1.0))*keep*(1.0-g.z*0.25);
  float ang=r1*6.2832; float s=sin(ang), c=cos(ang);
  vec3 p=position; p.xz=vec2(c*p.x+s*p.z,-s*p.x+c*p.z);
  p.y*=height; p.xz*=0.75+0.5*r3+dist*0.012;
  float h=uv.x;
  vec3 root=vec3(w.x,g.x-0.03,w.y);
  // wind waves rolling across the field
  float wave=sin(dot(w,uWind.xy)*0.22-uTime*(1.4+uWind.z*2.2)+vnoise(w*0.05)*5.0);
  float gust=vnoise(w*0.035-uWind.xy*uTime*(0.25+uWind.z*0.6));
  vec2 bend=uWind.xy*(0.12+uWind.z*(0.55*gust+0.3*wave+0.25))*h*h*height;
  bend+=vec2(sin(uTime*2.3+r1*20.0),cos(uTime*2.0+r2*20.0))*0.025*h*(0.5+uWind.z);
  // trampling: persistent trail plus the body itself
  vec2 tu=(w-uTrampleInfo.xy)*uTrampleInfo.z;
  float flat_=0.0;
  if(tu.x>0.0&&tu.y>0.0&&tu.x<1.0&&tu.y<1.0){
    vec4 t=texture2D(uTrample,tu);
    flat_=t.b;
    bend+=(t.rg*2.0-1.0)*t.b*h*height*1.1;
  }
  vec2 d=w-uPlayer.xz; float L=length(d);
  float push=clamp(1.0-L/1.1,0.0,1.0)*step(abs(uPlayer.y-root.y),2.0);
  bend+=d/max(L,0.05)*push*h*0.55;
  flat_=max(flat_,push*0.6);
  vec3 pos=root+p;
  pos.xz+=bend;
  pos.y-=(dot(bend,bend)*0.35/max(height,0.1)+flat_*height*0.55)*h;
  vec3 green=mix(vec3(0.060,0.135,0.030),vec3(0.115,0.180,0.040),patchN);
  vec3 dry=vec3(0.31,0.24,0.08);
  vec3 tip=mix(green*2.0,dry*1.45,clamp(g.z+(r3-0.5)*0.3,0.0,1.0));
  vec3 base=mix(green*0.75,dry*0.5,g.z);
  vec3 col=mix(base,tip,h);
  if(flower>0.5 && h>0.72){
    float k=vnoise(w*0.045);
    col=k<0.4?vec3(0.9,0.85,0.7):k<0.55?vec3(0.9,0.55,0.04):k<0.7?vec3(0.35,0.14,0.75):vec3(0.8,0.06,0.07);
    pos.xz+=vec2(c,-s)*(uv.y<0.25?0.035:-0.035)*(h>0.9?0.3:1.0);
  }
  col*=1.0-0.35*uWet;
  col=mix(col,vec3(0.78,0.83,0.9),uSnow*h*0.75);
  vC=col; vH=h; vW=pos;
  vN=normalize(vec3(s*0.35+bend.x,1.0,c*0.35+bend.y));
  gl_Position=viewProjection*vec4(pos,1.0);
}`;
export const grassFS = COMMON + LIGHT + `
varying vec3 vW, vN; varying vec3 vC; varying float vH;
void main(){
  vec3 col=shade(vC,normalize(vN),vW,0.45+0.55*vH,vH*0.7,0.0);
  col+=uSunColor*vC*pow(max(dot(normalize(vW-uCamPos),uSunDir),0.0),5.0)*vH*vH*0.7;
  gl_FragColor=finish(col,vW,1.0);
}`;

export const waterVS = COMMON + `
attribute vec3 position; attribute vec4 wd;   // depth, flow.x, flow.z, foam
uniform mat4 viewProjection;
varying vec3 vW; varying vec4 vD;
void main(){
  vec3 p=position;
  float sea=step(abs(p.y),0.05);
  float k=sea*smoothstep(0.5,5.0,wd.x)*(0.1+uWind.z*0.45);
  p.y+=k*(sin(p.x*0.11+uTime*1.1)+sin(p.z*0.083-uTime*0.9)+0.6*sin((p.x+p.z)*0.19+uTime*1.7))*0.5;
  vW=p; vD=wd;
  gl_Position=viewProjection*vec4(p,1.0);
}`;
export const waterFS = COMMON + LIGHT + `
varying vec3 vW; varying vec4 vD;
uniform sampler2D uDetail; uniform vec4 uRipple[12];
void main(){
  vec2 flow=vD.yz; float foam=vD.w, depth=vD.x;
  vec2 drift=length(flow)>0.05 ? flow : uWind.xy*(0.25+uWind.z*0.6);
  vec2 p=vW.xz;
  vec2 n1=texture2D(uDetail,p*0.12-drift*uTime*0.14).rg-0.5;
  vec2 n2=texture2D(uDetail,p*0.043-drift*uTime*0.04+vec2(0.37,uTime*0.006)).rg-0.5;
  float amp=0.16+uWind.z*0.38+foam*0.7;
  vec2 g=(n1+n2*1.2)*amp;
  if(uCloud>0.6 && uWet>0.02){ float r=ripples(p)*smoothstep(0.6,0.8,uCloud); g+=vec2(r,r*0.7)*0.22; }
  for(int i=0;i<12;i++){
    vec4 q=uRipple[i]; if(q.w<=0.0) continue;
    float age=uTime-q.z; if(age<0.0||age>2.5) continue;
    vec2 d=p-q.xy; float L=length(d), front=age*1.7+0.15;
    float e=smoothstep(0.55,0.0,abs(L-front))*(1.0-age/2.5)*q.w;
    g+=d/max(L,0.05)*sin((L-front)*13.0)*e*0.6;
  }
  vec3 N=normalize(vec3(-g.x,1.0,-g.y));
  vec3 V=normalize(uCamPos-vW);
  vec3 col; float alpha;
  if(uCamPos.y<vW.y){
    col=mix(uSkyHorizon,vec3(0.02,0.12,0.13),0.55)+g.x*0.3; alpha=0.75;
  } else {
    float fr=0.02+0.98*pow(1.0-max(dot(V,N),0.0),5.0);
    vec3 R=reflect(-V,N); R.y=abs(R.y);
    vec3 refl=skyBase(R)*0.92;
    float sh=shadowAt(vW,1.0);
    vec3 body=mix(vec3(0.045,0.17,0.15),vec3(0.006,0.035,0.065),clamp(depth/9.0,0.0,1.0))*(uAmbSky*1.3+uSunColor*max(uSunDir.y,0.0)*0.5*sh+pointLights(vW,N));
    col=mix(body,refl,clamp(fr,0.0,1.0));
    col+=uSunColor*(pow(max(dot(R,uSunDir),0.0),260.0)*6.0+pow(max(dot(R,uSunDir),0.0),40.0)*0.12)*sh*(1.0-uCloud*0.8);
    alpha=clamp(0.25+depth*0.42+fr,0.0,0.97);
  }
  float f1=texture2D(uDetail,p*0.21-drift*uTime*0.3).a, f2=texture2D(uDetail,p*0.55-drift*uTime*0.55).b;
  float shore=(1.0-smoothstep(0.0,0.55,depth))*step(length(flow),0.05);
  float surf=abs(vW.y)<1.0 ? smoothstep(0.82,1.0,sin(depth*5.0-uTime*1.8+f1*3.0))*(1.0-smoothstep(0.2,1.6,depth)) : 0.0;
  float white=clamp(shore*smoothstep(0.42,0.62,f2)+surf*f2+foam*smoothstep(0.3,0.62,f1*0.55+f2*0.45)+smoothstep(0.75,1.0,foam)*0.5,0.0,1.0);
  vec3 foamCol=vec3(0.7,0.76,0.8)*(uAmbSky+uSunColor*0.36+uFlash);
  float fall=smoothstep(0.7,1.0,foam);
  if(fall>0.0){
    float across=dot(p,vec2(-flow.y,flow.x))/max(length(flow),0.01);
    float st=texture2D(uDetail,vec2(across*0.34,vW.y*0.045+uTime*0.62)).b;
    float st2=texture2D(uDetail,vec2(across*0.9+0.4,vW.y*0.11+uTime*1.1)).a;
    float body=smoothstep(0.3,0.75,st*0.62+st2*0.38);
    foamCol*=mix(1.0,0.5+0.7*body,fall);
    foamCol=mix(foamCol*vec3(0.55,0.8,0.85),foamCol,mix(1.0,body,fall));
  }
  col=mix(col,foamCol,white);
  alpha=max(alpha,white*0.92)*smoothstep(-0.05,0.08,depth);
  gl_FragColor=finish(col,vW,alpha);
}`;

export const skyVS = COMMON + `
attribute vec3 position; uniform mat4 viewProjection; varying vec3 vD;
void main(){ vD=position; vec4 p=viewProjection*vec4(uCamPos+position*100.0,1.0); p.z=p.w*0.99999; gl_Position=p; }`;
export const skyFS = COMMON + NOISE + SKYFN + `
varying vec3 vD; uniform vec3 uMoonDir;
float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<CLOUD_OCT;i++){ s+=a*vnoise(p); p=p*2.13+11.7; a*=0.5; } return s; }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
void main(){
  vec3 d=normalize(vD);
  vec3 col=skyBase(d);
  float sd=dot(d,uSunDir);
  col+=uSunColor*smoothstep(0.99955,0.99975,sd)*14.0*(1.0-uCloud*0.9);
  if(uNight>0.01 && d.y>0.0){
    vec3 q=d*260.0, i=floor(q); float h=hash12(i.xy+i.z*37.0);
    float st=step(0.985,h)*smoothstep(0.55,0.1,length(fract(q)-0.5));
    col+=vec3(0.8,0.85,1.0)*st*(0.6+0.4*sin(uTime*2.0+h*90.0))*uNight*smoothstep(0.0,0.15,d.y)*1.4;
    float band=exp(-pow(dot(d,normalize(vec3(0.4,0.5,-0.77)))*4.0,2.0));
    col+=vec3(0.025,0.03,0.05)*band*fbm(d.xz*9.0+d.y*5.0)*uNight;
  }
  float md=dot(d,uMoonDir);
  float moon=smoothstep(0.9996,0.99975,md);
  col+=vec3(0.75,0.8,0.9)*moon*(0.7+0.5*vnoise(d.xy*220.0))*uNight*1.6+vec3(0.1,0.13,0.2)*pow(max(md,0.0),300.0)*uNight;
  if(d.y>0.0){
    vec2 uv=d.xz/(d.y+0.12)*1.5+uWind.xy*uTime*0.012;
    float base=fbm(uv+fbm(uv*0.6)*1.4);
    float cov=mix(0.76,0.2,uCloud);
    float dens=smoothstep(cov,cov+0.28,base);
    if(dens>0.0){
      float toward=fbm(uv+uSunDir.xz*0.18+fbm(uv*0.6)*1.4);
      float lit=clamp(0.62+(base-toward)*2.6,0.0,1.0);
      vec3 dark=mix(uAmbSky*1.15,uAmbSky*0.5,uCloud);
      vec3 bright=uAmbSky*1.2+uSunColor*(0.55+pow(max(sd,0.0),6.0)*1.6)*(1.0-uCloud*0.8);
      vec3 cc=mix(dark,bright,lit*(1.0-dens*0.45))+uFlash*vec3(1.4,1.5,2.0)*vnoise(uv*1.7);
      col=mix(col,cc,dens*smoothstep(0.0,0.16,d.y)*0.96);
    }
    float cir=smoothstep(0.55,0.9,fbm(vec2(uv.x*0.5,uv.y*2.3)*0.7+5.0))*(1.0-uCloud);
    col=mix(col,uAmbSky*0.8+uSunColor*0.45,cir*0.3*smoothstep(0.02,0.25,d.y));
  }
  col=mix(col,skyBase(vec3(d.x,0.02,d.z)),clamp(uFog*420.0-0.25,0.0,1.0));
  if(uLDR>0.5) col=pow(aces(col*1.05),vec3(1.0/2.2));
  gl_FragColor=vec4(col,1.0);
}`;

export const precipVS = COMMON + `
attribute vec3 position; attribute vec4 iPos;  // corner(xy) / random xyz, speed
uniform mat4 viewProjection; uniform float uSnowMode, uAmount;
varying float vA; varying vec2 vU; varying vec3 vW;
void main(){
  vec3 box=vec3(40.0,24.0,40.0);
  float snow=uSnowMode;
  float fall=snow>0.5 ? 1.4+iPos.w*0.8 : 17.0+iPos.w*7.0;
  vec3 vel=vec3(uWind.x*uWind.z*(snow>0.5?5.0:7.0), -fall, uWind.y*uWind.z*(snow>0.5?5.0:7.0));
  vec3 p=iPos.xyz*box+vel*uTime;
  if(snow>0.5) p.xz+=vec2(sin(uTime*1.3+iPos.x*40.0),cos(uTime*1.1+iPos.z*40.0))*0.6;
  p=mod(p-uCamPos+box*0.5,box)-box*0.5+uCamPos;
  vec3 view=normalize(uCamPos-p);
  vec3 up=snow>0.5?vec3(0,1,0):normalize(-vel);
  vec3 right=normalize(cross(up,view));
  float w=snow>0.5?0.022:0.008, h=snow>0.5?0.022:0.38;
  p+=right*position.x*w+up*position.y*h;
  vA=step(fract(iPos.w*7.31+iPos.x*3.7),uAmount); vU=position.xy; vW=p;
  gl_Position=vA>0.5?viewProjection*vec4(p,1.0):vec4(2.0,2.0,2.0,1.0);
}`;
export const precipFS = COMMON + `
varying float vA; varying vec2 vU; varying vec3 vW; uniform float uSnowMode;
void main(){
  float a=uSnowMode>0.5 ? smoothstep(1.0,0.2,length(vU))*0.9 : (1.0-abs(vU.x))*(1.0-abs(vU.y))*0.42;
  vec3 c=(uAmbSky*1.3+uSunColor*0.25+vec3(0.08)+uFlash)*(uSnowMode>0.5?1.4:1.0);
  if(uLDR>0.5) c=pow(clamp(c,0.0,1.0),vec3(1.0/2.2));
  gl_FragColor=vec4(c,a);
}`;

// CPU particles and ground decals (dust, splashes, mist, flames, leaves, footprints, fireflies)
export const fxVS = COMMON + `
attribute vec3 position; attribute vec4 color; attribute vec2 uv;
uniform mat4 viewProjection;
varying vec4 vC; varying vec2 vU; varying vec3 vW;
void main(){ vC=color; vU=uv; vW=position; gl_Position=viewProjection*vec4(position,1.0); }`;
export const fxFS = COMMON + LIGHT + `
varying vec4 vC; varying vec2 vU; varying vec3 vW;
void main(){
  vec2 q=vU; float kind=floor(q.x/4.0+0.5); q.x-=kind*4.0;   // 0 soft puff, 1 glow, 2 leaf
  float r=length(q);
  float a=kind>1.5 ? step(abs(q.x)*1.8+abs(q.y)*abs(q.y),0.9) : smoothstep(1.0,0.2,r);
  a*=vC.a; if(a<0.01) discard;
  vec3 c=vC.rgb;
  if(kind>0.5 && kind<1.5) c*=3.0;
  else c*=uAmbSky*1.1+uSunColor*0.5+pointLights(vW,vec3(0,1,0))+uFlash;
  gl_FragColor=finish(c,vW,a);
}`;

// The city's ground: roads, markings, crossings, pavements, the park, and the pools of light under
// the street lamps. One flat sheet; everything is worked out from the position on the grid.
export const cityVS = COMMON + `
attribute vec3 position;
uniform mat4 viewProjection;
varying vec3 vW;
void main(){ vW=position; gl_Position=viewProjection*vec4(position,1.0); }`;
export const cityFS = COMMON + LIGHT + `
varying vec3 vW;
uniform sampler2D uDetail;
uniform vec4 uGrid;   // city centre x, z, first street edge, half size
float band(float d, float half_, float px){ return 1.0-smoothstep(half_-px,half_+px,abs(d)); }
void main(){
  vec2 local=vW.xz-uGrid.xy;
  vec2 from=local-(uGrid.z+12.0);            // from the first block's corner
  vec2 q=mod(from,44.0);                      // 0..32 block, 32..44 street
  float px=max(fwidth(vW.x)+fwidth(vW.z),0.02);
  float far_=smoothstep(0.3,1.5,px);
  vec4 d=texture2D(uDetail,vW.xz*0.4), e=texture2D(uDetail,vW.xz*0.045);
  float grid=step(abs(local.x),-uGrid.z)*step(abs(local.y),-uGrid.z);   // inside the outer streets
  bool sx=q.x>=32.0, sz=q.y>=32.0;
  bool street=(sx||sz)&&grid>0.5;
  vec3 alb; float gloss=0.0;
  if(street){
    alb=vec3(0.045,0.047,0.052)*(0.75+0.5*d.b)*(0.85+0.3*e.a);
    gloss=1.0;
    if(sx!=sz){
      float s=(sx?q.x:q.y)-32.0, t=sx?q.y:q.x;   // across and along
      float cross_=max(band(t-2.2,1.4,px),band(t-29.8,1.4,px));
      if(cross_>0.0){
        float stripe=band(mod(s,1.2)-0.6,0.3,px);
        alb=mix(alb,vec3(0.55),cross_*mix(stripe,0.5,far_)*step(0.5,s)*step(s,11.5));
      } else if(t>4.2&&t<27.8){
        alb=mix(alb,vec3(0.55,0.36,0.02),(band(s-5.82,0.07,px)+band(s-6.18,0.07,px))*(1.0-far_));
        float lanes=band(s-2.4,0.06,px)+band(s-9.6,0.06,px);
        alb=mix(alb,vec3(0.45),lanes*(1.0-far_));
      }
      float stop=max(band(t-4.4,0.18,px)*step(s,6.0),band(t-27.6,0.18,px)*step(6.0,s));
      alb=mix(alb,vec3(0.55),stop*(1.0-far_));
      alb*=1.0-0.2*band(mod(s,12.0)-6.0,6.2,0.3)*band(mod(s,12.0),0.5,0.4);
    }
  } else {
    vec2 b=grid>0.5?q:vec2(0.0);
    float edge=grid>0.5?min(min(b.x,32.0-b.x),min(b.y,32.0-b.y)):0.0;
    vec2 tile=abs(fract(vW.xz/1.5)-0.5);
    float seam=smoothstep(0.5-px*0.8,0.5,max(tile.x,tile.y))*(1.0-far_);
    if(edge<3.0){
      alb=vec3(0.30,0.29,0.27)*(0.85+0.3*d.b)*(1.0-0.28*seam);
      alb=mix(alb,vec3(0.5,0.49,0.46),(1.0-smoothstep(0.22,0.22+px,edge))*grid);
    } else {
      alb=vec3(0.17,0.165,0.16)*(0.8+0.4*d.b)*(0.9+0.2*e.a)*(1.0-0.18*seam);
      vec2 park=from-vec2(88.0);
      if(park.x>0.0&&park.y>0.0&&park.x<32.0&&park.y<32.0){
        vec2 c=park-16.0; float r=length(c);
        float path=max(max(band(c.x,1.6,px),band(c.y,1.6,px)),1.0-smoothstep(5.5-px,5.5+px,r));
        vec3 lawn=vec3(0.055,0.12,0.028)*(0.7+0.6*d.b)*(0.8+0.4*e.a);
        alb=mix(lawn,vec3(0.36,0.30,0.22)*(0.85+0.3*d.b),path);
      }
    }
  }
  vec3 n=vec3(0.0,1.0,0.0);
  float snow=uSnow*smoothstep(0.25,0.75,e.b+d.a*0.4)*(street?0.55:1.0);
  alb=mix(alb,vec3(0.72,0.77,0.86),snow);
  float wet=uWet*(1.0-snow);
  alb*=1.0-0.4*wet;
  vec3 nn=normalize(vec3((d.r-0.5)*0.25*(1.0-wet),1.0,(d.g-0.5)*0.25*(1.0-wet)));
  vec3 col=shade(alb,nn,vW,1.0,0.0,0.0);
  // pools of lamp light (same positions as the posts)
  float night=smoothstep(0.05,0.7,uNight);
  if(night>0.0){
    vec2 L[8]; L[0]=vec2(-0.75,8.0); L[1]=vec2(-0.75,24.0); L[2]=vec2(32.75,8.0); L[3]=vec2(32.75,24.0);
    L[4]=vec2(8.0,-0.75); L[5]=vec2(24.0,-0.75); L[6]=vec2(8.0,32.75); L[7]=vec2(24.0,32.75);
    float glow=0.0;
    for(int i=0;i<8;i++){
      vec2 cell=floor((from-L[i]+22.0)/44.0);
      if(cell.x<0.0||cell.y<0.0||cell.x>4.0||cell.y>4.0) continue;
      vec2 off=from-L[i]-cell*44.0;
      float f=max(0.0,1.0-dot(off,off)/70.0);
      glow+=f*f;
    }
    col+=alb*vec3(2.6,1.9,1.0)*glow*night;
  }
  if(wet>0.05&&gloss>0.0){
    vec3 V=normalize(uCamPos-vW);
    float puddle=smoothstep(0.55,0.68,e.a*0.6+e.b*0.4);
    float fr=0.04+0.96*pow(1.0-max(V.y,0.0),4.0);
    col=mix(col,skyBase(reflect(-V,n)),fr*wet*(0.2+0.6*puddle));
  }
  gl_FragColor=finish(col,vW,1.0);
}`;
