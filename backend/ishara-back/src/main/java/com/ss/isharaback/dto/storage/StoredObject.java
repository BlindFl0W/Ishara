package com.ss.isharaback.dto.storage;

import com.ss.isharaback.service.MinioStorageService;

/**
 * Lightweight view of a stored MinIO object's metadata (size in bytes + declared content type).
 * <p>
 * Kept in the {@code service} package rather than nested inside {@link MinioStorageService} so
 * that collaborators (e.g. {@code VideoUploadValidator}) can reference the type without importing
 * the gateway class.
 */
public record StoredObject(long size, String contentType) {}
