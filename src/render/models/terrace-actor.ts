// Mixamo walk cycle blended with local poses for the three Blue Hour performers.
import * as T from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { GuardRifle } from '../../core/guard-rifle.ts'
import type { Subject } from '../../core/blue-hour.ts'
import { blueHour as cfg, physics, police } from '../../core/config.ts'
import { Model } from '../night-models.ts'
import lighting from '../shaders/terrace-light.glsl?raw'

const V = T.Vector3
const desired = new V(),
  parent = new T.Quaternion(),
  rotation = new T.Quaternion()

// Move a joint in character space while retaining the twist of the authored rest pose.
function limb(bone: T.Object3D) {
  const bind = bone.getWorldQuaternion(new T.Quaternion())
  const axis = bone.children[0].position.clone().normalize().applyQuaternion(bind)
  return (x: number, y: number, z: number, weight: number) => {
    bone.parent!.getWorldQuaternion(parent).invert()
    rotation
      .setFromUnitVectors(axis, desired.set(x, y, z).normalize())
      .multiply(bind)
      .premultiply(parent)
    bone.quaternion.slerp(rotation, weight)
  }
}

// Two barrels and coated lenses, baked once for the perimeter guard.
function fieldGlasses() {
  const body = new Model()
  body.box(0, 0, 0, 0.14, 0.045, 0.07, 0x314052)
  for (const x of [-0.046, 0.046]) {
    body.rod(new V(x, 0, -0.07), new V(x, 0, 0.07), 0.04, 0x111c2a)
    body.rod(new V(x, 0, 0.07), new V(x, 0, 0.074), 0.031, 0x66bfce)
  }
  return new T.Mesh(body.build(), new T.MeshBasicMaterial({ vertexColors: true }))
}

function handset() {
  const phone = new T.Mesh(
    new T.BoxGeometry(0.016, 0.16, 0.081),
    new T.MeshBasicMaterial({ color: 0x284968 }),
  )
  const screen = new T.Mesh(
    new T.PlaneGeometry(0.068, 0.137),
    new T.MeshBasicMaterial({ color: new T.Color(0.2, 1.5, 1.8), side: T.DoubleSide }),
  )
  screen.rotation.y = Math.PI / 2
  screen.position.x = 0.009
  phone.add(screen)
  return phone
}

// A short barrel and stock aligned along local +Z. The grip follows the shooting hand.
function guardWeapon() {
  const model = new Model()
  model.box(0, 0.05, 0.05, 0.06, 0.09, 0.34, 0x26374b)
  model.box(0, 0, 0, 0.045, 0.16, 0.06, 0x101928)
  model.box(0, 0.04, -0.21, 0.05, 0.075, 0.2, 0x151c2a)
  model.rod(new V(0, 0.065, 0.21), new V(0, 0.065, 0.34), 0.019, 0x384353)
  const rifle = new T.Mesh(model.build(), new T.MeshBasicMaterial({ vertexColors: true }))
  const flash = new T.Mesh(
    new T.OctahedronGeometry(0.11),
    new T.MeshBasicMaterial({ color: new T.Color(8, 3, 0.5) }),
  )
  flash.position.set(0, 0.065, 0.4)
  rifle.add(flash)
  return { rifle, flash }
}

/** Build once per rig. The walk clip runs in place and is sampled by distance travelled. */
export function terraceActor(asset: GLTF, index: number, officer = false) {
  const root = new T.Group()
  // Keep the contact shadow level as the rig tips backwards around the hips.
  const pose = new T.Group()
  root.add(pose)
  pose.add(asset.scene)
  const tint = new T.Color()
  asset.scene.traverse((node) => {
    if (!(node instanceof T.SkinnedMesh)) return
    const material = new T.MeshMatcapMaterial({ map: node.material.map })
    material.onBeforeCompile = (shader) => {
      shader.uniforms.coatTint = { value: tint }
      shader.fragmentShader = 'uniform vec3 coatTint;\n' + shader.fragmentShader
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', lighting)
    }
    node.material.dispose()
    node.material = material
    node.frustumCulled = false
  })
  const bone = (name: string) => root.getObjectByName('mixamorig' + name)!
  const head = bone('Head'),
    chest = bone('Spine2'),
    hand = bone('RightHand')
  const joints = [
    head,
    chest,
    bone('RightArm'),
    bone('RightForeArm'),
    bone('LeftArm'),
    bone('LeftForeArm'),
    bone('LeftUpLeg'),
    bone('LeftLeg'),
    bone('RightUpLeg'),
    bone('RightLeg'),
  ]
  const original = joints.map((node) => node.quaternion.clone())
  const upper = limb(joints[2]),
    lower = limb(joints[3]),
    left = limb(joints[4]),
    wrist = limb(joints[5])
  const thighLeft = limb(joints[6]),
    calfLeft = limb(joints[7]),
    thighRight = limb(joints[8]),
    calfRight = limb(joints[9])
  const elbow = new T.Vector3()
  // Joint transforms are sampled with the actor root at the origin, facing +Z.
  function grip(
    joint: number,
    turn: ReturnType<typeof limb>,
    x: number,
    y: number,
    z: number,
    weight: number,
  ) {
    joints[joint].getWorldPosition(elbow)
    turn(x - elbow.x, y - elbow.y, z - elbow.z, weight)
  }
  const mixer = new T.AnimationMixer(asset.scene)
  const clip = asset.animations[0]
  const walk = mixer.clipAction(clip).play()
  const phone = index === 0 ? handset() : undefined
  if (phone) root.add(phone)
  const weapon = index ? guardWeapon() : undefined
  if (weapon) root.add(weapon.rifle)
  const glasses = index === 2 && !officer ? fieldGlasses() : undefined
  if (glasses) root.add(glasses)
  const shadow = new T.Mesh(
    new T.CircleGeometry(1, 24),
    new T.MeshBasicMaterial({
      color: 0x010719,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    }),
  )
  shadow.scale.set(0.36, 0.22, 1)
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.012
  root.add(shadow)
  let last = 0,
    moving = 0,
    raised = 0,
    check = 0,
    talk = 0,
    scanning = 0,
    searching = 0,
    bracing = 0,
    shielding = 0,
    listening = 0,
    sprint = 0,
    hanging = 0,
    compression = 0,
    aiming = 0

  function update(person: Subject, time: number, guard?: GuardRifle, suspended = false) {
    const dt = time < last ? Infinity : time - last
    last = time
    const blend = (value: number, on: boolean) =>
      T.MathUtils.damp(value, Number(on), cfg.gesture_response, dt)
    const firing = !person.down && !!(guard?.progress || guard?.flash)
    aiming = blend(aiming, firing)
    const gesture = person.down || firing ? undefined : person.gesture
    moving = blend(moving, person.speed > 0)
    sprint = blend(sprint, officer && person.speed > cfg.walk_mps[index])
    if (suspended) {
      hanging = 1
      compression = 0
    } else {
      if (hanging === 1 && !person.down) compression = 1
      hanging = blend(hanging, false)
      compression = blend(compression, false)
    }
    shadow.visible = !suspended
    raised = blend(raised, gesture === 'phone' || gesture === 'radio')
    check = blend(check, gesture === 'check')
    talk = blend(talk, gesture === 'speak')
    scanning = blend(scanning, gesture === 'scan')
    searching = blend(searching, gesture === 'search')
    bracing = blend(bracing, gesture === 'brace' && !suspended)
    shielding = blend(shielding, gesture === 'shield')
    listening = blend(listening, gesture === 'listen')

    // Pose in an unrotated frame. Restore the last clip sample before applying
    // gestures so paused frames cannot accumulate head or arm rotations.
    root.rotation.y = 0
    pose.rotation.x = 0
    pose.position.setScalar(0)
    root.position.set(0, 0, 0)
    for (let i = 0; i < joints.length; i++) joints[i].quaternion.copy(original[i])
    walk.weight = moving
    // The three authored walking clips lift the planted sole 2–3 cm above bind height.
    asset.scene.position.y = -0.027 * moving
    mixer.setTime(((person.travel / cfg.stride_m) % 1) * clip.duration)
    for (let i = 0; i < joints.length; i++) original[i].copy(joints[i].quaternion)
    const phase = time - person.fallTime(time) + index * 2
    const wave = Math.sin(phase * 3.5)
    const scan = 0.12 + 0.48 * scanning
    head.rotateY(scan * Math.sin(phase * 1.5) + 0.07 * wave)
    head.rotateX(0.32 * bracing + 0.49 * check + (0.042 + 0.078 * listening) * Math.sin(phase * 4))
    chest.rotateX(0.55 * bracing + 0.023 * Math.sin(phase * 2.6) + check * 0.09)
    chest.rotateY(0.08 * Math.sin(phase * 1.6))
    const rest = 1 - moving
    upper(
      -0.2 + 0.23 * raised + searching * 0.18,
      -1 + raised * 0.69 + searching * 0.7,
      0.08 + searching * 0.76 + 0.76 * raised + 0.58 * check + talk * 0.35,
      rest,
    )
    lower(
      0.1 + searching * 0.38 + check * 0.6 + raised * 0.26,
      -1 + searching * 2.2 + raised * 2.2 + check * 1.4 + talk * (1.12 + 0.33 * wave),
      0.21 - searching * 0.73 - 1.22 * raised + check * 0.73 + talk * 0.84,
      rest,
    )
    left(
      0.22 + shielding - 0.2 * searching,
      -1 + shielding * 0.85 + 0.7 * searching,
      0.08 + bracing + 0.76 * searching,
      rest,
    )
    wrist(
      -0.12 - bracing - 0.36 * searching,
      -1 + bracing * 2 + searching * 2.2,
      0.25 + talk * 0.33 - 0.77 * searching,
      rest,
    )
    // Distance drives alternating running strides. During a fast-rope insertion the
    // high hand grips above the helmet and the lower hand brakes near the harness.
    if (officer) {
      const stride = Math.sin(
        (person.travel * Math.PI * 2) /
          (cfg.stride_m * Math.sqrt(police.run_mps / cfg.walk_mps[index])),
      )
      const run = sprint * (1 - aiming)
      chest.rotateX(0.22 * run - 0.22 * hanging + 0.32 * compression)
      thighLeft(-0.1, -1, 0.28 + stride, run)
      thighRight(0.1, -1, 0.28 - stride, run)
      calfLeft(0, -1, -0.25 - Math.max(0, -stride), run)
      calfRight(0, -1, -0.25 - Math.max(0, stride), run)
      if (hanging > 0 || compression > 0) {
        upper(0.15, 0.9, 0.5, hanging)
        grip(3, lower, 0, 1.96, 0.18, hanging)
        left(-0.14, -1, 0.3, hanging)
        grip(5, wrist, 0, 1.38, 0.18, hanging)
        const tuck = Math.max(hanging, compression)
        thighLeft(-0.28, -0.75, 0.82, tuck)
        thighRight(0.3, -0.8, 0.62, tuck)
        calfLeft(0.08, -1, -0.63, tuck)
        calfRight(-0.1, -1, -0.72, tuck)
      }
    }
    if (weapon) {
      weapon.rifle.visible = !person.down && (officer ? hanging < 0.5 : aiming > 0.1)
      if (weapon.rifle.visible) {
        if (officer) {
          // Keep the rifle low while running, then shoulder it with the warning.
          upper(0.24, -1, 0.1, 1)
          lower(0.37, 0.05, 1, 1)
          left(-0.35, -1, 0.8, 1)
          wrist(0.57, -0.22, 1, 1)
        }
        const pitch = officer
          ? T.MathUtils.lerp(-0.66, guard?.pitch ?? 0, aiming)
          : (guard?.pitch ?? 0)
        upper(0.24, -0.45, 1, aiming)
        lower(0.13, 0.65 + Math.sin(pitch), 1, aiming)
        left(-0.32, -0.4, 1, aiming)
        wrist(-0.65, 0.55 + Math.sin(pitch), 1, aiming)
        hand.getWorldPosition(weapon.rifle.position)
        if (officer) {
          const right = weapon.rifle.position
          grip(
            5,
            wrist,
            right.x,
            right.y + 0.18 * Math.sin(pitch),
            right.z + 0.18 * Math.cos(pitch),
            1,
          )
        }
        weapon.rifle.rotation.x = -pitch
        weapon.flash.visible = !!guard?.flash
      }
    }
    if (glasses) {
      glasses.visible = searching > 0.8 && !firing
      if (glasses.visible) {
        head.getWorldPosition(glasses.position)
        glasses.position.y += 0.105
        glasses.position.z += 0.18
      }
    }
    if (phone) {
      phone.visible = raised + check > 0.1
      hand.getWorldPosition(phone.position)
      phone.position.x += raised * 0.031
      phone.position.z -= raised * 0.04
      phone.position.y += 0.092
      phone.rotation.y = (check * Math.PI) / 2 - raised * 0.23
    }
    // Lower the hips under gravity, then settle on the back with the limbs tucked.
    const halfHeight = cfg.height_m[index] / 2
    const fall = Math.min(
      1,
      person.fallTime(time) * Math.sqrt(physics.movement.gravity / (2 * halfHeight)),
    )
    const angle = Math.acos(1 - fall * fall)
    pose.rotation.x = -angle
    pose.position.y = 0.16 * fall - 0.16 * compression
    pose.position.z = halfHeight * Math.sin(angle) - 0.18 * hanging
    shadow.scale.y = T.MathUtils.lerp(0.22, halfHeight, fall)
    if (person.down) {
      if (phone) phone.visible = false
      if (glasses) glasses.visible = false
    }
    root.position.copy(person.position)
    root.rotation.y = person.yaw
  }
  return { root, update, tint }
}
