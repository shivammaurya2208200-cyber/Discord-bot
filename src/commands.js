import {
  SlashCommandBuilder
} from 'discord.js';

function findCommand(name) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription('Find notes, question banks, or solved papers by subject and unit.')
    .addStringOption((option) =>
      option.setName('subject')
        .setDescription('Subject name or abbreviation (e.g. DBMS, Operating System, DSA)')
        .setRequired(false)
        .setAutocomplete(true))
    .addStringOption((option) =>
      option.setName('semester')
        .setDescription('Semester (e.g. 3, Semester 3)')
        .setRequired(false)
        .setAutocomplete(true))
    .addStringOption((option) =>
      option.setName('unit')
        .setDescription('Unit or module (e.g. Unit 1, Module 4)')
        .setRequired(false)
        .setAutocomplete(true))
    .addStringOption((option) =>
      option.setName('type')
        .setDescription('Material type')
        .setRequired(false)
        .addChoices(
          { name: 'Notes', value: 'notes' },
          { name: 'Question Bank', value: 'question-bank' },
          { name: 'Solved Question Bank', value: 'solved-question-bank' },
          { name: 'IMPs', value: 'imps' }
        ));
}

export const commandBuilders = [
  findCommand('find'),
  findCommand('giveme'),

  new SlashCommandBuilder()
    .setName('upload')
    .setDescription('Admin: upload a study material file to Google Drive.')
    .addAttachmentOption((option) =>
      option.setName('file')
        .setDescription('PDF, DOCX, image, ZIP, or other study material file')
        .setRequired(true))
    .addStringOption((option) =>
      option.setName('semester')
        .setDescription('Semester (e.g. Semester 3)')
        .setRequired(true))
    .addStringOption((option) =>
      option.setName('subject')
        .setDescription('Subject name (e.g. Mathematics, DBMS)')
        .setRequired(true))
    .addStringOption((option) =>
      option.setName('unit')
        .setDescription('Unit/module name (e.g. Unit 1, Module 4)')
        .setRequired(true))
    .addStringOption((option) =>
      option.setName('type')
        .setDescription('Material type')
        .setRequired(true)
        .addChoices(
          { name: 'Notes', value: 'notes' },
          { name: 'Question Bank', value: 'question-bank' },
          { name: 'Solved Question Bank', value: 'solved-question-bank' },
          { name: 'IMPs', value: 'imps' }
        )),

  new SlashCommandBuilder()
    .setName('addlink')
    .setDescription('Admin: add an existing Google Drive or web link.')
    .addStringOption((option) =>
      option.setName('url')
        .setDescription('Public or shareable material URL')
        .setRequired(true))
    .addStringOption((option) =>
      option.setName('subject')
        .setDescription('Subject name')
        .setRequired(true))
    .addStringOption((option) =>
      option.setName('semester')
        .setDescription('Semester name (e.g. Semester 3)')
        .setRequired(false))
    .addStringOption((option) =>
      option.setName('unit')
        .setDescription('Unit/module name')
        .setRequired(false))
    .addStringOption((option) =>
      option.setName('type')
        .setDescription('Material type')
        .setRequired(false)
        .addChoices(
          { name: 'Notes', value: 'notes' },
          { name: 'Question Bank', value: 'question-bank' },
          { name: 'Solved Question Bank', value: 'solved-question-bank' },
          { name: 'IMPs', value: 'imps' }
        )),

  new SlashCommandBuilder()
    .setName('remove')
    .setDescription('Admin: delete a material record by ID or by metadata.')
    .addStringOption((option) =>
      option.setName('id')
        .setDescription('Material ID to delete')
        .setRequired(false))
    .addStringOption((option) =>
      option.setName('subject')
        .setDescription('Subject name (e.g. DBMS, DSA)')
        .setRequired(false)
        .setAutocomplete(true))
    .addStringOption((option) =>
      option.setName('semester')
        .setDescription('Semester (e.g. Semester 3)')
        .setRequired(false)
        .setAutocomplete(true))
    .addStringOption((option) =>
      option.setName('unit')
        .setDescription('Unit/module name (e.g. Unit 1)')
        .setRequired(false)
        .setAutocomplete(true))
    .addStringOption((option) =>
      option.setName('type')
        .setDescription('Material type')
        .setRequired(false)
        .addChoices(
          { name: 'Notes', value: 'notes' },
          { name: 'Question Bank', value: 'question-bank' },
          { name: 'Solved Question Bank', value: 'solved-question-bank' },
          { name: 'IMPs', value: 'imps' }
        )),

  new SlashCommandBuilder()
    .setName('add-alias')
    .setDescription('Admin: teach the bot a new name for a subject.')
    .addStringOption((option) =>
      option.setName('subject')
        .setDescription('Existing subject name (e.g. Database Management System)')
        .setRequired(true))
    .addStringOption((option) =>
      option.setName('alias')
        .setDescription('New alias to add (e.g. DBMS)')
        .setRequired(true)),

  new SlashCommandBuilder()
    .setName('sync-drive')
    .setDescription('Admin: scan Google Drive and index manually uploaded files.'),

  new SlashCommandBuilder()
    .setName('makeadmin')
    .setDescription('Admin: allow a user to manage Spider notes material.')
    .addUserOption((option) =>
      option.setName('user')
        .setDescription('User who should be able to upload, delete, sync, and manage material')
        .setRequired(true)),

  new SlashCommandBuilder()
    .setName('restart')
    .setDescription('Admin: restart Spider notes. Requires PM2, systemd, Docker, or host auto-restart.'),

  new SlashCommandBuilder()
    .setName('subjects')
    .setDescription('Show all available subjects.')
];

export const commandsJson = commandBuilders.map((command) => command.toJSON());
