import type { ObjectDefinition } from '../core/types.ts'
import { aiComputeCubeDefinition } from './ai-compute-cube.ts'
import { companionBotDefinition } from './companion-bot.ts'
import { droneFlightPathDefinition } from './drone-flight-path.ts'
import { droneGcsDefinition } from './drone-gcs.ts'
import { gimbalCameraDefinition } from './gimbal-camera.ts'
import { ironChairDefinition } from './iron-chair.ts'
import { quadrupedMechV2Definition } from './quadruped-mech-v2.ts'
import { quadrupedWalkerDefinition } from './quadruped-walker.ts'
import { silverLaptopDefinition } from './silver-laptop.ts'
import { topoDioramaDefinition } from './topo-diorama.ts'

export const OBJECT_REGISTRY: ObjectDefinition[] = [
  gimbalCameraDefinition,
  quadrupedMechV2Definition,
  quadrupedWalkerDefinition,
  droneFlightPathDefinition,
  topoDioramaDefinition,
  aiComputeCubeDefinition,
  companionBotDefinition,
  droneGcsDefinition,
  silverLaptopDefinition,
  ironChairDefinition,
]

export function getObjectDefinition(id: string): ObjectDefinition | undefined {
  return OBJECT_REGISTRY.find(def => def.id === id)
}
