/**
 * Validacao de payloads de mensagem, no formato de erro do Discord
 * (code 50035 "Invalid Form Body").
 */

function addError(errors, path, code, message) {
  let node = errors;
  for (const key of path) {
    node[key] ??= {};
    node = node[key];
  }
  (node._errors ??= []).push({ code, message });
}

function maxLength(errors, path, value, max) {
  if (typeof value === 'string' && value.length > max) {
    addError(errors, path, 'BASE_TYPE_MAX_LENGTH', `Must be ${max} or fewer in length.`);
  }
}

function required(errors, path, value) {
  if (typeof value !== 'string' || value.length === 0) {
    addError(errors, path, 'BASE_TYPE_REQUIRED', 'This field is required');
  }
}

function embedSize(embed) {
  let size = 0;
  size += embed.title?.length ?? 0;
  size += embed.description?.length ?? 0;
  size += embed.footer?.text?.length ?? 0;
  size += embed.author?.name?.length ?? 0;
  for (const f of embed.fields ?? []) size += (f.name?.length ?? 0) + (f.value?.length ?? 0);
  return size;
}

/**
 * @returns {{ errors: object|null, empty: boolean }}
 *  errors: objeto `errors` do Discord (ou null se valido)
 *  empty: true se a mensagem nao tem nada (erro 50006)
 */
export function validateMessagePayload(body, { requireContent = true } = {}) {
  const errors = {};
  const content = typeof body.content === 'string' ? body.content : '';
  const embeds = Array.isArray(body.embeds) ? body.embeds : [];
  const components = Array.isArray(body.components) ? body.components : [];

  maxLength(errors, ['content'], content, 2000);

  if (embeds.length > 10) {
    addError(errors, ['embeds'], 'BASE_TYPE_MAX_LENGTH', 'Must be 10 or fewer in length.');
  }
  let total = 0;
  embeds.forEach((embed, i) => {
    maxLength(errors, ['embeds', String(i), 'title'], embed.title, 256);
    maxLength(errors, ['embeds', String(i), 'description'], embed.description, 4096);
    maxLength(errors, ['embeds', String(i), 'footer', 'text'], embed.footer?.text, 2048);
    maxLength(errors, ['embeds', String(i), 'author', 'name'], embed.author?.name, 256);
    const fields = embed.fields ?? [];
    if (fields.length > 25) {
      addError(errors, ['embeds', String(i), 'fields'], 'BASE_TYPE_MAX_LENGTH', 'Must be 25 or fewer in length.');
    }
    fields.forEach((field, j) => {
      required(errors, ['embeds', String(i), 'fields', String(j), 'name'], field.name);
      required(errors, ['embeds', String(i), 'fields', String(j), 'value'], field.value);
      maxLength(errors, ['embeds', String(i), 'fields', String(j), 'name'], field.name, 256);
      maxLength(errors, ['embeds', String(i), 'fields', String(j), 'value'], field.value, 1024);
    });
    total += embedSize(embed);
  });
  if (total > 6000) {
    addError(errors, ['embeds'], 'MAX_EMBED_SIZE_EXCEEDED', 'Embed size exceeds maximum size of 6000');
  }

  if (components.length > 5) {
    addError(errors, ['components'], 'BASE_TYPE_MAX_LENGTH', 'Must be 5 or fewer in length.');
  }

  const hasAnything =
    content.trim().length > 0 ||
    embeds.length > 0 ||
    components.length > 0 ||
    (body.sticker_ids?.length ?? 0) > 0 ||
    (body.attachments?.length ?? 0) > 0 ||
    body.poll != null;

  return {
    errors: Object.keys(errors).length ? errors : null,
    empty: requireContent && !hasAnything,
  };
}
