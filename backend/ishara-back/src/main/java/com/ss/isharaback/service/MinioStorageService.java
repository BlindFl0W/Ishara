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
import org.springframework.stereotype.Service;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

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

    /**
     * Builds the canonical object key for a user's uploaded video.
     * The caller is responsible for supplying a validated, already-parsed extension
     * (use {@link com.ss.isharaback.service.translation.VideoUploadValidator#parseExtension}).
     * Format: {@code users/{userId}/videos/{uuid}.{extension}}
     */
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
                    GetPresignedObjectUrlArgs.builder()
                            .method(Method.PUT)
                            .bucket(bucketName)
                            .object(objectKey)
                            .expiry((int) ttlSeconds, TimeUnit.SECONDS)
                            .build());
        } catch (Exception e) {
            log.error("Failed to generate presigned PUT URL for {}: {}", objectKey, e.getMessage());
            throw new RuntimeException("Failed to generate upload URL", e);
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

}
