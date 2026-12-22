// Build the S30 field guide from matched Chrome captures. No network or runtime dependencies.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { courtsNear } from '../src/core/sky-courts.ts'
import { worldgen } from '../src/core/config.ts'
import { skyLinksNear, connection } from '../src/core/sky-links.ts'
import { carProgress } from '../src/core/port-transit.ts'
const c = courtsNear(0, 80, 1)[0]
const lines = c.lines
// Plot the actual terminals and the next liner in either direction, including
// departures that continue outside the map. All measurements are in metres.
const extent = 2000
const number = (value) => +value.toFixed(1)
const locate = (c) => c.x + '/' + number(c.z)
const network = courtsNear(0, 0, extent)
  .filter((c) => Math.abs(c.x) <= extent && Math.abs(c.z) <= extent)
  .map((c) => {
    const links = skyLinksNear(c.x, c.z)
    const door = c.lines.find((l) => l.kind === 'Street lift')
    const routes = [-1, 1].map((side) => {
      const route = connection(links, c, side)
      if (!route) return
      const to = side === 1 ? route.south : route.north
      const line = route.lines[0]
      return {
        id: locate(to),
        name: to.name,
        z: number(to.z),
        floor: to.upper / worldgen.facades.floor_height,
        seconds: line.ride,
      }
    })
    return {
      id: locate(c),
      name: c.name,
      x: c.x,
      z: number(c.z),
      door: [number(door.x), number(door.z - door.length / 2 - 1.5)],
      levels: [c.market, c.middle, c.upper]
        .filter(Boolean)
        .map((y) => y / worldgen.facades.floor_height),
      local: c.lines[0].kind,
      routes,
    }
  })
const tint = { 'Sky Court': '#90dfca', 'Crescent Junction': '#ffca81', 'The Underpass': '#c3b0fc' }
const percent = (value) => 50 + (value * 46) / extent
const railMap = network
  .flatMap((c) =>
    c.routes.map((r) =>
      r
        ? '<line x1="' +
          percent(c.x) +
          '%" y1="' +
          percent(c.z) +
          '%" x2="' +
          percent(c.x) +
          '%" y2="' +
          percent(r.z) +
          '%"/>'
        : '',
    ),
  )
  .join('')
const stations = network
  .map(
    (c, index) =>
      '<button data-idx="' +
      index +
      '" aria-label="' +
      c.name +
      ' at ' +
      c.x +
      ', ' +
      c.z +
      '" style="left:' +
      percent(c.x) +
      '%;top:' +
      percent(c.z) +
      '%;--dot:' +
      tint[c.name] +
      '"></button>',
  )
  .join('')

const gallery = [
  [
    'row',
    'Lantern Row',
    'Sky Court',
    'L19',
    'Walk beneath six shop awnings on a residential bridge. The open lane connects both lift halls, with room to step into the shops.',
  ],
  [
    'approach',
    'A door on the boulevard',
    'Sky Court',
    'Street',
    'Look for the illuminated S30 sign on the west pavement. The street car rises to the market while low taxis pass under the vault.',
  ],
  [
    'arch',
    'Beneath the vault',
    'Architecture',
    'Street',
    'A pair of stone arches brings the station down to the scale of the avenue. The open carriageway still runs through the middle.',
  ],
  [
    'boulevard',
    'The ribs below',
    'Architecture',
    '17 m',
    'The shallow arch carries a public square and the rail terminal. The bronze ribs trace its underside.',
  ],
  [
    'market',
    'The west walk',
    'Sky Court',
    'L08',
    'Walk to the opposite market if you miss the tram. The lane runs alongside the suspended line.',
  ],
  [
    'arcade',
    'Late shift',
    'Street life',
    'L08',
    'Florists, tea and books share the same stall footprint. Hanging lanterns, stock and a sheltered queue face the walking route.',
  ],
  [
    'arrival',
    'Last call',
    'Transit',
    'L08',
    'The three-car night tram has a continuous floor. Walk in through the end when the barrier opens.',
  ],
  [
    'trams',
    'Under the beam',
    'Transit',
    'L08',
    'Running lights pick out the length of the train. Bogies wrap around the underside of the beam.',
  ],
  [
    'ride',
    'The saloon',
    'Transit',
    'L08',
    'Bench seating, brass fittings and pendant lights frame a view through all three cars.',
  ],
  [
    'funicular',
    'Across the atrium',
    'Transit',
    'L08–19',
    'The incline rises from North Arcade to Lantern Row. Its floor stays level while the cabin climbs across the boulevard.',
  ],
  [
    'shop',
    'Greenhouse window',
    'Street life',
    'L19',
    'The counters sit behind a colonnade. Step through the opening to inspect rows of potted flowers and shelves of tea.',
  ],
  [
    'stack',
    'A second address',
    'Architecture',
    'L19',
    'Homes above and below, a covered frontage and a pedestrian lane. The original street remains open far below.',
  ],
  [
    'common',
    'The high common',
    'Street life',
    'L30',
    'Take a seat beside the raised beds with X. The path along the east side stays clear for passengers.',
  ],
  [
    'gardens',
    'The garden walk',
    'Sky Court',
    'L30',
    'Cross from one lift hall to the other, passing the public orchard at the middle of the span.',
  ],
  [
    'runway',
    'Departures',
    'Transit',
    'L30',
    'The outward-facing gates at the garden stops connect to other districts on the same boulevard. A closed rail protects unserved edges.',
  ],
  [
    'liner',
    'Between districts',
    'Transit',
    'L30',
    'A two-car sky liner crosses into the next neighborhood. Its timetable depends on the distance and climb between its stops.',
  ],
  [
    'cabin',
    'Above the rooftops',
    'Transit',
    'L30',
    'Look out from a moving cabin as the next station streams into view. The liner uses the same clock as its safety bars.',
  ],
  [
    'crescent',
    'Crescent Junction',
    'Architecture',
    '39 m',
    'Two curved ribs embrace the station along the street. Find this example near X 960, Z 400.',
  ],
  [
    'comet',
    'The Comet',
    'Transit',
    'L08',
    'Crescent Junction runs a short local car with a compact suspension and its own interior lighting.',
  ],
  [
    'gate',
    'The Underpass',
    'Architecture',
    '28 m',
    'A narrow opening and inhabited crosspiece frame the tram at X 640, Z 80. The station shares a street with shops and traffic.',
  ],
]
const image = (name) =>
  'data:image/jpeg;base64,' + readFileSync('artifacts/court-' + name + '.jpg').toString('base64')
const entries = gallery.map(([key, title, group, floor, body]) => ({
  key,
  title,
  group,
  floor,
  body,
  after: image(key),
  before: image('before-' + key),
}))
const study = existsSync('artifacts/sky-court-atrium.html')
const movie = existsSync('artifacts/court-ride.mp4')
const doc = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23151b29'/%3E%3Ccircle cx='16' cy='16' r='11' fill='none' stroke='%2390dfca' stroke-width='4'/%3E%3C/svg%3E">
<title>Nightwalk — Sky Court</title><style>
*{box-sizing:border-box}html{background:#0b0f1b;color:#f5efe5;font-family:Segoe UI,system-ui,sans-serif;scroll-behavior:smooth;--honey:#ffca81;--mint:#90dfca;--muted:#a5adc4;--line:#31394c}body{max-width:1490px;margin:auto;padding:0 4vw 48px}header,.row,.tabs,nav,.legend{display:flex;align-items:center;gap:14px;flex-wrap:wrap}header{justify-content:space-between;padding:27px 0;border-bottom:1px solid var(--line)}label,.mono,header,b,small{font:600 12px/1.35 Consolas,monospace;letter-spacing:.13em;text-transform:uppercase}a{color:inherit;text-decoration:none}a:hover{color:var(--honey)}nav{gap:26px;color:var(--muted)}.chip{background:var(--mint);color:#0a2528;padding:5px 9px;border-radius:4px;letter-spacing:.06em}h1,h2,h3,p{margin:0}h1{font:400 clamp(58px,7vw,114px)/1 Georgia,serif;letter-spacing:-.06em}h2{font:400 clamp(37px,3.8vw,60px)/1.07 Georgia;letter-spacing:-.04em}h3{font:400 27px/1.16 Georgia}p{color:#c0c6d6;line-height:1.55;font-size:16px}.heading{display:flex;justify-content:space-between;align-items:end;gap:28px;flex-wrap:wrap;padding:40px 0 25px}.heading p{max-width:460px}b,.mono{color:var(--honey)}small{color:var(--muted)}.shot{position:relative;overflow:hidden;background:#121b2c;aspect-ratio:1.6;border-radius:9px}.shot img,video{width:100%;display:block}.shot img{position:absolute;inset:0}.shot input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:ew-resize}.shot:focus-within{outline:2px solid var(--mint)}#rule{position:absolute;height:100%;width:2px;background:#ffe9bc;top:0;pointer-events:none}#rule:after{content:'↔';position:absolute;top:50%;transform:translate(-50%,-50%);background:#ffe9bc;color:#142334;border-radius:50%;padding:6px 9px}.caption{position:absolute;top:15px;left:15px;background:#0a1020da;color:white;padding:8px;pointer-events:none}.right{left:auto;right:15px}button{font:inherit;cursor:pointer;background:transparent;color:inherit;border:1px solid var(--line);border-radius:5px;padding:9px 14px}button:hover,button[aria-pressed=true]{color:var(--mint);border-color:var(--mint)}.viewer{display:grid;grid-template-columns:2.55fr 1fr;gap:3vw;align-items:center}.notes{display:grid;gap:18px}.notes h2{font-size:clamp(34px,3.1vw,55px)}.tabs{margin:25px 0 16px;gap:9px}.thumbs{display:grid;grid-template-columns:repeat(5,1fr);gap:14px}.thumbs button{padding:0 0 12px;text-align:left;overflow:hidden;font-size:14px}.thumbs img{width:100%;margin-bottom:10px;display:block}.thumbs span{padding:0 10px}.section{border-top:1px solid var(--line);margin-top:48px}.map{background:linear-gradient(145deg,#161f35,#0f1629);border-radius:9px;padding:2vw;position:relative}.map svg{width:100%;display:block}.legend{gap:24px;color:var(--muted);font-size:14px}.legend input{flex:1;accent-color:var(--mint)}.instructions{display:grid;grid-template-columns:1fr 1fr;gap:3vw;align-items:center}.instructions img,video{border-radius:8px;width:100%}.steps{display:grid;gap:22px}.steps p{margin-top:6px}kbd{font:600 13px Consolas;color:var(--mint);border:1px solid #485b6d;border-radius:4px;padding:3px 6px}footer{margin-top:36px;color:var(--muted);font-size:13px}
@media(max-width:850px){.viewer,.instructions{grid-template-columns:1fr}.thumbs{grid-template-columns:repeat(3,1fr)}.notes{gap:10px}.heading{gap:14px}.thumbs button{font-size:12px}.map{overflow:auto}.map svg{min-width:650px}.legend{gap:9px}.tabs button{padding:6px 9px;font-size:14px}}
@media(max-width:510px){.thumbs{grid-template-columns:repeat(2,1fr)}header{gap:20px}.caption{font-size:10px;padding:5px;top:6px}.row{gap:7px}.heading{padding-top:27px}}
.atlas{position:relative;aspect-ratio:1;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:linear-gradient(#1e2b3f 1px,transparent 1px),linear-gradient(90deg,#1e2b3f 1px,transparent 1px),#101828;background-size:7.36% 7.36%;background-position:center}
.atlas svg{position:absolute}.atlas small{position:absolute;top:7px;left:8px;pointer-events:none}
.atlas button{position:absolute;padding:0;width:clamp(10px,1vw,15px);aspect-ratio:1;border-radius:50%;border:2px solid #101828;background:var(--dot);transform:translate(-50%,-50%)}
.atlas button:hover,.atlas button[aria-pressed=true]{outline:2px solid white;outline-offset:2px;z-index:1}
#place h3{margin-top:9px}#connections{gap:10px}#connections button{text-align:left}
</style>
<header><div class="row"><span class="chip">S30</span>Nightwalk &nbsp; / &nbsp; Field guide</div><nav><a href="#views">Views</a><a href="#route">Route</a><a href="#districts">Map</a><a href="#visit">Visit</a>${study ? '<a href="sky-court-atrium.html">Art pass</a>' : ''}${movie ? '<a href="#film">Ride film</a>' : ''}</nav></header>
<main><div class="heading" id="views"><h1>Sky Court</h1><p>The 30th floor is another neighborhood’s ground level. Follow the public streets from the boulevard to the roof gardens and across to the next district.</p></div>
<div class="viewer">
<div class="shot"><img id="old" alt="Original boulevard"><img id="current" alt="Current game"><span class="caption mono" id="oldlabel">Before</span><span class="caption right mono" id="newlabel">S30</span><div id="rule"></div><input id="wipe" aria-label="Compare previous and current city" type="range" min="0" max="100" value="0"></div>
<div class="notes"><b id="which"></b><h2 id="title"></h2><p id="description"></p><div class="row"><button id="prev" aria-label="Previous view">←</button><button id="compare">Compare</button><button id="next" aria-label="Next view">→</button></div><small>Drag the image to compare</small></div>
</div><div class="tabs" id="filters"></div><div class="thumbs" id="grid"></div>
<section class="section" id="route"><div class="heading"><h2>One block, four streets</h2><p>Scrub the timetable to see the cars move. This section follows the first Sky Court at X 0, Z 80. The platforms line up vertically for clarity.</p></div>
<div class="map"><svg viewBox="0 0 980 420" role="img" aria-label="Section showing four streets and their connecting services">
<g fill="#28334b"><rect x="234" y="34" width="112" height="336"/><rect x="792" y="34" width="112" height="336"/></g>
<g stroke="#53627a" stroke-dasharray="3 7"><path d="M0 67H960 M0 174H960 M0 281H960 M0 370H960"/></g>
<g fill="#d7dee8" font-family="Segoe UI, sans-serif" font-size="18"><text x="0" y="58">30 · High gardens</text><text x="0" y="165">19 · Lantern Row</text><text x="0" y="272">08 · Market</text><text x="0" y="360">00 · Boulevard</text></g>
<g fill="#91a2bc" font-family="monospace" font-size="14"><text x="0" y="89">112.50 M</text><text x="0" y="196">71.25 M</text><text x="0" y="303">30.00 M</text><text x="238" y="22">NORTH</text><text x="796" y="22">SOUTH</text><text x="485" y="24">LINERS AT BOTH ENDS</text></g>
<g stroke="#8291a7" stroke-width="5"><path d="M218 67H920 M218 174H920 M218 281H920 M218 370H920"/></g>
<g stroke="#91dec9" stroke-width="2" fill="none"><path d="M265 370V281 M836 370V281 M313 281V67 M884 281V67 M265 174V67 M836 174V67"/></g>
<g stroke="#ffc378" stroke-width="2" fill="none"><path d="M361 268H780 M361 268L780 161"/></g>
<g font-family="Segoe UI,sans-serif" fill="#ffcc84" font-size="15"><text x="525" y="250">Night tram</text><text x="440" y="226" transform="rotate(-14 440 226)">Incline</text></g>
<g fill="#98dece" font-family="Segoe UI,sans-serif" font-size="15"><text x="355" y="119">Local lift</text><text x="700" y="119">Sky lift</text><text x="523" y="330">Street lifts</text></g>
<g id="markers" stroke-width="2" stroke="#151b29"></g></svg>
<div class="legend"><button id="play">Play</button><input id="clock" aria-label="Timetable in simulation seconds" type="range" min="0" max="40" step=".1" value="21"><output id="seconds"></output><span>6 s at each stop</span></div></div></section>
<section class="section" id="districts"><div class="heading"><h2>Above the avenues</h2><p>Select one of ${network.length} districts within the central four kilometres. Each line connects two roof gardens. Follow a destination to change districts.</p></div>
<div class="instructions"><div class="atlas"><svg aria-hidden="true" width="100%" height="100%"><g stroke="#72869a" stroke-width="2">${railMap}</g></svg>${stations}<small>↑ N</small></div>
<div class="steps"><div class="legend">${Object.entries(tint)
  .map(([name, value]) => '<span style="color:' + value + '">● ' + name + '</span>')
  .join('')}</div>
<div id="place" aria-live="polite"></div><div class="steps" id="connections"></div>
<p>Enter from the west pavement at the northern stop. A line that runs off the map continues to a district beyond this area. Travel times exclude waiting.</p>
<button id="home">Return to the first Sky Court</button></div></div></section>
<section class="section" id="visit"><div class="heading"><h2>Start on foot</h2><small>Explorer · Default seed 12345</small></div>
<div class="instructions"><img alt="S30 guide at spawn" src="${image('guide')}"><div class="steps">
<div><b>01 &nbsp; Find the west pavement</b><p>Hold <kbd>Shift</kbd> and tap <kbd>T</kbd> until S30 appears. Follow the arrow to X −11.2, Z 20.2. Face south toward the Market sign.</p></div>
<div><b>02 &nbsp; Walk through the gate</b><p>Wait for the bar to open. Step into the car, release movement and read the countdown. At the market, exit toward the shops. The suspended train boards in the center.</p></div>
<div><b>03 &nbsp; Climb via Lantern Row</b><p>At North Arcade, take the incline just east of the tram. At the opposite end cross west to the local lift. From either market you can also take the eastern lift straight up.</p></div>
<div><b>04 &nbsp; Catch the liner</b><p>At the gardens use <kbd>X</kbd> beside a bench. The S30 liner signs mark the outward-facing gates. Take the southern departure to the court at Z 400.</p></div>
</div></div></section>
${movie ? '<section class="section" id="film"><div class="heading"><h2>The ride upstairs</h2><p>77 seconds of in-game footage from one continuous walk and ride. The edit skips waits and parts of the walk. Silent, 20 frames per second.</p></div><video controls playsinline preload="metadata" poster="' + image('runway') + '" src="court-ride.mp4"></video></section>' : ''}
</main><footer>Nightwalk &nbsp; / &nbsp; S30 &nbsp; · &nbsp; Chrome, 1120 × 700, Default, wet reflections. Before and after use the same camera and clock with the inland districts switched off and on. Images show the game.</footer>
<script>
const data=${JSON.stringify(entries)}
const $=id=>document.getElementById(id)
const network=${JSON.stringify(network)}
const dots=document.querySelectorAll('.atlas button')
function showStation(index){
const point=network[index]
dots.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)))
$('place').innerHTML='<b>X '+point.x+' &nbsp; Z '+point.z+'</b><h3>'+point.name+'</h3><p>Entrance &nbsp; X '+point.door[0]+' &nbsp; Z '+point.door[1]+'<br>'+point.local+' &nbsp; · &nbsp; L'+point.levels.join(' / L')+'</p>'
$('connections').replaceChildren()
point.routes.forEach((r,side)=>{
const next=r?network.findIndex(p=>p.id===r.id):-1
const button=document.createElement(next<0?'span':'button')
button.textContent=(side?'↓ South':'↑ North')+'  ·  '+(r?r.name+'  L'+r.floor+'  ·  '+r.seconds+' s'+(next<0?'  ·  Z '+r.z:''):'Terminus')
if(next>=0)button.onclick=()=>showStation(next)
$('connections').append(button)
})
}
dots.forEach((b,i)=>b.onclick=()=>showStation(i))
$('home').onclick=()=>showStation(network.findIndex(p=>p.id==='${locate(c)}'))
$('home').click()
let index=0,group='All'
const options=['All',...new Set(data.map(v=>v.group))]
function wipe(){
const value=+$('wipe').value
$('current').style.clipPath='inset(0 0 0 '+value+'%)'
$('rule').style.left=value+'%'
$('oldlabel').hidden=value<16
$('newlabel').hidden=value>84
$('rule').hidden=!value||value===100
$('compare').textContent=value?'Full view':'Compare'
}
function select(i){
index=i
const v=data[i]
$('current').src=v.after
$('old').src=v.before
$('title').textContent=v.title
$('which').textContent=String(i+1).padStart(2,'0')+' / '+data.length+'   ·   '+v.floor
$('description').textContent=v.body
$('wipe').value=0
wipe()
for(const b of $('grid').children)b.setAttribute('aria-pressed',String(+b.dataset.i===i))
}
function move(step){
let i=index
do{i=(i+step+data.length)%data.length}while(group!=='All'&&data[i].group!==group)
select(i)
}
function filter(g){
group=g
$('grid').replaceChildren()
for(const b of $('filters').children)b.setAttribute('aria-pressed',String(b.textContent===g))
data.forEach((v,i)=>{
if(g!=='All'&&v.group!==g)return
const b=document.createElement('button')
b.dataset.i=i
const img=new Image()
img.src=v.after
img.alt=''
const text=document.createElement('span')
text.textContent=v.title
b.append(img,text)
b.onclick=()=>{select(i);$('views').scrollIntoView()}
$('grid').append(b)
})
select(+$('grid').firstChild.dataset.i)
}
for(const g of options){
const b=document.createElement('button')
b.textContent=g;b.onclick=()=>filter(g)
$('filters').append(b)
}
$('wipe').oninput=wipe
$('compare').onclick=()=>{$('wipe').value=+$('wipe').value?0:50;wipe()}
$('prev').onclick=()=>move(-1)
$('next').onclick=()=>move(1)
document.onkeydown=e=>{
if(e.target.matches('input,video'))return
if(e.key==='ArrowRight')move(1)
if(e.key==='ArrowLeft')move(-1)
}
filter('All')
const tracks=[[780,268,361,268],[265,370,265,281],[313,281,313,67],[836,370,836,281],[884,281,884,67],[361,268,780,161],[265,174,265,67],[836,174,836,67]]
const schedule=${JSON.stringify(Array.from({ length: 401 }, (_, i) => lines.slice(0, 8).map((l) => +carProgress(i / 10 + l.phase).toFixed(4))))}
function draw(){
const t=+$('clock').value
$('seconds').textContent=t.toFixed(1)+' s'
$('markers').innerHTML=tracks.map(([x,y,a,b],i)=>{
const p=schedule[Math.round(t*10)][i]
return '<rect width="22" height="12" rx="4" x="'+(x+(a-x)*p-11)+'" y="'+(y+(b-y)*p-6)+'" fill="'+(i===0||i===5?'#ffc378':'#91dec9')+'"/>'
}).join('')
}
let timer
$('clock').oninput=draw
$('play').onclick=()=>{
if(timer){clearInterval(timer);timer=null;$('play').textContent='Play'}
else{timer=setInterval(()=>{$('clock').value=(+$('clock').value+.1)%40;draw()},100);$('play').textContent='Pause'}
}
draw()
</script></html>`
writeFileSync('artifacts/sky-courts.html', doc)
