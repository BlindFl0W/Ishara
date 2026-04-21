package com.ss.isharaback.service;

import io.minio.*;
import io.minio.http.Method;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

@Service
@RequiredArgsConstructor
@Slf4j
public class MinioStorageService {

    private final MinioClient minioClient;

    @Value("${minio.bucket-name}")
    private String bucketName;

    /**
     * Uploads a video file to MinIO and returns the object key.
     * Object key format: users/{userId}/videos/{uuid}.{extension}
     */
    public String uploadVideo(MultipartFile file, Long userId) {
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

    private String getExtension(String filename) {
        if (filename == null || !filename.contains(".")) {
            return "mp4";
        }
        return filename.substring(filename.lastIndexOf('.') + 1).toLowerCase();
    }
}
