import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, DiscordAPIError, GatewayIntentBits as I } from 'discord.js';
import { createSim } from '../src/index.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition, timeout = 5000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) throw new Error('timeout esperando condicao');
    await sleep(10);
  }
}

/** Sobe simulador + bot, roda o teste e derruba tudo. */
async function withBot({ simOptions = {}, intents } = {}, fn) {
  const sim = await createSim({ quiet: true, privilegedIntents: ['MessageContent'], ...simOptions });
  const client = new Client({
    intents: intents ?? [I.Guilds, I.GuildMessages, I.MessageContent],
    ...sim.clientOptions(),
  });
  try {
    await client.login('token-de-teste');
    await until(() => client.isReady());
    await fn({ sim, client });
  } finally {
    await client.destroy();
    await sim.stop();
  }
}

test('bot conecta, recebe mensagem e responde', async () => {
  await withBot({}, async ({ sim, client }) => {
    client.on('messageCreate', (message) => {
      if (message.content === '!ping') message.reply('pong');
    });
    const reply = await sim.sayAndWait('general', '!ping');
    assert.equal(reply.content, 'pong');
    assert.equal(reply.type, 19); // resposta (reply)
  });
});

test('mensagem com mais de 2000 caracteres da erro 50035', async () => {
  await withBot({}, async ({ sim, client }) => {
    const channel = client.channels.cache.get(sim.channel('general').id);
    await assert.rejects(channel.send('x'.repeat(2001)), (error) => {
      assert.ok(error instanceof DiscordAPIError);
      assert.equal(error.code, 50035);
      assert.match(error.message, /2000 or fewer/);
      return true;
    });
  });
});

test('embed com descricao maior que 4096 da erro 50035', async () => {
  await withBot({}, async ({ sim, client }) => {
    const channel = client.channels.cache.get(sim.channel('general').id);
    await assert.rejects(
      channel.send({ embeds: [{ description: 'x'.repeat(4097) }] }),
      (error) => error.code === 50035 && /4096 or fewer/.test(error.message),
    );
  });
});

test('mensagem vazia da erro 50006', async () => {
  await withBot({}, async ({ sim, client }) => {
    const channel = client.channels.cache.get(sim.channel('general').id);
    await assert.rejects(channel.send({ content: '' }), (error) => error.code === 50006);
  });
});

test('sem a permissao SendMessages o envio da erro 50013', async () => {
  await withBot({}, async ({ sim, client }) => {
    sim.setBotPermissions(['ViewChannel']);
    const channel = client.channels.cache.get(sim.channel('general').id);
    await assert.rejects(channel.send('oi'), (error) => error.code === 50013);
  });
});

test('sem ViewChannel o erro e 50001 (Missing Access)', async () => {
  await withBot({}, async ({ sim, client }) => {
    sim.setBotPermissions([]);
    const channel = client.channels.cache.get(sim.channel('general').id);
    await assert.rejects(channel.send('oi'), (error) => error.code === 50001);
  });
});

test('intent privilegiada desabilitada derruba o login (4014)', async () => {
  const sim = await createSim({ quiet: true, privilegedIntents: [] });
  const client = new Client({
    intents: [I.Guilds, I.GuildMessages, I.MessageContent],
    ...sim.clientOptions(),
  });
  try {
    await assert.rejects(client.login('token-de-teste'), /disallowed intents/i);
  } finally {
    await client.destroy();
    await sim.stop();
  }
});

test('sem a intent MessageContent o bot recebe content vazio (exceto mencoes)', async () => {
  await withBot({ intents: [I.Guilds, I.GuildMessages] }, async ({ sim, client }) => {
    const received = [];
    client.on('messageCreate', (message) => received.push(message.content));

    sim.say('general', 'oi pessoal');
    sim.say('general', `<@${sim.bot.id}> oi bot`);
    await until(() => received.length === 2);

    assert.equal(received[0], '');
    assert.equal(received[1], `<@${sim.bot.id}> oi bot`);
  });
});

test('editar e apagar mensagens do proprio bot funciona', async () => {
  await withBot({}, async ({ sim, client }) => {
    const channel = client.channels.cache.get(sim.channel('general').id);
    const sent = await channel.send('v1');
    await sent.edit('v2');
    assert.equal(sim.messages('general').at(-1).content, 'v2');
    await sent.delete();
    assert.equal(sim.messages('general').length, 0);
  });
});

test('endpoint nao implementado devolve erro explicativo', async () => {
  await withBot({}, async ({ client }) => {
    await assert.rejects(client.rest.get('/applications/@me/emojis'), (error) =>
      /ainda nao e suportado/.test(error.message),
    );
  });
});
