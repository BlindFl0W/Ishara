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

    private static final Set<String> ALLOWED_EXTENSIONS = Set.of("mp4", "webm", "mov", "avi");
    private static final Set<String> ALLOWED_MIME_TYPES = Set.of(
            "video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"
    );
    private static final long MAX_FILE_SIZE = 500L * 1024 * 1024; // 500 MB

    private final Tika tika = new Tika();

    /**
     * Uploads a video file to MinIO and returns the object key.
     * Object key format: users/{userId}/videos/{uuid}.{extension}
     */
    public String uploadVideo(MultipartFile file, Long userId) {
        validateVideoFile(file);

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
     * Generates a pre-signed URL for accessing the video (valid for 1 hour).
     */
    public String getVideoUrl(String objectKey) {
        try {
            return minioClient.getPresignedObjectUrl(
                    GetPresignedObjectUrlArgs.builder()
                            .method(Method.GET)
                            .bucket(bucketName)
                            .object(objectKey)
                            .expiry(1, TimeUnit.HOURS)
                            .build());
        } catch (Exception e) {
            log.error("Failed to generate pre-signed URL for: {}", objectKey);
            throw new RuntimeException("Failed to generate video URL", e);
        }
    }

    /**
     * Deletes a video from MinIO.
     */
    public void deleteVideo(String objectKey) {
        try {
            minioClient.removeObject(RemoveObjectArgs.builder()
                    .bucket(bucketName)
                    .object(objectKey)
                    .build());
            log.info("Deleted video from MinIO: {}", objectKey);
        } catch (Exception e) {
            log.error("Failed to delete video from MinIO: {}", objectKey);
            throw new RuntimeException("Failed to delete video from storage", e);
        }
    }

    /**
     * Validates the uploaded file:
     * 1. Non-empty
     * 2. Within max size limit
     * 3. Allowed file extension
     * 4. Allowed MIME content type (client-supplied)
     * 5. Magic-byte signature detection (cannot be spoofed)
     */
    private void validateVideoFile(MultipartFile file) {
        if (file.isEmpty()) {
            throw new InvalidFileException("Video file is empty");
        }
        if (file.getSize() > MAX_FILE_SIZE) {
            throw new InvalidFileException("Video file exceeds maximum size of 500MB");
        }

        // Extension check
        String extension = getExtension(file.getOriginalFilename());
        if (!ALLOWED_EXTENSIONS.contains(extension)) {
            throw new InvalidFileException("Unsupported video format: ." + extension
                    + ". Allowed: " + ALLOWED_EXTENSIONS);
        }

        // Client-supplied Content-Type check
        String contentType = file.getContentType();
        if (contentType == null || !ALLOWED_MIME_TYPES.contains(contentType)) {
            throw new InvalidFileException("Invalid content type: " + contentType);
        }

        // Magic-byte detection (cannot be spoofed by renaming file)
        try (InputStream is = file.getInputStream()) {
            String detectedType = tika.detect(is, file.getOriginalFilename());
            if (!ALLOWED_MIME_TYPES.contains(detectedType)) {
                throw new InvalidFileException(
                        "File content does not match a valid video type. Detected: " + detectedType);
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
