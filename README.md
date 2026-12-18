# discord-sim

Um Discord falso que roda 100% offline, para testar bots **discord.js** sem tocar no Discord de verdade.

> Status: v0.1, etapas 1 e 2 prontas (gateway + REST de mensagens). Em desenvolvimento.

## Como usar

```bash
npm install
npm test            # testa o simulador contra o discord.js de verdade
npm run example     # bot de exemplo conversando com o simulador
```

```js
import { Client, GatewayIntentBits } from 'discord.js';
import { createSim } from 'discord-sim';

const sim = await createSim({ privilegedIntents: ['MessageContent'] });

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  ...sim.clientOptions(), // aponta a API do discord.js pro simulador
});

await client.login('qualquer-token');
await sim.waitForBot();

const reply = await sim.sayAndWait('general', '!ping'); // um usuario de teste manda mensagem
console.log(reply.content);
```

`privilegedIntents` comeca vazio, como num app novo do Discord real: se o bot pedir `MessageContent`, `GuildMembers` ou `GuildPresences` sem habilitar, o login falha com "Used disallowed intents".

## Por quê

Quem programa com ajuda de IA (vibe coding) conhece o ciclo: a IA escreve um bot, parece certo, mas quebra no Discord de verdade. Falta permissão, intent errada, embed passou do limite, a interação não foi respondida a tempo. Testar de verdade exige token, servidor e internet, e a IA não consegue ver o erro sozinha.

## A ideia

O `discord-sim` simula a API REST e o gateway do Discord localmente. O discord.js se conecta nele trocando só a URL base, e o simulador responde como o Discord responderia, inclusive com os erros reais:

- permissões e hierarquia de cargos
- intents ausentes
- limites de embeds, botões, menus e opções
- interações sem resposta dentro do prazo
- rate limits

Assim o bot (e a IA que o escreveu) vê o erro na hora, sem token e sem servidor real.

## Roadmap

- [x] Servidor fake: gateway + REST básico
- [x] Servidores, canais, membros e cargos simulados
- [ ] Slash commands e interações (botões, modais, menus)
- [ ] Validação de permissões, intents e limites
- [ ] Modo para testes automatizados (Jest/Vitest)

## Porto

Parte da **Porto**: projetos open source para tornar a vida de quem programa com IA mais fácil.

---

**English:** an offline, simulated Discord (REST + gateway) for testing discord.js bots, built so AI-generated bots fail locally with real Discord-style errors instead of in production. Early idea stage.
