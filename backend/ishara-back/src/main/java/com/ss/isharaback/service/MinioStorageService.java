package com.ss.isharaback.service;

import com.ss.isharaback.exception.InvalidFileException;
import io.minio.*;
import io.minio.http.Method;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.tika.Tika;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

@Service
@RequiredArgsConstructor
@Slf4j
public class MinioStorageService {

    private final MinioClient minioClient;

    @Value("${minio.bucket-name}")
    private String bucketName;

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

    /**
     * Uploads a video file to MinIO and returns the object key.
     * Object key format: users/{userId}/videos/{uuid}.{extension}
     */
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
    public String getPresignedUrl(String objectKey) {
        if (objectKey == null || objectKey.trim().isEmpty()) {
            return null;
        }
        try {
            String url = minioClient.getPresignedObjectUrl(
                    GetPresignedObjectUrlArgs.builder()
                            .method(Method.GET)
                            .bucket(bucketName)
                            .object(objectKey)
                            .expiry(1, TimeUnit.HOURS)
                            .build());
            
            // Rewrite internal docker network host to external host if configured
            if (externalEndpoint != null && !externalEndpoint.trim().isEmpty() && internalEndpoint != null) {
                return url.replace(internalEndpoint, externalEndpoint);
            }
            return url;
        } catch (Exception e) {
            log.error("Failed to generate pre-signed URL for: {}", objectKey);
            throw new RuntimeException("Failed to generate presigned URL", e);
        }
    }

    /**
     * Legacy method for backwards compatibility
     */
    public String getVideoUrl(String objectKey) {
        return getPresignedUrl(objectKey);
    }

    /**
     * Deletes a video from MinIO.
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
}
