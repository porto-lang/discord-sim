import { DiscordSim } from './sim.js';

export { DiscordSim };
export { Intents } from './constants.js';
export { Permissions } from './permissions.js';

/** Cria e inicia o simulador. */
export async function createSim(options = {}) {
  const sim = new DiscordSim(options);
  await sim.start();
  return sim;
}
