// Stream river architecture independently of ordinary façades and advance its cabins.
import * as T from 'three'
import { StaticInstances, type CameraVolumes } from './visibility.ts'
import { StaticSections } from './static-sections.ts'
import { teaPivot } from './models/tea-crescent.ts'
import { courtKit, teaPotX } from '../core/sky-courts.ts'
import { SkyCourts } from './sky-courts.ts'
import { courtDirectory } from './textures/court-directory.ts'
import { PortShell } from './models/moonport-fixtures.ts'
import { atmosphereCore } from './city-shaders.ts'
import { PortGarden } from './models/port-garden.ts'
import { apartmentAtlas } from './textures/apartment-atlas.ts'
import { gardenAtlas } from './textures/garden-atlas.ts'
import { worldgen } from '../core/config.ts'
import { carProgress } from '../core/port-transit.ts'
import type { Port } from '../core/moonport.ts'
import { portModel, portCar, portExpress } from './models/moonport.ts'
import fade from './shaders/detail-fade.glsl?raw'
import finish from './shaders/finish.glsl?raw'
import portSurfaces from './shaders/moonport.glsl?raw'

/** One shell and one mesh per cabin. Translation only, in world metres. */
export class Moonport {
  readonly courts: SkyCourts
  readonly portMaterial: T.ShaderMaterial
  private foliage: T.ShaderMaterial
  private lift?: T.BufferGeometry
  private active?: readonly Port[]
  constructor(
    private scene: T.Scene,
    atmosphereShader: string,
    uniforms: Record<string, T.IUniform>,
    end: number,
  ) {
    this.foliage = new T.ShaderMaterial({
      uniforms: { ...uniforms, gardenMap: { value: gardenAtlas() }, gardenEnd: { value: end } },
      side: T.DoubleSide,
      // Fog is affine in the surface colour. Interpolate the offset and
      // transmission across each short spray instead of ray marching each leaf.
      vertexShader:
        atmosphereCore +
        `
attribute vec4 rootTile;
attribute vec3 spanLight,axis;
varying vec4 foliage,gardenFog;
void main(){
 float h=position.y;
 P=(modelMatrix*vec4(rootTile.xyz+axis*h+vec3(spanLight.x,0.,spanLight.y)*position.x,1.)).xyz;
 P.x+=.048*h*h*sin(time*1.35+P.x*.94+P.z*.7);
 vec3 veil=fog(vec3(0.));
 gardenFog=vec4(veil,fog(vec3(1.)).r-veil.r);
 #ifndef GARDEN_COLUMNS
 #define GARDEN_COLUMNS 2
 #endif
 float columns=float(GARDEN_COLUMNS);
 vec2 tile=vec2(mod(rootTile.w,columns),1.-floor(rootTile.w/columns));
 // The baked hanging cultivars have their roots at the top of the tile.
 float v=columns==4. && axis.y<0.?1.-h:h;
 foliage=vec4((tile+vec2(position.x+.5,v))/vec2(columns,2.),spanLight.z,h);
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`,
      fragmentShader:
        'varying vec3 P; uniform vec3 ambientScale;\n' +
        fade +
        `
uniform sampler2D gardenMap;
uniform float gardenEnd;
varying vec4 foliage,gardenFog;
void main(){
 fadeDetail(gardenEnd);
 vec4 leaf=texture2D(gardenMap,foliage.xy);
 if(leaf.a<.32)discard;
 vec3 tint=leaf.rgb/max(leaf.a,.55);
 vec3 light=mix(vec3(.81,.43,.21),vec3(.46,.78,1.08),foliage.w);
 #ifdef GARDEN_COLUMNS
 #if GARDEN_COLUMNS == 4
 // Transmitted lantern light along the edges of the baked leaves.
 float edge=1.-smoothstep(.35,.91,leaf.a);
 light=mix(vec3(.81,.52,.33),vec3(1.,.98,.83),foliage.w)+vec3(.39,.21,.08)*edge;
 #endif
 #endif
 vec3 c=tint*tint*light*foliage.z*(.5+.54*foliage.w)*ambientScale;
 gl_FragColor=vec4(gardenFog.rgb+gardenFog.a*c,1.);
}`,
    })
    this.portMaterial = new T.ShaderMaterial({
      uniforms: {
        ...uniforms,
        courtMap: { value: courtDirectory() },
        riverEnd: { value: end },
        roomAtlas: { value: apartmentAtlas() },
      },
      vertexShader: `
attribute vec4 paint;
attribute vec2 pivot;
flat out vec2 layoutData;
varying vec2 galleryGrid;
varying vec3 P,N,metres;
flat out vec4 coating;
void main(){
 layoutData=pivot;galleryGrid=pivot;
 #ifdef USE_INSTANCING
   vec3 scale=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
   N=normal/scale;
   metres=position*scale;
   vec3 local=(instanceMatrix*vec4(position,1.)).xyz;
 #else
   N=mat3(modelMatrix)*normal;
   metres=position;
   vec3 local=position;
 #endif
 coating=paint;
 P=(modelMatrix*vec4(local,1.)).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`,
      fragmentShader:
        atmosphereShader +
        finish +
        fade +
        '\nconst float portHalfDepth=' +
        (worldgen.moonport.depth_m / 2).toFixed(3) +
        ';\n' +
        'const float quayTide=' +
        (-worldgen.waterways.water_drop_m).toFixed(4) +
        ';\n' +
        'const float teaPotX=' +
        teaPotX.toFixed(3) +
        ';const float teaPotOffset=' +
        courtKit.teaPotOffset.toFixed(3) +
        ';\n' +
        'const float teaPivot=' +
        teaPivot.toFixed(1) +
        ';\n' +
        'const float teaBay=' +
        courtKit.teaBay.toFixed(3) +
        ';const float teaPost=' +
        courtKit.teaPost.toFixed(3) +
        ';const float courtWalk=' +
        courtKit.walk.toFixed(3) +
        ';\n' +
        portSurfaces,
    })
    this.courts = new SkyCourts(scene, this.portMaterial, this.foliage)
  }
  private ports = new Map<
    Port,
    {
      building: StaticSections
      lights: T.InstancedMesh[]
      fittings: StaticInstances[]
      plants: T.Mesh
      cars: T.Mesh[]
    }
  >()
  private bounds = new T.Box3()

  /** Test static sections and translated cabins independently, using the physical eye for fades. */
  filter(view: CameraVolumes, eye: T.Vector3) {
    this.courts.filter(view, eye)
    const end = this.portMaterial.uniforms.riverEnd.value
    for (const { building, cars, fittings } of this.ports.values()) {
      building.filter(view, eye)
      for (const car of cars) {
        if (!car.geometry.boundingBox) car.geometry.computeBoundingBox()
        this.bounds.copy(car.geometry.boundingBox!).translate(car.position)
        car.visible = this.bounds.distanceToPoint(eye) <= end && view.intersectsBox(this.bounds)
      }
      for (const batch of fittings) batch.filter(view, eye, end)
    }
  }

  /** Align cabins with the simulation clock in seconds, including paused frames. */
  update(active: readonly Port[], time: number) {
    if (this.active !== active) {
      this.streamPorts(active)
      this.active = active
    }
    for (const [p, { cars }] of this.ports)
      for (let i = 0; i < cars.length; i++) {
        const line = p.lines[i],
          t = carProgress(time + line.phase)
        cars[i].position.set(line.x, line.y + t * line.rise, line.z + t * line.run)
      }
  }

  private streamPorts(active: readonly Port[]) {
    // Draw the shell before other opaque detail to reject covered city fragments early.
    for (const p of active) {
      if (this.ports.has(p)) continue
      const garden = new PortGarden()
      const shell = new PortShell()
      const building = new StaticSections(portModel(p, garden, shell), this.portMaterial, p.x, p.z)
      const lights = shell.lights(this.portMaterial)
      building.add(...lights)
      const plants = new T.Mesh(garden.build(), this.foliage)
      plants.position.set(p.x, 0, p.z)
      plants.name = p.name + ' garden'
      // The alpha test writes depth only at leaves. Reject the city behind them early.
      plants.renderOrder = -1
      building.renderOrder = -1
      building.name = p.name
      building.position.set(p.x, 0, p.z)
      const fittings = lights.map((light) => {
        light.frustumCulled = false
        const batch = new StaticInstances(light)
        batch.capture(undefined, 0, building.position)
        return batch
      })
      const cars = p.lines.map((line) => {
        const car = new T.Mesh(
          line.kind === 'Express'
            ? portExpress(p)
            : line.run === 0
              ? (this.lift ??= portCar(p, true))
              : portCar(p),
          this.portMaterial,
        )
        car.renderOrder = -1
        car.name = p.name + ' ' + line.kind
        return car
      })
      this.scene.add(building, plants, ...cars)
      this.ports.set(p, { building, plants, cars, lights, fittings })
    }
    for (const [p, { building, plants, cars, lights }] of this.ports) {
      if (active.includes(p)) continue
      this.scene.remove(building, plants, ...cars)
      building.geometry.dispose()
      plants.geometry.dispose()
      for (const fixture of lights) fixture.dispose()
      for (const car of cars) if (car.geometry !== this.lift) car.geometry.dispose()
      this.ports.delete(p)
    }
  }
}
