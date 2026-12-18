// Standalone "South Channel" concept page (channel.html): a seeded waterfront with terraced
// towers, skywalks and a cable-stayed bridge, viewed with orbit controls over reflective water.

import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Reflector } from 'three/addons/objects/Reflector.js'

import { basin } from '../core/config.ts'
import { waterfront } from '../core/waterfront.ts'

const V = T.Vector3
const up = new V(0, 1, 0)

// Palette for the instanced blocks.
const ink = 0x171d36,
  steel = 0x313955,
  brass = 0xffb966,
  ice = 0x58ddfc,
  red = 0xf44870

// Bridge dimensions in metres.
const deckHeight = basin.deck_height,
  bridgeHalfWidth = basin.bridge_width / 2,
  riverHalfWidth = basin.river_width / 2,
  pylonHeight = basin.pylon_height
/** Half the bridge deck length, from the centre to beyond each quay. */
const bridgeHalfLength = riverHalfWidth + 2 * basin.block_depth

// Renderer, camera and controls.
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(59, 1, 0.2, 2900)
const renderer = new T.WebGLRenderer({ antialias: true })
document.body.append(renderer.domElement)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
controls.minDistance = 8
controls.maxDistance = 860
controls.maxPolarAngle = Math.PI * 0.54

// The layout seed and view are kept in the URL so a link reproduces the scene.
const params = new URLSearchParams(location.search)
const seed = Number(params.get('seed') ?? basin.seed) >>> 0
const { lots, banks, links, shore } = waterfront(seed)

setupViewButtons()
resize()
addEventListener('resize', resize)

const sky = addSky()
const water = addWater()
addRidges()

// One instanced box batch carries the masonry, windows, rails and rigging.
// Style IDs: -2 bridge deck, -1 emissive, 0 plain, 1-4 tower facades, 5 skywalk glazing.
const matrices: T.Matrix4[] = [],
  colors: T.Color[] = [],
  styles: number[] = []

addQuays()
addTowers()
addSkywalks()
addBridgeDeck()
addPylons()
addCables()
scene.add(createBlocks())

renderer.setAnimationLoop((ms) => {
  controls.update()
  camera.position.y = Math.max(1.6, camera.position.y)
  sky.position.copy(camera.position)
  ;(water.material as T.ShaderMaterial).uniforms.clock.value = ms * 0.001 * basin.current_speed
  renderer.render(scene, camera)
})

/**
 * Adds a button per configured view plus the "New layout" button, and selects the view
 * named in the URL (default "Bridge"). "Roof walk" frames the highest skywalk instead.
 */
function setupViewButtons() {
  const walk = links
    .filter((link) => Math.abs(link.a.x) > basin.block_width)
    .sort((a, b) => b.y - a.y)[0]
  const nav = document.querySelector('nav')!,
    next = document.querySelector('#seed')!
  next.textContent = 'New layout · ' + seed
  next.addEventListener('click', () => {
    params.set('seed', String(seed + 1))
    location.search = params.toString()
  })

  for (const [name, [x, y, z, targetX, targetY, targetZ]] of Object.entries(basin.views)) {
    const button = document.createElement('button')
    button.textContent = name
    nav.insertBefore(button, next)
    button.onclick = () => {
      if (name === 'Roof walk' && walk) {
        const mid = (walk.a.z + walk.b.z) / 2
        controls.target.set(walk.a.x, walk.y, mid)
        camera.position.set(
          walk.a.x + Math.sign(walk.a.x) * basin.block_width * 0.56,
          walk.y + 6,
          mid + 4,
        )
      } else {
        controls.target.set(targetX, targetY, targetZ)
        camera.position.set(x, y, z)
      }
      controls.update()
      for (const item of nav.querySelectorAll('button'))
        item.setAttribute('aria-pressed', String(item === button))
      params.set('view', name)
      history.replaceState(null, '', '?' + params)
    }
    const requested = params.get('view') ?? ''
    if (name === (Object.hasOwn(basin.views, requested) ? params.get('view') : 'Bridge'))
      button.click()
  }
}

function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}

/** Night sky dome with a low moon; follows the camera each frame. */
function addSky() {
  const sky = new T.Mesh(
    new T.SphereGeometry(1800, 48, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 ray;void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 ray;
 void main(){
 vec3 d=normalize(ray);
 float y=max(0.,d.y);
 float moon=length(d-normalize(vec3(-.48,.35,-1.)));
 vec3 color=mix(vec3(.117,.058,.172),vec3(.003,.006,.04),smoothstep(.0,.54,y));
 color+=vec3(.028,.045,.092)*exp(-abs(y-.21)*6.);
 color+=vec3(.86,.55,.38)*(smoothstep(.0,.003,.04-moon)+.27*exp(-moon*10.));
 gl_FragColor=vec4(color,1.);
 #include <colorspace_fragment>
 }`,
    }),
  )
  scene.add(sky)
  return sky
}

/** Planar reflection of the channel, rippled by a drifting wave pattern. */
function addWater() {
  const water = new Reflector(new T.PlaneGeometry(3200, 3200), {
    textureWidth: basin.reflection_size,
    textureHeight: basin.reflection_size,
    multisample: 0,
    shader: {
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        clock: { value: 0 },
      },
      vertexShader: `uniform mat4 textureMatrix;varying vec4 ref;varying vec2 world;
 void main(){ref=textureMatrix*vec4(position,1.);world=(modelMatrix*vec4(position,1.)).xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D tDiffuse;uniform float clock;
 varying vec4 ref;varying vec2 world;
 void main(){
 vec2 p=world-vec2(clock,0.);
 float a=sin(p.y*4.+sin(p.x*.47+p.y)+clock)+.52*sin(p.y*7.-p.x*.8-clock*1.3)+.33*sin(dot(p,vec2(1.1,11.)));
 vec2 uv=ref.xy/ref.w+vec2(.002,.011)*a;
 vec3 c=texture2D(tDiffuse,uv).rgb;
 c+=texture2D(tDiffuse,uv+vec2(.001,.009)).rgb*.55;
 gl_FragColor=vec4(vec3(.004,.012,.033)+c*vec3(.32,.39,.5)+.003*a,1.);
 #include <colorspace_fragment>
 }`,
    },
  })
  water.rotation.x = -Math.PI / 2
  scene.add(water)
  return water
}

/**
 * A ridgeline along each outer bank continues the street terraces into
 * the distance, leaving both ends of the shipping channel open.
 */
function addRidges() {
  for (const side of [-1, 1]) {
    const extent = basin.blocks_each_side * basin.block_width
    const hills = new T.PlaneGeometry(1, 1, basin.blocks_each_side * 4, 14)
    const position = hills.attributes.position
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) * extent * 2,
        t = position.getY(i) + 0.5
      const z = shore(x, side) + side * (basin.terraces * basin.block_depth - 2 + t * extent)
      const ridge =
        0.57 + 0.26 * Math.sin(x * 0.015 + t * 5 + seed) + 0.17 * Math.cos(x * 0.044 + t * 7)
      const y = basin.rise * basin.terraces * (0.28 + 4 * ridge * Math.sin(t * Math.PI))
      position.setXYZ(i, x, y, z)
    }
    hills.computeVertexNormals()
    const terrain = new T.Mesh(
      hills,
      new T.ShaderMaterial({
        side: T.DoubleSide,
        vertexShader: `varying vec3 N,P;void main(){N=normal;P=position;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}`,
        fragmentShader: `varying vec3 N,P;void main(){
 vec3 rock=vec3(.011,.018,.055)+vec3(.011,.008,.023)*abs(dot(normalize(N),normalize(vec3(1.,.3,.6))));
 gl_FragColor=vec4(mix(rock,vec3(.093,.062,.151),smoothstep(100.,1150.,distance(P,cameraPosition))),1.);
 #include <colorspace_fragment>
 }`,
      }),
    )
    scene.add(terrain)
  }
}

/** Queues a box of size (w, h, d) centred at (x, y, z), turned `angle` radians about Y. */
function box(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: number,
  style = 0,
  angle = 0,
) {
  matrices.push(
    new T.Matrix4()
      .makeRotationY(angle)
      .scale(new V(w, h, d))
      .setPosition(x, y, z),
  )
  colors.push(new T.Color(color))
  styles.push(style)
}

/** Queues a square beam of thickness `size` from `a` to `b`. */
function beam(a: T.Vector3, b: T.Vector3, size: number, color: number, style = 0) {
  const span = b.clone().sub(a)
  matrices.push(
    new T.Matrix4()
      .makeRotationFromQuaternion(
        new T.Quaternion().setFromUnitVectors(up, span.clone().normalize()),
      )
      .scale(new V(size, span.length(), size))
      .setPosition(a.clone().lerp(b, 0.5)),
  )
  colors.push(new T.Color(color))
  styles.push(style)
}

/** Quay walls with edge rails, and lamp posts on the low (3 m) quays. */
function addQuays() {
  for (const { left, right, z0, z1, y, side } of banks) {
    // Shear the quay to follow the bank segment without cracks between blocks.
    box(
      (left + right) / 2,
      y / 2 - 1,
      (z0 + z1 + side * basin.block_depth) / 2,
      right - left,
      y + 2,
      basin.block_depth,
      0x20243b,
    )
    matrices.at(-1)!.elements[2] = z1 - z0
    const edge = (t: number, height: number) =>
      new V(left + (right - left) * t, y + height, z0 + (z1 - z0) * t)
    beam(edge(0, 0.16), edge(1, 0.16), 0.32, steel)
    beam(edge(0, 0.39), edge(1, 0.39), 0.11, y === 3 ? brass : ice, -1)
    if (y === 3)
      for (const t of [0.2, 0.7]) {
        const foot = edge(t, 0)
        beam(foot, edge(t, 4), 0.16, steel)
        box(foot.x, y + 4, foot.z, 0.58, 0.65, 0.58, brass, -1)
      }
  }
}

/** Stepped towers with roof trims, light stripes and masts on the tallest. */
function addTowers() {
  for (const { x, y, z, width, depth, angle, height, style, side } of lots) {
    const stripe = side > 0 ? brass : style === 1 ? red : ice
    const tone = [0x1d2444, 0x26243f, 0x182a42, 0x232641][style]
    const tiers = height > 95 ? 3 : style === 0 ? 2 : 1
    for (let k = 0; k < tiers; k++) {
      // Tier breaks at 68% and 90% of the full height, each tier 19% narrower.
      const bottom = k === 0 ? 0 : k === 1 ? 0.68 : 0.9,
        top = k === tiers - 1 ? 1 : k === 0 ? 0.68 : 0.9
      const scale = 1 - 0.19 * k,
        tierHeight = height * (top - bottom)
      box(
        x,
        y + height * bottom + tierHeight / 2,
        z,
        width * scale,
        tierHeight,
        depth * scale,
        tone,
        style + 1,
        angle,
      )
      box(x, y + height * top, z, width * scale + 0.5, 0.67, depth * scale + 0.5, steel, 0, angle)
      if (style !== 3)
        box(
          x,
          y + height * top - 0.58,
          z,
          width * scale + 0.24,
          0.24,
          depth * scale + 0.24,
          stripe,
          -1,
          angle,
        )
    }
    if (height > 130) {
      box(x, y + height + 4, z, 5, 8, 5, ink)
      box(x, y + height + 14, z, 0.56, 25, 0.56, steel)
      box(x, y + height + 26, z, 0.77, 1, 0.77, red, -1)
    }
  }
}

/** Glazed skywalks between towers, with trim bands and an underside light strip. */
function addSkywalks() {
  for (const { a, b, y } of links) {
    const z = (a.z + b.z) / 2,
      length = Math.abs(a.z - b.z)
    box(a.x, y, z, 5, 3.6, length, 0x27364d, 5)
    for (const offset of [-2, 2]) box(a.x, y + offset, z, 5.4, 0.46, length, ink)
    box(a.x, y - 2.3, z, 5.2, 0.16, length, brass, -1)
  }
}

/** Road deck with kerbs, lamp standards, lane markings and parapets. */
function addBridgeDeck() {
  box(0, deckHeight - 0.94, 0, bridgeHalfWidth * 2, 1.88, bridgeHalfLength * 2, 0x121832, -2)
  for (const side of [-1, 1]) {
    box(
      side * (bridgeHalfWidth - 2.3),
      deckHeight + 0.12,
      0,
      0.31,
      0.28,
      bridgeHalfLength * 2,
      steel,
    )
    for (let i = -6; i <= 6; i++) {
      const z = i * 28
      const x = side * (bridgeHalfWidth - 2)
      box(x, deckHeight + 2.8, z, 0.14, 5.6, 0.14, steel)
      beam(new V(x, deckHeight + 5.6, z), new V(x - side * 1.25, deckHeight + 6.15, z), 0.16, steel)
      box(x - side * 1.46, deckHeight + 6.1, z, 0.94, 0.14, 0.38, brass, -1)
    }
  }
  for (let z = -bridgeHalfLength; z < bridgeHalfLength; z += 8) {
    for (const x of [-bridgeHalfWidth + 3, bridgeHalfWidth - 3, 0])
      box(x, deckHeight + 0.018, z, 0.13, 0.024, 3.8, 0xba986a)
    for (const side of [-1, 1]) {
      const x = side * (bridgeHalfWidth - 0.22)
      box(x, deckHeight + 0.81, z, 0.17, 1.62, 0.18, steel)
      box(x, deckHeight + 1.55, z, 0.2, 0.075, 8, brass, -1)
      box(x, deckHeight + 0.72, z, 0.18, 0.12, 8, steel)
      box(x, deckHeight - 0.16, z, 0.24, 0.26, 8, ice, -1)
    }
  }
}

/** Twin pylon portals on piers in the channel, and abutments at both ends. */
function addPylons() {
  for (const end of [-1, 1]) {
    const z = end * riverHalfWidth * 0.56
    box(0, 1, z, bridgeHalfWidth * 2 + 11, 6, 13, ink)
    for (const side of [-1, 1]) {
      const x = side * bridgeHalfWidth
      box(x, pylonHeight / 2, z, 4, pylonHeight, 7, steel)
      box(x, pylonHeight + 2, z, 2.7, 5, 5, ink)
      box(x, pylonHeight + 5, z, 2.5, 0.6, 4.8, brass, -1)
      for (const face of [-1, 1])
        box(x + face * 1.79, pylonHeight * 0.62, z, 0.21, pylonHeight * 0.73, 7.18, brass, -1)
      beam(new V(x, deckHeight + 17, z), new V(0, deckHeight + 27, z), 2.3, steel)
    }
    for (const y of [deckHeight + 26, pylonHeight - 4])
      box(0, y, z, bridgeHalfWidth * 2, 3, 5, steel)
    box(0, deckHeight / 2, end * (riverHalfWidth + 8), bridgeHalfWidth * 2, deckHeight, 5, ink)
  }
}

/**
 * Main cables on both edges: parabolic between the pylons, then falling to the deck beyond
 * them. Each of the 88 segments has a lit rail above the cable, a hanger and a lamp bead.
 */
function addCables() {
  for (const x of [-bridgeHalfWidth, bridgeHalfWidth]) {
    const cable = (z: number) => {
      // t is the distance along the bridge in units of the pylon offset.
      const t = Math.abs(z) / (riverHalfWidth * 0.56)
      return new V(
        x,
        t <= 1
          ? deckHeight + 7 + (pylonHeight - deckHeight - 7) * t * t
          : deckHeight + 1 + (pylonHeight - deckHeight - 1) * Math.max(0, 1 - (t - 1) * 0.75) ** 2,
        z,
      )
    }
    const end = riverHalfWidth * 1.3
    for (let j = 0; j < 88; j++) {
      const z = end * (j / 44 - 1),
        a = cable(z),
        b = cable(z + end / 44)
      beam(a, b, 0.34, steel)
      beam(
        a.clone().addScaledVector(up, 0.22),
        b.clone().addScaledVector(up, 0.22),
        0.105,
        brass,
        -1,
      )
      beam(a, new V(x, deckHeight, z), 0.102, steel)
      box(x, a.y + 0.26, z, 0.31, 0.31, 0.31, brass, -1)
    }
  }
}

/** Builds the instanced mesh for every queued box, shaded by its style ID. */
function createBlocks() {
  const geometry = new T.BoxGeometry()
  geometry.setAttribute('styleId', new T.InstancedBufferAttribute(new Float32Array(styles), 1))
  const blocks = new T.InstancedMesh(
    geometry,
    new T.ShaderMaterial({
      vertexShader: `attribute float styleId;varying vec3 P,N,base;varying vec2 st;flat out float kind;
 void main(){
 P=(instanceMatrix*vec4(position,1.)).xyz;
 N=normalize(mat3(instanceMatrix)*normal);
 vec3 dim=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 st=uv*vec2(abs(normal.x)>.5?dim.z:dim.x,dim.y);
 base=instanceColor;kind=styleId;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
 }`,
      fragmentShader: `varying vec3 P,N,base;varying vec2 st;flat in float kind;
 float hash(vec2 p){vec3 v=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);}
 void main(){
 float d=length(cameraPosition-P);
 vec3 col=base*(.73+dot(N,vec3(.15,.29,.22)));
 if(kind==-1.)col=base*2.3;
 if(kind==-2.&&N.y>.5){
 float stripe=abs(abs(P.x)-6.5);
 float wet=sin(P.z*63.+sin(P.x*4.))*sin(P.x*13.-P.z*2.);
 float spread=length(vec2(stripe+.26*wet,mod(P.z+14.,28.)*.12-1.68));
 col+=vec3(.16,.058,.019)*exp(-spread*1.3)*(.86+.41*wet);
 col+=vec3(.005,.025,.06)*exp(-.45*abs(P.x));
 }
 if(kind>0.&&abs(N.y)<.5){
 vec2 grid=st/vec2(kind==1.?2.2:3.,kind==5.?3.6:3.8);
 vec2 f=abs(fract(grid)-.5);
 vec2 aa=min(fwidth(grid),.45)*.5;
 vec2 size=vec2(kind==2.?.27:.4,kind==4.?.19:.295);
 vec2 mask=1.-smoothstep(size-aa,size+aa+.003,f);
 float block=hash(floor(P.xz/50.));
 col*=.62+.32*mask.x*mask.y+.27*step(.83,f.x*2.);
 float h=hash(floor(grid)+kind*211.+floor(block*9.));
 vec3 glow=mix(vec3(.32,.65,1.),vec3(1.,.56,.23),step(.46,hash(floor(grid*.25)+block)));
 if(kind==5.)glow=vec3(1.,.54,.22);
 col+=mask.x*mask.y*(kind==5.?.74:step(.76,h)*(.16+.64*hash(floor(grid)*3.2)))*glow;
 if(kind==1.)col+=vec3(.01,.08,.13)*(1.-smoothstep(.02,.09,abs(fract(grid.x*.25)-.5)));
 }
 float fog=1.-exp(-max(0.,d-32.)*.00185*(1.-.62*smoothstep(115.,350.,abs(cameraPosition.y))));
 col=mix(col,mix(vec3(.068,.045,.152),vec3(.021,.028,.109),smoothstep(0.,210.,P.y)),fog);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
 }`,
    }),
    matrices.length,
  )
  matrices.forEach((matrix, i) => {
    blocks.setMatrixAt(i, matrix)
    blocks.setColorAt(i, colors[i])
  })
  return blocks
}
