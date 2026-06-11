package com.notehub.bot;

public record UploadedFile(
    String storagePath,
    String fileName,
    String contentType,
    long sizeBytes
) {
}
