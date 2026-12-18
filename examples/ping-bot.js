// Exemplo: um bot discord.js de verdade conversando com o discord-sim, tudo offline.
import { Client, GatewayIntentBits } from 'discord.js';
import { createSim } from '../src/index.js';

const sim = await createSim({ privilegedIntents: ['MessageContent'] });

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  ...sim.clientOptions(), // aponta a API do discord.js pro simulador
});

client.on('messageCreate', (message) => {
  if (message.content === '!ping') message.reply('pong');
});

await client.login('qualquer-token');
await sim.waitForBot();

const reply = await sim.sayAndWait('general', '!ping');
console.log(`O bot respondeu: ${reply.content}`);

await client.destroy();
await sim.stop();
