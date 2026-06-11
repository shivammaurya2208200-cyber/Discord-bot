package com.notehub.bot;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

public class SupabaseClient {
  private static final MediaType JSON = MediaType.get("application/json");
  private static final MediaType OCTET_STREAM = MediaType.get("application/octet-stream");
  private static final int RESULT_LIMIT = 10;

  private final AppConfig config;
  private final OkHttpClient http;
  private final ObjectMapper mapper = new ObjectMapper();

  public SupabaseClient(AppConfig config) {
    this.config = config;
    this.http = new OkHttpClient.Builder()
        .callTimeout(Duration.ofSeconds(45))
        .build();
  }

  public Material createMaterial(MaterialInput input, UploadedFile upload, String externalUrl) throws IOException {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("title", normalize(input.title()));
    payload.put("semester", normalize(input.semester()));
    payload.put("subject", normalize(input.subject()));
    payload.put("unit", blankToNull(input.unit()));
    payload.put("material_type", normalize(defaultValue(input.materialType(), "notes")));
    payload.put("storage_path", upload == null ? null : upload.storagePath());
    payload.put("external_url", blankToNull(externalUrl));
    payload.put("file_name", upload == null ? null : upload.fileName());
    payload.put("content_type", upload == null ? null : upload.contentType());
    payload.put("size_bytes", upload == null ? null : upload.sizeBytes());
    payload.put("uploaded_by", input.uploadedBy());

    Request request = baseRequest(restUrl("/materials?select=*"))
        .post(RequestBody.create(mapper.writeValueAsBytes(payload), JSON))
        .header("Prefer", "return=representation")
        .build();

    List<Material> rows = executeJson(request, new TypeReference<>() {});
    if (rows.isEmpty()) {
      throw new IOException("Supabase did not return the created material.");
    }
    return rows.get(0);
  }

  public Material deleteMaterial(String id) throws IOException {
    Request request = baseRequest(restUrl("/materials?id=eq." + encode(id) + "&select=*"))
        .delete()
        .header("Prefer", "return=representation")
        .build();

    List<Material> rows = executeJson(request, new TypeReference<>() {});
    if (rows.isEmpty()) {
      throw new IOException("No material found with ID " + id);
    }
    return rows.get(0);
  }

  public List<Material> searchMaterials(String semester, String subject, String unit, String query) throws IOException {
    StringBuilder path = new StringBuilder("/materials?select=*&order=created_at.desc&limit=").append(RESULT_LIMIT);
    addIlike(path, "semester", semester);
    addIlike(path, "subject", subject);
    addIlike(path, "unit", unit);
    addIlike(path, "search_text", query == null ? null : query.toLowerCase());

    Request request = baseRequest(restUrl(path.toString())).get().build();
    return executeJson(request, new TypeReference<>() {});
  }

  public List<String> listDistinct(String column, Map<String, String> filters) throws IOException {
    StringBuilder path = new StringBuilder("/materials?select=").append(encode(column)).append("&limit=1000");
    filters.forEach((key, value) -> addIlike(path, key, value));

    Request request = baseRequest(restUrl(path.toString())).get().build();
    List<Map<String, Object>> rows = executeJson(request, new TypeReference<>() {});

    return rows.stream()
        .map(row -> Objects.toString(row.get(column), "").trim())
        .filter(value -> !value.isBlank())
        .distinct()
        .sorted(String.CASE_INSENSITIVE_ORDER)
        .limit(25)
        .toList();
  }

  public UploadedFile uploadDiscordAttachment(String attachmentUrl, String fileName, String contentType, long sizeBytes, MaterialInput input) throws IOException {
    Request download = new Request.Builder().url(attachmentUrl).get().build();
    byte[] bytes;
    try (Response response = http.newCall(download).execute()) {
      if (!response.isSuccessful() || response.body() == null) {
        throw new IOException("Could not download Discord attachment: HTTP " + response.code());
      }
      bytes = response.body().bytes();
      if (contentType == null || contentType.isBlank()) {
        contentType = defaultValue(response.header("content-type"), "application/octet-stream");
      }
    }

    String storagePath = buildStoragePath(input.semester(), input.subject(), input.unit(), fileName, contentType);
    MediaType mediaType = MediaType.parse(defaultValue(contentType, "application/octet-stream"));
    Request upload = baseRequest(storageUrl("/object/" + encode(config.supabaseBucket()) + "/" + encodePath(storagePath)))
        .put(RequestBody.create(bytes, mediaType == null ? OCTET_STREAM : mediaType))
        .header("Content-Type", defaultValue(contentType, "application/octet-stream"))
        .build();

    executeEmpty(upload);
    return new UploadedFile(storagePath, fileName, contentType, sizeBytes);
  }

  public String signedUrl(String storagePath) throws IOException {
    Map<String, Object> payload = Map.of("expiresIn", config.signedUrlTtlSeconds());
    Request request = baseRequest(storageUrl("/object/sign/" + encode(config.supabaseBucket()) + "/" + encodePath(storagePath)))
        .post(RequestBody.create(mapper.writeValueAsBytes(payload), JSON))
        .build();

    JsonNode node = executeJson(request, JsonNode.class);
    String signedUrl = node.path("signedURL").asText("");
    if (signedUrl.isBlank()) {
      signedUrl = node.path("signedUrl").asText("");
    }
    if (signedUrl.isBlank()) {
      throw new IOException("Supabase did not return a signed URL.");
    }
    if (signedUrl.startsWith("http")) {
      return signedUrl;
    }
    return trimSlash(config.supabaseUrl()) + "/storage/v1" + signedUrl;
  }

  public void removeStoredFile(String storagePath) throws IOException {
    Map<String, Object> payload = Map.of("prefixes", List.of(storagePath));
    Request request = baseRequest(storageUrl("/object/" + encode(config.supabaseBucket())))
        .delete(RequestBody.create(mapper.writeValueAsBytes(payload), JSON))
        .build();
    executeEmpty(request);
  }

  private <T> T executeJson(Request request, TypeReference<T> type) throws IOException {
    try (Response response = http.newCall(request).execute()) {
      String body = response.body() == null ? "" : response.body().string();
      if (!response.isSuccessful()) {
        throw new IOException("Supabase request failed: HTTP " + response.code() + " " + body);
      }
      return mapper.readValue(body, type);
    }
  }

  private <T> T executeJson(Request request, Class<T> type) throws IOException {
    try (Response response = http.newCall(request).execute()) {
      String body = response.body() == null ? "" : response.body().string();
      if (!response.isSuccessful()) {
        throw new IOException("Supabase request failed: HTTP " + response.code() + " " + body);
      }
      return mapper.readValue(body, type);
    }
  }

  private void executeEmpty(Request request) throws IOException {
    try (Response response = http.newCall(request).execute()) {
      String body = response.body() == null ? "" : response.body().string();
      if (!response.isSuccessful()) {
        throw new IOException("Supabase request failed: HTTP " + response.code() + " " + body);
      }
    }
  }

  private Request.Builder baseRequest(String url) {
    return new Request.Builder()
        .url(url)
        .header("apikey", config.supabaseServiceRoleKey())
        .header("Authorization", "Bearer " + config.supabaseServiceRoleKey());
  }

  private String restUrl(String path) {
    return trimSlash(config.supabaseUrl()) + "/rest/v1" + path;
  }

  private String storageUrl(String path) {
    return trimSlash(config.supabaseUrl()) + "/storage/v1" + path;
  }

  private static void addIlike(StringBuilder path, String column, String value) {
    String normalized = normalize(value);
    if (!normalized.isBlank()) {
      path.append("&").append(encode(column)).append("=ilike.*").append(encode(normalized)).append("*");
    }
  }

  private static String buildStoragePath(String semester, String subject, String unit, String fileName, String contentType) {
    String baseName = fileName == null ? "material" : fileName.replaceFirst("\\.[^.]+$", "");
    String ext = extension(fileName, contentType);
    List<String> parts = new ArrayList<>();
    parts.add(cleanSegment(semester, "semester"));
    parts.add(cleanSegment(subject, "subject"));
    parts.add(cleanSegment(unit, "general"));
    parts.add(System.currentTimeMillis() + "-" + cleanSegment(baseName, "material") + "." + ext);
    return String.join("/", parts);
  }

  private static String extension(String fileName, String contentType) {
    if (fileName != null && fileName.contains(".")) {
      return cleanSegment(fileName.substring(fileName.lastIndexOf('.') + 1), "bin");
    }
    if ("application/pdf".equalsIgnoreCase(contentType)) {
      return "pdf";
    }
    if ("application/vnd.openxmlformats-officedocument.wordprocessingml.document".equalsIgnoreCase(contentType)) {
      return "docx";
    }
    return "bin";
  }

  private static String cleanSegment(String value, String fallback) {
    String cleaned = normalize(value).toLowerCase().replaceAll("[^a-z0-9]+", "-").replaceAll("(^-+|-+$)", "");
    return cleaned.isBlank() ? fallback : cleaned;
  }

  private static String blankToNull(String value) {
    String normalized = normalize(value);
    return normalized.isBlank() ? null : normalized;
  }

  private static String defaultValue(String value, String fallback) {
    return value == null || value.isBlank() ? fallback : value;
  }

  private static String normalize(String value) {
    return value == null ? "" : value.trim();
  }

  private static String encode(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
  }

  private static String encodePath(String path) {
    return String.join("/", java.util.Arrays.stream(path.split("/")).map(SupabaseClient::encode).toList());
  }

  private static String trimSlash(String value) {
    return value.replaceAll("/+$", "");
  }
}
