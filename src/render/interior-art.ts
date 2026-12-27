// Prints, rugs, screens and shop signs for the walk-in interior. Every graphic
// is painted once into a shared canvas atlas and drawn as instanced planes.

import * as T from 'three'

import { Batch } from './batch.ts'
import { fraction } from '../core/seed.ts'

/** Edge length of one square atlas tile, in canvas pixels. */
const tileSize = 384

/** Atlas grid. The vertex shader below hard-codes the same 4 x 5 layout. */
const atlasColumns = 4
const atlasRows = 5

/**
 * First tile index of each kind of artwork in the atlas. Tiles are numbered
 * row by row from the top left. Groups of four are interchangeable variants.
 */
export const atlasTile = {
  /** Four painted landscapes (0-3). */
  landscape: 0,
  /** Four gig posters (4-7). */
  poster: 4,
  /** Woven rug with stepped medallions. */
  rug: 8,
  /** Transit map screen. */
  transitMap: 9,
  /** Backlit green exit sign. */
  exit: 10,
  /** Architectural floor plan screen. */
  floorPlan: 11,
  /** Four night skylines with a district title (12-15). */
  skyline: 12,
  /** Four shop signs: ramen, robot lab, pharmacy, capsule hotel (16-19). */
  shopSign: 16,
} as const

/** Night, shade, medium, sun and paper tones. Tile `i` uses palette `i % 4`. */
const palettes = [
  ['#122637', '#405a68', '#c76b51', '#ffc277', '#ffedca'],
  ['#171733', '#494985', '#cf4f73', '#ff9260', '#fff1ca'],
  ['#092335', '#126975', '#45ad9d', '#e8bc71', '#f8e9c9'],
  ['#241430', '#532459', '#b44675', '#f08a71', '#fbd7aa'],
]

type Palette = { night: string; shade: string; medium: string; sun: string; paper: string }

function fillDisc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, 2 * Math.PI)
  ctx.fill()
}

/** Shop sign tiles: a bordered icon above the shop name. `sign` is 0-3. */
function paintShopSign(ctx: CanvasRenderingContext2D, sign: number, night: string) {
  const ink = ['#ffb956', '#69e9ff', '#62ffcc', '#ecc2ff'][sign]
  ctx.fillStyle = ['#791a17', '#063459', '#074138', '#372052'][sign]
  ctx.fillRect(0, 0, tileSize, tileSize)
  ctx.strokeStyle = ink
  ctx.lineWidth = 5
  ctx.strokeRect(14, 14, 356, 356)
  ctx.fillStyle = ink
  ctx.textAlign = 'center'
  ctx.font = 'bold 38px sans-serif'
  ctx.fillText(['RAMEN', 'ROBOT LAB', 'PHARMACY', 'CAPSULE'][sign], 192, 332)

  if (sign === 0) {
    // Noodle bowl with three wisps of steam.
    ctx.beginPath()
    ctx.arc(192, 151, 109, 0, Math.PI)
    ctx.fill()
    ctx.fillRect(138, 256, 108, 10)
    for (let x = 142; x <= 242; x += 50) {
      ctx.beginPath()
      ctx.moveTo(x, 134)
      ctx.bezierCurveTo(x + 42, 97, x - 38, 96, x, 56)
      ctx.stroke()
    }
  } else if (sign === 1) {
    // Robot head with an antenna, eyes and mouth.
    ctx.fillRect(81, 91, 222, 152)
    ctx.fillRect(186, 55, 12, 44)
    fillDisc(ctx, 192, 55, 16, ink)
    for (const x of [142, 242]) fillDisc(ctx, x, 157, 24, night)
    ctx.fillStyle = night
    ctx.fillRect(147, 211, 90, 8)
  } else if (sign === 2) {
    // Pharmacy cross.
    ctx.fillRect(150, 49, 84, 222)
    ctx.fillRect(81, 118, 222, 84)
  } else {
    // Crescent moon with a star.
    fillDisc(ctx, 192, 162, 107, ink)
    fillDisc(ctx, 233, 123, 96, '#372052')
    fillDisc(ctx, 256, 132, 12, ink)
  }
}

/** A grid of stepped diamond medallions inside five nested border lines. */
function paintRug(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#722f34'
  ctx.fillRect(0, 0, tileSize, tileSize)
  for (let border = 0; border < 5; border++) {
    ctx.strokeStyle = border % 2 ? '#c47647' : '#172c38'
    ctx.lineWidth = border === 2 ? 8 : 2
    const pad = 6 + border * 5
    ctx.strokeRect(pad, pad, tileSize - pad * 2, tileSize - pad * 2)
  }
  for (let x = 0; x < 9; x++)
    for (let y = 0; y < 9; y++) {
      ctx.save()
      ctx.translate(48 + x * 36, 48 + y * 36)
      ctx.rotate(Math.PI / 4)
      for (let step = 0; step < 3; step++) {
        ctx.fillStyle = ['#dd9953', '#192f38', '#a74137'][(x + y + step) % 3]
        const half = 12 - 4 * step
        ctx.fillRect(-half, -half, 2 * half, 2 * half)
      }
      ctx.restore()
    }
  // Darken every other row to suggest the weave.
  for (let y = 0; y < tileSize; y += 2) {
    ctx.fillStyle = '#11091044'
    ctx.fillRect(0, y, tileSize, 1)
  }
}

/** Blueprint-style screens: a transit map or a floor plan over a fine grid. */
function paintScreen(ctx: CanvasRenderingContext2D, floorPlan: boolean, sun: string) {
  ctx.fillStyle = floorPlan ? '#214663' : '#132736'
  ctx.fillRect(0, 0, tileSize, tileSize)
  ctx.strokeStyle = '#aee9ef35'
  ctx.lineWidth = 1
  for (let line = 0; line < tileSize; line += 16) {
    ctx.beginPath()
    ctx.moveTo(0, line)
    ctx.lineTo(tileSize, line)
    ctx.moveTo(line, 0)
    ctx.lineTo(line, tileSize)
    ctx.stroke()
  }
  ctx.fillStyle = '#e2ffff'
  ctx.font = 'bold 22px monospace'
  ctx.fillText(floorPlan ? 'RIVER DISTRICT   1:250' : 'NORTHLINE    /   04', 20, 36)
  ctx.lineWidth = 3

  if (floorPlan) {
    // Wall outlines and fixtures, with a sun disc.
    ctx.strokeStyle = '#e7d9a4'
    ctx.lineWidth = 5
    ctx.strokeRect(45, 68, 286, 219)
    ctx.strokeRect(47, 70, 112, 85)
    ctx.strokeRect(218, 165, 110, 120)
    ctx.lineWidth = 2
    ctx.strokeStyle = '#9de6ed'
    for (let row = 0; row < 4; row++) {
      ctx.strokeRect(62 + row * 23, 185, 18, 72)
      ctx.strokeRect(235, 187 + row * 22, 68, 18)
    }
    for (let tread = 0; tread < 10; tread++) ctx.strokeRect(202 + tread * 11, 85, 11, 53)
    fillDisc(ctx, 99, 118, 23, sun)
  } else
    // A rising row of gabled outlines.
    for (let stop = 0; stop < 12; stop++) {
      const x = 30 + stop * 24,
        y = 293 - stop * 10
      ctx.strokeStyle = stop % 4 ? '#b6ebfa' : '#fed280'
      ctx.strokeRect(x, y - 80, 53, 80)
      ctx.beginPath()
      ctx.moveTo(x, y - 80)
      ctx.lineTo(x + 25, y - 115)
      ctx.lineTo(x + 53, y - 80)
      ctx.stroke()
    }

  // Caption lines.
  ctx.fillStyle = '#d5e6e8'
  for (let line = 0; line < 4; line++) ctx.fillRect(24, 317 + line * 12, 130 + (line % 3) * 44, 3)
}

function paintExit(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#176445'
  ctx.fillRect(0, 0, tileSize, tileSize)
  ctx.fillStyle = 'white'
  ctx.font = 'bold 150px Arial'
  ctx.fillText('EXIT', 24, 245, 336)
}

/**
 * Gig posters: a ringed target (bars on tile 5, petals on tile 6) behind a sun disc,
 * a title and a catalogue number.
 */
function paintPoster(ctx: CanvasRenderingContext2D, tile: number, colors: Palette) {
  const { night, shade, medium, sun, paper } = colors
  const title = ['ECHO', 'AMBER', 'ORBIT', 'VIOLET'][tile - atlasTile.poster]
  ctx.fillStyle = medium
  ctx.fillRect(0, 0, tileSize, tileSize)
  if (tile === 5) {
    for (let bar = 0; bar < 10; bar++) {
      ctx.fillStyle = bar % 2 ? sun : night
      ctx.fillRect(bar * 40, 120 + 6 * bar, 29, 215 - 8 * bar)
    }
  } else if (tile === 6) {
    for (let petal = 0; petal < 7; petal++)
      fillDisc(
        ctx,
        187 + 90 * Math.sin(petal),
        205 + 90 * Math.cos(petal),
        66,
        petal % 2 ? night : paper,
      )
  } else
    for (let ring = 0; ring < 25; ring++)
      fillDisc(ctx, 202, 232, 145 - ring * 5, ring % 2 ? night : shade)
  fillDisc(ctx, 202, 232, 57, sun)
  fillDisc(ctx, 202, 232, 8, night)
  ctx.fillStyle = paper
  ctx.font = '900 86px Arial'
  ctx.fillText(title, 16, 80, 352)
  ctx.fillStyle = night
  ctx.fillRect(0, 333, 162, 51)
  ctx.fillStyle = paper
  ctx.font = 'bold 19px monospace'
  ctx.fillText('NW   /   0' + tile, 14, 364)
}

/**
 * Dusk landscapes with stars, a moon and layered hills. Tile 2 adds a pine
 * forest. Skyline tiles (12-15) add lit towers and a district title.
 */
function paintLandscape(ctx: CanvasRenderingContext2D, tile: number, colors: Palette) {
  const { night, shade, medium, sun, paper } = colors
  const sky = ctx.createLinearGradient(0, 0, 0, 300)
  sky.addColorStop(0, night)
  sky.addColorStop(0.66, medium)
  sky.addColorStop(1, sun)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, tileSize, tileSize)
  for (let star = 0; star < 42; star++)
    fillDisc(ctx, tileSize * fraction(star, tile), 160 * fraction(star, tile + 24), 1.1, paper)
  fillDisc(ctx, tile % 2 ? 126 : 249, 145, 61, paper)

  for (let layer = 0; layer < 4; layer++) {
    ctx.fillStyle = [sun, medium, shade, night][layer]
    ctx.beginPath()
    ctx.moveTo(-10, 400)
    for (let x = -10; x <= 400; x += 4)
      ctx.lineTo(
        x,
        190 +
          layer * 35 +
          37 * Math.sin(x * 0.014 + layer * 2 + tile) +
          17 * Math.cos(x * 0.041 + tile + layer),
      )
    ctx.lineTo(400, 400)
    ctx.fill()
  }

  if (tile === 2) {
    ctx.fillStyle = night
    for (let tree = 0; tree < 19; tree++) {
      const x = tree * 22
      const y = 120 + 124 * fraction(tree, 983)
      ctx.beginPath()
      ctx.moveTo(x - 36, 363)
      ctx.lineTo(x, y)
      ctx.lineTo(x + 36, 363)
      ctx.fill()
    }
  }

  if (tile >= atlasTile.skyline) {
    for (let tower = 0; tower < 18; tower++) {
      const height = 40 + 98 * fraction(tower, tile)
      ctx.fillStyle = night
      ctx.fillRect(tower * 23, 350 - height, 21, height)
      for (let y = 358 - height; y < 335; y += 9)
        if (Math.sin(tower + y) > 0.35) {
          ctx.fillStyle = sun
          ctx.fillRect(tower * 23 + 3, y, 12, 3)
        }
    }
    ctx.fillStyle = paper
    ctx.font = 'bold 28px Georgia'
    ctx.fillText(
      ['NIGHT LINE', 'THE QUAY', 'IRIS COURT', 'EAST END'][tile - atlasTile.skyline],
      19,
      362,
    )
  }
}

/**
 * Paint every print, textile and screen graphic into one sRGB atlas. The
 * shader insets each tile so filtering never bleeds a neighbour into the edge.
 */
function artwork() {
  const canvas = document.createElement('canvas')
  canvas.width = atlasColumns * tileSize
  canvas.height = atlasRows * tileSize
  const ctx = canvas.getContext('2d')!
  for (let tile = 0; tile < atlasColumns * atlasRows; tile++) {
    ctx.save()
    ctx.translate((tile % atlasColumns) * tileSize, Math.floor(tile / atlasColumns) * tileSize)
    ctx.beginPath()
    ctx.rect(0, 0, tileSize, tileSize)
    ctx.clip()
    const [night, shade, medium, sun, paper] = palettes[tile % 4]
    const colors = { night, shade, medium, sun, paper }
    ctx.fillStyle = night
    ctx.fillRect(0, 0, tileSize, tileSize)
    if (tile >= atlasTile.shopSign) paintShopSign(ctx, tile - atlasTile.shopSign, night)
    else if (tile === atlasTile.rug) paintRug(ctx)
    else if (tile === atlasTile.transitMap || tile === atlasTile.floorPlan)
      paintScreen(ctx, tile === atlasTile.floorPlan, sun)
    else if (tile === atlasTile.exit) paintExit(ctx)
    else if (tile >= atlasTile.poster && tile < atlasTile.rug) paintPoster(ctx, tile, colors)
    else paintLandscape(ctx, tile, colors)
    ctx.restore()
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

/**
 * Instanced pool of flat artwork planes. Each instance colour packs the
 * atlas tile index in red and an unlit brightness multiplier in green.
 */
export class InteriorArt extends Batch {
  private placement = new T.Vector3()
  private size = new T.Vector3()
  private orientation = new T.Quaternion()
  private angles = new T.Euler()
  private tileAndLight = new T.Color()

  constructor(scene: T.Scene) {
    super(
      scene,
      new T.PlaneGeometry(),
      1,
      128,
      new T.ShaderMaterial({
        uniforms: { atlas: { value: artwork() } },
        vertexShader: `#define ROOM_GRADE
varying vec2 st;varying float light;
    void main(){
     float i=instanceColor.x;
     st=(vec2(mod(i,4.),4.-floor(i/4.))+.012+uv*.976)/vec2(4.,5.);
     light=instanceColor.y;
     gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
    }`,
        fragmentShader: `uniform sampler2D atlas;varying vec2 st;varying float light;
    void main(){gl_FragColor=vec4(texture2D(atlas,st).rgb*light,1.);}`,
      }),
    )
    this.name = 'Interior prints'
  }

  /**
   * Add one artwork plane centred at (x, y, z) in room-local metres.
   * `id` is an atlas tile (see `atlasTile`), `w` and `h` its size in metres.
   * The default yaw faces the plane back towards the door; pitch -PI/2 lays
   * it flat. `light` scales the unlit atlas colour.
   */
  print(
    id: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    yaw = Math.PI,
    pitch = 0,
    light = 0.68,
  ) {
    this.put(
      this.placement.set(x, y, z),
      this.size.set(w, h, 1),
      this.tileAndLight.setRGB(id, light, 0),
      this.orientation.setFromEuler(this.angles.set(pitch, yaw, 0, 'YXZ')),
    )
  }
}
