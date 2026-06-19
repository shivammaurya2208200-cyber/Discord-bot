import fs from 'fs';
import http from 'http';
import {
  ChannelType,
  Client,
  EmbedBuilder,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  Partials
} from 'discord.js';
import { REST } from '@discordjs/rest';
import { Routes } from 'discord-api-types/v10';
import { config } from './config.js';
import { canManageMaterials } from './permissions.js';
import { addAdminUser, getAdminUserIds, loadAdminUsers } from './admins.js';
import { commandsJson } from './commands.js';
import { loadDatabase, getAllMaterials } from './db.js';
import { loadAliases, addAlias, resolveSubject, parseNaturalLanguageQuery } from './subject-aliases.js';
import {
  createMaterial,
  deleteMaterial,
  listDistinct,
  materialToResultLine,
  searchMaterials,
  suggestAlternatives
} from './materials.js';
import { normalizeMaterialType } from './material-types.js';
import { removeStoredFile, uploadDiscordAttachment } from './storage.js';
import { testDriveConnection, validateFilesExist, downloadFileFromDrive, listDriveMaterials } from './drive.js';
import { formatUploadFailure } from './upload-errors.js';

// ── Initialise data ──────────────────────────────────────────────
loadDatabase();
loadAliases();
loadAdminUsers();

// ── Process Protection ───────────────────────────────────────────
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception caught:', error);
});

// ── Discord client ───────────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages
  ],
  partials: [Partials.Channel, Partials.Message]
});

function optionString(interaction, name) {
  return interaction.options.getString(name) || '';
}

function materialInput(interaction) {
  return {
    semester: optionString(interaction, 'semester'),
    subject: optionString(interaction, 'subject'),
    unit: optionString(interaction, 'unit'),
    materialType: normalizeMaterialType(optionString(interaction, 'type')),
    uploadedBy: `${interaction.user.tag} (${interaction.user.id})`
  };
}

function filtersText({ semester, subject, unit, type }) {
  return [
    semester && `Semester **${semester}**`,
    subject && `Subject **${subject}**`,
    unit && `Unit **${unit}**`,
    type && `Type **${type}**`
  ].filter(Boolean).join(', ');
}

function alternativeLines(materials) {
  return materials.map((m, index) => {
    const sem = m.semester ? `Sem ${m.semester}` : 'Any sem';
    const unit = m.unit ? `Unit ${m.unit}` : 'General';
    const subject = m.subject || 'Unknown subject';
    const url = m.externalUrl || m.driveLink;
    const open = url ? ` — [open](${url})` : '';
    return `${index + 1}. **${subject}** — ${unit} • ${sem} • ${m.materialType} \`${m.id}\`${open}`;
  }).join('\n');
}

function materialUrl(material) {
  if (material.externalUrl) return material.externalUrl;
  if (material.driveLink) return material.driveLink;
  if (material.driveFileId) {
    return `https://drive.google.com/file/d/${material.driveFileId}/view?usp=sharing`;
  }
  return '';
}

function materialResultLine(material, { includeId = true } = {}) {
  const sem = material.semester ? ` • Sem ${material.semester}` : '';
  const fileName = material.fileName ? ` • ${material.fileName}` : '';
  const url = materialUrl(material);
  const open = url ? ` • [open](${url})` : '';
  const id = includeId ? ` \`${material.id}\`` : '';
  const hasStoredFile = material.driveFileId || material.localPath || material.externalUrl || url;
  const label = hasStoredFile
    ? `📄 ${material.materialType}`
    : `📄 ${material.materialType} *(unavailable)*`;

  return `　　└ ${label}${sem}${fileName}${open}${id}`;
}

function noResultsEmbed(filters, alternatives = []) {
  const exact = filtersText(filters) || 'your request';
  const description = alternatives.length > 0
    ? `We don't have material for ${exact} yet.\n\nBut you can use this instead:\n${alternativeLines(alternatives)}`
    : filters.unit
      ? `We don't have material for ${exact} yet.\n\nNothing is available for this unit right now. Please ask an admin to upload it.`
      : `We don't have material for ${exact} yet.\n\nPlease ask an admin to upload it.`;

  return new EmbedBuilder()
    .setTitle('📭 Not Available Yet')
    .setDescription(description)
    .setColor(alternatives.length > 0 ? 0xf0b232 : 0xed4245);
}

const missingMaterialNoticeCache = new Map();
const MISSING_NOTICE_TTL_MS = 10 * 60 * 1000;

function missingNoticeKey(filters) {
  return [
    filters.semester || '',
    filters.subject || '',
    filters.unit || '',
    filters.type || ''
  ].map((part) => String(part).trim().toLowerCase()).join('|');
}

async function notifyAdminsMissingMaterial(filters, requester) {
  const key = missingNoticeKey(filters);
  const now = Date.now();
  const lastSentAt = missingMaterialNoticeCache.get(key) || 0;

  if (now - lastSentAt < MISSING_NOTICE_TTL_MS) {
    return;
  }

  missingMaterialNoticeCache.set(key, now);

  const exact = filtersText(filters) || 'an unspecified material';
  const requesterText = requester
    ? `${requester.tag || requester.username || requester.id} (${requester.id})`
    : 'Unknown student';
  const uploadExample = [
    '/upload',
    'file:<attach file>',
    filters.semester ? `semester:${filters.semester}` : 'semester:<semester>',
    filters.subject ? `subject:${filters.subject}` : 'subject:<subject>',
    filters.unit ? `unit:${filters.unit}` : 'unit:<unit>',
    filters.type ? `type:${filters.type}` : 'type:<type>'
  ].join(' ');

  const message = [
    '📭 **Spider notes missing material request**',
    `Student requested: ${exact}`,
    `Requested by: ${requesterText}`,
    '',
    'Please upload it when available:',
    `\`${uploadExample}\``
  ].join('\n');

  const adminIds = getAdminUserIds();
  await Promise.allSettled(adminIds.map(async (userId) => {
    const user = await client.users.fetch(userId);
    await user.send(message);
  }));
}

async function replyError(interaction, error) {
  console.error(error);

  if (interaction.isAutocomplete && interaction.isAutocomplete()) {
    return;
  }

  const isUploadError = error?.name === 'UploadValidationError' || /upload|drive|discord attachment|quota|permission|oauth/i.test(String(error?.message || ''));
  const message = isUploadError
    ? formatUploadFailure(error)
    : 'Something went wrong while processing this request. Please check the bot logs.';

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({ content: message });
  } else if (typeof interaction.reply === 'function') {
    await interaction.reply({ content: message, flags: MessageFlags.Ephemeral });
  }
}

async function ensureAdmin(interaction) {
  if (canManageMaterials(interaction.member)) {
    return true;
  }

  await interaction.reply({
    content: 'Only server admins or approved material managers can use this command.',
    flags: MessageFlags.Ephemeral
  });

  return false;
}

// ── Command handlers ─────────────────────────────────────────────

/**
 * Download Drive files + collect local files for a list of materials.
 * Returns an array of Discord attachment objects.
 */
async function buildFileAttachments(materials) {
  const files = [];
  for (const m of materials) {
    try {
      if (m.driveFileId) {
        // Download from Drive and attach directly — no link exposed
        const { buffer, fileName } = await downloadFileFromDrive(m.driveFileId);
        files.push({ attachment: buffer, name: m.fileName || fileName || 'material.pdf' });
      } else if (m.localPath && fs.existsSync(m.localPath)) {
        files.push({ attachment: m.localPath, name: m.fileName || 'material.pdf' });
      }
    } catch (err) {
      console.error(`[attachments] Failed to fetch file for material ${m.id}:`, err.message);
    }
  }
  return files;
}

async function handleFind(interaction) {
  // Open to all members — no admin check needed
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const subject = optionString(interaction, 'subject');
  const semester = optionString(interaction, 'semester');
  const unit = optionString(interaction, 'unit');
  const type = normalizeMaterialType(optionString(interaction, 'type'), '');

  // Require at least one filter
  if (!subject && !semester && !unit && !type) {
    return await interaction.editReply('❌ Please specify at least one filter: `subject`, `semester`, `unit`, or `type`.');
  }

  const materials = searchMaterials({ subject, semester, unit, type });

  if (materials.length === 0) {
    const alternatives = suggestAlternatives({ subject, semester, unit, type });
    notifyAdminsMissingMaterial({ subject, semester, unit, type }, interaction.user)
      .catch((error) => console.warn('[missing-material] Could not notify admins:', error.message));
    return await interaction.editReply({
      embeds: [noResultsEmbed({ subject, semester, unit, type }, alternatives)]
    });
  }

  // ── Group results by Subject → Unit ─────────────────────────────
  const grouped = {};
  for (const m of materials) {
    const subj = m.subject || 'Unknown Subject';
    const unitKey = m.unit || 'General';
    if (!grouped[subj]) grouped[subj] = {};
    if (!grouped[subj][unitKey]) grouped[subj][unitKey] = [];
    grouped[subj][unitKey].push(m);
  }

  // ── Build embed description lines ────────────────────────────────
  const lines = [];
  for (const [subj, units] of Object.entries(grouped)) {
    lines.push(`\n**📘 ${subj}**`);
    for (const [unitLabel, items] of Object.entries(units)) {
      lines.push(`　📂 *${unitLabel}*`);
      for (const m of items) {
        lines.push(materialResultLine(m));
      }
    }
  }

  const filterSummary = [
    semester && `Sem ${semester}`,
    subject && subject,
    unit && unit,
    type && type
  ].filter(Boolean).join(' · ');

  // ── Split into multiple embeds if description is too long ────────
  const MAX_CHARS = 3800;
  const embeds = [];
  let chunk = '';
  let isFirst = true;

  for (const line of lines) {
    if (chunk.length + line.length + 1 > MAX_CHARS) {
      embeds.push(
        new EmbedBuilder()
          .setTitle(isFirst ? '📚 Study Material Results' : '📚 (continued)')
          .setDescription(chunk.trim())
          .setColor(0x5865f2)
          .setFooter(isFirst ? { text: `${materials.length} result(s)${filterSummary ? ' · Filters: ' + filterSummary : ''}` } : null)
      );
      chunk = line + '\n';
      isFirst = false;
    } else {
      chunk += line + '\n';
    }
  }

  if (chunk.trim()) {
    embeds.push(
      new EmbedBuilder()
        .setTitle(isFirst ? '📚 Study Material Results' : '📚 (continued)')
        .setDescription(chunk.trim())
        .setColor(0x5865f2)
        .setFooter(isFirst ? { text: `${materials.length} result(s)${filterSummary ? ' · Filters: ' + filterSummary : ''}` } : null)
    );
  }

  // ── Download and attach files (Drive + local) ───────────────────
  const files = await buildFileAttachments(materials);

  await interaction.editReply({ embeds, files: files.length > 0 ? files : undefined });
}



async function handleUpload(interaction) {
  if (!await ensureAdmin(interaction)) {
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const attachment = interaction.options.getAttachment('file', true);
  const input = materialInput(interaction);

  const upload = await uploadDiscordAttachment(attachment, input);
  const material = createMaterial({ ...input, ...upload });

  const locationMsg = material.driveLink
    ? `[View on Google Drive](${material.driveLink})`
    : `⚠️ Stored locally (Drive not configured)`;

  await interaction.editReply(
    `✅ **${material.subject}** — ${material.materialType} (${material.unit || 'no unit'}, Sem ${material.semester})\nID: \`${material.id}\`\nLocation: ${locationMsg}`
  );
}

async function handleAddLink(interaction) {
  if (!await ensureAdmin(interaction)) {
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const input = materialInput(interaction);
  const material = createMaterial({
    ...input,
    externalUrl: optionString(interaction, 'url')
  });

  await interaction.editReply(
    `✅ Added link for **${material.subject}** — ${material.materialType} (${material.unit || 'no unit'}, Sem ${material.semester}).\nID: \`${material.id}\``
  );
}

async function handleDelete(interaction) {
  if (!await ensureAdmin(interaction)) {
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const id = optionString(interaction, 'id');
  const subject = optionString(interaction, 'subject');
  const semester = optionString(interaction, 'semester');
  const unit = optionString(interaction, 'unit');
  const type = normalizeMaterialType(optionString(interaction, 'type'), '');

  let materialToDelete = null;

  if (id) {
    // 1. Delete by ID directly
    try {
      materialToDelete = deleteMaterial(id);
    } catch (err) {
      return await interaction.editReply(`❌ Error: ${err.message}`);
    }
  } else {
    // 2. Delete by metadata criteria
    if (!subject || !semester || !unit || !type) {
      return await interaction.editReply('❌ Error: You must specify either the material `id` OR all of: `subject`, `semester`, `unit`, and `type`.');
    }

    // Find materials matching these exactly
    const matches = searchMaterials({ subject, semester, unit, type });
    if (matches.length === 0) {
      return await interaction.editReply(`❌ Error: No material found matching **Sem ${semester} — ${subject} — ${unit} (${type})**.`);
    }
    
    // Delete the matched material
    const target = matches[0];
    try {
      materialToDelete = deleteMaterial(target.id);
    } catch (err) {
      return await interaction.editReply(`❌ Error: ${err.message}`);
    }
  }

  let storageWarning = '';

  if (materialToDelete.driveFileId || materialToDelete.localPath) {
    try {
      await removeStoredFile(materialToDelete.driveFileId, materialToDelete.localPath);
    } catch (error) {
      console.error(error);
      storageWarning = '\nThe database record was deleted, but the storage file could not be removed.';
    }
  }

  await interaction.editReply(`🗑️ Deleted material: **${materialToDelete.subject}** (Sem ${materialToDelete.semester} · ${materialToDelete.unit} · ${materialToDelete.materialType}) — ID \`${materialToDelete.id}\`.${storageWarning}`);
}

async function handleAddAlias(interaction) {
  if (!await ensureAdmin(interaction)) {
    return;
  }

  const subjectInput = optionString(interaction, 'subject');
  const aliasInput = optionString(interaction, 'alias');

  const canonical = addAlias(subjectInput, aliasInput);

  await interaction.reply({
    content: `✅ Added alias **"${aliasInput}"** for subject **"${canonical}"**.\nStudents searching for "${aliasInput}" will now find materials under "${canonical}".`,
    flags: MessageFlags.Ephemeral
  });
}

async function handleMakeAdmin(interaction) {
  if (!await ensureAdmin(interaction)) {
    return;
  }

  const user = interaction.options.getUser('user', true);
  addAdminUser(user.id);

  await interaction.reply({
    content: `✅ **${user.tag || user.username}** can now upload, delete, sync Drive, add aliases, and make other Spider notes admins.`,
    flags: MessageFlags.Ephemeral
  });
}

async function handleRestart(interaction) {
  if (!await ensureAdmin(interaction)) {
    return;
  }

  await interaction.reply({
    content: '♻️ Restarting Spider notes now. I will come back online if a process manager is running me.',
    flags: MessageFlags.Ephemeral
  });

  setTimeout(async () => {
    try {
      await client.destroy();
    } finally {
      process.exit(0);
    }
  }, 1500);
}

async function handleSubjects(interaction) {
  // Open to all members — no admin check
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const subjects = listDistinct('subject');
  await interaction.editReply(
    subjects.length
      ? '📋 **Available subjects:**\n' + subjects.map((value) => `- ${value}`).join('\n')
      : 'No subjects found yet. Ask an admin to upload some material!'
  );
}

async function handleSyncDrive(interaction) {
  if (!await ensureAdmin(interaction)) {
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await syncDatabaseWithDrive();
  await interaction.editReply(`✅ Drive sync complete. Added **${result.addedCount}**, removed **${result.removedCount}**.`);
}

// ── Autocomplete ─────────────────────────────────────────────────

async function handleAutocomplete(interaction) {
  const focused = interaction.options.getFocused(true);

  if (focused.name === 'subject') {
    // Only show subjects that are actually in the database
    const needle = focused.value.toLowerCase();
    const dbSubjects = listDistinct('subject');
    const suggestions = dbSubjects
      .filter((s) => s.toLowerCase().includes(needle))
      .slice(0, 25)
      .map((s) => ({ name: s, value: s }));

    await interaction.respond(suggestions);
    return;
  }

  if (focused.name === 'unit') {
    const subject = optionString(interaction, 'subject');
    const units = listDistinct('unit', { subject });
    const needle = focused.value.toLowerCase();
    const filtered = units
      .filter((u) => u.toLowerCase().includes(needle))
      .slice(0, 25)
      .map((u) => ({ name: u, value: u }));

    await interaction.respond(filtered);
    return;
  }

  if (focused.name === 'semester') {
    const semesters = listDistinct('semester');
    const needle = focused.value.toLowerCase();
    const filtered = semesters
      .filter((s) => s.toLowerCase().includes(needle))
      .slice(0, 25)
      .map((s) => ({ name: s, value: s }));

    await interaction.respond(filtered);
    return;
  }

  await interaction.respond([]);
}


/**
 * Automatically synchronizes the local database with Google Drive.
 * Adds manually uploaded Drive files and removes records for deleted Drive files.
 */
async function syncDatabaseWithDrive() {
  try {
    const materials = getAllMaterials();
    const driveMaterials = materials.filter((m) => m.driveFileId);
    
    const fileIds = driveMaterials.map((m) => m.driveFileId);
    const existingIds = driveMaterials.length > 0 ? await validateFilesExist(fileIds) : [];

    // null means the Drive API couldn't be reached / returned an error —
    // abort rather than risk deleting valid records
    if (existingIds === null) {
      console.warn('[sync] Drive validation inconclusive — skipping sync to protect database.');
      return { addedCount: 0, removedCount: 0 };
    }

    const existingSet = new Set(existingIds);

    let removedCount = 0;
    for (const m of driveMaterials) {
      if (!existingSet.has(m.driveFileId)) {
        console.log(`[sync] Removing material "${m.subject}" (${m.materialType}) because file ID ${m.driveFileId} was deleted from Google Drive.`);
        deleteMaterial(m.id);
        removedCount++;
      }
    }

    const indexedIds = new Set(getAllMaterials().map((m) => m.driveFileId).filter(Boolean));
    const scannedMaterials = await listDriveMaterials();
    let addedCount = 0;

    for (const driveMaterial of scannedMaterials) {
      if (indexedIds.has(driveMaterial.driveFileId)) {
        continue;
      }

      createMaterial(driveMaterial);
      indexedIds.add(driveMaterial.driveFileId);
      addedCount++;
      console.log(`[sync] Added manually uploaded Drive file "${driveMaterial.fileName}" (${driveMaterial.subject || 'no subject'} ${driveMaterial.unit || ''}).`);
    }

    if (removedCount > 0 || addedCount > 0) {
      console.log(`[sync] Completed. Added ${addedCount}, removed ${removedCount}.`);
    }

    return { addedCount, removedCount };
  } catch (err) {
    console.error('[sync] Error synchronizing with Google Drive:', err.message);
    throw err;
  }
}


// ── Bot search channel ID (set after auto-creation) ─────────────
let notehubChannelId = config.notehubChannelId || null;

/**
 * Ensure the #notehub-search channel exists. Creates it if missing.
 * Returns the channel object.
 */
async function ensureNotehubChannel(guild) {
  // Check if already configured and still exists
  if (notehubChannelId) {
    const existing = guild.channels.cache.get(notehubChannelId);
    if (existing) return existing;
  }

  // Search for an existing channel with this name
  const found = guild.channels.cache.find(
    (ch) => ch.type === ChannelType.GuildText && ch.name === 'notehub-search'
  );
  if (found) {
    notehubChannelId = found.id;
    return found;
  }

  // Create a fresh channel
  try {
    const botMember = guild.members.cache.get(client.user.id);
    const ch = await guild.channels.create({
      name: 'notehub-search',
      type: ChannelType.GuildText,
      topic: '🔍 Search for study materials here! Just type your subject or question — results are sent privately to your DMs.',
      permissionOverwrites: [
        {
          // Everyone can view and send messages
          id: guild.roles.everyone.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
        },
        {
          // Bot gets extra manage-message permissions to delete queries
          id: client.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ManageMessages,
            PermissionFlagsBits.ReadMessageHistory
          ]
        }
      ]
    });
    notehubChannelId = ch.id;
    console.log(`[bot] ✅ Created #notehub-search channel (${ch.id}).`);
    console.log(`[bot]    Add NOTEHUB_CHANNEL_ID=${ch.id} to your .env to persist this.`);

    // Welcome message
    await ch.send({
      embeds: [
        new EmbedBuilder()
          .setTitle('📚 Welcome to Spider notes Search!')
          .setDescription(
            'This is your **private study material finder**.\n\n' +
            '💡 **How to use:**\n' +
            '› Just type anything here — your message is **instantly deleted** and results are sent to your **private DMs** only.\n\n' +
            '**Examples you can type:**\n' +
            '`P&S unit 3 question bank`\n' +
            '`show all subjects`\n' +
            '`Chemistry notes`\n\n' +
            '🔐 *No one else can see what you searched for.*\n\n' +
            '⚡ *Or use `/find` for quick slash-command search — also 100% private.*'
          )
          .setColor(0x5865f2)
          .setFooter({ text: 'Spider notes • Your results go to your DMs only' })
      ]
    });

    return ch;
  } catch (err) {
    console.error('[bot] Could not create #notehub-search channel:', err.message);
    return null;
  }
}


// ── Events ───────────────────────────────────────────────────────

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);

  // Auto-register slash commands on startup
  try {
    const rest = new REST({ version: '10' }).setToken(config.discordToken);
    await rest.put(
      Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId),
      { body: commandsJson }
    );
    console.log(`Registered ${commandsJson.length} slash commands.`);
  } catch (error) {
    console.error('Failed to register slash commands:', error);
  }

  // ── Ensure the dedicated search channel exists ─────────────────
  try {
    const guild = await client.guilds.fetch(config.discordGuildId);
    await guild.channels.fetch(); // populate cache
    await ensureNotehubChannel(guild);
  } catch (err) {
    console.error('[bot] Could not set up notehub channel:', err.message);
  }

  // ── Test Google Drive connectivity on startup ──────────────────
  try {
    await testDriveConnection();
    console.log('✅ Google Drive connection OK — uploads will go to Drive.');

    // Trigger initial database sync and set up periodic timer (every 10 minutes)
    syncDatabaseWithDrive().catch((error) => console.error('[sync] Initial Drive sync failed:', error.message));
    setInterval(() => {
      syncDatabaseWithDrive().catch((error) => console.error('[sync] Scheduled Drive sync failed:', error.message));
    }, 10 * 60 * 1000);
  } catch (err) {
    console.error('❌ Google Drive connection FAILED:', err.message);
    console.error('   Files will be saved locally until Drive is fixed.');
  }
});


client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isAutocomplete()) {
      await handleAutocomplete(interaction);
      return;
    }

    if (!interaction.isChatInputCommand()) {
      return;
    }

    const handlers = {
      find: handleFind,
      giveme: handleFind,
      upload: handleUpload,
      addlink: handleAddLink,
      remove: handleDelete,
      'add-alias': handleAddAlias,
      makeadmin: handleMakeAdmin,
      restart: handleRestart,
      'sync-drive': handleSyncDrive,
      subjects: handleSubjects
    };

    const handler = handlers[interaction.commandName];

    if (handler) {
      await handler(interaction);
    }
  } catch (error) {
    await replyError(interaction, error);
  }
});

/**
 * Handle a search query and send results privately via DM.
 * Used by both the dedicated channel and the NLP DM handler.
 */
async function handleSearchQuery(content, author, replyTarget = null) {
  const knownSubjects = listDistinct('subject');
  const parsed = parseNaturalLanguageQuery(content, knownSubjects);

  if (parsed.intent === 'subjects') {
    const subjects = listDistinct('subject');
    const embed = new EmbedBuilder()
      .setTitle('📋 Available Subjects')
      .setDescription(
        subjects.length
          ? subjects.map((s) => `› **${s}**`).join('\n')
          : 'No subjects found yet. Admins haven\'t uploaded any material yet!'
      )
      .setColor(0x5865f2);
    return { embeds: [embed] };
  }

  if (parsed.intent === 'find') {
    const { subject, unit } = parsed;
    const materialType = normalizeMaterialType(parsed.materialType, '');

    if (!subject) {
      const embed = new EmbedBuilder()
        .setTitle('👋 Spider notes — How to Search')
        .setDescription(
          'Just type naturally and I\'ll find your material!\n\n' +
          '**Examples:**\n' +
          '`P&S unit 3 question bank`\n' +
          '`DBMS notes`\n' +
          '`show all subjects`\n' +
          '`Chemistry unit 2`\n\n' +
          '_Or use `/find` for filtered search with autocomplete._'
        )
        .setColor(0x5865f2);
      return { embeds: [embed] };
    }

    const materials = searchMaterials({ subject, unit, type: materialType });

    if (materials.length === 0) {
      const alternatives = suggestAlternatives({ subject, unit, type: materialType });
      const embed = noResultsEmbed({ subject, unit, type: materialType }, alternatives);
      notifyAdminsMissingMaterial({ subject, unit, type: materialType }, author)
        .catch((error) => console.warn('[missing-material] Could not notify admins:', error.message));
      return { embeds: [embed] };
    }

    // Group by subject → unit
    const grouped = {};
    for (const m of materials) {
      const subj = m.subject || 'Unknown';
      const unitKey = m.unit || 'General';
      if (!grouped[subj]) grouped[subj] = {};
      if (!grouped[subj][unitKey]) grouped[subj][unitKey] = [];
      grouped[subj][unitKey].push(m);
    }

    const lines = [];
    for (const [subj, units] of Object.entries(grouped)) {
      lines.push(`**📘 ${subj}**`);
      for (const [unitLabel, items] of Object.entries(units)) {
        lines.push(`　📂 *${unitLabel}*`);
        for (const m of items) {
          lines.push(materialResultLine(m, { includeId: false }));
        }
      }
      lines.push('');
    }

    const embed = new EmbedBuilder()
      .setTitle('📚 Study Material Results')
      .setDescription(lines.join('\n').trim())
      .setColor(0x57f287)
      .setFooter({ text: `${materials.length} result(s) found` });

    // Download and attach files directly — no Drive links exposed
    const files = await buildFileAttachments(materials);

    return { embeds: [embed], files: files.length > 0 ? files : undefined };
  }

  return null;
}


client.on('messageCreate', async (message) => {
  try {
    if (message.author.bot) return;

    const isDM = !message.guild;
    const isNotehubChannel = notehubChannelId && message.channelId === notehubChannelId;
    const botMention = `<@${client.user.id}>`;
    const botMentionNick = `<@!${client.user.id}>`;
    const isMentioned = message.content.startsWith(botMention) || message.content.startsWith(botMentionNick);

    // ── Dedicated #notehub-search channel ────────────────────────
    // Every message in this channel is treated as a private search query.
    // The message is deleted immediately, results go to DMs only.
    if (isNotehubChannel) {
      // Delete the user's message immediately for privacy
      try { await message.delete(); } catch { /* ignore if already deleted or no perms */ }

      const content = message.content.trim();
      if (!content) return;

      let resultPayload;
      try {
        resultPayload = await handleSearchQuery(content, message.author);
      } catch (err) {
        console.error('[notehub-channel] Search error:', err);
      }

      // DM the results to the user
      let dmSent = false;
      try {
        const dm = await message.author.createDM();
        if (resultPayload) {
          await dm.send(resultPayload);
        } else {
          await dm.send('Sorry, I couldn\'t understand your query. Try: `P&S unit 3 question bank` or `show all subjects`.');
        }
        dmSent = true;
      } catch (dmErr) {
        // User has DMs disabled — fall back to a visible (but brief) message
        console.warn('[notehub-channel] Could not DM user:', dmErr.message);
      }

      // Post a brief notice in the channel that self-destructs after 8 seconds
      const notice = await message.channel.send(
        dmSent
          ? `📬 <@${message.author.id}> Results sent to your DMs!`
          : `<@${message.author.id}> Please enable DMs from server members so I can send you results privately!`
      );
      setTimeout(() => notice.delete().catch(() => {}), 8000);
      return;
    }

    // ── DM or @mention handling (legacy) ─────────────────────────
    if (!isDM && !isMentioned) return;

    let content = message.content;
    if (isMentioned) {
      content = content.startsWith(botMention)
        ? content.slice(botMention.length).trim()
        : content.slice(botMentionNick.length).trim();
    }
    if (content.startsWith('/')) content = content.slice(1).trim();

    const spaceIndex = content.indexOf(' ');
    const commandName = spaceIndex === -1 ? content.toLowerCase() : content.slice(0, spaceIndex).toLowerCase();
    const argsString = spaceIndex === -1 ? '' : content.slice(spaceIndex).trim();

    // Admin-only upload via mention
    const isUpload = commandName === 'upload' || commandName === 'upoad';
    if (isUpload) {
      if (!canManageMaterials(message.member || message.author)) {
        await message.reply('Only server admins or approved material managers can upload material.');
        return;
      }

      const attachment = message.attachments.first();
      if (!attachment) {
        await message.reply('Please attach a file to upload! E.g. attach a PDF and type `@Spider notes upload Chemistry unit 2 Notes`');
        return;
      }

      let materialType = 'notes';
      let cleanText = argsString;
      if (/solved\s+question\s+bank/i.test(argsString)) { materialType = 'solved-question-bank'; cleanText = cleanText.replace(/solved\s+question\s+bank/i, ''); }
      else if (/question\s+bank/i.test(argsString)) { materialType = 'question-bank'; cleanText = cleanText.replace(/question\s+bank/i, ''); }
      else if (/\bqb\b/i.test(argsString)) { materialType = 'question-bank'; cleanText = cleanText.replace(/\bqb\b/i, ''); }
      else if (/\bimps?\b/i.test(argsString)) { materialType = 'imps'; cleanText = cleanText.replace(/\bimps?\b/i, ''); }
      else if (/\bnotes?\b/i.test(argsString)) { materialType = 'notes'; cleanText = cleanText.replace(/\bnotes?\b/i, ''); }
      materialType = normalizeMaterialType(materialType);

      let unit = '';
      const unitMatch = cleanText.match(/unit\s+(\w+)/i);
      if (unitMatch) { unit = `Unit ${unitMatch[1]}`; cleanText = cleanText.replace(/unit\s+\w+/i, ''); }

      const subject = cleanText.trim().replace(/\s+/g, ' ');
      if (!subject) { await message.reply('Please specify the subject!'); return; }

      const input = { semester: '', subject, unit, materialType, uploadedBy: `${message.author.tag} (${message.author.id})` };
      const statusMsg = await message.reply('⏳ Processing upload...');

      try {
        const upload = await uploadDiscordAttachment(attachment, input);
        const material = createMaterial({ ...input, ...upload });
        const locationMsg = material.driveLink
          ? `[View on Google Drive](${material.driveLink})`
          : '⚠️ Stored locally (Drive not configured)';
        await statusMsg.edit(`✅ **${material.subject}** — ${material.materialType} (${material.unit || 'no unit'}).\nID: \`${material.id}\`\nLocation: ${locationMsg}`);
      } catch (error) {
        console.error(error);
        await statusMsg.edit(formatUploadFailure(error));
      }
      return;
    }

    // Natural language search via mention or DM
    const resultPayload = await handleSearchQuery(content, message.author);
    if (resultPayload) {
      await message.reply(resultPayload);
    } else {
      const embed = new EmbedBuilder()
        .setTitle('👋 Spider notes')
        .setDescription('Type your subject or question to search for study materials.\n\nExample: `P&S unit 3 question bank`')
        .setColor(0x5865f2);
      await message.reply({ embeds: [embed] });
    }

  } catch (error) {
    console.error('Error handling message command:', error);
  }
});

// ── HTTP Server for Render Health Checks ───────────────────────
const port = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Spider notes Discord Bot is online!');
}).listen(port, () => {
  console.log(`[web] Web server listening on port ${port} to satisfy Render health check.`);
});

await client.login(config.discordToken);
