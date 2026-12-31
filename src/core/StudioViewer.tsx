import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import {
  downloadAssemblyForBlender,
  downloadViewportAsSvg,
  downloadViewportAsTransparentPng,
} from './export-formats.ts'
import { downloadAssemblyAsGlb } from './export-glb.ts'
import { createPrng } from './geometry.ts'
import { createMaterialSlotManager, createResourceTracker, type MaterialSlotManager } from './materials.ts'
import {
  computeContourStrokeWidthPx,
  createStudioAssemblyController,
  isStudioHelper,
  type StudioAssemblyController,
} from './technical-overlays.ts'
import type {
  CameraAngles,
  CameraPreset,
  CameraProjectionMode,
  ExportRequest,
  MaterialSlotOverride,
  ObjectDefinition,
  ProjectedCallout,
  StudioRenderMode,
} from './types.ts'

export interface StudioViewerProps {
  definition: ObjectDefinition
  paramValues: Record<string, number | boolean | string>
  slotOverrides: Record<string, MaterialSlotOverride>
  renderMode: StudioRenderMode
  projectionMode: CameraProjectionMode
  cameraPreset: CameraPreset
  cameraResetNonce: number
  cameraAngle: CameraAngles
  cameraAngleNonce: number
  onCameraAngleChange?: (angles: CameraAngles) => void
  explodePercent: number
  edgeDetailPercent?: number
  creasesPercent?: number
  textureDetailsVisible?: boolean
  textureBgVisible?: boolean
  textureBgOpacityPercent?: number
  dashedGuidesVisible: boolean
  calloutsVisible: boolean
  visibleParts: Record<string, boolean>
  onHoverPart?: (partId: string | null) => void
  onPartsReady?: (parts: Array<{ id: string; label: string }>) => void
  onExportReady?: (exporter: (req: ExportRequest) => Promise<void>) => void
}

interface ViewerRuntime {
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  perspCam: THREE.PerspectiveCamera
  orthoCam: THREE.OrthographicCamera
  activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera
  controls: OrbitControls
  envTexture: THREE.Texture
  pmrem: THREE.PMREMGenerator
  ambientLight: THREE.AmbientLight
  hemiLight: THREE.HemisphereLight
  dirLight: THREE.DirectionalLight
  fillLight: THREE.DirectionalLight
  ground: THREE.Mesh
  grid: THREE.GridHelper
}

export const StudioViewer: React.FC<StudioViewerProps> = ({
  definition,
  paramValues,
  slotOverrides,
  renderMode,
  projectionMode,
  cameraPreset,
  cameraResetNonce,
  cameraAngle,
  cameraAngleNonce,
  onCameraAngleChange,
  explodePercent,
  edgeDetailPercent = 50,
  creasesPercent = 50,
  textureDetailsVisible = true,
  textureBgVisible = true,
  textureBgOpacityPercent = 100,
  dashedGuidesVisible,
  calloutsVisible,
  visibleParts,
  onHoverPart,
  onPartsReady,
  onExportReady,
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const runtimeRef = useRef<ViewerRuntime | null>(null)
  const slotManagerRef = useRef<MaterialSlotManager | null>(null)
  const controllerRef = useRef<StudioAssemblyController | null>(null)
  const prevObjectIdRef = useRef<string | null>(null)
  const lastFramedObjectIdRef = useRef<string | null>(null)
  const renderFrameFnRef = useRef<((skipGroundAndGrid?: boolean) => void) | null>(null)

  // Live mirrors for RAF loop & exporters without recreating WebGL context
  const calloutsVisibleRef = useRef(calloutsVisible)
  calloutsVisibleRef.current = calloutsVisible
  const dashedGuidesVisibleRef = useRef(dashedGuidesVisible)
  dashedGuidesVisibleRef.current = dashedGuidesVisible
  const explodePercentRef = useRef(explodePercent)
  explodePercentRef.current = explodePercent
  const edgeDetailPercentRef = useRef(edgeDetailPercent)
  edgeDetailPercentRef.current = edgeDetailPercent
  const creasesPercentRef = useRef(creasesPercent)
  creasesPercentRef.current = creasesPercent
  const textureDetailsVisibleRef = useRef(textureDetailsVisible)
  textureDetailsVisibleRef.current = textureDetailsVisible
  const textureBgVisibleRef = useRef(textureBgVisible)
  textureBgVisibleRef.current = textureBgVisible
  const textureBgOpacityPercentRef = useRef(textureBgOpacityPercent)
  textureBgOpacityPercentRef.current = textureBgOpacityPercent
  const renderModeRef = useRef(renderMode)
  renderModeRef.current = renderMode
  const projectionModeRef = useRef(projectionMode)
  projectionModeRef.current = projectionMode
  const cameraPresetRef = useRef(cameraPreset)
  cameraPresetRef.current = cameraPreset
  const onHoverPartRef = useRef(onHoverPart)
  onHoverPartRef.current = onHoverPart
  const onCameraAngleChangeRef = useRef(onCameraAngleChange)
  onCameraAngleChangeRef.current = onCameraAngleChange
  const visiblePartsRef = useRef(visibleParts)
  visiblePartsRef.current = visibleParts

  const isApplyingAngleRef = useRef(false)
  const cameraAngleRef = useRef(cameraAngle)
  cameraAngleRef.current = cameraAngle
  const lastEmittedAngleRef = useRef<CameraAngles>({ horizontalDeg: 38, verticalDeg: 28 })

  const [callouts, setCallouts] = useState<ProjectedCallout[]>([])
  const calloutsRef = useRef<ProjectedCallout[]>([])
  calloutsRef.current = callouts
  const lastCalloutSigRef = useRef<string>('')

  const computeAnglesFromCamera = (
    cam: THREE.Camera,
    target: THREE.Vector3
  ): CameraAngles => {
    const dx = cam.position.x - target.x
    const dy = cam.position.y - target.y
    const dz = cam.position.z - target.z
    const horizDist = Math.max(1e-6, Math.hypot(dx, dz))
    const horizontalDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(dx, dz)) * 10) / 10
    const verticalDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(dy, horizDist)) * 10) / 10
    return { horizontalDeg, verticalDeg }
  }

  const syncOrthoFrustum = (rt: ViewerRuntime, radius: number) => {
    const container = containerRef.current
    const w = Math.max(1, container?.clientWidth ?? 1200)
    const h = Math.max(1, container?.clientHeight ?? 800)
    const aspect = w / h
    const dist = Math.max(0.05, rt.perspCam.position.distanceTo(rt.controls.target))
    const minHalfH = Math.max(radius * 1.42, (radius * 1.62) / Math.max(0.45, aspect))
    const halfH = Math.max(
      minHalfH,
      dist * Math.tan(THREE.MathUtils.degToRad(rt.perspCam.fov * 0.5)) * 1.15
    )
    rt.orthoCam.left = -halfH * aspect
    rt.orthoCam.right = halfH * aspect
    rt.orthoCam.top = halfH
    rt.orthoCam.bottom = -halfH
    rt.orthoCam.near = Math.max(0.002, radius * 0.015)
    rt.orthoCam.far = Math.max(10, radius * 35)
    rt.orthoCam.updateProjectionMatrix()
  }

  const applyCameraPreset = (
    rt: ViewerRuntime,
    ctrl: StudioAssemblyController,
    preset: CameraPreset
  ) => {
    const container = containerRef.current
    const w = Math.max(1, container?.clientWidth ?? 1200)
    const h = Math.max(1, container?.clientHeight ?? 800)
    const aspect = w / h

    const center = new THREE.Vector3()
    ctrl.assembledBounds.getCenter(center)
    const r = ctrl.boundRadius
    const dist = (r * 3.15) / Math.min(1, Math.pow(Math.max(0.45, aspect), 0.72))

    const azDefault = THREE.MathUtils.degToRad(definition.defaultView?.azimuthDeg ?? 42)
    const elDefault = THREE.MathUtils.degToRad(definition.defaultView?.elevationDeg ?? 32)

    const pos = new THREE.Vector3()
    switch (preset) {
      case 'iso':
        pos.set(
          center.x + Math.sin(azDefault) * Math.cos(elDefault) * dist,
          center.y + Math.sin(elDefault) * dist,
          center.z + Math.cos(azDefault) * Math.cos(elDefault) * dist
        )
        break
      case 'top':
        pos.set(center.x, center.y + dist * 1.15, center.z + 0.0005)
        break
      case 'front':
        pos.set(center.x, center.y + r * 0.12, center.z + dist * 1.08)
        break
      case 'side':
        pos.set(center.x + dist * 1.08, center.y + r * 0.12, center.z)
        break
    }

    isApplyingAngleRef.current = true
    rt.perspCam.position.copy(pos)
    rt.orthoCam.position.copy(pos)
    rt.orthoCam.zoom = 1
    rt.controls.target.copy(center)
    syncOrthoFrustum(rt, r)
    rt.controls.update()
    isApplyingAngleRef.current = false

    const synced = computeAnglesFromCamera(rt.activeCam, rt.controls.target)
    lastEmittedAngleRef.current = synced
    onCameraAngleChangeRef.current?.(synced)
  }

  // Scope 1: Mount WebGLRenderer, PMREM, Cameras, OrbitControls & Lights ONCE
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const width = Math.max(1, container.clientWidth)
    const height = Math.max(1, container.clientHeight)
    const aspect = width / height

    const scene = new THREE.Scene()
    const perspCam = new THREE.PerspectiveCamera(36, aspect, 0.005, 30)
    perspCam.position.set(0.6, 0.45, 0.75)

    const orthoCam = new THREE.OrthographicCamera(-aspect * 0.5, aspect * 0.5, 0.5, -0.5, 0.005, 30)
    orthoCam.position.copy(perspCam.position)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.2
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.setClearColor(0x000000, 0)
    container.appendChild(renderer.domElement)

    const pmrem = new THREE.PMREMGenerator(renderer)
    pmrem.compileEquirectangularShader()
    const roomEnv = new RoomEnvironment()
    const envTexture = pmrem.fromScene(roomEnv, 0.04).texture
    roomEnv.dispose()
    scene.environment = envTexture
    scene.environmentIntensity = 1.15

    const controls = new OrbitControls(perspCam, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enableRotate = true
    controls.enablePan = true
    controls.enableZoom = true
    controls.screenSpacePanning = true

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.78)
    scene.add(ambientLight)

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdbeafe, 0.72)
    scene.add(hemiLight)

    const dirLight = new THREE.DirectionalLight(0xffffff, 2.0)
    dirLight.position.set(1.2, 2.2, 1.1)
    dirLight.castShadow = true
    dirLight.shadow.mapSize.set(2048, 2048)
    dirLight.shadow.bias = -0.0003
    scene.add(dirLight)

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.85)
    fillLight.position.set(-1.3, 1.1, -1.0)
    scene.add(fillLight)

    const groundGeom = new THREE.CircleGeometry(1.5, 64)
    groundGeom.rotateX(-Math.PI / 2)
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.28 })
    const ground = new THREE.Mesh(groundGeom, groundMat)
    ground.name = 'ground'
    ground.receiveShadow = true
    scene.add(ground)

    const grid = new THREE.GridHelper(2.4, 24, 0x94a3b8, 0xe2e8f0)
    grid.name = 'grid'
    grid.position.y = -0.0005
    ;(grid.material as THREE.Material).transparent = true
    ;(grid.material as THREE.Material).opacity = 0.55
    scene.add(grid)

    const rt: ViewerRuntime = {
      scene,
      renderer,
      perspCam,
      orthoCam,
      activeCam: perspCam,
      controls,
      envTexture,
      pmrem,
      ambientLight,
      hemiLight,
      dirLight,
      fillLight,
      ground,
      grid,
    }
    runtimeRef.current = rt
    ;(window as unknown as Record<string, unknown>).__studioViewer = rt

    const onControlsChange = () => {
      if (isApplyingAngleRef.current) return
      const next = computeAnglesFromCamera(rt.activeCam, rt.controls.target)
      const prev = lastEmittedAngleRef.current
      if (
        Math.abs(next.horizontalDeg - prev.horizontalDeg) >= 0.1 ||
        Math.abs(next.verticalDeg - prev.verticalDeg) >= 0.1
      ) {
        lastEmittedAngleRef.current = next
        onCameraAngleChangeRef.current?.(next)
      }
    }
    controls.addEventListener('change', onControlsChange)

    // Pointer hover inspection
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const onPointerMove = (e: MouseEvent) => {
      const ctrl = controllerRef.current
      if (!ctrl || !onHoverPartRef.current) return
      const rect = renderer.domElement.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, rt.activeCam)
      const hits = raycaster.intersectObjects(ctrl.root.children, true)
      for (const hit of hits) {
        if (isStudioHelper(hit.object) || !hit.object.visible) continue
        let cur: THREE.Object3D | null = hit.object
        while (cur && cur !== ctrl.root) {
          if (cur.userData?.partId) {
            onHoverPartRef.current(cur.userData.partId as string)
            return
          }
          cur = cur.parent
        }
      }
      onHoverPartRef.current(null)
    }
    renderer.domElement.addEventListener('mousemove', onPointerMove)

    // Screen-space Normal+Depth contour pass for Outline & Blueprint modes:
    // reveals clean block silhouettes & part-to-part intersections (e.g. ribs/latches) without curve striping.
    const backingW = Math.max(1, renderer.domElement.width)
    const backingH = Math.max(1, renderer.domElement.height)
    const normalDepthRT = new THREE.WebGLRenderTarget(backingW, backingH, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
    })
    normalDepthRT.depthTexture = new THREE.DepthTexture(backingW, backingH)
    normalDepthRT.depthTexture.type = THREE.UnsignedIntType

    const normalDepthMat = new THREE.ShaderMaterial({
      name: 'studio-contour-normal-depth',
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vViewNormal;
        void main() {
          vec4 localPos = vec4(position, 1.0);
          vec3 nrm = normal;
          #ifdef USE_INSTANCING
            localPos = instanceMatrix * localPos;
            nrm = mat3(instanceMatrix) * nrm;
          #endif
          vViewNormal = normalize(normalMatrix * nrm);
          gl_Position = projectionMatrix * modelViewMatrix * localPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vViewNormal;
        void main() {
          vec3 n = normalize(vViewNormal);
          if (!gl_FrontFacing) n = -n;
          gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
        }
      `,
    })

    const contourMat = new THREE.ShaderMaterial({
      name: 'studio-contour-overlay',
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        tNormal: { value: normalDepthRT.texture },
        tDepth: { value: normalDepthRT.depthTexture },
        uResolution: { value: new THREE.Vector2(backingW, backingH) },
        uColor: { value: new THREE.Color('#0f172a') },
        uNear: { value: 0.005 },
        uFar: { value: 30.0 },
        uIsOrtho: { value: 0.0 },
        uBoundRadius: { value: 0.35 },
        uDepthThresh: { value: 1.0 },
        uNormalThresh: { value: 0.16 },
        uStepPx: { value: 1.2 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tNormal;
        uniform sampler2D tDepth;
        uniform vec2 uResolution;
        uniform vec3 uColor;
        uniform float uNear;
        uniform float uFar;
        uniform float uIsOrtho;
        uniform float uBoundRadius;
        uniform float uDepthThresh;
        uniform float uNormalThresh;
        uniform float uStepPx;
        varying vec2 vUv;

        float linearize(float fragZ) {
          if (uIsOrtho > 0.5) {
            return uNear + fragZ * (uFar - uNear);
          }
          float denom = (uFar - uNear) * fragZ - uFar;
          return abs(denom) > 1e-6 ? -(uNear * uFar) / denom : uFar;
        }

        void main() {
          vec4 c = texture2D(tNormal, vUv);
          if (c.a < 0.5) discard;

          vec2 skyPx = vec2(max(1.0, uStepPx * 0.65)) / max(uResolution, vec2(1.0));
          vec2 skyOffsets[4];
          skyOffsets[0] = vec2(skyPx.x, 0.0);
          skyOffsets[1] = vec2(-skyPx.x, 0.0);
          skyOffsets[2] = vec2(0.0, skyPx.y);
          skyOffsets[3] = vec2(0.0, -skyPx.y);

          for (int i = 0; i < 4; i++) {
            if (texture2D(tNormal, vUv + skyOffsets[i]).a < 0.5) {
              gl_FragColor = vec4(uColor, 1.0);
              return;
            }
          }

          // One-sided forward sample prevents 2x double-width lines on interior seams
          vec2 seamPx = vec2(max(1.0, uStepPx)) / max(uResolution, vec2(1.0));
          float dC = linearize(texture2D(tDepth, vUv).x);
          vec3 nC = normalize(c.rgb * 2.0 - 1.0);
          float depthUnit = max(0.012, uBoundRadius * 0.042);

          vec2 seamOffsets[2];
          seamOffsets[0] = vec2(seamPx.x, 0.0);
          seamOffsets[1] = vec2(0.0, seamPx.y);

          for (int i = 0; i < 2; i++) {
            vec2 sampleUv = vUv + seamOffsets[i];
            vec4 nSample = texture2D(tNormal, sampleUv);
            if (nSample.a < 0.5) {
              gl_FragColor = vec4(uColor, 1.0);
              return;
            }
            float dN = linearize(texture2D(tDepth, sampleUv).x);
            float depthJump = abs(dC - dN) / depthUnit;
            vec3 nN = normalize(nSample.rgb * 2.0 - 1.0);
            float nDiff = 1.0 - max(-1.0, dot(nC, nN));
            if (depthJump > uDepthThresh || nDiff > uNormalThresh) {
              gl_FragColor = vec4(uColor, 1.0);
              return;
            }
          }

          discard;
        }
      `,
    })

    const contourScene = new THREE.Scene()
    const contourCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const contourQuadGeom = new THREE.PlaneGeometry(2, 2)
    const contourQuad = new THREE.Mesh(contourQuadGeom, contourMat)
    contourQuad.frustumCulled = false
    contourScene.add(contourQuad)

    const renderActiveFrame = (skipGroundAndGrid = false) => {
      const ctrl = controllerRef.current
      const mode = renderModeRef.current
      if (mode === 'pbr' || !ctrl) {
        renderer.render(scene, rt.activeCam)
        return
      }

      const prevGroundVis = ground.visible
      const prevGridVis = grid.visible
      const prevOverride = scene.overrideMaterial
      const prevRT = renderer.getRenderTarget()
      const prevAutoClear = renderer.autoClear
      const prevClearCol = new THREE.Color()
      renderer.getClearColor(prevClearCol)
      const prevClearAlpha = renderer.getClearAlpha()

      try {
        // 1. Prepass: Normal + Depth buffer of opaque solid geometry only
        ground.visible = false
        grid.visible = false
        ctrl.withSolidDepthMask(() => {
          scene.overrideMaterial = normalDepthMat
          renderer.setRenderTarget(normalDepthRT)
          renderer.setClearColor(0x8080ff, 0)
          renderer.clear()
          renderer.render(scene, rt.activeCam)
        })
      } finally {
        scene.overrideMaterial = prevOverride
        renderer.setRenderTarget(prevRT)
        renderer.setClearColor(prevClearCol, prevClearAlpha)
        ground.visible = skipGroundAndGrid ? false : prevGroundVis
        grid.visible = skipGroundAndGrid ? false : prevGridVis
      }

      // 2. Main technical render (cel / HLR + LineSegments2 creases + guides)
      renderer.clear()
      renderer.render(scene, rt.activeCam)

      // 3. Composite CAD outer Normal+Depth silhouette & seam contours on top (driven strictly by Edge detail)
      const dt = THREE.MathUtils.clamp(edgeDetailPercentRef.current, 0, 100) / 100
      const dpr = renderer.getPixelRatio()
      const contourStrokeCssPx = computeContourStrokeWidthPx(edgeDetailPercentRef.current)
      contourMat.uniforms.uResolution.value.set(renderer.domElement.width, renderer.domElement.height)
      contourMat.uniforms.uColor.value.set(mode === 'blueprint' ? '#2563eb' : '#111827')
      contourMat.uniforms.uNear.value = rt.activeCam.near
      contourMat.uniforms.uFar.value = rt.activeCam.far
      contourMat.uniforms.uIsOrtho.value =
        (rt.activeCam as THREE.PerspectiveCamera).isPerspectiveCamera ? 0.0 : 1.0
      contourMat.uniforms.uBoundRadius.value = ctrl.boundRadius
      contourMat.uniforms.uDepthThresh.value = THREE.MathUtils.lerp(1.65, 0.65, dt)
      contourMat.uniforms.uNormalThresh.value = THREE.MathUtils.lerp(0.55, 0.1, dt)
      contourMat.uniforms.uStepPx.value = Math.max(1.0, dpr * contourStrokeCssPx)

      try {
        renderer.autoClear = false
        renderer.render(contourScene, contourCam)
      } finally {
        renderer.autoClear = prevAutoClear
      }
    }
    renderFrameFnRef.current = renderActiveFrame

    const handleResize = () => {
      if (!container) return
      const w = Math.max(1, container.clientWidth)
      const h = Math.max(1, container.clientHeight)
      rt.perspCam.aspect = w / h
      rt.perspCam.updateProjectionMatrix()
      syncOrthoFrustum(rt, controllerRef.current?.boundRadius ?? 0.3)
      renderer.setSize(w, h)
      normalDepthRT.setSize(renderer.domElement.width, renderer.domElement.height)
      controllerRef.current?.setViewportSize(w, h)
    }

    const resizeObs = new ResizeObserver(handleResize)
    resizeObs.observe(container)

    let rafId = 0
    const animate = () => {
      rafId = requestAnimationFrame(animate)
      controls.update()
      renderActiveFrame()

      const ctrl = controllerRef.current
      if (ctrl && calloutsVisibleRef.current) {
        const w = container.clientWidth
        const h = container.clientHeight
        const next = ctrl.computeCallouts(rt.activeCam, w, h)
        const sig = next
          .map(
            c =>
              `${c.id}:${Math.round(c.anchorX)},${Math.round(c.anchorY)},${Math.round(c.labelY)},${c.side}`
          )
          .join('|')
        if (sig !== lastCalloutSigRef.current) {
          lastCalloutSigRef.current = sig
          setCallouts(next)
        }
      } else if (lastCalloutSigRef.current !== '') {
        lastCalloutSigRef.current = ''
        setCallouts([])
      }
    }
    animate()

    return () => {
      cancelAnimationFrame(rafId)
      resizeObs.disconnect()
      controls.removeEventListener('change', onControlsChange)
      renderer.domElement.removeEventListener('mousemove', onPointerMove)
      controllerRef.current?.dispose()
      controllerRef.current = null
      slotManagerRef.current?.dispose()
      slotManagerRef.current = null
      prevObjectIdRef.current = null
      lastFramedObjectIdRef.current = null
      controls.dispose()
      groundGeom.dispose()
      groundMat.dispose()
      grid.geometry.dispose()
      ;(grid.material as THREE.Material).dispose()
      contourQuadGeom.dispose()
      contourMat.dispose()
      normalDepthMat.dispose()
      normalDepthRT.dispose()
      renderFrameFnRef.current = null
      envTexture.dispose()
      pmrem.dispose()
      renderer.dispose()
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [])

  // Scope 2 & 3: Build/Rebuild Object Geometry when definition or structural params change
  // Preserves OrbitControls angle across param tweaks on the same object!
  useEffect(() => {
    const rt = runtimeRef.current
    const container = containerRef.current
    if (!rt || !container) return

    const objectSwitched = prevObjectIdRef.current !== definition.id
    prevObjectIdRef.current = definition.id

    // Recreate MaterialSlotManager only when switching object definitions
    if (objectSwitched || !slotManagerRef.current) {
      slotManagerRef.current?.dispose()
      slotManagerRef.current = createMaterialSlotManager(definition.materialSlots)
      slotManagerRef.current.applyOverrides(slotOverrides)
    }

    // Remove & dispose previous object geometry/overlays
    if (controllerRef.current) {
      rt.scene.remove(controllerRef.current.root)
      controllerRef.current.dispose()
      controllerRef.current = null
    }

    let cancelled = false
    const objectTracker = createResourceTracker()
    const buildCtx = {
      params: paramValues,
      tracker: objectTracker,
      mat: (slotId: string) => slotManagerRef.current!.get(slotId),
      prng: (seed?: number) => createPrng(seed ?? 1),
    }

    const mountBuildResult = (buildResult: ReturnType<typeof definition.build>) => {
      if (cancelled) {
        objectTracker.dispose()
        return
      }

      const ctrl = createStudioAssemblyController(buildResult, slotManagerRef.current!, objectTracker)
      ctrl.setViewportSize(container.clientWidth, container.clientHeight)
      ctrl.setPartVisibility(visiblePartsRef.current)
      ctrl.setDashedGuidesVisible(dashedGuidesVisibleRef.current)
      ctrl.setExplodeFactor(explodePercentRef.current / 100)
      ctrl.setEdgeDetail(edgeDetailPercentRef.current)
      ctrl.setCreases(creasesPercentRef.current)
      ctrl.setTextureDetailsVisible(textureDetailsVisibleRef.current)
      ctrl.setTextureBgVisible(textureBgVisibleRef.current)
      ctrl.setTextureBgOpacity(textureBgOpacityPercentRef.current)
      ctrl.setRenderMode(renderModeRef.current)

      rt.scene.add(ctrl.root)
      controllerRef.current = ctrl

      // Fit scene lights, shadow frustum, ground/grid, and near/far planes to object meter bounds
      const r = ctrl.boundRadius
      rt.perspCam.near = Math.max(0.002, r * 0.02)
      rt.perspCam.far = Math.max(10, r * 30)
      rt.perspCam.updateProjectionMatrix()

      rt.controls.minDistance = r * 0.45
      rt.controls.maxDistance = r * 14

      const isFrostedRef =
        definition.id === 'skytrack-pipeline-frosted-ref' ||
        definition.id === 'holographic-earth-globe-frosted'
      if (isFrostedRef) {
        rt.dirLight.position.set(-r * 2.4, r * 3.4, r * 1.5)
        rt.fillLight.position.set(r * 2.3, r * 1.8, r * 1.1)
        const sExtent = r * 1.35
        rt.dirLight.shadow.camera.left = -sExtent
        rt.dirLight.shadow.camera.right = sExtent
        rt.dirLight.shadow.camera.top = sExtent
        rt.dirLight.shadow.camera.bottom = -sExtent
        rt.dirLight.shadow.normalBias = 0.0004
      } else {
        rt.dirLight.position.set(r * 2.2, r * 3.8, r * 1.9)
        rt.fillLight.position.set(-r * 2.4, r * 1.8, -r * 1.8)
        const sExtent = r * 2.2
        rt.dirLight.shadow.camera.left = -sExtent
        rt.dirLight.shadow.camera.right = sExtent
        rt.dirLight.shadow.camera.top = sExtent
        rt.dirLight.shadow.camera.bottom = -sExtent
        rt.dirLight.shadow.normalBias = 0
      }
      rt.dirLight.shadow.camera.near = Math.max(0.01, r * 0.1)
      rt.dirLight.shadow.camera.far = r * 12
      rt.dirLight.shadow.camera.updateProjectionMatrix()

      rt.ground.scale.setScalar((r * 2.6) / 1.5)
      rt.grid.scale.setScalar((r * 3.6) / 2.4)

      if (lastFramedObjectIdRef.current !== definition.id) {
        lastFramedObjectIdRef.current = definition.id
        applyCameraPreset(rt, ctrl, cameraPresetRef.current)
      } else {
        syncOrthoFrustum(rt, r)
      }

      if (onPartsReady) {
        onPartsReady(ctrl.parts.map(p => ({ id: p.id, label: p.label })))
      }

      if (onExportReady) {
        onExportReady(async (req: ExportRequest) => {
          const currentCtrl = controllerRef.current
          const currentRt = runtimeRef.current
          if (!currentCtrl || !currentRt) return

          const w = Math.max(1, container.clientWidth)
          const h = Math.max(1, container.clientHeight)
          const activeCallouts =
            calloutsVisibleRef.current ? currentCtrl.computeCallouts(currentRt.activeCam, w, h) : []
          const [dimW, dimH, dimD] = definition.defaultDimensionsMm
          const bpCode =
            definition.defaultView?.blueprintCode ??
            `${definition.id.replace(/-/g, '_').toUpperCase()}_001`

          const center = new THREE.Vector3()
          currentCtrl.assembledBounds.getCenter(center)

          const captureCtx = {
            scene: currentRt.scene,
            renderer: currentRt.renderer,
            activeCam: currentRt.activeCam,
            ground: currentRt.ground,
            grid: currentRt.grid,
            target: currentRt.controls.target.clone(),
            viewportWidth: w,
            viewportHeight: h,
            boundRadius: currentCtrl.boundRadius,
            center,
            fovDeg: currentRt.perspCam.fov,
            renderMode: renderModeRef.current,
            projectionMode: projectionModeRef.current,
            cameraAngles: lastEmittedAngleRef.current,
            cameraPresetLabel: cameraPresetRef.current,
            explodePercent: explodePercentRef.current,
            edgeDetailPercent: edgeDetailPercentRef.current,
            creasesPercent: creasesPercentRef.current,
            dashedGuidesVisible: dashedGuidesVisibleRef.current,
            calloutsVisible: calloutsVisibleRef.current,
            callouts: activeCallouts,
            dimensionsMm: [dimW, dimH, dimD] as [number, number, number],
            blueprintCode: bpCode,
            objectName: definition.name,
            renderTransparentFrame: () => renderFrameFnRef.current?.(true),
          }

          switch (req.format) {
            case 'glb':
              await downloadAssemblyAsGlb(currentCtrl, `${definition.id}.glb`, req)
              break
            case 'blender':
              await downloadAssemblyForBlender(currentCtrl, definition.id, req, captureCtx)
              break
            case 'png':
              await downloadViewportAsTransparentPng(captureCtx, definition.id)
              break
            case 'svg':
              downloadViewportAsSvg(captureCtx, currentCtrl, definition.id)
              break
          }
        })
      }
    }

    if (definition.buildAsync) {
      void definition
        .buildAsync(buildCtx)
        .then(mountBuildResult)
        .catch(err => {
          if (!cancelled) {
            console.error(`Failed to build async object "${definition.id}":`, err)
          }
          objectTracker.dispose()
        })
    } else {
      mountBuildResult(definition.build(buildCtx))
    }

    return () => {
      cancelled = true
    }
  }, [definition, paramValues])

  // Scope 3: Live Material Slot Edits (in-place mutation, zero rebuild, zero camera reset)
  useEffect(() => {
    slotManagerRef.current?.applyOverrides(slotOverrides)
  }, [slotOverrides])

  // Projection Mode Toggle (Perspective <-> Orthographic preserving exact pose)
  useEffect(() => {
    const rt = runtimeRef.current
    if (!rt) return
    const targetCam = projectionMode === 'orthographic' ? rt.orthoCam : rt.perspCam
    if (rt.activeCam !== targetCam) {
      targetCam.position.copy(rt.activeCam.position)
      targetCam.quaternion.copy(rt.activeCam.quaternion)
      if (projectionMode === 'orthographic') {
        rt.orthoCam.zoom = 1
        syncOrthoFrustum(rt, controllerRef.current?.boundRadius ?? 0.3)
      } else {
        rt.perspCam.updateProjectionMatrix()
      }
      rt.activeCam = targetCam
      rt.controls.object = targetCam
      rt.controls.update()
    }
  }, [projectionMode])

  // Explicit Camera Preset Clicks
  useEffect(() => {
    const rt = runtimeRef.current
    const ctrl = controllerRef.current
    if (!rt || !ctrl || cameraResetNonce === 0) return
    applyCameraPreset(rt, ctrl, cameraPreset)
  }, [cameraPreset, cameraResetNonce])

  // Apply External Horizontal / Vertical Camera Angle Inputs -> Orbit Camera
  // Depends ONLY on cameraAngleNonce so live 3D orbit/pan never fights OrbitControls!
  useEffect(() => {
    const rt = runtimeRef.current
    const ctrl = controllerRef.current
    if (!rt || !ctrl || cameraAngleNonce === 0) return

    const angle = cameraAngleRef.current
    const target = rt.controls.target
    const dist = Math.max(0.05, rt.activeCam.position.distanceTo(target))
    const az = THREE.MathUtils.degToRad(angle.horizontalDeg)
    const el = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(angle.verticalDeg, -85, 89))

    const pos = new THREE.Vector3(
      target.x + Math.sin(az) * Math.cos(el) * dist,
      target.y + Math.sin(el) * dist,
      target.z + Math.cos(az) * Math.cos(el) * dist
    )

    isApplyingAngleRef.current = true
    rt.perspCam.position.copy(pos)
    rt.orthoCam.position.copy(pos)
    rt.controls.update()
    syncOrthoFrustum(rt, ctrl.boundRadius)
    lastEmittedAngleRef.current = {
      horizontalDeg: Math.round(angle.horizontalDeg * 10) / 10,
      verticalDeg: Math.round(THREE.MathUtils.clamp(angle.verticalDeg, -85, 89) * 10) / 10,
    }
    isApplyingAngleRef.current = false
  }, [cameraAngleNonce])

  // Scope 4: Live Render Mode, Explode, Guides & Part Visibility
  useEffect(() => {
    const rt = runtimeRef.current
    const ctrl = controllerRef.current
    if (!rt || !ctrl) return

    ctrl.setRenderMode(renderMode)
    const isFrostedRef =
        definition.id === 'skytrack-pipeline-frosted-ref' ||
        definition.id === 'holographic-earth-globe-frosted'
    if (renderMode === 'pbr') {
      rt.renderer.toneMapping = THREE.ACESFilmicToneMapping
      if (isFrostedRef) {
        rt.renderer.toneMappingExposure = 1.0
        rt.scene.environmentIntensity = 0.8
        rt.ambientLight.intensity = 0.25
        rt.hemiLight.intensity = 0.35
        rt.dirLight.intensity = 2.1
        rt.fillLight.intensity = 0.45
        ;(rt.ground.material as THREE.ShadowMaterial).opacity = 0.34
        rt.ground.visible = true
        rt.grid.visible = false
      } else {
        rt.renderer.toneMappingExposure = 1.2
        rt.scene.environmentIntensity = 1.15
        rt.ambientLight.intensity = 0.78
        rt.hemiLight.intensity = 0.72
        rt.dirLight.intensity = 2.0
        rt.fillLight.intensity = 0.85
        ;(rt.ground.material as THREE.ShadowMaterial).opacity = 0.28
        rt.ground.visible = true
        rt.grid.visible = true
      }
      rt.scene.environment = rt.envTexture
    } else {
      rt.renderer.toneMapping = THREE.NoToneMapping
      rt.scene.environment = null
      rt.ground.visible = false
      rt.grid.visible = false
    }
  }, [renderMode, definition.id])

  useEffect(() => {
    controllerRef.current?.setExplodeFactor(explodePercent / 100)
  }, [explodePercent])

  useEffect(() => {
    controllerRef.current?.setEdgeDetail(edgeDetailPercent)
  }, [edgeDetailPercent])

  useEffect(() => {
    controllerRef.current?.setCreases(creasesPercent)
  }, [creasesPercent])

  useEffect(() => {
    controllerRef.current?.setTextureDetailsVisible(textureDetailsVisible)
  }, [textureDetailsVisible])

  useEffect(() => {
    controllerRef.current?.setTextureBgVisible(textureBgVisible)
  }, [textureBgVisible])

  useEffect(() => {
    controllerRef.current?.setTextureBgOpacity(textureBgOpacityPercent)
  }, [textureBgOpacityPercent])

  useEffect(() => {
    controllerRef.current?.setDashedGuidesVisible(dashedGuidesVisible)
  }, [dashedGuidesVisible])

  useEffect(() => {
    controllerRef.current?.setPartVisibility(visibleParts)
  }, [visibleParts])

  // Backdrop & Blueprint HUD styling
  const backdropStyle: React.CSSProperties =
    renderMode === 'outline'
      ? {
          background:
            'radial-gradient(circle at 50% 46%, #fcfcfd 0%, #eef1f5 58%, #dde3ea 100%)',
        }
      : renderMode === 'blueprint'
        ? {
            backgroundColor: '#f8fafc',
            backgroundImage: 'radial-gradient(#cbd5e1 1.15px, transparent 1.15px)',
            backgroundSize: '18px 18px',
          }
        : definition.id === 'skytrack-pipeline-frosted-ref' ||
            definition.id === 'holographic-earth-globe-frosted'
          ? {
              background:
                'linear-gradient(145deg, #f1f5f8 0%, #e5e8ee 52%, #d9dbe1 100%)',
            }
          : {
              background:
                'radial-gradient(circle at 50% 40%, #ffffff 0%, #f8fafc 68%, #f1f5f9 100%)',
            }

  // Viewport backdrop stays light in both UI themes, so callout colors stay locked to light-mode values.
  const leaderStroke = renderMode === 'blueprint' ? '#7357ff' : '#0a0a0a'
  const labelColor = renderMode === 'blueprint' ? '#2563eb' : '#0a0a0a'
  const labelHalo = renderMode === 'blueprint' ? '#ffffff' : '#f5f5f5'
  const [dimW, dimH, dimD] = definition.defaultDimensionsMm
  const blueprintCode =
    definition.defaultView?.blueprintCode ??
    `${definition.id.replace(/-/g, '_').toUpperCase()}_001`

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        ...backdropStyle,
      }}
    >
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: '100%',
          cursor: 'grab',
        }}
      />

      {/* 2D CAD Elbow Leader & Monospace Callouts Overlay */}
      {calloutsVisible && callouts.length > 0 && (
        <svg
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            overflow: 'visible',
          }}
        >
          <defs>
            <marker
              id="studio-callout-arrow"
              viewBox="0 0 8 8"
              refX="6.5"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.2 L 7 4 L 0 6.8 z" style={{ fill: leaderStroke }} />
            </marker>
          </defs>
          {callouts.map(c => {
            const outerX = c.side === 'left' ? 12 : Math.max(c.shelfX + 12, (containerRef.current?.clientWidth ?? 600) - 12)
            return (
              <g key={c.id}>
                <polyline
                  points={`${outerX},${c.labelY} ${c.shelfX},${c.labelY} ${c.elbowX},${c.elbowY} ${c.anchorX},${c.anchorY}`}
                  style={{
                    fill: 'none',
                    stroke: leaderStroke,
                  }}
                  strokeWidth={1.1}
                  markerEnd="url(#studio-callout-arrow)"
                />
                <text
                  x={outerX}
                  y={c.labelY - 4}
                  textAnchor={c.side === 'left' ? 'start' : 'end'}
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                  style={{
                    fill: labelColor,
                    stroke: labelHalo,
                    paintOrder: 'stroke fill',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '10px',
                    fontWeight: 600,
                    letterSpacing: '0.05em',
                  }}
                >
                  {c.label}
                </text>
              </g>
            )
          })}
        </svg>
      )}

      {/* Technical Blueprint Drafting HUD Frame & Live Scene Telemetry */}
      {renderMode === 'blueprint' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            padding: '18px 24px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            fontFamily: 'var(--font-mono)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--foreground)' }}>
            <span>
              [ {projectionMode === 'orthographic' ? 'ORTHO' : 'PERSP'} · {cameraPreset.toUpperCase()} ]
            </span>
            <span>
              [ {dimW} × {dimH} × {dimD} MM ]
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
            }}
          >
            <div>
              <div
                style={{
                  color: 'var(--primary)',
                  fontSize: 24,
                  fontWeight: 700,
                  lineHeight: 1.12,
                  letterSpacing: '0.04em',
                }}
              >
                BLUEPRINT
                <br />
                {blueprintCode}
              </div>
              <div style={{ marginTop: 8, fontSize: 12, color: 'var(--muted-foreground)' }}>
                [ PARTS: {Object.keys(visibleParts).length} · SCALE 1:1 ]
              </div>
            </div>

            <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
              [ EXPLODE: {Math.round(explodePercent)}% ]
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
