// Water shaders fed by the simulation's own fields, so what you see is what is there.
import { labString } from './colour.js';
import { RESOURCES } from './chem.js';
import { CLUMPED } from './planet.js';
import { GX, GY, W, H } from './world.js';

const VS = `attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
// Everything smooth is drawn first at reduced resolution, then the molecules go over it at water canvas resolution:
// the noise behind the water is by far the dearest part and has no detail to lose.
const SHRINK = 8;
// The map has no end but a shader's numbers do, so its patterns repeat every PERIOD um and it is told where it is within
// one. For the repeat to be seamless every pattern below has a pitch that divides PERIOD into multiples of 256 steps.
const PERIOD = 12800;
const HEAD = `precision highp float;
uniform vec2 res,cam,off;uniform float ppu,time,calm,dim;uniform sampler2D env,back;uniform highp sampler2D food;uniform vec4 vent[4];
float h0(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float h1(vec2 p){return h0(mod(p,256.));}
// Undo concentration weighting, then convert D50 Lab to sRGB for compositing.
// Same inverse transfer and matrix as labToRGB in colour.js.
float inverseLab(float t){return t>6./29.?t*t*t:3.*(6./29.)*(6./29.)*(t-4./29.);}
float encode(float c){return c<=.0031308?12.92*c:1.055*pow(c,1./2.4)-.055;}
vec3 tint(vec4 f){
 if(f.a<=.004)return vec3(1.);
 vec3 lab=(f.rgb/f.a)*vec3(100.,256.,256.)-vec3(0.,128.,128.);
 float y=(lab.x+16.)/116.;
 vec3 xyz=vec3(inverseLab(y+lab.y/500.),inverseLab(y),inverseLab(y-lab.z/200.));
 vec3 rgb=clamp(mat3(3.0222336523,-0.9438482462,0.0693862739,
                    -1.6173859980,1.9162543774,-0.2289767598,
                    -0.4048476543,0.0275938688,1.1595904859)*xyz,0.,1.);
 return vec3(encode(rgb.r),encode(rgb.g),encode(rgb.b));
}
vec2 at(vec2 w){return (w-off)/vec2(${W}.,${H}.);}
`;
const BACK = HEAD + `uniform sampler2D habitat;
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*vn(p);p=mat2(2.,1.,-1.,2.)*p+7.1;a*=.5;}return s;}
vec3 ramp(float l){vec3 a=vec3(.030,.135,.180),b=vec3(.075,.300,.345),c=vec3(.235,.560,.540),d=vec3(.660,.880,.770);
 return l<.14?mix(a,b,l/.14):l<.45?mix(b,c,(l-.14)/.31):mix(c,d,min(1.,(l-.45)/.5));}
void main(){
 vec2 w=cam+(gl_FragCoord.xy*vec2(1.,-1.)+vec2(-.5,.5)*res)/ppu;
 vec2 wp=w+vec2(vn(w*.16+time*.05),vn(w*.16+9.-time*.04))*4.-2.;
 vec4 e=texture2D(env,at(w));vec4 f=texture2D(food,at(wp));
 float T=e.r*130.,pH=e.g*14.,L=e.b;
 float n=fbm(w*.08+vec2(time*.02,0.)),n2=fbm(w*.32+vec2(-time*.03,time*.02));
 vec3 c=ramp(clamp(L+(n-.5)*.16*(.25+L),0.,1.));
 c=mix(c,vec3(.33,.25,.17),e.a*(.34+.3*n));
 c=mix(c,vec3(.22,.38,.62),(1.-smoothstep(5.,18.,T))*.36);
 float hot=smoothstep(40.,100.,T+(n2-.5)*10.);
 c=mix(c,vec3(.80,.30,.20),hot*.62);
 c=mix(c,vec3(.42,.43,.16),(1.-smoothstep(3.8,6.4,pH))*.38*(1.-hot*.6));
 c=mix(c,vec3(.50,.40,.62),smoothstep(8.2,10.4,pH)*.36*(1.-hot*.5));
 // The same fields that redistribute dissolved material define the
 // underwater bands and the ice walls. Their location stays fixed.
 vec4 h=texture2D(habitat,at(w));
 c=mix(c,vec3(.10,.51,.49),h.b*(.28+.28*n));
 c=mix(c,vec3(.62,.42,.13),h.a*(.27+.38*n2));
 if(h.r>0.){
  float pore=h.g/h.r;
  float edge=smoothstep(.03,.24,pore)*(1.-smoothstep(.24,.47,pore));
  float facet=vn(w*.64);
  vec3 ice=mix(vec3(.33,.63,.77),vec3(.84,.98,1.),.6*facet+.4*n);
  c=mix(c,ice,h.r*(.36+.30*facet));
  c=mix(c,vec3(.02,.23,.32),h.r*smoothstep(.02,.83,pore)*.76);
  c+=vec3(.64,.98,1.)*edge*h.r*(.07+.32*facet);
 }
 float ray=vn(vec2(w.x*.12+w.y*.04+time*.05,time*.06))*vn(vec2(w.x*.04+w.y*.02-time*.03,3.));
 c+=vec3(.95,1.,.78)*smoothstep(.22,.75,ray)*L*L*.42;
 for(int i=0;i<4;i++){vec2 d=w-vent[i].xy;float up=-d.y+3.;if(up>0.&&up<95.){float wd=2.2+up*.17;float m=(vn(vec2(d.x*.2,up*.12-time*.9))-.5)*up*.16;
  float s=exp(-(d.x+m)*(d.x+m)/(wd*wd))*(1.-up/95.)*smoothstep(0.,3.,up)*(.35+1.1*fbm(vec2(w.x*.4,w.y*.28+time*1.7)))*min(1.,vent[i].w*1.3);
  c=mix(c,vent[i].z>0.?vec3(.90,.88,.86):vec3(.075,.06,.065),clamp(s,0.,.78));}}
 float A=f.a*1.6;vec3 fc=tint(f);
 float d=A*(.45+1.15*n2);
 c=mix(c,mix(c,fc,.8),smoothstep(.05,.95,d)*.62);
 gl_FragColor=vec4(c,1.);}`;
// On WebGL 1 devices without vertex texture reads, and at extreme zooms,
// evaluate the same two layers directly in the full-screen pass.
const MOLECULE = `vec2 h2(vec2 p){p=mod(p,256.);float n=h0(p);return vec2(n,h0(p+n+3.7));}
vec2 centerOf(vec2 r){
 return .5+.3*(r-.5)+(calm>.5?vec2(0.):.06*vec2(sin(time*(1.5+r.x*3.)+r.y*40.),cos(time*(1.3+r.y*3.)+r.x*40.)));
}
`;
const DENSE = HEAD + MOLECULE + `
void main(){
 vec2 w=cam+(gl_FragCoord.xy*vec2(1.,-1.)+vec2(-.5,.5)*res)/ppu;
 vec3 c=texture2D(back,gl_FragCoord.xy/res).rgb;
 vec4 f=texture2D(food,at(w));vec3 fc=tint(f);
 // dissolved molecules, denser where there is more to eat
 for(int k=0;k<2;k++){float g=k==0?50./81.:50./122.;vec2 q=w/g+float(k)*17.3;vec2 id=floor(q);vec2 r=h2(id+float(k)*31.);
  vec2 j=centerOf(r);
  float R=(k==0?.15:.14)*(.65+.6*r.y),dd=length(fract(q)-j),pxl=1.4/(ppu*g);
  float Ad=texture2D(food,at((id+j-float(k)*17.3)*g)).a*1.6;
  float on=step(fract(r.x*7.13+r.y*3.1),Ad*.62+.012)*(1.-dim*1.5);
  c=mix(c,c*.42,on*(1.-smoothstep(R+.015,R+.05+pxl,dd))*.55);c=mix(c,mix(fc,vec3(1.),.22),on*(1.-smoothstep(R-pxl-.03,R,dd))*.92);}
 vec2 v=(gl_FragCoord.xy/res-.5);c*=1.-dot(v,v)*.42;
 c=mix(c,vec3(.035,.115,.145),dim);
 gl_FragColor=vec4(c,1.);}`;

const FRONT = HEAD + `
void main(){
 vec2 uv=gl_FragCoord.xy/res,v=uv-.5;
 vec3 c=texture2D(back,uv).rgb*(1.-dot(v,v)*.42);
 gl_FragColor=vec4(mix(c,vec3(.035,.115,.145),dim),1.);
}`;

// One point per possible molecule. Choose its position and visibility once,
// before rasterization, instead of repeating the work at every water pixel.
const DOT_VS = HEAD + MOLECULE + `
attribute float a;
uniform float layer,cols;
varying vec3 dotInfo;
void main(){
 float g=layer==0.?50./81.:50./122.;
 vec2 id=floor((cam-res*.5/ppu)/g+layer*17.3)+vec2(mod(a,cols),floor(a/cols));
 vec2 r=h2(id+layer*31.);
 vec2 j=centerOf(r);
 vec2 w=(id+j-layer*17.3)*g;
 float R=(layer==0.?.15:.14)*(.65+.6*r.y),scale=ppu*g;
 float size=ceil(2.*((R+.05)*scale+1.4));
 dotInfo=vec3(R,scale,size);
 gl_Position=vec4((w-cam)*vec2(2.,-2.)*ppu/res,0.,1.);
 if(texture2D(food,at(w)).a*1.6*.62+.012<fract(r.x*7.13+r.y*3.1)) gl_Position.xy=vec2(3.);
 gl_PointSize=size;
}`;
const DOT_FS = HEAD + `
varying vec3 dotInfo;
void main(){
 float R=dotInfo.x,pxl=1.4/dotInfo.y,dd=length(gl_PointCoord-.5)*dotInfo.z/dotInfo.y;
 vec2 v=gl_FragCoord.xy/res-.5;
 vec4 f=texture2D(food,at(cam+v*vec2(1.,-1.)*res/ppu));
 vec3 fc=tint(f);
 float opacity=1.-dim*1.5;
 float shadow=opacity*(1.-smoothstep(R+.015,R+.05+pxl,dd))*.55*.58;
 float lit=opacity*(1.-smoothstep(R-pxl-.03,R,dd))*.92;
 float alpha=lit+shadow*(1.-lit);
 vec3 col=mix(fc,vec3(1.),.22)*lit*(1.-dot(v,v)*.42);
 gl_FragColor=vec4(mix(col,vec3(.035,.115,.145)*alpha,dim),alpha);
}`;

export class Water {
  constructor(canvas) {
    this.version = 0; this.cv = canvas; this.env = new Uint8ClampedArray(GX * GY * 4); this.show = new Array(RESOURCES.length).fill(false); this.food = new Float32Array(GX * GY * 4);
    this.habitat = new Uint8ClampedArray(GX * GY * 4);
    // Normalise only for texture storage. The same encoding works on devices
    // limited to byte textures. Blend in Lab before converting to display RGB.
    this.cols = RESOURCES.map(({ lab: [l, a, b] }) => [l / 100, a / 256 + 0.5, b / 256 + 0.5]);
    const gl = this.gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false });
    if (!gl) { this.c2 = canvas.getContext('2d', { alpha: false }); return; }
    this.setup();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.setup(); this.lost = false; if (this.world) this.bind(this.world); });
  }
  setup() {
    const gl = this.gl, mk = (p, t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o); return o; };
    this.bytes = gl.getExtension('OES_texture_float') && gl.getExtension('OES_texture_float_linear')
      ? null : new Uint8ClampedArray(this.food.length);
    this.maxPoint = gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) ? gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] : 0;
    const shaders = this.maxPoint ? [BACK, DENSE, FRONT, DOT_FS] : [BACK, DENSE];
    const passes = shaders.map(src => {
      const p = gl.createProgram(), sh = [mk(p, gl.VERTEX_SHADER, src === DOT_FS ? DOT_VS : VS), mk(p, gl.FRAGMENT_SHADER, src)]; gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); return { p, sh, src };
    });
    this.dense = [passes[0], passes[1]];
    this.sparse = this.maxPoint ? [passes[0], passes[2], passes[3]] : null;
    for (const q of passes) { // all are compiling by now; asking about one waits for it
      if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(q.p), ...q.sh.map(o => gl.getShaderInfoLog(o)));
      gl.useProgram(q.p); q.u = {}; for (const k of ['res', 'cam', 'off', 'ppu', 'time', 'calm', 'dim', 'env', 'food', 'back', 'vent', 'layer', 'cols']) q.u[k] = gl.getUniformLocation(q.p, k);
      gl.uniform1i(q.u.env, 0); gl.uniform1i(q.u.food, 1); gl.uniform1i(q.u.back, 2);
      if (q.src === BACK) gl.uniform1i(gl.getUniformLocation(q.p, 'habitat'), 3);
    }
    this.triangle = gl.createBuffer(); this.points = gl.createBuffer(); this.capacity = 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.triangle); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // Leave the reduced-resolution framebuffer texture bound last.
    [0, 1, 3, 2].forEach(i => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); });
    this.small = { fb: gl.createFramebuffer(), tex: gl.getParameter(gl.TEXTURE_BINDING_2D), w: 0, h: 0 }; this.sent = [];
  }
  upload(i, data) {
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + i);
    const type = data instanceof Float32Array ? gl.FLOAT : gl.UNSIGNED_BYTE;
    if (this.sent[i]) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GX, GY, gl.RGBA, type, data); else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, GX, GY, 0, gl.RGBA, type, data); this.sent[i] = true; }
  }
  bind(world) {
    this.world = world; this.moves = world.moves;
    this.refresh();
  }
  // Tint = the compounds currently being sensed, weighted by concentration (alpha premultiplied)
  refresh() {
    this.version++;
    const w = this.world, M = this.food, N = GX * GY; M.fill(0);
    for (let i = 0; i < RESOURCES.length; i++) if (this.show[i]) {
      const f = w.F[i], [l, a, b] = this.cols[i], gas = RESOURCES[i].gas, base = gas ? 0.3 : 0.06, k = gas ? 0.7 : 1;
      // Reveal dilute food and seep plumes against the local background.
      // Keep the usual diffuse tint for a concentrated gas.
      const ambient = CLUMPED.includes(i) || w.rockSources?.some(s => s.i === i) ? w.B[i] : null;
      for (let j = 0, q = 0; j < N; j++, q += 4) {
        const diffuse = (f[j] - base) * k;
        const v = ambient ? Math.max(CLUMPED.includes(i) ? 0 : diffuse, Math.sqrt(Math.max(0, f[j] - ambient[j]))) : diffuse;
        if (v > 0) { M[q] += l * v; M[q + 1] += a * v; M[q + 2] += b * v; M[q + 3] += v; }
      }
    }
    for (let q = 0; q < N * 4; q += 4) { const a = M[q + 3], m = (a > 1.5 ? 1.5 / a : 1) / 1.6; M[q] *= m; M[q + 1] *= m; M[q + 2] *= m; M[q + 3] = a * m; }
    if (this.gl && !this.lost) {
      // The planet keeps warming or freezing even while we stay still.
      for (let j = 0, q = 0; j < N; j++, q += 4) {
        this.env[q] = w.Tg[j] / 130 * 255;
        this.env[q+1] = w.Pg[j] / 14 * 255;
        this.env[q+2] = w.Lg[j] * 255;
        this.env[q+3] = w.Sg[j] * 255;
        this.habitat[q] = w.ice[j] * 255;
        this.habitat[q+1] = w.brine[j] * 255;
        this.habitat[q+2] = -w.strata[j] * 255;
        this.habitat[q+3] = w.strata[j] * 255;
      }
      this.upload(0, this.env);
      this.upload(3, this.habitat);
      if (this.bytes) for (let i = 0; i < M.length; i++) this.bytes[i] = M[i] * 255;
      this.upload(1, this.bytes || M);
    }
  }
  draw(cam, ppu, time, dim = 0, calm = false) {
    const w = this.world; if (!w || this.lost) return;
    if (w.moves !== this.moves) this.bind(w); // the window has slid along
    if (!this.gl) return this.flat(cam, ppu, dim);
    const cx = cam.x - Math.floor(cam.x / PERIOD) * PERIOD, cy = cam.y - Math.floor(cam.y / PERIOD) * PERIOD, ox = cx - (cam.x - w.ox), oy = cy - (cam.y - w.oy);
    const far = v => Math.hypot(v.x - cam.x, cam.y > v.y ? cam.y - v.y : Math.max(0, v.y - 90 - cam.y)), plumes = w.vents.slice().sort((a, b) => far(a) - far(b)).slice(0, 4); // of what can be in view
    const gl = this.gl, cv = this.cv, S = this.small, sw = Math.ceil(cv.width / SHRINK), sh = Math.ceil(cv.height / SHRINK), vents = [0, 1, 2, 3].flatMap(i => { const v = plumes[i]; return v ? [v.x - w.ox + ox, v.y - w.oy + oy, v.k === 'alk' ? 1 : -1, v.w] : [0, -1e5, 1, 0]; });
    if (S.w !== sw || S.h !== sh) { S.w = sw; S.h = sh; gl.activeTexture(gl.TEXTURE2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, S.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, S.tex, 0); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.triangle); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // At low zoom a point can cover several grid squares. At high zoom
    // even one molecule may exceed the device's maximum point size.
    const points = ppu >= 12 && Math.ceil(2 * ((0.15 * 1.25 + 0.05) * ppu * 50 / 81 + 1.4)) <= this.maxPoint;
    const passes = points ? this.sparse : this.dense;
    passes.forEach(({ p, u, src }, i) => {
      const W = i ? cv.width : sw, H = i ? cv.height : sh; gl.bindFramebuffer(gl.FRAMEBUFFER, i ? null : S.fb); gl.viewport(0, 0, W, H); gl.useProgram(p);
      gl.uniform2f(u.res, W, H); gl.uniform2f(u.cam, cx, cy); gl.uniform2f(u.off, ox, oy); gl.uniform1f(u.ppu, ppu * W / cv.width); gl.uniform1f(u.time, time % 3000); gl.uniform1f(u.dim, dim); gl.uniform1f(u.calm, calm ? 1 : 0); gl.uniform4fv(u.vent, vents);
      if (src === DOT_FS) this.molecules(u, ppu);
      else gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
  }
  molecules(u, ppu) {
    const gl = this.gl, cv = this.cv;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.points);
    for (let layer = 0; layer < 2; layer++) {
      const pitch = ppu * (50 / (layer ? 122 : 81));
      const cols = Math.ceil(cv.width / pitch) + 1, count = cols * (Math.ceil(cv.height / pitch) + 1);
      if (count > this.capacity) {
        this.capacity = 2 ** Math.ceil(Math.log2(count));
        const indices = new Float32Array(this.capacity);
        for (let i = 0; i < indices.length; i++) indices[i] = i;
        gl.bufferData(gl.ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      }
      gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
      gl.uniform1f(u.cols, cols); gl.uniform1f(u.layer, layer);
      gl.drawArrays(gl.POINTS, 0, count);
    }
    gl.disable(gl.BLEND);
  }
  flat(cam, ppu, dim) { // no WebGL: a plain gradient of the same light
    const c = this.c2, cv = this.cv, w = this.world, g = c.createLinearGradient(0, 0, 0, cv.height), at = y => { const L = w.light(cam.x, y) * (1 - dim); return `rgb(${20 + 130 * L | 0},${60 + 150 * L | 0},${72 + 120 * L | 0})`; };
    for (let i = 0; i <= 4; i++) g.addColorStop(i / 4, at(cam.y + (i / 4 - 0.5) * cv.height / ppu)); c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
    const s = 2.5 * ppu, F = this.food;
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
      const k = (j * GX + i) * 4, x = (w.ox + i * 2.5 - cam.x) * ppu + cv.width / 2, y = (w.oy + j * 2.5 - cam.y) * ppu + cv.height / 2;
      const alpha = F[k + 3];
      if (x < -s || y < -s || x > cv.width || y > cv.height) continue;
      const n = k / 4;
      if (w.ice[n] || w.strata[n]) {
        c.fillStyle = w.ice[n] ? (w.brine[n] > w.ice[n] * 0.3 ? '#084654' : '#bbe4ef') :
          w.strata[n] > 0 ? '#a97925' : '#1a847c';
        c.globalAlpha = 0.5 * Math.max(w.ice[n], Math.abs(w.strata[n])) * (1 - dim);
        c.fillRect(x, y, s, s); c.globalAlpha = 1;
      }
      if (alpha < 12 / 255) continue;
      const lab = [100 * F[k] / alpha, 256 * F[k + 1] / alpha - 128, 256 * F[k + 2] / alpha - 128];
      c.fillStyle = labString(lab, alpha * 0.6);
      c.fillRect(x, y, s + 1, s + 1);
    }
  }
}
