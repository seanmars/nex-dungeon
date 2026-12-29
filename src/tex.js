import * as THREE from 'three';

// Every surface texture is baked on the GPU at load: one GLSL function returns
// albedo, height and roughness, and two passes store albedo and normal+roughness.
const LIB = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uSeed, uMoss, uWear;
uniform vec3 cA, cB, cM, cMoss;
float h11(float p){ p = fract(p * .1031 + uSeed * .0137); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031 + uSeed * .0171); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973) + uSeed * .0193); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vn(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  float a = h21(mod(i, per)), b = h21(mod(i+vec2(1,0), per)), c = h21(mod(i+vec2(0,1), per)), d = h21(mod(i+vec2(1,1), per));
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
}
float fbm(vec2 uv, vec2 per){ float s=0., a=.5; vec2 p = uv*per; for(int i=0;i<5;i++){ s += a*vn(p, per); p = p*2.; per *= 2.; a *= .5; } return s; }
float fbm(vec2 uv, float per){ return fbm(uv, vec2(per)); }
// returns F1, F2-F1, cell id
vec3 voro(vec2 uv, vec2 per, float jit){
  vec2 p = uv*per, i = floor(p), f = fract(p); float d1=8., d2=8., id=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g = vec2(x,y), c = mod(i+g, per), o = (h22(c)-.5)*jit+.5, r = g+o-f; float d = dot(r,r);
    if(d<d1){ d2=d1; d1=d; id=h21(c+7.); } else if(d<d2) d2=d;
  }
  return vec3(sqrt(d1), sqrt(d2)-sqrt(d1), id);
}
float cracks(vec2 uv, float per, float w){
  vec2 q = uv + (vec2(fbm(uv,per*2.), fbm(uv+.37,per*2.))-.5)*.09;
  float v = voro(q, vec2(per), .95).y;
  float m = smoothstep(.42,.62, fbm(uv+.21, per));
  return (1.-smoothstep(0., w, v)) * m;
}
`;

const BODY = {
  // Coursed rubble masonry, 4.8 m square.
  wall: /* glsl */`
  void surf(vec2 uv, out vec3 alb, out float h, out float ro){
    vec2 w = uv + (vec2(fbm(uv,14.), fbm(uv+.31,14.))-.5)*.016;
    float rows = 11.;
    float ry = w.y*rows + .30*sin(w.y*18.8496+1.) + .16*sin(w.y*43.9823);
    float r = floor(ry), fy = fract(ry), rm = mod(r, rows);
    float n = 5. + floor(h11(rm*3.7+1.)*4.);
    float x = w.x*n + h11(rm+9.)*n, i = floor(x);
    float jl = i + (h21(vec2(mod(i,n),rm))-.5)*.55, jr = i+1. + (h21(vec2(mod(i+1.,n),rm))-.5)*.55;
    if(x<jl){ jr=jl; i-=1.; jl = i + (h21(vec2(mod(i,n),rm))-.5)*.55; }
    else if(x>jr){ jl=jr; i+=1.; jr = i+1. + (h21(vec2(mod(i+1.,n),rm))-.5)*.55; }
    vec2 hs = vec2((jr-jl)/n*2.4, .5/rows*4.8);
    vec2 pc = vec2((x-(jl+jr)*.5)/n*4.8, (fy-.5)/rows*4.8);
    float rnd = .05 + .05*h21(vec2(mod(i,n),rm+31.));
    vec2 q = abs(pc) - hs + rnd;
    float d = -(length(max(q,0.)) + min(max(q.x,q.y),0.) - rnd);
    float n1 = fbm(uv,20.), n2 = fbm(uv+.17,72.), n3 = fbm(uv+.6,6.);
    d += (n1-.5)*.045;
    float id = h21(vec2(mod(i,n),rm+77.)), id2 = h21(vec2(mod(i,n),rm+11.));
    float face = smoothstep(.006,.05,d);
    vec3 pv = voro(uv+(n2-.5)*.02,vec2(46.),1.); float pit = smoothstep(.60,.78,n2)*.5 + smoothstep(.30*pv.z,.02,pv.x)*step(.80,pv.z)*.4;
    float ck = cracks(uv, 9., .035)*step(.35,id2);
    float tilt = dot(pc, h22(vec2(mod(i,n),rm+5.))-.5)*.6;
    h = face*(.62+.30*id+tilt) + (n1-.5)*.34*face + (n2-.5)*.13 - pit*.12*face - ck*.35*face;
    vec3 base = mix(cA, cB, id) * (.80+.42*id2);
    base = mix(base, base.zyx*vec3(1.05,1.,.9), .16*h21(vec2(mod(i,n),rm+51.)));
    base *= .52 + .95*n1; base *= .82+.36*n2;
    base *= mix(1., .55, smoothstep(.52,.72,n3)*uWear);
    alb = mix(cM*(.6+.7*n2), base, smoothstep(.0,.03,d));
    alb *= mix(.42,1.,smoothstep(-.01,.075,d));
    alb *= 1.-.65*ck; alb *= 1.-.35*pit;
    float ms = smoothstep(.55,.72, fbm(uv+.53,7.) + (1.-face)*.20 + (n2-.5)*.25) * uMoss;
    alb = mix(alb, cMoss*(.45+1.1*n2), ms*.85); h += ms*.10*n2;
    ro = mix(.93-.10*n1, 1., ms);
  }`,
  // Worn flagstones, 4.8 m square.
  floor: /* glsl */`
  void surf(vec2 uv, out vec3 alb, out float h, out float ro){
    vec2 w = uv + (vec2(fbm(uv,12.), fbm(uv+.31,12.))-.5)*.014;
    float rows = 6.;
    float ry = w.y*rows + .26*sin(w.y*12.5664+2.);
    float r = floor(ry), fy = fract(ry), rm = mod(r, rows);
    float n = 4. + floor(h11(rm*5.1+2.)*3.);
    float x = w.x*n + h11(rm+4.)*n, i = floor(x);
    float jl = i + (h21(vec2(mod(i,n),rm))-.5)*.5, jr = i+1. + (h21(vec2(mod(i+1.,n),rm))-.5)*.5;
    if(x<jl){ jr=jl; i-=1.; jl = i + (h21(vec2(mod(i,n),rm))-.5)*.5; }
    else if(x>jr){ jl=jr; i+=1.; jr = i+1. + (h21(vec2(mod(i+1.,n),rm))-.5)*.5; }
    vec2 hs = vec2((jr-jl)/n*2.4, .5/rows*4.8), pc = vec2((x-(jl+jr)*.5)/n*4.8, (fy-.5)/rows*4.8);
    vec2 q = abs(pc)-hs+.04; float d = -(length(max(q,0.))+min(max(q.x,q.y),0.)-.04);
    float n1 = fbm(uv,18.), n2 = fbm(uv+.17,80.), n3 = fbm(uv+.6,5.);
    d += (n1-.5)*.035;
    float id = h21(vec2(mod(i,n),rm+77.)), id2 = h21(vec2(mod(i,n),rm+11.));
    float face = smoothstep(.004,.032,d);
    float brk = cracks(uv, 6., .028) + cracks(uv+.44, 13., .03)*.7*step(.5,id2); brk = min(brk,1.);
    vec3 pv = voro(uv+.2+(n2-.5)*.02,vec2(58.),1.); float pit = smoothstep(.28*pv.z,.02,pv.x)*step(.82,pv.z)*.4;
    h = face*(.62+.20*id + dot(pc,h22(vec2(mod(i,n),rm+5.))-.5)*.3) + (n1-.5)*.20*face + (n2-.5)*.09 - brk*.32*face - pit*.08;
    vec3 base = mix(cA,cB,id)*(.78+.4*id2);
    base *= .56+.88*n1; base *= .84+.32*n2;
    base *= mix(1.,.6, smoothstep(.5,.7,n3)*uWear);
    alb = mix(cM*(.5+.6*n2), base, smoothstep(0.,.022,d));
    alb *= mix(.45,1.,smoothstep(-.01,.05,d)); alb *= 1.-.6*brk; alb *= 1.-.3*pit;
    float ms = smoothstep(.56,.74, fbm(uv+.53,8.)+(1.-face)*.24+(n2-.5)*.2)*uMoss;
    alb = mix(alb, cMoss*(.4+1.1*n2), ms*.85); h += ms*.07*n2;
    float damp_ = smoothstep(.50,.66,n3);
    ro = mix(.88-.12*n1, .62, damp_*.7); ro = mix(ro,1.,ms);
  }`,
  // Plain hewn stone for trim, pillars and rubble.
  stone: /* glsl */`
  void surf(vec2 uv, out vec3 alb, out float h, out float ro){
    float n1=fbm(uv,7.), n2=fbm(uv+.2,30.), n3=fbm(uv+.7,90.);
    vec3 v = voro(uv+(n2-.5)*.03, vec2(11.), 1.); float ck = cracks(uv,5.,.03);
    vec3 pv = voro(uv+(n2-.5)*.05,vec2(30.),1.); float pit = smoothstep(.34*pv.z,.02,pv.x)*step(.78,pv.z)*.8;
    h = n1*.7 + n2*.35 + n3*.10 + (v.z-.5)*.12 - ck*.35 - pit*.10;
    alb = mix(cA,cB,smoothstep(.3,.7,n1))*(.6+.8*n2)*(.85+.3*n3)*(.9+.2*v.z);
    alb *= 1.-.55*ck; alb *= 1.-.35*pit;
    float ms = smoothstep(.60,.78, fbm(uv+.53,5.)+(n2-.5)*.3)*uMoss; alb = mix(alb,cMoss*(.4+1.1*n3),ms*.7);
    ro = .95-.1*n2;
  }`,
  // Boards running along V. 1 unit = 1.2 m.
  wood: /* glsl */`
  void surf(vec2 uv, out vec3 alb, out float h, out float ro){
    float n = 6., x = uv.x*n, i = floor(x), fx = fract(x);
    float id = h11(mod(i,n)+3.), off = id*7.;
    vec2 g = vec2(uv.x*1., uv.y+off);
    float warp = fbm(vec2(g.x,fract(g.y)),vec2(6.,3.));
    float grain = fbm(vec2(uv.x+warp*.05, fract(uv.y+off)), vec2(60.,3.));
    float fine = fbm(vec2(uv.x+warp*.03, fract(uv.y+off)), vec2(140.,8.));
    float e = min(fx,1.-fx); float gap = smoothstep(.015,.07,e+(fine-.5)*.03);
    vec2 kp = vec2(fx-.5, (fract(uv.y+id*3.)-.5)*n*.9); float kd = length(kp*vec2(1.,.6)); float knot = smoothstep(.22,.05,kd)*step(.45,id);
    float rings = sin(kd*70.)*.5+.5;
    float split = smoothstep(.62,.70,grain)*.8;
    h = gap*(.6+.12*id) + (grain-.5)*.5 + (fine-.5)*.2 - split*.22 - knot*.12;
    alb = mix(cA,cB,id)*(.42+1.05*grain)*(.75+.5*fine);
    alb = mix(alb, cA*.45*(.7+.5*rings), knot*.7);
    alb *= mix(.28,1.,gap); alb *= 1.-.45*split;
    alb *= .72+.5*fbm(uv+.4,4.);
    ro = .90-.12*fine;
  }`,
  // Forged iron with rust bloom.
  metal: /* glsl */`
  void surf(vec2 uv, out vec3 alb, out float h, out float ro){
    float n1=fbm(uv,6.), n2=fbm(uv+.2,28.), n3=fbm(uv+.6,96.);
    vec3 v = voro(uv,vec2(15.),1.);
    float rust = min(1., smoothstep(.40,.86,n1+(n2-.5)*.45+(n3-.5)*.25)*uWear);
    h = (1.-v.x)*.32 + n2*.28 + n3*.14 + rust*.16*n3;
    alb = mix(cA,cB,smoothstep(.25,.75,n2))*(.72+.5*n3);
    alb = mix(alb, cM*(.55+.8*n3), rust*.85);
    ro = mix(.42+.25*n2, .93, rust);
  }`,
  // Smooth, bubbled gel for slimes.
  gel: /* glsl */`
  void surf(vec2 uv, out vec3 alb, out float h, out float ro){
    float n1=fbm(uv,3.), n2=fbm(uv+.3,9.); vec3 v=voro(uv+(n2-.5)*.05,vec2(9.),1.), w=voro(uv+.37,vec2(23.),1.);
    float bub = smoothstep(.34,.10,v.x)*step(.62,v.z) + smoothstep(.30,.12,w.x)*step(.75,w.z)*.6;
    h = n1*.7 + n2*.25 + bub*.22;
    alb = vec3(.38+.75*n1)*(.75+.5*n2); alb += bub*.22; alb *= 1.-.35*smoothstep(.25,.05,v.y)*n2;
    ro = .50+.25*n2-.15*bub;
  }`,
  // Matted fur, strands along V.
  fur: /* glsl */`
  void surf(vec2 uv, out vec3 alb, out float h, out float ro){
    float n1=fbm(uv,4.); vec2 q=uv+vec2((fbm(uv,6.)-.5)*.10,0.);
    float s1=fbm(q,vec2(46.,5.)), s2=fbm(q+.31,vec2(110.,12.)); float cl=voro(q,vec2(16.,6.),1.).x;
    h = s1*.7+s2*.45-cl*.25; float t=(.35+.95*s1)*(.6+.8*s2)*(.55+.9*n1); alb=vec3(t)*mix(vec3(1.),vec3(1.1,.95,.8),n1); alb*=1.-.4*smoothstep(.3,.7,cl); ro=.95;
  }`,
  // Neutral grain, tinted by vertex colour: bone, leather, cloth, hide.
  grain: /* glsl */`
  void surf(vec2 uv, out vec3 alb, out float h, out float ro){
    float n1=fbm(uv,5.), n2=fbm(uv+.2,22.), n3=fbm(uv+.6,84.);
    float pit = smoothstep(.22,.03,voro(uv,vec2(26.),1.).x)*step(.4,voro(uv,vec2(26.),1.).z);
    float ck = cracks(uv,7.,.03);
    h = n1*.35+n2*.4+n3*.22-pit*.2-ck*.25;
    float t = (.46+.7*n1)*(.68+.62*n2)*(.8+.4*n3);
    alb = vec3(t)*vec3(1.02,1.,.96); alb *= 1.-.55*pit; alb *= 1.-.55*ck;
    ro = .86-.16*n2;
  }`,
};

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

export class TexBaker {
  constructor(renderer) {
    this.r = renderer; this.cache = new Map(); this.jobs = []; this.ready = false; this.tmp = new Map();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = new THREE.Scene();
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.quad = this.mesh(null); this.scene.add(this.quad);
    this.u = {
      uSeed: { value: 1 }, uMoss: { value: 0 }, uWear: { value: 0.5 }, uS: { value: 1 }, tA: { value: null }, tH: { value: null },
      cA: { value: new THREE.Color() }, cB: { value: new THREE.Color() }, cM: { value: new THREE.Color() }, cMoss: { value: new THREE.Color() },
    };
    const mk = (fragmentShader, glslVersion = null) => new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader, glslVersion, depthTest: false, depthWrite: false });
    // one program per surface writes colour, height and roughness; two shared ones turn that into the final maps
    this.progs = {}; for (const k in BODY) this.progs[k] = mk('layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;' + LIB + BODY[k] + 'void main(){ vec3 a; float h, r; surf(vUv,a,h,r); o0 = vec4(clamp(a,0.,1.),1.); o1 = vec4(h-.6,r,0.,1.); }', THREE.GLSL3);
    this.toAlb = mk('varying vec2 vUv; uniform sampler2D tA; void main(){ gl_FragColor = vec4(texture2D(tA,vUv).rgb,1.); }');
    this.toNor = mk('varying vec2 vUv; uniform sampler2D tH; uniform float uS; void main(){ ivec2 p = ivec2(gl_FragCoord.xy), s = textureSize(tH,0); vec2 c = texelFetch(tH,p,0).rg; float x = texelFetch(tH,ivec2((p.x+1)%s.x,p.y),0).r, y = texelFetch(tH,ivec2(p.x,(p.y+1)%s.y),0).r; gl_FragColor = vec4(normalize(vec3((c.r-x)*uS,(c.r-y)*uS,1.))*.5+.5,c.g); }');
  }
  mesh(m) { const q = new THREE.Mesh(this.geo, m); q.frustumCulled = false; return q; }
  /** Compile every baking shader in parallel, then run whatever was requested meanwhile. */
  async prepare() { const s = new THREE.Scene(); for (const m of [...Object.values(this.progs), this.toAlb, this.toNor]) s.add(this.mesh(m)); await this.r.compileAsync(s, this.cam); this.ready = true; for (const j of this.jobs) j(); this.jobs.length = 0; }
  /** strength = relief depth expressed in texels of slope. */
  bake(key, kind, size, strength, o) {
    let t = this.cache.get(key);
    if (!t) {
      const mk = srgb => new THREE.WebGLRenderTarget(size, size, {
        depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
        wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: 8,
      });
      t = { a: mk(true), n: mk(false) }; this.cache.set(key, t);
    }
    const job = () => this.run(t, kind, size, strength, o); if (this.ready) job(); else this.jobs.push(job);
    return { map: t.a.texture, normalMap: t.n.texture };
  }
  run(t, kind, size, strength, o) {
    let m = this.tmp.get(size); if (!m) this.tmp.set(size, m = new THREE.WebGLRenderTarget(size, size, { count: 2, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    const u = this.u; u.uSeed.value = o.seed ?? 1; u.uMoss.value = o.moss ?? 0; u.uWear.value = o.wear ?? 0.5; u.uS.value = strength;
    u.cA.value.set(o.a); u.cB.value.set(o.b ?? o.a); u.cM.value.set(o.m ?? '#222'); u.cMoss.value.set(o.mossCol ?? '#3a4426');
    const prev = this.r.getRenderTarget(), go = (mat, rt) => { this.quad.material = mat; this.r.setRenderTarget(rt); this.r.render(this.scene, this.cam); };
    u.tA.value = u.tH.value = null; go(this.progs[kind], m); u.tA.value = m.textures[0]; u.tH.value = m.textures[1]; go(this.toAlb, t.a); go(this.toNor, t.n); u.tA.value = u.tH.value = null;
    this.r.setRenderTarget(prev);
  }
}
