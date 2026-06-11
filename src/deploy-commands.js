import { REST } from '@discordjs/rest';
import { Routes } from 'discord-api-types/v10';
import { config } from './config.js';
import { commandsJson } from './commands.js';

const rest = new REST({ version: '10' }).setToken(config.discordToken);

await rest.put(
  Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId),
  { body: commandsJson }
);

console.log(`Registered ${commandsJson.length} slash commands.`);
