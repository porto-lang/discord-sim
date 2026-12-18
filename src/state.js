import { snowflake } from './snowflake.js';
import { Permissions as P } from './permissions.js';

/** Permissoes padrao do @everyone de um servidor novo. */
export const DEFAULT_EVERYONE =
  P.CreateInstantInvite |
  P.AddReactions |
  P.ViewChannel |
  P.SendMessages |
  P.EmbedLinks |
  P.AttachFiles |
  P.ReadMessageHistory |
  P.UseExternalEmojis |
  P.Connect |
  P.Speak |
  P.UseApplicationCommands;

export function makeRole(id, name, permissions, position) {
  return {
    id,
    name,
    permissions: String(permissions),
    position,
    color: 0,
    hoist: false,
    managed: false,
    mentionable: false,
    icon: null,
    unicode_emoji: null,
    flags: 0,
  };
}

export function makeUser(username, { bot = false } = {}) {
  return {
    id: snowflake(),
    username,
    discriminator: '0',
    global_name: bot ? null : username,
    avatar: null,
    bot,
  };
}

export function makeMember(user, roles = []) {
  return {
    user,
    nick: null,
    avatar: null,
    roles,
    joined_at: new Date().toISOString(),
    premium_since: null,
    deaf: false,
    mute: false,
    flags: 0,
    pending: false,
  };
}

export function makeChannel(guildId, name, position) {
  return {
    id: snowflake(),
    type: 0,
    guild_id: guildId,
    name,
    position,
    permission_overwrites: [],
    parent_id: null,
    topic: null,
    nsfw: false,
    last_message_id: null,
    rate_limit_per_user: 0,
    flags: 0,
  };
}

/** Cria o "mundo" inicial: 1 servidor, 2 canais, 1 bot e 1 usuario de teste. */
export function createWorld({ botUsername = 'TestBot', guildName = 'Test Guild' } = {}) {
  const bot = makeUser(botUsername, { bot: true });
  const tester = makeUser('tester');
  const guildId = snowflake();
  const botRoleId = snowflake();

  const guild = {
    id: guildId,
    name: guildName,
    owner_id: tester.id,
    botRoleId,
    roles: new Map(),
    members: new Map(),
    channels: new Map(),
  };
  guild.roles.set(guildId, makeRole(guildId, '@everyone', DEFAULT_EVERYONE, 0));
  guild.roles.set(botRoleId, { ...makeRole(botRoleId, botUsername, DEFAULT_EVERYONE, 1), managed: true });
  guild.members.set(tester.id, makeMember(tester));
  guild.members.set(bot.id, makeMember(bot, [botRoleId]));

  const world = {
    bot,
    tester,
    users: new Map([
      [bot.id, bot],
      [tester.id, tester],
    ]),
    guilds: new Map([[guildId, guild]]),
    channels: new Map(),
    messages: new Map(),
  };

  for (const [i, name] of ['general', 'bot-commands'].entries()) {
    const channel = makeChannel(guildId, name, i);
    guild.channels.set(channel.id, channel);
    world.channels.set(channel.id, channel);
    world.messages.set(channel.id, []);
  }
  return world;
}

export function userToApi(user) {
  return { ...user };
}

export function channelToApi(channel) {
  return { ...channel };
}

export function guildToApi(guild, { full = true } = {}) {
  const base = {
    id: guild.id,
    name: guild.name,
    icon: null,
    splash: null,
    discovery_splash: null,
    owner_id: guild.owner_id,
    afk_channel_id: null,
    afk_timeout: 300,
    verification_level: 0,
    default_message_notifications: 0,
    explicit_content_filter: 0,
    roles: [...guild.roles.values()],
    emojis: [],
    features: [],
    mfa_level: 0,
    application_id: null,
    system_channel_id: null,
    system_channel_flags: 0,
    rules_channel_id: null,
    vanity_url_code: null,
    description: null,
    banner: null,
    premium_tier: 0,
    premium_subscription_count: 0,
    preferred_locale: 'en-US',
    public_updates_channel_id: null,
    nsfw_level: 0,
    stickers: [],
    premium_progress_bar_enabled: false,
    safety_alerts_channel_id: null,
  };
  if (!full) return base;
  return {
    ...base,
    joined_at: new Date().toISOString(),
    large: false,
    unavailable: false,
    member_count: guild.members.size,
    voice_states: [],
    members: [...guild.members.values()],
    channels: [...guild.channels.values()],
    threads: [],
    presences: [],
    stage_instances: [],
    guild_scheduled_events: [],
  };
}
