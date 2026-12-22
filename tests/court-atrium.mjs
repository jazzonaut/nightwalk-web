// Pair two exports from the same Sky Court cameras. Embed every frame for offline use.
import { readFileSync, writeFileSync } from 'node:fs'
const root = 'artifacts/'
const skyways = process.env.SKYWAYS === '1'
const avenues = [
  [
    'sweep',
    'The high bend',
    'The Underpass',
    'A two-way street curves above the market. The residential wing pulls back to give the outside lane room.',
  ],
  [
    'panorama',
    'Crossing paths',
    'Sky Court',
    'Two cars pass beneath the incline. The west gardens step down towards the road, facing a new row of lit apartments.',
  ],
  [
    'junction',
    'Headlights at the curve',
    'Crescent Junction',
    'The outer wall curves around the turn. The road narrows between two station halls.',
  ],
  [
    'tower',
    'The east wing',
    'Sky Court',
    'Planted ledges wrap the apartment bays above a covered walkway. Look across to the inclined lift.',
  ],
  [
    'sky',
    'Three streets',
    'Sky Court',
    'Look down from Lantern Row to the motor deck and the market below.',
  ],
  [
    'under',
    'The open arch',
    'The Underpass',
    'The stair-shaped stonework used to cut into the bridge. The whole approach is now open to pedestrians.',
  ],
  [
    'return',
    'The return walk',
    'The Underpass',
    'The same repair opens the opposite entrance. The station sign and market stall are visible from the bridge.',
  ],
  [
    'tunnel',
    'Late fare',
    'The Underpass',
    'The taxi follows the curve over the footbridge. A line of warm marker lights traces the parapet.',
  ],
  [
    'lift',
    'From the incline',
    'Sky Court',
    'The lift climbs alongside the new street. Windows and lanterns light the opposite facade.',
  ],
  [
    'drive',
    'Between gardens',
    'Sky Court',
    'The gentler bend here leaves clearance for the incline. Watch the centre line as it approaches the station.',
  ],
  [
    'bend',
    'At road level',
    'Crescent Junction',
    'A low view of the paving, light posts and raised kerbs.',
  ],
  [
    'street',
    'Below the road',
    'Sky Court',
    'The roadway rests on the station arch, keeping the market bridge open below.',
  ],
]
const galleries = [
  [
    'express',
    'The hanging tram',
    'L08',
    'The three-car train passes the new market windows. Bronze lamps, warm glazing and a curved windbreak frame each end.',
  ],
  [
    'grove',
    'The west facade',
    'L16',
    'Homes now fill the space below Lantern Row. The incline passes stepped terraces, with potted trees and plants spilling over the curved stone edges.',
  ],
  [
    'balconies',
    'Lantern Row',
    'L19',
    'The upper floors wrap the shop street in planted balconies. Look for deep window reveals and lit niches under each ledge.',
  ],
  [
    'galleria',
    'After hours',
    'L08',
    'A covered gallery runs along the west footbridge. Folded awnings, backlit display windows and low promenade lamps follow the pedestrian route.',
  ],
  [
    'overlook',
    'Over the avenue',
    'L13',
    'The market, its footbridge and the suspended train share the same block as the boulevard below.',
  ],
  [
    'lanterns',
    'The garden compass',
    'L30',
    'An inlaid ring marks the common between the two liner terminals. Tall lanterns rise from the planting bed so the walking lane remains clear.',
  ],
  [
    'passage',
    'Tea and paper',
    'L19',
    'Follow the lights to the south arcade. The six open shop bays still share a sheltered pavement.',
  ],
  [
    'cab',
    'The incline',
    'L15',
    'Rounded roof bands, glazed sides and an illuminated undercarriage pick out the lift against the blue walls.',
  ],
  [
    'railyard',
    'From above',
    'L11',
    'A look across the beam at the covered market and the curved garden that shelters it.',
  ],
  [
    'terrace',
    'On the corner',
    'L20',
    'The return of each balcony follows the corner of the apartment stack.',
  ],
  [
    'skywalk',
    'The transfer',
    'L16',
    'The eastern incline rises beside the residential street as the tram arrives below.',
  ],
  [
    'platform',
    'Boarding',
    'L08',
    'The windbreak withdraws at the platform. Walk aboard through the open end.',
  ],
]
const pictures = skyways ? avenues : galleries
const src = (pass, name) =>
  'data:image/jpeg;base64,' +
  readFileSync(root + 'court-' + pass + '-' + name + '.jpg').toString('base64')
const frames = pictures.map(([name, title, where, caption]) => ({
  title,
  where,
  caption,
  before: src(skyways ? 'oldway' : 'first', name),
  after: src(skyways ? 'way' : 'new', name),
}))
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<title>Sky Court · ${skyways ? 'Elevated avenues' : 'The west galleries'}</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1460px;background:#0c1120;color:#ffefdb;font:16px/1.5 system-ui,sans-serif;padding:0 4vw 4vw}header,footer,.row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}header,footer{padding:21px 0;border-bottom:1px solid #39415a}main{display:grid;grid-template-columns:1.55fr 1fr;gap:5vw;align-items:center;padding:26px 0}article{display:grid;gap:18px}h1,h2,p{margin:0}h1,h2{font:400 clamp(44px,6vw,92px)/1 Georgia;letter-spacing:-.05em}h2{font-size:clamp(29px,3vw,48px)}p{color:#c3cada}small,b,header,footer{font:600 12px/1.45 Consolas,monospace;text-transform:uppercase;letter-spacing:.11em}small,b{color:#ffd58b}header span{color:#8edfc9}button,a{color:inherit;text-decoration:none;background:transparent;border:1px solid #49546c;padding:10px 15px;border-radius:4px;cursor:pointer;font:inherit}button:hover,button:focus-visible,a:hover,.current{border-color:#ffca81;color:#ffca81}.picture{position:relative;overflow:hidden;border-radius:8px;aspect-ratio:${skyways ? '1280/820' : '1040/1120'};width:100%;max-width:${skyways ? '110vh' : '75vh'};margin:auto}.picture img,.picture input{position:absolute;inset:0;width:100%;height:100%;margin:0}.picture input{opacity:0;cursor:ew-resize}.picture:focus-within{outline:2px solid #fbd397}.picture span{position:absolute;top:15px;left:15px;background:#0c1120e0;padding:5px 10px;border-radius:3px;font-size:13px;pointer-events:none}#now{left:auto;right:15px}#rule{position:absolute;top:0;bottom:0;width:2px;pointer-events:none;background:#fff3d4}#rule:before{content:'↔';position:absolute;top:50%;transform:translate(-50%,-50%);background:#fff3d4;color:#101217;border-radius:50%;padding:5px 8px}#grid{display:grid;grid-template-columns:repeat(6,1fr);gap:12px}#grid button{padding:0 0 10px;font-size:14px;overflow:hidden}#grid img{display:block;width:100%;margin-bottom:10px}footer{border:0;color:#9daac1}hr{width:100%;border:0;border-bottom:1px solid #39415a}
@media(max-width:860px){main{grid-template-columns:1fr;gap:20px}#grid{grid-template-columns:repeat(3,1fr)}article{gap:11px}h1,hr{display:none}header{font-size:11px}button,a{padding:8px}#grid button{font-size:12px}.picture{max-width:58vh}}
</style>
<header><span>Nightwalk &nbsp; / &nbsp; S30 &nbsp; · &nbsp; Sky Court</span><div>${skyways ? 'Elevated avenues &nbsp; / &nbsp; Art study 03' : 'West galleries &nbsp; / &nbsp; Art study 02'}</div></header>
<main><div class="picture"><img id="a" alt="Earlier game"><img id="b" alt="Revised game"><div id="rule"></div><span id="then">Previous</span><span id="now">Revised</span><input aria-label="Reveal previous view" id="slider" type="range" min="0" max="100" value="0"></div>
<article><h1>Sky Court</h1><hr><small id="count"></small><h2 id="title"></h2><p id="caption"></p><div class="row"><button id="back" aria-label="Previous">←</button><button id="toggle">Compare</button><button id="next" aria-label="Next">→</button></div><small>Drag the image to compare</small></article></main>
<div id="grid"></div>
<footer>In-game views · Chrome · ${skyways ? '1280 × 820' : '1040 × 1120'} · Same camera and time · Seed 12345</footer>
<script>
const frames=${JSON.stringify(frames)},$=id=>document.getElementById(id)
let index=0
function slide(){
 const n=+$('slider').value
 $('b').style.clipPath='inset(0 0 0 '+n+'%)'
 $('rule').style.left=n+'%'
 $('then').hidden=n<25
 $('now').hidden=n>75
 $('rule').hidden=!n||n===100
 $('toggle').textContent=n?'Revised view':'Compare'
}
function select(i){
 index=(i+frames.length)%frames.length
 const f=frames[index]
 $('a').src=f.before
 $('b').src=f.after
 $('count').textContent=String(index+1).padStart(2,'0')+' / '+frames.length+' · '+f.where
 $('title').textContent=f.title
 $('caption').textContent=f.caption
 $('slider').value=0
 slide()
 Array.from($('grid').children).forEach((e,j)=>e.className=j===index?'current':'')
}
frames.forEach((f,i)=>{
 const b=document.createElement('button'),img=new Image()
 img.src=f.after
 img.alt=''
 b.append(img,f.title)
 b.onclick=()=>{select(i);window.scrollTo({top:0,behavior:'smooth'})}
 $('grid').append(b)
})
$('slider').oninput=slide
$('toggle').onclick=()=>{$('slider').value=+$('slider').value?0:50;slide()}
$('next').onclick=()=>select(index+1)
$('back').onclick=()=>select(index-1)
document.onkeydown=e=>{
 if(e.target===$('slider'))return
 if(e.key==='ArrowRight')select(index+1)
 if(e.key==='ArrowLeft')select(index-1)
}
select(0)
</script></html>`
writeFileSync(root + (skyways ? 'skyways.html' : 'sky-court-atrium.html'), html)
