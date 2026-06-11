package com.notehub.bot;

import net.dv8tion.jda.api.EmbedBuilder;
import net.dv8tion.jda.api.JDA;
import net.dv8tion.jda.api.JDABuilder;
import net.dv8tion.jda.api.Permission;
import net.dv8tion.jda.api.entities.Guild;
import net.dv8tion.jda.api.entities.Member;
import net.dv8tion.jda.api.entities.Role;
import net.dv8tion.jda.api.events.interaction.command.CommandAutoCompleteInteractionEvent;
import net.dv8tion.jda.api.events.interaction.command.SlashCommandInteractionEvent;
import net.dv8tion.jda.api.hooks.ListenerAdapter;
import net.dv8tion.jda.api.interactions.commands.Command;
import net.dv8tion.jda.api.interactions.commands.OptionType;
import net.dv8tion.jda.api.interactions.commands.build.Commands;
import net.dv8tion.jda.api.interactions.commands.build.OptionData;
import net.dv8tion.jda.api.requests.GatewayIntent;

import java.awt.Color;
import java.util.List;
import java.util.Map;
import java.util.Objects;

public class NoteHubBot extends ListenerAdapter {
  private final AppConfig config;
  private final SupabaseClient supabase;

  public NoteHubBot(AppConfig config) {
    this.config = config;
    this.supabase = new SupabaseClient(config);
  }

  public static void main(String[] args) throws InterruptedException {
    AppConfig config = AppConfig.load();
    NoteHubBot bot = new NoteHubBot(config);

    JDA jda = JDABuilder.createLight(config.discordToken(), GatewayIntent.GUILD_MESSAGES)
        .addEventListeners(bot)
        .build()
        .awaitReady();

    Guild guild = jda.getGuildById(config.discordGuildId());
    if (guild == null) {
      throw new IllegalStateException("NOTEHUB is not in Discord guild/server ID " + config.discordGuildId());
    }

    guild.updateCommands().addCommands(
        Commands.slash("find", "Find notes, question banks, solved question banks, and papers.")
            .addOptions(
                stringOption("semester", "Example: Semester 3, Sem 5", false, true),
                stringOption("subject", "Example: DBMS, Mathematics, Operating System", false, true),
                stringOption("unit", "Example: Unit 1, Module 4", false, true),
                stringOption("query", "Any keyword from title, file name, subject, or type", false, false)
            ),
        Commands.slash("upload", "Admin: upload a study material file.")
            .addOptions(
                new OptionData(OptionType.ATTACHMENT, "file", "PDF, DOCX, image, ZIP, or other study material file", true),
                stringOption("title", "Readable material title", true, false),
                stringOption("semester", "Semester name", true, false),
                stringOption("subject", "Subject name", true, false),
                stringOption("unit", "Unit/module name", false, false),
                typeOption()
            ),
        Commands.slash("addlink", "Admin: add an existing Google Drive or web link.")
            .addOptions(
                stringOption("url", "Public or shareable material URL", true, false),
                stringOption("title", "Readable material title", true, false),
                stringOption("semester", "Semester name", true, false),
                stringOption("subject", "Subject name", true, false),
                stringOption("unit", "Unit/module name", false, false),
                typeOption()
            ),
        Commands.slash("delete-material", "Admin: delete a material record by ID.")
            .addOption(OptionType.STRING, "id", "Material ID shown in search results", true),
        Commands.slash("semesters", "Show available semesters."),
        Commands.slash("subjects", "Show available subjects for a semester.")
            .addOptions(stringOption("semester", "Optional semester filter", false, true))
    ).queue();

    System.out.println("NOTEHUB is online as " + jda.getSelfUser().getName());
  }

  @Override
  public void onSlashCommandInteraction(SlashCommandInteractionEvent event) {
    try {
      switch (event.getName()) {
        case "find" -> handleFind(event);
        case "upload" -> handleUpload(event);
        case "addlink" -> handleAddLink(event);
        case "delete-material" -> handleDelete(event);
        case "semesters" -> handleSemesters(event);
        case "subjects" -> handleSubjects(event);
        default -> event.reply("Unknown NOTEHUB command.").setEphemeral(true).queue();
      }
    } catch (Exception error) {
      error.printStackTrace();
      replyError(event);
    }
  }

  @Override
  public void onCommandAutoCompleteInteraction(CommandAutoCompleteInteractionEvent event) {
    try {
      String focused = event.getFocusedOption().getName();
      Map<String, String> filters = switch (focused) {
        case "subject" -> option(event, "semester").isBlank() ? Map.of() : Map.of("semester", option(event, "semester"));
        case "unit" -> option(event, "subject").isBlank()
            ? Map.of("semester", option(event, "semester"))
            : Map.of("semester", option(event, "semester"), "subject", option(event, "subject"));
        default -> Map.of();
      };

      String needle = event.getFocusedOption().getValue().toLowerCase();
      List<Command.Choice> choices = supabase.listDistinct(focused, filters).stream()
          .filter(value -> value.toLowerCase().contains(needle))
          .limit(25)
          .map(value -> new Command.Choice(value, value))
          .toList();

      event.replyChoices(choices).queue();
    } catch (Exception error) {
      error.printStackTrace();
      event.replyChoices(List.of()).queue();
    }
  }

  private void handleFind(SlashCommandInteractionEvent event) throws Exception {
    event.deferReply(true).complete();
    List<Material> materials = supabase.searchMaterials(
        option(event, "semester"),
        option(event, "subject"),
        option(event, "unit"),
        option(event, "query")
    );

    if (materials.isEmpty()) {
      event.getHook().editOriginal("No material found. Try a broader semester, subject, or keyword.").queue();
      return;
    }

    StringBuilder results = new StringBuilder();
    for (int i = 0; i < materials.size(); i++) {
      results.append(resultLine(i + 1, materials.get(i))).append("\n\n");
    }

    EmbedBuilder embed = new EmbedBuilder()
        .setTitle("NOTEHUB study material results")
        .setDescription(results.toString())
        .setColor(new Color(47, 128, 237))
        .setFooter("Showing up to " + materials.size() + " result(s). Download links may expire.");

    event.getHook().editOriginalEmbeds(embed.build()).queue();
  }

  private void handleUpload(SlashCommandInteractionEvent event) throws Exception {
    if (!ensureAdmin(event)) {
      return;
    }

    event.deferReply(true).complete();
    MaterialInput input = materialInput(event);
    var attachment = Objects.requireNonNull(event.getOption("file")).getAsAttachment();
    UploadedFile upload = supabase.uploadDiscordAttachment(
        attachment.getUrl(),
        attachment.getFileName(),
        attachment.getContentType(),
        attachment.getSize(),
        input
    );
    Material material = supabase.createMaterial(input, upload, null);

    event.getHook().editOriginal("Uploaded **" + material.title + "** for **" + material.semester + " / " + material.subject + "**.\nID: `" + material.id + "`").queue();
  }

  private void handleAddLink(SlashCommandInteractionEvent event) throws Exception {
    if (!ensureAdmin(event)) {
      return;
    }

    event.deferReply(true).complete();
    Material material = supabase.createMaterial(materialInput(event), null, option(event, "url"));
    event.getHook().editOriginal("Added link **" + material.title + "** for **" + material.semester + " / " + material.subject + "**.\nID: `" + material.id + "`").queue();
  }

  private void handleDelete(SlashCommandInteractionEvent event) throws Exception {
    if (!ensureAdmin(event)) {
      return;
    }

    event.deferReply(true).complete();
    Material material = supabase.deleteMaterial(option(event, "id"));
    String warning = "";

    if (material.storagePath != null && !material.storagePath.isBlank()) {
      try {
        supabase.removeStoredFile(material.storagePath);
      } catch (Exception error) {
        error.printStackTrace();
        warning = "\nThe database record was deleted, but the stored file could not be removed. Check Supabase Storage manually.";
      }
    }

    event.getHook().editOriginal("Deleted material record: **" + material.title + "**." + warning).queue();
  }

  private void handleSemesters(SlashCommandInteractionEvent event) throws Exception {
    event.deferReply(true).complete();
    List<String> semesters = supabase.listDistinct("semester", Map.of());
    event.getHook().editOriginal(semesters.isEmpty() ? "No semesters have been added yet." : "- " + String.join("\n- ", semesters)).queue();
  }

  private void handleSubjects(SlashCommandInteractionEvent event) throws Exception {
    event.deferReply(true).complete();
    String semester = option(event, "semester");
    Map<String, String> filters = semester.isBlank() ? Map.of() : Map.of("semester", semester);
    List<String> subjects = supabase.listDistinct("subject", filters);
    event.getHook().editOriginal(subjects.isEmpty() ? "No subjects found yet." : "- " + String.join("\n- ", subjects)).queue();
  }

  private boolean ensureAdmin(SlashCommandInteractionEvent event) {
    Member member = event.getMember();
    if (member != null && (member.hasPermission(Permission.ADMINISTRATOR) || member.getRoles().stream().map(Role::getId).anyMatch(config.adminRoleIds()::contains))) {
      return true;
    }

    event.reply("Only server admins or approved NOTEHUB material managers can use this command.").setEphemeral(true).queue();
    return false;
  }

  private MaterialInput materialInput(SlashCommandInteractionEvent event) {
    return new MaterialInput(
        option(event, "title"),
        option(event, "semester"),
        option(event, "subject"),
        option(event, "unit"),
        defaultValue(option(event, "type"), "notes"),
        event.getUser().getName() + " (" + event.getUser().getId() + ")"
    );
  }

  private String resultLine(int index, Material material) throws Exception {
    String url = material.externalUrl != null && !material.externalUrl.isBlank()
        ? material.externalUrl
        : supabase.signedUrl(material.storagePath);
    String unit = material.unit == null || material.unit.isBlank() ? "" : " | Unit: " + material.unit;

    return "**" + index + ". " + material.title + "**\n"
        + "Semester: " + material.semester + " | Subject: " + material.subject + unit + "\n"
        + "Type: " + material.materialType + "\n"
        + "[Open material](" + url + ")\n"
        + "ID: `" + material.id + "`";
  }

  private void replyError(SlashCommandInteractionEvent event) {
    String message = "Something went wrong while processing this request. Please check the bot logs and Supabase setup.";
    if (event.isAcknowledged()) {
      event.getHook().editOriginal(message).queue();
    } else {
      event.reply(message).setEphemeral(true).queue();
    }
  }

  private static OptionData stringOption(String name, String description, boolean required, boolean autocomplete) {
    return new OptionData(OptionType.STRING, name, description, required).setAutoComplete(autocomplete);
  }

  private static OptionData typeOption() {
    return new OptionData(OptionType.STRING, "type", "Material type", false)
        .addChoice("Notes", "notes")
        .addChoice("Question Bank", "question-bank")
        .addChoice("Solved Question Bank", "solved-question-bank")
        .addChoice("Previous Year Paper", "previous-year-paper")
        .addChoice("Assignment", "assignment");
  }

  private static String option(SlashCommandInteractionEvent event, String name) {
    return event.getOption(name) == null ? "" : event.getOption(name).getAsString().trim();
  }

  private static String option(CommandAutoCompleteInteractionEvent event, String name) {
    return event.getOption(name) == null ? "" : event.getOption(name).getAsString().trim();
  }

  private static String defaultValue(String value, String fallback) {
    return value == null || value.isBlank() ? fallback : value;
  }
}
