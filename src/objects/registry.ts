import type { ObjectDefinition } from '../core/types.ts'
import { aiComputeCubeDefinition } from './ai-compute-cube.ts'
import { companionBotDefinition } from './companion-bot.ts'
import { droneFlightPathDefinition } from './drone-flight-path.ts'
import { droneGcsDefinition } from './drone-gcs.ts'
import { ironChairDefinition } from './iron-chair.ts'
import { silverLaptopDefinition } from './silver-laptop.ts'
import { topoDioramaDefinition } from './topo-diorama.ts'

export const OBJECT_REGISTRY: ObjectDefinition[] = [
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
