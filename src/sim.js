import http from 'node:http';
import { EventEmitter } from 'node:events';
import { Intents } from './constants.js';
import { attachGateway } from './gateway.js';
import { Permissions } from './permissions.js';
import { handleRest } from './rest.js';
import { snowflake } from './snowflake.js';
import { createWorld, makeChannel, makeMember, makeUser } from './state.js';

/**
 * Discord falso: servidor REST + gateway rodando local.
 *
 * Eventos: 'ready' (bot conectou), 'botMessage' (bot enviou mensagem),
 * 'warn' (dica/erro explicado), 'request' (chamada REST).
 */
export class DiscordSim extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = {
      host: '127.0.0.1',
      port: 0,
      token: null,
      privilegedIntents: [],
      quiet: false,
      ...options,
    };
    this.world = createWorld(options);
    this.sessions = new Set();
    this.requests = [];
    this.server = null;
    this.gateway = null;
  }

  // ------------------------------------------------------------ ciclo de vida

  async start() {
    this.server = http.createServer((req, res) => {
      handleRest(this, req, res);
    });
    this.gateway = attachGateway(this, this.server);
    await new Promise((resolve) => this.server.listen(this.options.port, this.options.host, resolve));
    this.port = this.server.address().port;
    this.apiUrl = `http://${this.options.host}:${this.port}/api`;
    this.gatewayUrl = `ws://${this.options.host}:${this.port}/gateway`;
    return this;
  }

  async stop() {
    for (const session of this.sessions) session.ws.terminate();
    this.sessions.clear();
    await new Promise((resolve) => this.gateway.close(resolve));
    this.server.closeAllConnections?.();
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** Opcoes pra espalhar no `new Client({...})` do discord.js. */
  clientOptions() {
    return { rest: { api: this.apiUrl } };
  }

  // ----------------------------------------------------------------- consulta

  get bot() {
    return this.world.bot;
  }

  get guild() {
    return [...this.world.guilds.values()][0];
  }

  channel(ref) {
    const channels = [...this.world.channels.values()];
    if (ref === undefined) return channels[0];
    const name = String(ref).replace(/^#/, '');
    const found = this.world.channels.get(String(ref)) ?? channels.find((c) => c.name === name);
    if (!found) throw new Error(`discord-sim: canal nao encontrado: ${ref}`);
    return found;
  }

  user(ref) {
    if (ref === undefined) return this.world.tester;
    const users = [...this.world.users.values()];
    const found = this.world.users.get(String(ref)) ?? users.find((u) => u.username === ref);
    if (!found) throw new Error(`discord-sim: usuario nao encontrado: ${ref}`);
    return found;
  }

  messages(channelRef) {
    return [...this.world.messages.get(this.channel(channelRef).id)];
  }

  // ---------------------------------------------------------------- montagem

  addChannel(name, { permissionOverwrites = [] } = {}) {
    const guild = this.guild;
    const channel = makeChannel(guild.id, name, guild.channels.size);
    channel.permission_overwrites = permissionOverwrites;
    guild.channels.set(channel.id, channel);
    this.world.channels.set(channel.id, channel);
    this.world.messages.set(channel.id, []);
    return channel;
  }

  addUser(username) {
    const user = makeUser(username);
    this.world.users.set(user.id, user);
    this.guild.members.set(user.id, makeMember(user));
    return user;
  }

  /**
   * Define exatamente quais permissoes o bot tem (nomes, ex.: ['ViewChannel', 'SendMessages']).
   * O @everyone passa a ter nenhuma, entao o bot so tem o que for listado aqui.
   */
  setBotPermissions(perms) {
    let bits = 0n;
    if (Array.isArray(perms)) {
      for (const name of perms) {
        if (!(name in Permissions)) throw new Error(`discord-sim: permissao desconhecida: ${name}`);
        bits |= Permissions[name];
      }
    } else {
      bits = BigInt(perms);
    }
    const guild = this.guild;
    guild.roles.get(guild.id).permissions = '0';
    guild.roles.get(guild.botRoleId).permissions = String(bits);
  }

  // ---------------------------------------------------------------- mensagens

  createMessage(channel, author, body = {}) {
    const content = typeof body.content === 'string' ? body.content : '';
    const mentions = [...content.matchAll(/<@!?(\d+)>/g)]
      .map((m) => this.world.users.get(m[1]))
      .filter(Boolean);
    const guild = this.world.guilds.get(channel.guild_id);
    const member = guild?.members.get(author.id);

    const message = {
      id: snowflake(),
      channel_id: channel.id,
      guild_id: channel.guild_id,
      author: { ...author },
      content,
      timestamp: new Date().toISOString(),
      edited_timestamp: null,
      tts: Boolean(body.tts),
      mention_everyone: false,
      mentions,
      mention_roles: [],
      attachments: [],
      embeds: (body.embeds ?? []).map((e) => ({ type: 'rich', ...e })),
      pinned: false,
      type: 0,
      flags: body.flags ?? 0,
      components: body.components ?? [],
    };
    if (member) {
      message.member = { roles: member.roles, joined_at: member.joined_at, deaf: false, mute: false, flags: 0, nick: null };
    }
    if (body.nonce !== undefined) message.nonce = body.nonce;
    if (body.message_reference) {
      message.type = 19;
      message.message_reference = body.message_reference;
    }

    this.world.messages.get(channel.id).push(message);
    channel.last_message_id = message.id;
    return message;
  }

  intentsFor(channel, kind) {
    if (kind === 'messages') return channel.guild_id ? Intents.GuildMessages : Intents.DirectMessages;
    return 0n;
  }

  /** Envia um evento de mensagem aos bots, respeitando intents e a regra do MessageContent. */
  broadcastMessage(event, message) {
    const channel = this.world.channels.get(message.channel_id);
    const needed = this.intentsFor(channel, 'messages');
    for (const session of this.sessions) {
      if (!session.ready || !(session.intents & needed)) continue;
      const canSeeContent =
        session.intents & Intents.MessageContent ||
        message.author.id === this.bot.id ||
        message.mentions.some((u) => u.id === this.bot.id);
      const payload = canSeeContent
        ? message
        : { ...message, content: '', embeds: [], attachments: [], components: [] };
      session.send({ op: 0, t: event, s: ++session.seq, d: payload });
    }
  }

  dispatch(event, data, requiredIntent = 0n) {
    for (const session of this.sessions) {
      if (!session.ready || (requiredIntent && !(session.intents & requiredIntent))) continue;
      session.send({ op: 0, t: event, s: ++session.seq, d: data });
    }
  }

  // ------------------------------------------------------------- simulando um usuario

  /** Um usuario (por padrao "tester") manda uma mensagem num canal. */
  say(channelRef, content, { author, ...rest } = {}) {
    const channel = this.channel(channelRef);
    const message = this.createMessage(channel, this.user(author), { content, ...rest });
    this.broadcastMessage('MESSAGE_CREATE', message);
    return message;
  }

  /** Manda uma mensagem e espera a resposta do bot no mesmo canal. */
  sayAndWait(channelRef, content, options = {}) {
    const waiting = this.waitForBotMessage(channelRef, options);
    this.say(channelRef, content, options);
    return waiting;
  }

  waitForBotMessage(channelRef, { timeout = 5000, match } = {}) {
    const channel = this.channel(channelRef);
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.off('botMessage', onMessage);
      };
      const onMessage = (message) => {
        if (message.channel_id === channel.id && (!match || match(message))) {
          cleanup();
          resolve(message);
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`discord-sim: o bot nao enviou mensagem em #${channel.name} em ${timeout}ms`));
      }, timeout);
      this.on('botMessage', onMessage);
    });
  }

  /** Resolve quando um bot terminar o login (READY + GUILD_CREATE). */
  waitForBot({ timeout = 10000 } = {}) {
    if ([...this.sessions].some((s) => s.ready)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off('ready', onReady);
        reject(new Error(`discord-sim: nenhum bot conectou em ${timeout}ms`));
      }, timeout);
      const onReady = () => {
        clearTimeout(timer);
        resolve();
      };
      this.once('ready', onReady);
    });
  }

  // -------------------------------------------------------------------- logs

  warn(message) {
    this.emit('warn', message);
    if (!this.options.quiet) console.warn(`[discord-sim] ${message}`);
  }

  logRequest(method, path, status) {
    const entry = { method, path, status };
    this.requests.push(entry);
    if (this.requests.length > 1000) this.requests.shift();
    this.emit('request', entry);
  }
}
