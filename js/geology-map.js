// This renderer needs only the graph, including when exported for offline use.
const $ = id => document.getElementById(id);
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const unique = list => [...new Set(list)];
const root = path => path.split('.')[0];
const title = id => id.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[-_]/g,' ').replace(/^./,s => s.toUpperCase());
const count = (n,unit) => n+' '+unit+(n === 1 ? '' : unit.endsWith('s') ? 'es' : 's');
const filters = ['compound','place','process'];

async function load() {
  if ($('data')) return JSON.parse($('data').textContent);
  await import('./startup.js');
  const { analyse } = await import('./geology-graph.js');
  const { modName } = await import('./data.js');
  return { graph:analyse(), modName };
}

// The cross-section aggregates parallel routes by environment. Keep a
// reference to every individual operation for filtering and drill-down.
function indexGraph({nodes,operations}) {
  const links = new Map();
  function region(id) {
    const n = nodes[id];
    if (n.type !== 'habitat' || !n.marine || n.bottomMetres != null) return id;
    return n.sky ? '@surface' : '@deep';
  }
  function add(op,from,to,compound,both=false) {
    const a = root(from), b = root(to);
    if (a === b) return;
    const start = region(a), end = region(b);
    const key = start + (both ? '↔' : '→') + end;
    if (!links.has(key)) links.set(key, { key, start, end, both, legs:[] });
    links.get(key).legs.push({op,compound,a,b});
  }
  for (const op of operations) {
    if (op.kind === 'reaction') {
      for (const t of op.terms) {
        if (t.n < 0) add(op,t.path,op.at,t.compound);
        else add(op,op.at,t.path,t.compound);
      }
    } else if (op.channels) {
      for (const c of op.channels) if (!c.zero) add(op,op.from,c.to ?? op.to,c.compound,op.kind === 'exchange');
    }
  }
  return links;
}

function landscape() {
  // Deterministic rock strata, suspended particles and stars. All physical
  // connections, chimney locations and labels are drawn separately below.
  let seed = 74;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const scatter = (n,x,y,w,h,max) => Array.from({length:n},() =>
    `<circle cx="${Math.round(x+w*random())}" cy="${Math.round(y+h*random())}" r="${(.4+max*random()).toFixed(1)}" opacity="${(.18+.7*random()).toFixed(2)}"/>`).join('');
  const ground = 'M0 334 L18 330 56 276 90 222 101 225 119 221 147 263 201 327 231 332 H680 L710 327 732 342 763 396 791 476 817 491 H1070 L1139 503 1184 548 1230 648 1300 712 H1678 L1718 691 1767 712 H1800 V810 H0Z';
  return `<defs>
  <linearGradient id="night" x2="0" y2="1"><stop stop-color="#0c1a32"/><stop offset="1" stop-color="#203855"/></linearGradient>
  <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#b0d5ed"/><stop offset=".7" stop-color="#e3f2f6"/><stop offset="1" stop-color="#fff4d7"/></linearGradient>
  <linearGradient id="ocean" x2="0" y2="1"><stop stop-color="#79cddd"/><stop offset=".38" stop-color="#3688ad"/><stop offset="1" stop-color="#103b60"/></linearGradient>
  <linearGradient id="stone" x2="0" y2="1"><stop stop-color="#be9e79"/><stop offset=".53" stop-color="#ae805f"/><stop offset="1" stop-color="#765447"/></linearGradient>
  <linearGradient id="fire" x2="0" y2="1"><stop stop-color="#e77637"/><stop offset="1" stop-color="#aa3c2e"/></linearGradient>
  <linearGradient id="lake" x2="0" y2="1"><stop stop-color="#8bdae3"/><stop offset="1" stop-color="#3188ad"/></linearGradient>
  <clipPath id="land"><path d="${ground}"/></clipPath>
  <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#132e40" flood-opacity=".19"/></filter>
  </defs>
  <rect width="1800" height="100%" fill="#132e40"/>
  <path fill="url(#night)" d="M0 0H1800V57H0Z"/>
  <g fill="white">${scatter(140,0,0,1800,54,1.1)}</g>
  <path fill="url(#sky)" d="M0 57H1800V425H0Z"/>
  <circle cx="1740" cy="220" r="112" opacity=".17" fill="#fffde4"/>
  <circle cx="1740" cy="220" r="72" opacity=".25" fill="#fffde4"/>
  <circle cx="1740" cy="220" r="44" fill="#fff9d9"/>
  <path fill="white" opacity=".48" d="M1238 274Q1266 260 1304 260Q1282 244 1350 246Q1384 216 1432 253Q1465 245 1518 274Z M227 218Q248 207 280 207Q310 168 349 198Q369 195 399 218Z M0 252Q68 222 135 259Q166 250 173 266H0Z"/>
  <path fill="#a5c2c0" opacity=".65" d="M0 306L48 269 89 315 120 298 194 317 262 271 294 304 375 287 417 319 514 303 614 274 650 310 675 289 764 341H0Z"/>
  <path fill="#859e9f" d="M0 334L52 302 118 319 162 288 210 329 295 316 359 322 453 306 501 323 645 307 698 338Z"/>
  <path fill="url(#ocean)" d="M700 338H1800V726H700Z"/>
  <path d="M700 338H1800" stroke="#d4f7f3" stroke-width="5"/>
  <path d="M962 342L808 560H862L997 342M1620 342L1400 709H1444L1647 342M1400 342L1283 552H1320L1420 342" fill="white" opacity=".055"/>
  <g fill="white" opacity=".42">${scatter(230,775,341,1025,375,1.5)}</g>
  <path d="M800 357h93m12-6h67m96-4h120m330 12h56m-340-9h108m-57 8h108m164-9h87m34 11h179" stroke="white" opacity=".52" stroke-linecap="round" stroke-width="3"/>
  <path d="${ground}" fill="url(#stone)" stroke="#765a47" stroke-width="3"/>
  <g clip-path="url(#land)">
    <path d="${ground}" stroke="#e8c998" stroke-width="17" fill="none" opacity=".65"/>
    ${Array.from({length:16},(_,i) => `<path transform="translate(0 ${316+i*36})" d="M-20 0 Q110 -61 261 23 T666 8 T1066 35 T1400 0 T1850 14" fill="none" stroke="${i%2 ? '#674235':'#ffdeb1'}" stroke-width="${i%3===0?14:4}" opacity=".16"/>`).join('')}
    <g fill="#402f2a" opacity=".3">${scatter(590,0,291,1800,510,2)}</g>
    <path d="M32 334L92 224 74 332 110 294 101 333 120 222 166 323 130 303 146 335Z" fill="#765141" opacity=".67"/>
    <path d="M102 222L108 280 98 313 102 489 74 594 107 714 84 821" stroke="#f48a46" fill="none" stroke-width="11"/>
    <path d="M102 222L108 280 98 313 102 489 74 594 107 714 84 821" stroke="#ffd27a" fill="none" stroke-width="4"/>
    <path d="M96 296L74 293 48 332M119 231L121 273 174 325" stroke="#ffae60" fill="none" stroke-width="4"/>
  </g>
  <path d="M0 810H1800V860H0Z" fill="url(#fire)"/>
  <path d="M0 810H1800" stroke="#ffb35a" stroke-width="5"/>
  <path d="M0 827Q177 858 376 833T773 830T1173 833T1573 830T1900 835" fill="none" stroke="#ffb76e" stroke-width="5" opacity=".24"/>`;
}

function chimney(x,y,vent) {
  const pale = vent.k === 'alk';
  return `<g transform="translate(${x} ${y})">
    <path d="M-16 0L-11 -21 -6 -27 -7 -41 3 -40 8 -14 18 -16 24 0Z M-29 0L-26 -24 -20 -24 -17 0Z" fill="${pale?'#e7e4c9':'#302e35'}"/>
    <path d="M-7 -39L-3 -39 -2 -16 -8 0H-16L-10 -24Z" fill="${pale?'#fffbe4':'#696572'}"/>
    <g fill="${pale?'#fbfff5':'#1e2434'}">
      ${Array.from({length:12},(_,i) => `<circle cx="${5*Math.sin(i/1.4)}" cy="${-40-i*4}" r="${3+i*.85}" opacity="${.56-i*.04}"/>`).join('')}
    </g></g>`;
}

const text = (x,y,value,style='',anchor='middle') => `<text x="${x}" y="${y}" class="${style}" text-anchor="${anchor}">${esc(value)}</text>`;
const group = (kind,key,label,body,state='') => `<g class="target ${state}" data-${kind}="${esc(key)}" tabindex="0" role="button" aria-label="${esc(label)}"><title>${esc(label)}</title>${body}</g>`;
const point = (x,y,r,c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="#112736" stroke-opacity=".35" stroke-width="1.2"/>`;

// A reversible channel has two heads. A separate adjacent one-way
// transfer (such as rain) must never acquire the second arrowhead.
function ribbon(x,from,to,both,colours,w) {
  const h = Math.abs(to-from), head = Math.min(20,h*.29), a = w*.5, b = a+Math.min(10,w*.28);
  const line = `M0 0L${b} ${head}H${a}V${both?h-head:h}` +
    (both ? `H${b}L0 ${h}L${-b} ${h-head}H${-a}` : `H${-a}`) + `V${head}H${-b}Z`;
  const stops = colours.map((c,i) => `<stop offset="${i/colours.length}" stop-color="${c}"/><stop offset="${(i+1)/colours.length}" stop-color="${c}"/>`).join('');
  const id = 'paint'+Math.round(x*10)+'_'+to;
  let lines = '';
  for (let i = 29; i < h-(both ? head+3 : 10); i+=24)
    lines += `<path d="M${-a} ${i+5}L0 ${i-1}L${a} ${i+5}" fill="none" stroke="#fff" stroke-width="3.5" opacity=".55"/>`;
  return `<g transform="translate(${x} ${to}) scale(1 ${to<from ? 1:-1})">
    <linearGradient id="${id}">${stops}</linearGradient>
    <path d="${line}" fill="url(#${id})" stroke="#182d38" stroke-width="4" stroke-opacity=".4" stroke-linejoin="round"/>
    <path d="${line}" fill="none" stroke="#fff" stroke-width="1.65" stroke-linejoin="round"/>${lines}</g>`;
}

function viewer({graph,modName}) {
  const { nodes, molecules, operations, processes, constants } = graph;
  const links = indexGraph(graph);
  const places = Object.keys(nodes), sites = places.filter(k => nodes[k].type === 'habitat');
  const inland = sites.filter(k => !nodes[k].marine);
  const column = sites.filter(k => nodes[k].bottomMetres != null).sort((a,b)=>nodes[a].topMetres-nodes[b].topMetres);
  const surface = sites.filter(k => nodes[k].marine && nodes[k].sky)
    .sort((a,b) => Number(!!nodes[a].climate.underIce) - Number(!!nodes[b].climate.underIce) || nodes[a].area - nodes[b].area);
  const floor = sites.filter(k => nodes[k].marine && !nodes[k].sky && !column.includes(k));
  const label = id => nodes[id]?.name ?? ({air:'Atmosphere',sea:'Deep ocean',water:'Water inventory',
    '@surface':'Surface waters','@deep':'Seafloor'})[id] ?? title(id);
  const processName = id => {
    const name = processes[id].name;
    const text = name && !name.includes('{site}') ? name[0].toUpperCase()+name.slice(1) : title(id);
    return text.replace(/\bCO2\b/g,'CO₂');
  };
  const reference = Object.fromEntries(Object.keys(molecules).map(k =>
    [k, Math.max(0,...sites.map(id=>nodes[id].water[k] ?? 0))]));
  const colour = k => molecules[k].colour;
  const symbol = k => molecules[k].as ? molecules[k].name : molecules[k].formula;
  const byName = (obj,fn) => Object.keys(obj).sort((a,b) => fn(a).localeCompare(fn(b)));
  function options(id,all,list,name) {
    $(id).add(new Option(all,''));
    for (const key of list) $(id).add(new Option(name(key),key));
  }
  options('compound','All compounds',byName(molecules,k => molecules[k].name),k => {
    const { name, as, formula } = molecules[k];
    return as ? name : name+' · '+formula;
  });
  options('place','All reservoirs',places,label);
  options('process','All processes',byName(processes,processName),processName);
  const source = modName || 'Default planet';
  $('source').textContent = source+' · '+count(sites.length,'habitat')+' · '+Object.keys(processes).length+' processes';

  const active = op => op.channels?.filter(c => !c.zero) ?? [];
  const chemicals = (op,at) => {
    const terms = op.terms ?? active(op);
    if (!at) return terms.map(t=>t.compound);
    if (op.terms) return terms.filter(t=>root(t.path)===at).map(t=>t.compound);
    return terms.filter(c=>root(op.from)===at || root(c.to ?? op.to)===at).map(c=>c.compound);
  };
  const locations = op => unique([op.site,op.from,op.to,...(op.terms??[]).map(t => t.path),...active(op).map(c => c.to)].filter(Boolean).map(root));
  let route = '', subset, compound, place, process;
  const focus = (on,selected) => selected ? 'selected' : on ? '' : 'dim';
  const svgStyles = `
    text{font-family:system-ui,sans-serif;fill:#173645;font-size:16px}
    .cap{font-size:15px;letter-spacing:2.3px;font-weight:750}
    .light{fill:#fffaf0}.soft{fill:#d5e9f6}.small{font-size:14px}
    .name{font-weight:720;font-size:16px}.name.compact{font-size:14px}.sub{font-size:14px;fill:#42616b}
    .target{cursor:pointer;outline:none}.dim{opacity:.2}
    .target:hover,.target:focus,.selected{opacity:1}
    .target:hover .plate,.target:focus .plate,.selected .plate{stroke:#00877e;stroke-width:3}
    .target:hover text,.target:focus text,.selected text{text-decoration:underline}
    .plate{fill:#fbfdfa;fill-opacity:.96;stroke:#294653;stroke-opacity:.45;filter:url(#shadow)}
    .halo{stroke:#f4fbff;stroke-width:4;stroke-linejoin:round;paint-order:stroke}
    .rock{stroke:#6a4939;stroke-width:3;stroke-linejoin:round;paint-order:stroke;fill:#fff9e9}
    .sea{stroke:#225473;stroke-width:3;stroke-linejoin:round;paint-order:stroke;fill:#fff}
  `;

  function diagram() {
    const drawn = new Set(), placed = new Set();
    let scene = landscape();
    const layer = (id,x,y,style='light') => {
      if (nodes[id]) placed.add(id);
      if (nodes[id]) scene += group('node',id,label(id),text(x,y,label(id).toUpperCase(),'cap '+style,'start'),place===id?'selected':'');
    };
    layer('space',27,34);
    layer('air',27,87,'');
    layer('crust',29,418);
    layer('mantle',28,842);
    const context = [compound && molecules[compound].name,place && label(place),process && processName(process)].filter(Boolean);
    const banner = source+'   /   '+(context.join(' · ') || 'Material pathways');
    scene += text(900,34,banner.length>93 ? banner.slice(0,90)+'…' : banner,'soft cap');
    scene += text(1775,842,'Static model   ·   '+subset.size+' of '+operations.length+' site bindings','light small','end');

    function plaque(id,x,y,w=148) {
      placed.add(id);
      const node = nodes[id], bio = node.type === 'habitat';
      const relevant = operations.filter(op => locations(op).includes(id));
      const states = relevant.filter(op => subset.has(op));
      const ports = new Set((states.length ? states:relevant).flatMap(op=>chemicals(op,id)));
      const dots = Object.keys(molecules).filter(k=>ports.has(k));
      const info = node.bottomMetres != null ? Math.round(node.topMetres)+'–'+Math.round(node.bottomMetres)+' m   ·   '+node.T+' °C' :
        bio ? node.T+' °C   ·   pH '+node.pH :
        count(unique((states.length ? states:relevant).map(o => o.process)).length,'process');
      const top = y-39;
      const n = label(id);
      let card = `<rect class="plate" x="${x-w/2}" y="${top}" width="${w}" height="78" rx="9"/>`;
      const compact = n.length*8.7 > w-11;
      const length = Math.max(5,Math.floor((w-11)/(compact?7.6:8.7)));
      card += text(x,top+22,n.length>length?n.slice(0,length-1)+'…':n,compact?'name compact':'name')+text(x,top+41,info,'sub');
      const cols = Math.ceil(dots.length / 2), step = Math.min(13,(w-17)/cols);
      for (let i=0;i<dots.length;i++) {
        const k=dots[i], selected=compound === k;
        const value = node.water?.[k];
        const r = value === undefined ? 4.5 : 1.4+3.9*Math.sqrt(value/(reference[k]||1));
        const name = molecules[k].name+(value === undefined ? '' : ' · local reference '+value);
        const dot = point(x+(i%cols-(cols-1)/2)*step,top+55+12*Math.floor(i/cols),
          selected?5.5:Math.min(r,step*.46),compound && !selected?'#dfebed':colour(k));
        card += `<g><title>${esc(name)}</title>${dot}</g>`;
      }
      scene += group('node',id,n+' · '+info+' · '+dots.map(symbol).join(', '),card,focus(states.length,place===id));
    }

    // Spatial docking points refer to layers, never individual process IDs.
    // The graph determines whether to draw anything, in which direction,
    // how many ribbons and which compounds. Undocked links stay in the index.
    function dock(a,b,x,y1,y2,tx,ty,name,style='halo',anchor='middle',width=39,across=false) {
      const paths = [...links.values()].filter(l => a.includes(l.start) && b.includes(l.end) || a.includes(l.end) && b.includes(l.start));
      const spans = new Map();
      for (const link of paths) {
        drawn.add(link.key);
        const sign = link.both ? 'both' : a.includes(link.start) ? 'down':'up';
        if (!spans.has(sign)) spans.set(sign,[]);
        spans.get(sign).push(link);
      }
      if (!paths.length) return;
      const keys = paths.map(p=>p.key).join(',');
      const spacing = width+18;
      let body = '', i=0;
      const selected = paths.some(l=>route.split(',').includes(l.key));
      const match = leg => subset.has(leg.op) && (!compound || compound === leg.compound);
      for (const [sign,list] of spans) {
        const legs = list.flatMap(l=>l.legs), hits = legs.filter(match);
        const colours = unique((hits.length?hits:legs).map(l=>l.compound)).map(colour);
        const cx = x+(i++-(spans.size-1)/2)*spacing;
        const down = sign === 'down';
        const destinations = list.map(l=>l.key);
        const tooltip = list.map(routeTitle).join(' · ')+' — '+unique(legs.map(l=>processName(l.op.process))).join(', ');
        let arrow = ribbon(cx,down?y1:y2,down?y2:y1,sign==='both',colours,width);
        if (across) arrow = `<g transform="rotate(-90 ${x} ${(y1+y2)/2})">${arrow}</g>`;
        scene += group('route',destinations.join(','),tooltip,arrow,
          focus(hits.length,destinations.some(k=>route.split(',').includes(k))));
      }
      const legs = paths.flatMap(l=>l.legs);
      const hits = legs.filter(match);
      const shown = hits.length ? hits : legs;
      const ids = unique(shown.map(l=>l.op.process)), chemicals = unique(shown.map(l=>l.compound));
      const heading = ids.length === 1 ? processName(ids[0]) : name;
      let sub = chemicals.length <= 3 && chemicals.map(symbol).join(' ').length < 18 ?
        chemicals.map(symbol).join(' · ') : count(chemicals.length,'compound');
      if (ids.length===1 && chemicals.length===1 && shown[0].op.molYear !== undefined) {
        const annual = Number((shown[0].op.molYear/1e12).toPrecision(3));
        sub += ' · '+annual+' Tmol/yr ref.';
      }
      if (tx != null) {
        const short = heading.length>22 ? heading.slice(0,21)+'…':heading;
        body += `<g opacity="${hits.length?1:.27}">${text(tx,ty,short,'name '+style,anchor)}${text(tx,ty+20,sub,'small '+style,anchor)}</g>`;
      }
      if (body) scene += group('route',keys,heading+' · '+chemicals.map(symbol).join(', '),body,selected?'selected':'');
    }

    dock(['air'],['mantle'],104,148,220,98,112,'Volcanism');
    dock(['air'],['crust'],223,184,350,288,142,'Weathering and gases','halo','middle',31);
    dock(['space'],['air'],1655,14,129,1610,91,'Escape','halo','end',56);
    dock(['crust'],['mantle'],234,685,822,281,733,'Subduction','rock','start',48);
    const tile = (left,right,n,i) => left+(i+.5)*(right-left)/n;
    const nPools = Math.min(3,inland.length);
    for (let i=0;i<nPools;i++) {
      const id = inland[i], x=tile(272,709,nPools,i), w=437/nPools-8;
      scene += `<path d="M${x-w/2} 335h${w}l-7 123h${14-w}Z" fill="url(#lake)" stroke="#815c42" stroke-width="3"/>
        <path d="M${x-w/2} 335h${w}" stroke="#ecfdfb" stroke-width="4"/>`;
      plaque(id,x,396,w-9);
      dock(['air'],[id],x,227,332,null,null,'Air and pools','halo','middle',28);
      dock([id],['crust'],x,461,541,null,null,'Pool sediment','rock','middle',34);
    }
    const pools = links => links.some(l => inland.includes(l.start)||inland.includes(l.end));
    if (pools([...links.values()].filter(l=>l.start==='air'||l.end==='air')))
      scene+=text(490,197,'Air and inland waters','name halo');
    if (pools([...links.values()].filter(l=>l.start==='crust'||l.end==='crust')))
      scene+=text(490,569,'Pool sediments','name rock');

    plaque('air',799,121,190);
    const photo = operations.filter(o=>o.reads?.includes('uv'));
    if (photo.length) {
      const n = unique(photo.map(o=>o.process)).length;
      const sky = text(1046,117,'O₂   ⇌   O₃','name halo','start')+
        text(1046,141,'UV enters '+n+' rate '+(n===1?'law':'laws'),'small halo','start')+
        `<path d="M1025 145q-12 -19 0 -37m-8 40q-16 -21 0 -43m-8 46q-20 -23 0 -49" fill="none" stroke="#397696" stroke-width="2"/>`;
      scene += group('route','uv','Inspect UV-dependent processes',sky,focus(photo.some(o=>subset.has(o)),route==='uv'));
    }
    dock(['air'],['@surface'],920,233,335,920,192,'Air and seawater');
    dock(['air'],['@deep',...column],1364,227,336,1364,187,'Deep exchange','halo','middle',27);
    dock(['@surface'],[column[0]],1440,358,438,1478,392,'Ocean mixing','sea','start',40);

    const shelf = surface.filter(k => !nodes[k].climate.underIce), ice=surface.filter(k => nodes[k].climate.underIce);
    const coast = shelf.slice(0,3), offshore = shelf.slice(3,4);
    for (const [ids,left,right] of [[coast,730,1210],[offshore,1212,1408],[ice.slice(0,1),1615,1800]]) {
      ids.forEach((k,i) => {
        const x = tile(left,right,ids.length,i), w = Math.min(165,(right-left)/ids.length-8);
        if (nodes[k].climate.underIce) scene+=`<path d="M${x-w/2} 335l20 -9 52 2 34 -9 42 9 26 5 -18 17 -101 6 -42 -8Z" fill="#f5fdff" stroke="#b4d8e2" stroke-width="2"/>`;
        plaque(k,x,407,w);
      });
    }
    // Lay out the column from shallow to deep. Any extra basins still
    // appear in the expansion below, with their actual transport links.
    const layers = column.slice(0,3);
    layers.forEach((k,i)=>{
      const x = tile(1122,1797,layers.length,i), gap = 675/layers.length;
      plaque(k,x,498,182);
      if (i) dock([layers[i-1]],[k],x-gap/2,480,516,null,null,'Mixing','sea','middle',19,true);
      if (k === column.at(-1)) dock([k],['@deep'],x,539,552,null,null,'Bottom mixing','sea','middle',18);
    });
    // Keep the chimneys over the ridge even when a mod appends a mud basin.
    const deep = floor.slice(0,4).sort((a,b)=>Number(!!nodes[a].vent)-Number(!!nodes[b].vent));
    deep.forEach((k,i)=>{
      const x = tile(1180,1796,deep.length,i);
      if (nodes[k].vent) scene+=chimney(x,712,nodes[k].vent);
      plaque(k,x,593,Math.min(157,616/deep.length-6));
      scene+=`<path d="M${x} 633v${nodes[k].vent?26:59}" stroke="#d3e6ed" fill="none" stroke-width="1.6"/><circle cx="${x}" cy="${nodes[k].vent?659:692}" r="3.5" fill="#f6ffff"/>`;
    });
    dock([...column,'@surface'],['crust'],863,491,620,863,651,'Rock and ocean','rock','middle',47);
    dock(['sea'],['mantle'],1100,513,808,1050,708,'Mantle supply','rock','end',45);
    dock(['@deep'],['crust'],1420,711,797,1362,756,'Seafloor exchange','rock','end',32);
    dock(['@deep'],['mantle'],1733,704,821,1689,746,'Deep inputs','rock','end',35);
    if (nodes.crust) plaque('crust',222,605,180);
    if (nodes.water) plaque('water',534,689,175);
    if (nodes.mantle) plaque('mantle',788,763,181);
    // Extra basins and new connections do not require a change to the
    // landscape. Extend the drawing when the physical slots are full.
    const other = places.filter(id=>!placed.has(id));
    other.forEach((id,i)=>plaque(id,110+i%9*197,920+Math.floor(i/9)*98,180));
    let height = 860+Math.ceil(other.length/9)*104;
    const extra = [...links.values()].filter(l=>!drawn.has(l.key) && ![l.start,l.end].includes('water'));
    extra.forEach((l,i)=>{
      const x=224+i%4*450, y=height+34+Math.floor(i/4)*66;
      const names = unique(l.legs.map(t=>t.compound));
      const body = text(x,y,routeTitle(l),'name light')+names.map((k,j)=>
        point(x+(j-(names.length-1)/2)*13,y+16,5,colour(k))).join('');
      scene += group('route',l.key,routeTitle(l),body,focus(l.legs.some(t=>subset.has(t.op)),route===l.key));
    });
    height+=Math.ceil(extra.length/4)*66;
    $('section').innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="${height}" viewBox="0 0 1800 ${height}" role="group" aria-label="Planetary reservoirs and material pathways"><style>${svgStyles}</style>${scene}</svg>`;
    return drawn;
  }

  const term = (k,n=1) => {
    const { name, as } = molecules[k];
    const tooltip = as ? name+' (as '+as+')' : name;
    return `<span class="term" title="${esc(tooltip)}"><i class="dot" style="background:${colour(k)}"></i>${n===1?'':n+' '}${esc(symbol(k))}</span>`;
  };
  function equation(op) {
    if (op.terms) {
      const side = sign => op.terms.filter(t => sign*t.n>0).map(t=>term(t.compound,Math.abs(t.n))).join(' + ');
      return side(-1)+' → '+side(1);
    }
    if (op.call) return 'JavaScript · <code>'+esc(op.call)+'(planet, site)</code>';
    const compounds = active(op).map(c=>c.compound);
    return compounds.map(k=>term(k)).join(' &nbsp; ') || 'No open channels';
  }

  function properties(table) {
    return Object.entries(table).map(([k,v]) =>
      `<div class="row"><b>${esc(k)}</b><code>${esc(typeof v==='object'?JSON.stringify(v):v)}</code></div>`).join('');
  }
  function describe(op) {
    if (op.call) return 'Cells return growth, death, uptake and release at runtime. These quantities depend on the living populations.';
    if (op.terms) return op.terms.map(t => {
      const at = '<code>'+esc(t.path)+'</code>';
      const atom = t.retained ? ' (tracks '+esc(t.retained)+' only)' : '';
      return (t.n<0 ? at+' → reaction' : 'reaction → '+at)+' &nbsp; '+term(t.compound, Math.abs(t.n))+atom;
    }).join('<br>');
    return active(op).map(c => esc(op.from)+(op.kind==='exchange'?' ↔ ':' → ')+esc(c.to ?? op.to)+
      ' &nbsp; '+term(c.compound)+(c.law ? ' &nbsp; '+esc(c.law)+' · <code>'+esc(c.perStep)+'</code>':'')).join('<br>') || 'Closed at this site';
  }
  function details(id,list) {
    const def=processes[id], op=list[0], rate=def.rate;
    const reads = unique(list.flatMap(o=>o.reads??[]));
    const kinetics = unique(list.flatMap(o=>o.kinetics??[]));
    const gradient = list.some(o=>o.kind==='exchange');
    const selectors = def.sites ? def.sites.join(', ') : def.from+' → '+def.to;
    const places = unique(list.map(o=>o.site));
    const summary = def.sites ? (places.length===1 ? label(places[0]) : count(places.length,'site')) : selectors;
    const variants = unique(list.map(o=>o.id)).map(key=>list.find(o=>o.id===key));
    const preview = variants.length>1 ? count(variants.length,op.terms?'balanced reaction':'component') :
      gradient && places.length>1 ? count(unique(list.flatMap(o=>chemicals(o))).length,'exchange channel') : equation(op);
    const rateRows = {...rate};
    if (def.phase) rateRows['Transported fraction'] = def.phase;
    if (def.weights) rateRows['Area weights'] = def.weights;
    if (gradient) delete rateRows.overrides;
    const extras = Object.fromEntries(kinetics.map(k=>[k,graph.kinetics[k]]));
    for (const k of [...reads]) if (graph.skyReads[k]) {
      extras[k] = graph.photochemistry[k];
      reads.push(...graph.skyReads[k]);
    }
    for (const key of unique(reads)) if (Object.hasOwn(constants,key)) extras[key]=constants[key];
    if (reads.includes('ventFlow')) extras.ventFlow=graph.ocean.ventKgYear;
    if (variants.length===1 && op.molYear !== undefined && op.molYear !== rate.molYear) extras['Reference mol/yr']=op.molYear;
    const locations = list.map(o=>`<div class="row"><b>${esc(label(o.site))}${o.basis?'<small>basis · '+esc(symbol(o.basis))+'</small>':''}</b><div>${describe(o)}</div></div>`);
    return `<details ${process===id?'open':''}>
      <summary><b>${esc(processName(id))}<small>${esc(summary)}</small></b>
      <span class="equation">${preview}</span><span class="law">${esc(title(rate.type))}</span></summary>
      <div class="body">
      <p><code>processes.${esc(id)}</code> &nbsp; · &nbsp; ${esc(selectors)}</p>
      ${variants.length>1 && op.terms ? variants.map(o=>'<p class="equation">'+equation(o)+'</p>').join(''):''}
      ${properties(rateRows)}${properties(extras)}
      ${reads.length?properties({'Rate inputs':unique(reads).join(', ')}):''}
      ${locations.join('')}
      <details><summary>Source definition</summary><code>${esc(JSON.stringify(def,null,2))}</code></details>
      </div></details>`;
  }

  const routeTitle = l => label(l.start)+(l.both ? ' ↔ ':' → ')+label(l.end);
  function render() {
    [compound,place,process] = filters.map(f=>$(f).value);
    const keys = route ? route.split(',') : [];
    const routes = keys.map(k => links.get(k)).filter(Boolean);
    const onRoute = new Set(routes.flatMap(l=>l.legs.map(t=>t.op)));
    const matches = op => (!compound || chemicals(op).includes(compound)) &&
      (!place || locations(op).includes(place) && (!compound || chemicals(op,place).includes(compound))) && (!process || op.process===process) &&
      (!route || (route==='uv' ? op.reads?.includes('uv') : onRoute.has(op)));
    subset = new Set(operations.filter(matches));
    const drawn = diagram();
    const groups = new Map();
    for (const op of subset) {
      if (!groups.has(op.process)) groups.set(op.process,[]);
      groups.get(op.process).push(op);
    }
    const selected = [process && processName(process), place && label(place), compound && molecules[compound].name,
      route==='uv' && 'Ultraviolet light',...routes.map(routeTitle)].filter(Boolean);
    $('selection').textContent = selected.length ? selected.join(' · ') : 'All processes';
    let intro = `<p>${groups.size} ${groups.size===1?'process':'processes'} across ${count(subset.size,'site binding')}. Expand a row for its rate law and material routes.</p>`;
    if (place) intro += `<details><summary>${esc(label(place))} · reference settings</summary>${properties(nodes[place])}</details>`;
    if (route==='uv') intro+=properties({incidentUV:graph.history.incidentUV,...graph.photochemistry});
    if (!selected.length) intro+=`<p>Each stripe or dot represents a compound. Larger habitat dots indicate higher reference levels of that compound across habitats. Hover for values. Solvent and local reactions appear below. Cells exchange material at runtime.</p>`;
    $('summary').innerHTML=intro;
    const extra = [...links.values()].filter(l=>!drawn.has(l.key) && l.legs.some(t=>subset.has(t.op)));
    $('routes').innerHTML=extra.map(l=>`<button data-route="${esc(l.key)}" class="${keys.includes(l.key)?'chosen':''}">${esc(routeTitle(l))}</button>`).join('');
    $('processes').innerHTML=[...groups].map(([id,list])=>details(id,list)).join('') || '<p class="body">No matching processes. Reset the filters to see the whole planet.</p>';
  }

  function reset() {
    for (const id of filters) $(id).value='';
    route='';
  }
  for (const id of filters) $(id).onchange=()=>{ route=''; render(); };
  $('reset').onclick=()=>{ reset(); render(); };
  function inspect(event) {
    const control = event.target.closest('[data-route],[data-node]');
    if (!control) return;
    reset();
    if (control.dataset.node) $('place').value=control.dataset.node;
    else route=control.dataset.route;
    render();
    $('inspector').scrollIntoView({block:'start'});
    $('back').focus({preventScroll:true});
  }
  $('section').onclick=inspect;
  $('routes').onclick=inspect;
  $('section').onkeydown=event=>{
    if (event.key===' '||event.key==='Enter') { event.preventDefault(); inspect(event); }
  };
  function save(ext,type,contents) {
    const link=document.createElement('a');
    link.download='geology'+(modName?'-'+modName:'')+'.'+ext;
    link.href=URL.createObjectURL(new Blob([contents],{type}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  $('json').onclick=()=>save('json','application/json',JSON.stringify(graph,null,2));
  $('svg').onclick=()=>save('svg','image/svg+xml',new XMLSerializer().serializeToString($('section').firstElementChild));
  render();
}

load().then(viewer).catch(e=>{
  $('error').hidden=false;
  $('error').textContent='Could not draw the geology map. '+e.message;
  console.error(e);
});
