import * as THREE from 'three'
import { loadGlbArrayBuffer, parseGlbScene } from '../core/glb-import.ts'
import type { ObjectDefinition, PartSpec } from '../core/types.ts'

const CM_TO_M = 0.01

interface GlbPartMeta {
  label: string
  explodeOffset: [number, number, number]
  guideAnchors?: Array<[number, number, number]>
  calloutAnchor?: [number, number, number]
}

const PART_META: Record<string, GlbPartMeta> = {
  frame: {
    label: 'FRAME (HTX-415)',
    explodeOffset: [0, 0, 0],
    calloutAnchor: [0.095, 0.024, 0.095],
  },
  motor1: {
    label: 'Front-Left Motor',
    explodeOffset: [-0.028, 0.018, -0.028],
    guideAnchors: [[-0.147, 0.045, -0.147]],
  },
  motor2: {
    label: 'Front-Right Motor',
    explodeOffset: [0.028, 0.018, -0.028],
    guideAnchors: [[0.147, 0.045, -0.147]],
  },
  motor3: {
    label: 'Rear-Left Motor',
    explodeOffset: [-0.028, 0.018, 0.028],
    guideAnchors: [[-0.147, 0.045, 0.147]],
  },
  motor4: {
    label: 'Rear-Right Motor',
    explodeOffset: [0.028, 0.018, 0.028],
    guideAnchors: [[0.147, 0.045, 0.147]],
  },
  prop1: {
    label: 'Propeller #1',
    explodeOffset: [-0.028, 0.062, -0.028],
    guideAnchors: [[-0.147, 0.068, -0.147]],
  },
  prop2: {
    label: 'PROPELLER',
    explodeOffset: [0.028, 0.062, -0.028],
    guideAnchors: [[0.147, 0.068, -0.147]],
    calloutAnchor: [0.147, 0.070, -0.147],
  },
  prop3: {
    label: 'Propeller #3',
    explodeOffset: [-0.028, 0.062, 0.028],
    guideAnchors: [[-0.147, 0.068, 0.147]],
  },
  prop4: {
    label: 'Propeller #4',
    explodeOffset: [0.028, 0.062, 0.028],
    guideAnchors: [[0.147, 0.068, 0.147]],
  },
  stack: {
    label: 'FC / ESC Stack',
    explodeOffset: [0, 0.028, 0],
    guideAnchors: [[0, 0.019, 0]],
  },
  missionComputer: {
    label: 'MISSION COMPUTER',
    explodeOffset: [0, 0.052, 0],
    guideAnchors: [[0.001, 0.033, 0]],
    calloutAnchor: [0.005, 0.036, 0.012],
  },
  battery: {
    label: 'BATTERY PACK',
    explodeOffset: [0, 0.088, 0],
    guideAnchors: [[0, 0.057, 0]],
    calloutAnchor: [0, 0.064, 0.018],
  },
  power: {
    label: 'Power Lead & XT60',
    explodeOffset: [-0.032, 0.034, 0],
    guideAnchors: [[-0.087, 0.045, 0]],
  },
  camera: {
    label: 'STEREO VISION CAM',
    explodeOffset: [0.056, 0.008, 0],
    guideAnchors: [[0.077, 0.020, 0]],
    calloutAnchor: [0.082, 0.024, 0],
  },
  vtx: {
    label: 'VTX Module',
    explodeOffset: [-0.036, 0.024, 0],
    guideAnchors: [[-0.060, 0.025, 0]],
  },
  receiver: {
    label: 'Radio Receiver',
    explodeOffset: [-0.030, 0.014, 0],
    guideAnchors: [[-0.058, 0.011, 0]],
  },
  antennas: {
    label: 'RF Antennas',
    explodeOffset: [-0.046, 0.050, 0],
    guideAnchors: [[-0.088, 0.052, 0]],
  },
  gps: {
    label: 'GPS MAST',
    explodeOffset: [-0.042, 0.078, 0],
    guideAnchors: [[-0.079, 0.080, 0]],
    calloutAnchor: [-0.079, 0.115, 0],
  },
  cables: {
    label: 'Wiring Harness',
    explodeOffset: [0, 0.012, 0],
  },
  armTipAccessories: {
    label: 'Arm Tip Guards & LEDs',
    explodeOffset: [0, -0.020, 0],
  },
  payload: {
    label: 'UNDERBELLY PAYLOAD',
    explodeOffset: [0, -0.048, 0],
    guideAnchors: [[0, -0.018, 0]],
    calloutAnchor: [0, -0.028, 0.024],
  },
  skids: {
    label: 'MATRICE SKIDS',
    explodeOffset: [0, -0.082, 0],
    guideAnchors: [
      [-0.07, -0.03, 0],
      [0.07, -0.03, 0],
    ],
    calloutAnchor: [0.16, -0.145, 0.085],
  },
}

const PROP_NAMES = new Set(['prop1', 'prop2', 'prop3', 'prop4'])

// Tangential rest angles (compensated for the GLB blade's -4.4° chord offset) so each prop sits perpendicular to its arm.
const PROP_BASE_ROTATION_DEG: Record<string, number> = {
  prop1: 40.6,
  prop2: -49.4,
  prop3: -49.4,
  prop4: 40.6,
}

export const fpvDroneCustomDefinition: ObjectDefinition = {
  id: 'fpv-drone-custom',
  name: 'Custom FPV Quadrotor (HTX-415)',
  category: 'Imported GLB Asset',
  defaultDimensionsMm: [549, 284, 547],
  defaultView: {
    azimuthDeg: 38,
    elevationDeg: 24,
    blueprintCode: 'FPV-01',
  },
  materialSlots: [],
  params: [
    {
      id: 'propSpinDeg',
      label: 'Propeller Spin',
      type: 'slider',
      min: 0,
      max: 360,
      step: 15,
      defaultValue: 0,
      unit: 'deg',
    },
    {
      id: 'showProps',
      label: 'Show Propellers',
      type: 'toggle',
      defaultValue: true,
    },
    {
      id: 'showSkids',
      label: 'Show Landing Skids',
      type: 'toggle',
      defaultValue: true,
    },
    {
      id: 'showPayload',
      label: 'Show Payload',
      type: 'toggle',
      defaultValue: true,
    },
    {
      id: 'showCables',
      label: 'Show Wiring Harness',
      type: 'toggle',
      defaultValue: true,
    },
    {
      id: 'showArmAccessories',
      label: 'Show Arm Tip Modules',
      type: 'toggle',
      defaultValue: true,
    },
  ],
  build() {
    return {
      root: new THREE.Group(),
      parts: [],
      groundingMode: 'auto-y0',
    }
  },
  async buildAsync(ctx) {
    const showProps = ctx.params.showProps !== false
    const showSkids = ctx.params.showSkids !== false
    const showPayload = ctx.params.showPayload !== false
    const showCables = ctx.params.showCables !== false
    const showArmAccessories = ctx.params.showArmAccessories !== false
    const propSpinRad = THREE.MathUtils.degToRad(Number(ctx.params.propSpinDeg ?? 0))

    const buffer = await loadGlbArrayBuffer('imports/fpv-drone-custom.glb')
    const gltfScene = await parseGlbScene(buffer, ctx.tracker)

    const root = new THREE.Group()
    root.name = 'fpv_drone_custom_root'
    const parts: PartSpec[] = []

    const containerNode =
      gltfScene.children.length === 1 && !gltfScene.children[0].name
        ? gltfScene.children[0]
        : gltfScene

    const topGroups = [...containerNode.children]
    const tmpBox = new THREE.Box3()
    const center = new THREE.Vector3()

    for (const srcGroup of topGroups) {
      const id = srcGroup.name || `part_${parts.length}`
      if (!showProps && PROP_NAMES.has(id)) continue
      if (!showSkids && id === 'skids') continue
      if (!showPayload && id === 'payload') continue
      if (!showCables && id === 'cables') continue
      if (!showArmAccessories && id === 'armTipAccessories') continue

      const meta = PART_META[id]
      const wrapper = new THREE.Group()
      wrapper.name = id

      const metricGroup = new THREE.Group()
      metricGroup.scale.setScalar(CM_TO_M)
      metricGroup.add(srcGroup)

      // Drop 0-opacity placeholder rotor blur discs that block Blueprint HLR and cast fake disc shadows
      const invisibleDiscs: THREE.Object3D[] = []
      srcGroup.traverse(obj => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        const mat = mesh.material as THREE.MeshStandardMaterial
        if (mat && mat.transparent && mat.opacity <= 0.02) {
          invisibleDiscs.push(mesh)
        }
      })
      for (const disc of invisibleDiscs) {
        disc.parent?.remove(disc)
      }

      metricGroup.updateMatrixWorld(true)

      const propTotalRotRad = PROP_NAMES.has(id)
        ? propSpinRad + THREE.MathUtils.degToRad(PROP_BASE_ROTATION_DEG[id] ?? 0)
        : 0

      if (PROP_NAMES.has(id) && Math.abs(propTotalRotRad) > 1e-5) {
        tmpBox.setFromObject(metricGroup)
        tmpBox.getCenter(center)
        const spinPivot = new THREE.Group()
        spinPivot.position.set(center.x, 0, center.z)
        spinPivot.rotation.y = propTotalRotRad
        metricGroup.position.set(-center.x, 0, -center.z)
        spinPivot.add(metricGroup)
        wrapper.add(spinPivot)
      } else {
        wrapper.add(metricGroup)
      }

      root.add(wrapper)
      parts.push({
        id,
        label: meta?.label ?? id,
        object3D: wrapper,
        technicalRole: 'solid',
        explodeOffset: meta?.explodeOffset ?? [0, 0.02, 0],
        explodeSpace: 'world',
        guideAnchors: meta?.guideAnchors,
        calloutAnchor: meta?.calloutAnchor,
      })
    }

    return {
      root,
      parts,
      groundingMode: 'auto-y0',
    }
  },
}
