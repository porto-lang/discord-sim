import { ALL_PERMISSIONS, Permissions as P, channelPermissions, permissionNames } from './permissions.js';
import { guildToApi } from './state.js';
import { validateMessagePayload } from './validation.js';

export class ApiError extends Error {
  constructor(status, code, message, errors, hint) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.hint = hint;
  }
}

// ---------------------------------------------------------------- helpers

function getChannel(sim, id) {
  const channel = sim.world.channels.get(id);
  if (!channel) throw new ApiError(404, 10003, 'Unknown Channel');
  return channel;
}

function getGuild(sim, id) {
  const guild = sim.world.guilds.get(id);
  if (!guild) throw new ApiError(404, 10004, 'Unknown Guild');
  return guild;
}

function getMessage(sim, channel, id) {
  const message = sim.world.messages.get(channel.id).find((m) => m.id === id);
  if (!message) throw new ApiError(404, 10008, 'Unknown Message');
  return message;
}

/** Exige que o bot tenha as permissoes (nomes) no canal. */
function requirePerms(sim, channel, needed) {
  const guild = sim.world.guilds.get(channel.guild_id);
  const perms = channelPermissions(guild, channel, sim.bot.id);
  if (perms === ALL_PERMISSIONS) return;
  if (!(perms & P.ViewChannel)) {
    throw new ApiError(403, 50001, 'Missing Access', undefined, `O bot nao enxerga #${channel.name} (falta ViewChannel).`);
  }
  const missing = needed.filter((name) => !(perms & P[name]));
  if (missing.length) {
    throw new ApiError(
      403,
      50013,
      'Missing Permissions',
      undefined,
      `Faltam permissoes pro bot em #${channel.name}: ${missing.join(', ')}. ` +
        `Ele tem: ${permissionNames(perms).join(', ') || 'nenhuma'}.`,
    );
  }
}

function checked(body, options) {
  const { errors, empty } = validateMessagePayload(body, options);
  if (errors) throw new ApiError(400, 50035, 'Invalid Form Body', errors);
  if (empty) throw new ApiError(400, 50006, 'Cannot send an empty message');
}

// ----------------------------------------------------------------- routes

const routes = [];
function route(method, pattern, handler) {
  const regex = new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`);
  routes.push({ method, regex, handler });
}

route('GET', '/gateway/bot', ({ sim }) => ({
  url: sim.gatewayUrl,
  shards: 1,
  session_start_limit: { total: 1000, remaining: 1000, reset_after: 14400000, max_concurrency: 1 },
}));

route('GET', '/users/@me', ({ sim }) => ({ ...sim.bot, verified: true, mfa_enabled: false, flags: 0 }));

route('GET', '/channels/:cid', ({ sim, params }) => getChannel(sim, params.cid));

route('GET', '/guilds/:gid', ({ sim, params }) => guildToApi(getGuild(sim, params.gid), { full: false }));

route('GET', '/guilds/:gid/channels', ({ sim, params }) => [...getGuild(sim, params.gid).channels.values()]);

route('GET', '/guilds/:gid/members/:uid', ({ sim, params }) => {
  const member = getGuild(sim, params.gid).members.get(params.uid);
  if (!member) throw new ApiError(404, 10007, 'Unknown Member');
  return member;
});

route('GET', '/channels/:cid/messages', ({ sim, params, query }) => {
  const channel = getChannel(sim, params.cid);
  requirePerms(sim, channel, ['ReadMessageHistory']);
  const limit = Math.min(Math.max(Number(query.get('limit')) || 50, 1), 100);
  let list = sim.world.messages.get(channel.id);
  if (query.get('before')) list = list.filter((m) => BigInt(m.id) < BigInt(query.get('before')));
  if (query.get('after')) list = list.filter((m) => BigInt(m.id) > BigInt(query.get('after')));
  return list.slice(-limit).reverse();
});

route('GET', '/channels/:cid/messages/:mid', ({ sim, params }) => {
  const channel = getChannel(sim, params.cid);
  requirePerms(sim, channel, ['ReadMessageHistory']);
  return getMessage(sim, channel, params.mid);
});

route('POST', '/channels/:cid/messages', ({ sim, params, body }) => {
  const channel = getChannel(sim, params.cid);
  requirePerms(sim, channel, ['SendMessages']);
  checked(body);
  const message = sim.createMessage(channel, sim.bot, body);
  sim.broadcastMessage('MESSAGE_CREATE', message);
  sim.emit('botMessage', message);
  return message;
});

route('PATCH', '/channels/:cid/messages/:mid', ({ sim, params, body }) => {
  const channel = getChannel(sim, params.cid);
  requirePerms(sim, channel, ['ReadMessageHistory']);
  const message = getMessage(sim, channel, params.mid);
  if (message.author.id !== sim.bot.id) {
    throw new ApiError(403, 50005, 'Cannot edit a message authored by another user');
  }
  const merged = { content: message.content, embeds: message.embeds, components: message.components, ...body };
  checked(merged);
  if (body.content !== undefined) message.content = body.content ?? '';
  if (body.embeds !== undefined) message.embeds = (body.embeds ?? []).map((e) => ({ type: 'rich', ...e }));
  if (body.components !== undefined) message.components = body.components ?? [];
  message.edited_timestamp = new Date().toISOString();
  sim.broadcastMessage('MESSAGE_UPDATE', message);
  return message;
});

route('DELETE', '/channels/:cid/messages/:mid', ({ sim, params }) => {
  const channel = getChannel(sim, params.cid);
  const message = getMessage(sim, channel, params.mid);
  if (message.author.id !== sim.bot.id) requirePerms(sim, channel, ['ManageMessages']);
  const list = sim.world.messages.get(channel.id);
  list.splice(list.indexOf(message), 1);
  sim.dispatch(
    'MESSAGE_DELETE',
    { id: message.id, channel_id: channel.id, guild_id: channel.guild_id },
    sim.intentsFor(channel, 'messages'),
  );
  return null;
});

route('POST', '/channels/:cid/typing', ({ sim, params }) => {
  const channel = getChannel(sim, params.cid);
  requirePerms(sim, channel, ['SendMessages']);
  return null;
});

route('PUT', '/channels/:cid/messages/:mid/reactions/:emoji/@me', ({ sim, params }) => {
  const channel = getChannel(sim, params.cid);
  requirePerms(sim, channel, ['ReadMessageHistory', 'AddReactions']);
  getMessage(sim, channel, params.mid);
  return null;
});

// ---------------------------------------------------------------- handler

function sendJson(res, status, body) {
  if (body === null || body === undefined) {
    res.writeHead(status);
    res.end();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  if (raw.length === 0) return {};
  const type = req.headers['content-type'] ?? '';
  if (type.includes('multipart/form-data')) {
    throw new ApiError(
      501,
      0,
      'discord-sim: envio de arquivos (multipart) ainda nao e suportado',
      undefined,
      'Upload de arquivos/anexos ainda nao foi implementado no discord-sim.',
    );
  }
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new ApiError(400, 50109, 'The request body contains invalid JSON.');
  }
}

export async function handleRest(sim, req, res) {
  const url = new URL(req.url, 'http://discord-sim');
  const method = req.method;
  let status = 200;
  try {
    const match = /^\/api(?:\/v\d+)?(?<path>\/.*)$/.exec(url.pathname);
    if (!match) throw new ApiError(404, 0, '404: Not Found');
    const path = match.groups.path;

    const auth = req.headers.authorization ?? '';
    if (!/^Bot\s+\S+/.test(auth) || (sim.options.token && auth !== `Bot ${sim.options.token}`)) {
      throw new ApiError(401, 0, '401: Unauthorized', undefined, 'Token ausente ou invalido na chamada REST.');
    }

    const found = routes.find((r) => r.method === method && r.regex.test(path));
    if (!found) {
      throw new ApiError(
        404,
        0,
        `discord-sim: ${method} ${path} ainda nao e suportado`,
        undefined,
        `${method} ${path} ainda nao foi implementado no discord-sim (o Discord real talvez aceitasse).`,
      );
    }
    const params = found.regex.exec(path).groups ?? {};
    const body = method === 'GET' || method === 'DELETE' ? {} : await readBody(req);
    const result = await found.handler({ sim, params, query: url.searchParams, body });
    status = result === null ? 204 : 200;
    sendJson(res, status, result);
  } catch (error) {
    if (error instanceof ApiError) {
      status = error.status;
      if (error.hint) sim.warn(error.hint);
      const payload = { message: error.message, code: error.code };
      if (error.errors) payload.errors = error.errors;
      sendJson(res, status, payload);
    } else {
      status = 500;
      sim.warn(`erro interno: ${error?.stack ?? error}`);
      sendJson(res, 500, { message: `discord-sim: erro interno: ${error?.message}`, code: 0 });
    }
  } finally {
    sim.logRequest(method, url.pathname, status);
  }
}
