package com.ss.isharaback.service;

import com.ss.isharaback.config.MinioConfig;
import com.ss.isharaback.dto.storage.StoredObject;
import io.minio.*;
import io.minio.errors.ErrorResponseException;
import io.minio.http.Method;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

<<<<<<< HEAD
import java.util.Optional;
=======
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Set;
>>>>>>> main
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.io.ByteArrayInputStream;

/**
 * Pure storage gateway for MinIO: presign, stat, delete, and object-key construction.
 * <p>
 * File-validation policy has been moved to
 * {@link com.ss.isharaback.service.translation.VideoUploadValidator}. The legacy multipart
 * {@code uploadVideo} / {@code validateVideoFile} paths have been removed together with the
 * associated Tika dependency (now unused here; the pom entry can be cleaned up separately).
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class MinioStorageService {

    private final MinioClient minioClient;

    /** Built against the browser-reachable {@code minio.external-endpoint}; used only for presigning. */
    @Qualifier(MinioConfig.PRESIGN_CLIENT)
    private final MinioClient presignClient;

    @Value("${minio.bucket-name}")
    private String bucketName;

<<<<<<< HEAD
=======
    @Value("${minio.external-endpoint:}")
    private String externalEndpoint;

    @Value("${minio.endpoint}")
    private String internalEndpoint;

    private static final Set<String> ALLOWED_VIDEO_EXTENSIONS = Set.of("mp4", "webm", "mov", "avi");
    private static final Set<String> ALLOWED_VIDEO_MIME_TYPES = Set.of(
            "video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"
    );
    private static final Set<String> ALLOWED_IMAGE_EXTENSIONS = Set.of("jpg", "jpeg", "png", "webp");
    private static final Set<String> ALLOWED_IMAGE_MIME_TYPES = Set.of(
            "image/jpeg", "image/png", "image/webp"
    );
    private static final long MAX_VIDEO_SIZE = 500L * 1024 * 1024; // 500 MB
    private static final long MAX_IMAGE_SIZE = 10L * 1024 * 1024; // 10 MB

    private final Tika tika = new Tika();

>>>>>>> main
    /**
     * Builds the canonical object key for a user's uploaded video.
     * The caller is responsible for supplying a validated, already-parsed extension
     * (use {@link com.ss.isharaback.service.translation.VideoUploadValidator#parseExtension}).
     * Format: {@code users/{userId}/videos/{uuid}.{extension}}
     */
<<<<<<< HEAD
    public String buildObjectKey(Long userId, String extension) {
        return "users/" + userId + "/videos/" + UUID.randomUUID() + "." + extension;
    }

    /**
     * Generates a presigned PUT URL the browser uses to upload a video directly to MinIO,
     * bypassing the backend. Signed against the external endpoint so the URL is reachable from the
     * client.
     */
    public String presignPutUrl(String objectKey, long ttlSeconds) {
        try {
            return presignClient.getPresignedObjectUrl(
=======
    public String uploadVideo(MultipartFile file, Long userId) {
        validateFile(file, ALLOWED_VIDEO_EXTENSIONS, ALLOWED_VIDEO_MIME_TYPES, MAX_VIDEO_SIZE);

        String extension = getExtension(file.getOriginalFilename());
        String objectKey = "users/" + userId + "/videos/" + UUID.randomUUID() + "." + extension;

        try (InputStream inputStream = file.getInputStream()) {
            minioClient.putObject(PutObjectArgs.builder()
                    .bucket(bucketName)
                    .object(objectKey)
                    .stream(inputStream, file.getSize(), -1)
                    .contentType(file.getContentType())
                    .build());

            log.info("Uploaded video to MinIO: {}", objectKey);
            return objectKey;
        } catch (Exception e) {
            log.error("Failed to upload video to MinIO: {}", e.getMessage());
            throw new RuntimeException("Failed to upload video to storage", e);
        }
    }

    /**
     * Uploads an image file (avatar) to MinIO and returns the object key.
     * Object key format: users/{userId}/avatar/{uuid}.{extension}
     */
    public String uploadImage(MultipartFile file, Long userId) {
        validateFile(file, ALLOWED_IMAGE_EXTENSIONS, ALLOWED_IMAGE_MIME_TYPES, MAX_IMAGE_SIZE);

        String extension = getExtension(file.getOriginalFilename());
        String objectKey = "users/" + userId + "/avatar/" + UUID.randomUUID() + "." + extension;

        try (InputStream inputStream = file.getInputStream()) {
            minioClient.putObject(PutObjectArgs.builder()
                    .bucket(bucketName)
                    .object(objectKey)
                    .stream(inputStream, file.getSize(), -1)
                    .contentType(file.getContentType())
                    .build());

            log.info("Uploaded image to MinIO: {}", objectKey);
            return objectKey;
        } catch (Exception e) {
            log.error("Failed to upload image to MinIO: {}", e.getMessage());
            throw new RuntimeException("Failed to upload image to storage", e);
        }
    }

    /**
     * Generates a pre-signed URL for accessing an object (valid for 1 hour).
     */
    @Cacheable(value = "presignedUrls", key = "#objectKey", unless = "#result == null")
    public String getPresignedUrl(String objectKey) {
        if (objectKey == null || objectKey.trim().isEmpty()) {
            return null;
        }
        try {
            String url = minioClient.getPresignedObjectUrl(
>>>>>>> main
                    GetPresignedObjectUrlArgs.builder()
                            .method(Method.PUT)
                            .bucket(bucketName)
                            .object(objectKey)
                            .expiry((int) ttlSeconds, TimeUnit.SECONDS)
                            .build());
            
            // Rewrite internal docker network host to external host if configured
            if (externalEndpoint != null && !externalEndpoint.trim().isEmpty() && internalEndpoint != null) {
                return url.replace(internalEndpoint, externalEndpoint);
            }
            return url;
        } catch (Exception e) {
<<<<<<< HEAD
            log.error("Failed to generate presigned PUT URL for {}: {}", objectKey, e.getMessage());
            throw new RuntimeException("Failed to generate upload URL", e);
=======
            log.error("Failed to generate pre-signed URL for: {}", objectKey);
            throw new RuntimeException("Failed to generate presigned URL", e);
>>>>>>> main
        }
    }

    /**
     * Returns the stored object's metadata, or {@link Optional#empty()} if the object does not
     * exist. Used at commit time to confirm the browser actually completed the direct upload.
     */
    public Optional<StoredObject> statObject(String objectKey) {
        try {
            StatObjectResponse stat = minioClient.statObject(StatObjectArgs.builder()
                    .bucket(bucketName)
                    .object(objectKey)
                    .build());
            return Optional.of(new StoredObject(stat.size(), stat.contentType()));
        } catch (ErrorResponseException e) {
            // NoSuchKey (and similar) → object not present
            return Optional.empty();
        } catch (Exception e) {
            log.error("Failed to stat object {}: {}", objectKey, e.getMessage());
            throw new RuntimeException("Failed to verify uploaded object", e);
        }
    }

    /**
     * Deletes a video from MinIO. Callers should swallow exceptions if deletion is best-effort.
     */
    public void deleteObject(String objectKey) {
        if (objectKey == null || objectKey.trim().isEmpty()) {
            return;
        }
        try {
            minioClient.removeObject(RemoveObjectArgs.builder()
                    .bucket(bucketName)
                    .object(objectKey)
                    .build());
            log.info("Deleted video from MinIO: {}", objectKey);
        } catch (Exception e) {
            log.error("Failed to delete object from MinIO: {}", objectKey);
            throw new RuntimeException("Failed to delete object from storage", e);
        }
    }

    /**
     * Legacy method for backwards compatibility
     */
    public void deleteVideo(String objectKey) {
        deleteObject(objectKey);
    }

    /**
     * Downloads an external image (e.g. a Google avatar) and stores it in MinIO,
     * returning the object key. Used to ingest OAuth profile photos so imagePath stays a
     * plain MinIO key. Throws on failure (callers treat it as best-effort).
     */
    public String uploadImageFromUrl(String imageUrl, Long userId) {
        try {
            HttpClient httpClient = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(5))
                    .build();
            HttpRequest httpRequest = HttpRequest.newBuilder()
                    .uri(URI.create(imageUrl))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();

            HttpResponse<byte[]> httpResponse =
                    httpClient.send(httpRequest, HttpResponse.BodyHandlers.ofByteArray());
            if (httpResponse.statusCode() != 200) {
                throw new InvalidFileException("Failed to download image, HTTP " + httpResponse.statusCode());
            }

            byte[] data = httpResponse.body();
            if (data.length == 0 || data.length > MAX_IMAGE_SIZE) {
                throw new InvalidFileException("Downloaded image is empty or too large");
            }

            String detectedType = tika.detect(data);
            if (!ALLOWED_IMAGE_MIME_TYPES.contains(detectedType)) {
                throw new InvalidFileException("Downloaded file is not a supported image: " + detectedType);
            }

            String extension = switch (detectedType) {
                case "image/png" -> "png";
                case "image/webp" -> "webp";
                default -> "jpg";
            };
            String objectKey = "users/" + userId + "/avatar/" + UUID.randomUUID() + "." + extension;

            try (InputStream inputStream = new ByteArrayInputStream(data)) {
                minioClient.putObject(PutObjectArgs.builder()
                        .bucket(bucketName)
                        .object(objectKey)
                        .stream(inputStream, data.length, -1)
                        .contentType(detectedType)
                        .build());
            }

            log.info("Ingested external image to MinIO: {}", objectKey);
            return objectKey;
        } catch (InvalidFileException e) {
            throw e;
        } catch (Exception e) {
            log.error("Failed to ingest image from URL: {}", e.getMessage());
            throw new RuntimeException("Failed to ingest image from URL", e);
        }
    }

<<<<<<< HEAD
=======
    /**
     * Validates the uploaded file:
     * 1. Non-empty
     * 2. Within max size limit
     * 3. Allowed file extension
     * 4. Allowed MIME content type (client-supplied)
     * 5. Magic-byte signature detection (cannot be spoofed)
     */
    private void validateFile(MultipartFile file, Set<String> allowedExtensions, Set<String> allowedMimeTypes, long maxSize) {
        if (file.isEmpty()) {
            throw new InvalidFileException("File is empty");
        }
        if (file.getSize() > maxSize) {
            throw new InvalidFileException("File exceeds maximum size of " + (maxSize / (1024 * 1024)) + "MB");
        }

        // Extension check
        String extension = getExtension(file.getOriginalFilename());
        if (!allowedExtensions.contains(extension)) {
            throw new InvalidFileException("Unsupported file format: ." + extension
                    + ". Allowed: " + allowedExtensions);
        }

        // Client-supplied Content-Type check
        String contentType = file.getContentType();
        if (contentType == null || !allowedMimeTypes.contains(contentType)) {
            throw new InvalidFileException("Invalid content type: " + contentType);
        }

        // Renaming a file (cannot spoof magic-byte detection)
        try (InputStream is = file.getInputStream()) {
            String detectedType = tika.detect(is, file.getOriginalFilename());
            if (!allowedMimeTypes.contains(detectedType)) {
                throw new InvalidFileException(
                        "File content does not match a valid type. Detected: " + detectedType);
            }
        } catch (IOException e) {
            throw new InvalidFileException("Unable to read file for validation");
        }
    }

    private String getExtension(String filename) {
        if (filename == null || !filename.contains(".")) {
            return "mp4";
        }
        return filename.substring(filename.lastIndexOf('.') + 1).toLowerCase();
    }
>>>>>>> main
}
