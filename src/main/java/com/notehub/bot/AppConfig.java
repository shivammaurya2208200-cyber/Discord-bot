package com.notehub.bot;

import io.github.cdimascio.dotenv.Dotenv;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;

public record AppConfig(
    String discordToken,
    String discordClientId,
    String discordGuildId,
    String supabaseUrl,
    String supabaseServiceRoleKey,
    String supabaseBucket,
    List<String> adminRoleIds,
    int signedUrlTtlSeconds
) {
  public static AppConfig load() {
    Dotenv dotenv = Dotenv.configure().ignoreIfMalformed().ignoreIfMissing().load();

    return new AppConfig(
        required(dotenv, "DISCORD_TOKEN"),
        required(dotenv, "DISCORD_CLIENT_ID"),
        required(dotenv, "DISCORD_GUILD_ID"),
        required(dotenv, "SUPABASE_URL"),
        required(dotenv, "SUPABASE_SERVICE_ROLE_KEY"),
        value(dotenv, "SUPABASE_BUCKET").orElse("study-materials"),
        value(dotenv, "ADMIN_ROLE_IDS")
            .map(ids -> Arrays.stream(ids.split(",")).map(String::trim).filter(s -> !s.isBlank()).toList())
            .orElse(List.of()),
        value(dotenv, "SIGNED_URL_TTL_SECONDS").map(Integer::parseInt).orElse(3600)
    );
  }

  private static String required(Dotenv dotenv, String key) {
    return value(dotenv, key).orElseThrow(() -> new IllegalStateException("Missing required environment variable: " + key));
  }

  private static Optional<String> value(Dotenv dotenv, String key) {
    String systemValue = System.getenv(key);
    if (systemValue != null && !systemValue.isBlank()) {
      return Optional.of(systemValue.trim());
    }

    String dotenvValue = dotenv.get(key);
    if (dotenvValue != null && !dotenvValue.isBlank()) {
      return Optional.of(dotenvValue.trim());
    }

    return Optional.empty();
  }
}
