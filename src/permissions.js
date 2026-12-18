/** Bits de permissoes (subconjunto mais usado). */
export const Permissions = {
  CreateInstantInvite: 1n << 0n,
  KickMembers: 1n << 1n,
  BanMembers: 1n << 2n,
  Administrator: 1n << 3n,
  ManageChannels: 1n << 4n,
  ManageGuild: 1n << 5n,
  AddReactions: 1n << 6n,
  ViewChannel: 1n << 10n,
  SendMessages: 1n << 11n,
  SendTTSMessages: 1n << 12n,
  ManageMessages: 1n << 13n,
  EmbedLinks: 1n << 14n,
  AttachFiles: 1n << 15n,
  ReadMessageHistory: 1n << 16n,
  MentionEveryone: 1n << 17n,
  UseExternalEmojis: 1n << 18n,
  Connect: 1n << 20n,
  Speak: 1n << 21n,
  ManageRoles: 1n << 28n,
  ManageWebhooks: 1n << 29n,
  UseApplicationCommands: 1n << 31n,
  ModerateMembers: 1n << 40n,
};

export const ALL_PERMISSIONS = (1n << 50n) - 1n;

export function permissionNames(bits) {
  return Object.entries(Permissions)
    .filter(([, bit]) => (bits & bit) === bit)
    .map(([name]) => name);
}

/** Permissoes base do membro na guilda (cargos), sem overwrites de canal. */
export function basePermissions(guild, userId) {
  if (guild.owner_id === userId) return ALL_PERMISSIONS;
  const member = guild.members.get(userId);
  if (!member) return 0n;
  let perms = BigInt(guild.roles.get(guild.id).permissions);
  for (const roleId of member.roles) {
    const role = guild.roles.get(roleId);
    if (role) perms |= BigInt(role.permissions);
  }
  if (perms & Permissions.Administrator) return ALL_PERMISSIONS;
  return perms;
}

/** Permissoes efetivas do membro num canal (cargos + overwrites). */
export function channelPermissions(guild, channel, userId) {
  let perms = basePermissions(guild, userId);
  if (perms === ALL_PERMISSIONS) return perms;
  const member = guild.members.get(userId);
  const overwrites = channel.permission_overwrites ?? [];

  const everyone = overwrites.find((o) => o.id === guild.id);
  if (everyone) perms = (perms & ~BigInt(everyone.deny)) | BigInt(everyone.allow);

  let allow = 0n;
  let deny = 0n;
  for (const o of overwrites) {
    if (o.type === 0 && member?.roles.includes(o.id)) {
      allow |= BigInt(o.allow);
      deny |= BigInt(o.deny);
    }
  }
  perms = (perms & ~deny) | allow;

  const own = overwrites.find((o) => o.type === 1 && o.id === userId);
  if (own) perms = (perms & ~BigInt(own.deny)) | BigInt(own.allow);
  return perms;
}
