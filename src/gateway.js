import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Intents, PRIVILEGED_INTENTS } from './constants.js';
import { guildToApi } from './state.js';

/** Anexa o gateway (WebSocket) fake ao servidor HTTP do simulador. */
export function attachGateway(sim, server) {
  const wss = new WebSocketServer({ server, path: '/gateway' });

  wss.on('connection', (ws) => {
    const session = {
      id: randomUUID().replaceAll('-', ''),
      ws,
      seq: 0,
      ready: false,
      intents: 0n,
      send(payload) {
        if (ws.readyState === 1) ws.send(JSON.stringify(payload));
      },
    };
    sim.sessions.add(session);
    session.send({ op: 10, d: { heartbeat_interval: 41250 } });

    ws.on('message', (raw) => {
      let packet;
      try {
        packet = JSON.parse(raw.toString());
      } catch {
        ws.close(4002, 'Decode error');
        return;
      }
      switch (packet.op) {
        case 1: // heartbeat
          session.send({ op: 11 });
          break;
        case 2: // identify
          identify(sim, session, packet.d);
          break;
        case 3: // presence update
          break;
        case 6: // resume: sessoes nao sobrevivem a reconexao no simulador
          session.send({ op: 9, d: false });
          break;
        default:
          sim.warn(`gateway: opcode ${packet.op} ainda nao e suportado pelo discord-sim`);
      }
    });

    ws.on('close', () => sim.sessions.delete(session));
  });

  return wss;
}

function identify(sim, session, data = {}) {
  const { ws } = session;
  if (session.ready) return ws.close(4005, 'Already authenticated.');

  if (typeof data.token !== 'string' || data.token.length === 0 || (sim.options.token && data.token !== sim.options.token)) {
    sim.warn('gateway: token invalido (o Discord real fecha a conexao com 4004 "Authentication failed").');
    return ws.close(4004, 'Authentication failed.');
  }
  if (typeof data.intents !== 'number' || data.intents < 0) {
    sim.warn('gateway: o IDENTIFY nao trouxe intents validas (4013 "Invalid intent(s)").');
    return ws.close(4013, 'Invalid intent(s)');
  }

  const intents = BigInt(data.intents);
  const disallowed = PRIVILEGED_INTENTS.filter(
    (name) => intents & Intents[name] && !sim.options.privilegedIntents.includes(name),
  );
  if (disallowed.length) {
    sim.warn(
      `gateway: o bot pediu intents privilegiadas nao habilitadas (${disallowed.join(', ')}). ` +
        'No Discord real, ative em Developer Portal > Bot > Privileged Gateway Intents. ' +
        `No discord-sim: createSim({ privilegedIntents: [${disallowed.map((n) => `'${n}'`).join(', ')}] }).`,
    );
    return ws.close(4014, 'Disallowed intent(s).');
  }

  session.intents = intents;
  const guild = [...sim.world.guilds.values()][0];

  session.send({
    op: 0,
    t: 'READY',
    s: ++session.seq,
    d: {
      v: 10,
      user: { ...sim.bot, verified: true, mfa_enabled: false, flags: 0 },
      guilds: [{ id: guild.id, unavailable: true }],
      session_id: session.id,
      resume_gateway_url: sim.gatewayUrl,
      shard: data.shard ?? [0, 1],
      application: { id: sim.bot.id, flags: 0 },
    },
  });
  session.send({ op: 0, t: 'GUILD_CREATE', s: ++session.seq, d: guildToApi(guild) });

  session.ready = true;
  sim.emit('ready', session);
}
