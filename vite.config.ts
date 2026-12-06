import { defineConfig, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const BLEND_BUILDER_SCRIPT = `
import json, math, sys
import bpy
from mathutils import Vector

argv = sys.argv
idx = argv.index("--")
cfg_path, glb_path, out_blend = argv[idx + 1], argv[idx + 2], argv[idx + 3]

with open(cfg_path, "r", encoding="utf-8") as f:
    cfg = json.load(f)

for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

bpy.ops.import_scene.gltf(filepath=glb_path)

scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = 1.0
scene.render.resolution_x = max(320, int(cfg.get("viewportWidth", 1280)))
scene.render.resolution_y = max(240, int(cfg.get("viewportHeight", 800)))
scene.render.resolution_percentage = 100

render_mode = cfg.get("renderMode", "pbr")

if scene.world is None:
    scene.world = bpy.data.worlds.new("StudioWorld")
scene.world.use_nodes = True
bg = scene.world.node_tree.nodes.get("Background")
if bg:
    if render_mode == "blueprint":
        bg.inputs[0].default_value = (0.97, 0.98, 0.99, 1.0)
        bg.inputs[1].default_value = 0.75
    elif render_mode == "outline":
        bg.inputs[0].default_value = (0.92, 0.94, 0.96, 1.0)
        bg.inputs[1].default_value = 0.7
    else:
        bg.inputs[0].default_value = (0.96, 0.97, 0.98, 1.0)
        bg.inputs[1].default_value = 0.65

def t2b(v):
    return Vector((float(v[0]), -float(v[2]), float(v[1])))

r = max(0.08, float(cfg.get("boundRadius", 0.35)))
ctr_b = t2b(cfg.get("center", [0.0, r * 0.4, 0.0]))
tgt_b = t2b(cfg["camera"]["target"])

def add_area_light(name, three_offset, energy, size, color=(1.0, 1.0, 1.0)):
    ldata = bpy.data.lights.new(name=name, type='AREA')
    ldata.energy = energy
    ldata.size = size
    ldata.color = color
    lobj = bpy.data.objects.new(name=name, object_data=ldata)
    lobj.location = ctr_b + Vector((three_offset[0], -three_offset[2], three_offset[1]))
    direction = ctr_b - lobj.location
    if direction.length > 1e-5:
        lobj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(lobj)

light_scale = max(0.25, r * 3.0)
add_area_light("Studio_Key", (2.2 * r, 3.8 * r, 1.9 * r), 45.0 * light_scale, 2.2 * r)
add_area_light("Studio_Fill", (-2.4 * r, 1.8 * r, -1.8 * r), 22.0 * light_scale, 2.8 * r, (0.90, 0.95, 1.0))
add_area_light("Studio_Rim", (0.0, 2.6 * r, -2.5 * r), 26.0 * light_scale, 1.8 * r)

cam_cfg = cfg["camera"]
cam_data = bpy.data.cameras.new(name="StudioCamera")
is_ortho = cam_cfg.get("projectionMode") == "orthographic"
cam_data.type = 'ORTHO' if is_ortho else 'PERSP'
cam_data.sensor_fit = 'VERTICAL'
if is_ortho:
    cam_data.ortho_scale = max(0.02, float(cam_cfg.get("orthoScale", r * 2.4)))
else:
    fov_deg = max(10.0, min(120.0, float(cam_cfg.get("fovDeg", 36.0))))
    cam_data.angle = math.radians(fov_deg)
cam_data.clip_start = max(0.001, r * 0.01)
cam_data.clip_end = max(25.0, r * 40.0)

cam_obj = bpy.data.objects.new("StudioCamera", cam_data)
scene.collection.objects.link(cam_obj)
cam_obj.location = t2b(cam_cfg["position"])
look_vec = tgt_b - cam_obj.location
if look_vec.length > 1e-5:
    cam_obj.rotation_euler = look_vec.to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam_obj

scene["studio_object_id"] = str(cfg.get("objectId", ""))
scene["studio_object_name"] = str(cfg.get("objectName", ""))
scene["studio_render_mode"] = str(render_mode)
scene["studio_explode_percent"] = float(cfg.get("explodePercent", 0))
scene["studio_camera_horizontal_deg"] = float(cam_cfg.get("angles", {}).get("horizontalDeg", 0))
scene["studio_camera_vertical_deg"] = float(cam_cfg.get("angles", {}).get("verticalDeg", 0))

for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            for space in area.spaces:
                if space.type == 'VIEW_3D':
                    space.region_3d.view_perspective = 'CAMERA'
                    space.shading.type = 'MATERIAL'

bpy.ops.wm.save_as_mainfile(filepath=out_blend)
`

async function resolveBlenderBinary(): Promise<string | null> {
  const candidates = [
    process.env.BLENDER_BIN,
    '/Applications/Blender.app/Contents/MacOS/Blender',
    '/opt/homebrew/bin/blender',
    '/usr/local/bin/blender',
  ].filter((c): c is string => Boolean(c))

  for (const binPath of candidates) {
    try {
      await fs.access(binPath)
      return binPath
    } catch {
      // keep probing candidates
    }
  }

  try {
    const { stdout } = await execFileAsync('which', ['blender'])
    const found = stdout.trim()
    if (found) return found
  } catch {
    // blender not on PATH
  }
  return null
}

function readJsonBody(req: Connect.IncomingMessage, maxBytes = 128 * 1024 * 1024): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > maxBytes) {
        reject(new Error('Export payload exceeds 128MB limit.'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

function attachBlendExportMiddleware(middlewares: Connect.Server): void {
  middlewares.use('/api/export-blend', async (req, res) => {
    if (req.method !== 'POST') {
      res.statusCode = 405
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: 'Method not allowed' }))
      return
    }

    let tmpDir: string | null = null
    try {
      const blenderBin = await resolveBlenderBinary()
      if (!blenderBin) {
        res.statusCode = 501
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            error:
              'Blender executable not found on this machine. Install Blender or set BLENDER_BIN to generate native .blend files.',
          })
        )
        return
      }

      const body = await readJsonBody(req)
      const glbBase64 = typeof body.glbBase64 === 'string' ? body.glbBase64 : ''
      if (!glbBase64) {
        res.statusCode = 400
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: 'Missing glbBase64 payload.' }))
        return
      }

      const rawId = typeof body.objectId === 'string' ? body.objectId : 'studio-object'
      const safeId = rawId.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'studio-object'

      tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-blend-'))
      const glbPath = path.join(tmpDir, `${safeId}.glb`)
      const cfgPath = path.join(tmpDir, 'scene_config.json')
      const pyPath = path.join(tmpDir, 'build_blend.py')
      const blendPath = path.join(tmpDir, `${safeId}.blend`)

      const { glbBase64: _stripped, ...sceneCfg } = body
      await Promise.all([
        fs.writeFile(glbPath, Buffer.from(glbBase64, 'base64')),
        fs.writeFile(cfgPath, JSON.stringify({ ...sceneCfg, objectId: safeId }), 'utf8'),
        fs.writeFile(pyPath, BLEND_BUILDER_SCRIPT, 'utf8'),
      ])

      await execFileAsync(
        blenderBin,
        ['-b', '--factory-startup', '-P', pyPath, '--', cfgPath, glbPath, blendPath],
        { timeout: 60000, maxBuffer: 16 * 1024 * 1024 }
      )

      const blendBytes = await fs.readFile(blendPath)
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/x-blender')
      res.setHeader('Content-Disposition', `attachment; filename="${safeId}.blend"`)
      res.setHeader('Content-Length', String(blendBytes.byteLength))
      res.end(blendBytes)
    } catch (err) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Failed to convert scene to .blend.',
        })
      )
    } finally {
      if (tmpDir) {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
      }
    }
  })
}

function studioBlendExportPlugin(): Plugin {
  return {
    name: 'studio-blend-export',
    configureServer(server) {
      attachBlendExportMiddleware(server.middlewares)
    },
    configurePreviewServer(server) {
      attachBlendExportMiddleware(server.middlewares)
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), studioBlendExportPlugin()],
  server: {
    port: 5182,
  },
})
