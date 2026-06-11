package com.notehub.bot;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

@JsonIgnoreProperties(ignoreUnknown = true)
public class Material {
  public String id;
  public String title;
  public String semester;
  public String subject;
  public String unit;

  @JsonProperty("material_type")
  public String materialType;

  @JsonProperty("storage_path")
  public String storagePath;

  @JsonProperty("external_url")
  public String externalUrl;

  @JsonProperty("file_name")
  public String fileName;

  @JsonProperty("content_type")
  public String contentType;

  @JsonProperty("size_bytes")
  public Long sizeBytes;

  @JsonProperty("uploaded_by")
  public String uploadedBy;

  @JsonProperty("created_at")
  public String createdAt;
}
