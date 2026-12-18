const DISCORD_EPOCH = 1420070400000n;
let sequence = 0n;

/** Gera um ID no formato snowflake do Discord (string numerica). */
export function snowflake() {
  const timestamp = BigInt(Date.now()) - DISCORD_EPOCH;
  sequence = (sequence + 1n) & 0xfffn;
  return String((timestamp << 22n) | (1n << 17n) | sequence);
}
