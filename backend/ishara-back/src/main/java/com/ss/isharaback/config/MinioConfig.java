package com.ss.isharaback.config;

import io.minio.BucketExistsArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

@Configuration
@Slf4j
public class MinioConfig {

    /** Bean name for the presign-only client built against the browser-reachable endpoint. */
    public static final String PRESIGN_CLIENT = "minioPresignClient";

    @Value("${minio.endpoint}")
    private String endpoint;

    @Value("${minio.external-endpoint}")
    private String externalEndpoint;

    @Value("${minio.access-key}")
    private String accessKey;

    @Value("${minio.secret-key}")
    private String secretKey;

    @Value("${minio.bucket-name}")
    private String bucketName;

    // Explicit region so getPresignedObjectUrl signs locally instead of issuing a GetBucketLocation
    // call to discover it. The presign client's endpoint (minio.external-endpoint) is not reachable
    // from inside the backend container, so any such lookup would fail. MinIO defaults to us-east-1.
    @Value("${minio.region:us-east-1}")
    private String region;

    @Bean
    @Primary
    public MinioClient minioClient() {
        MinioClient client = MinioClient.builder()
                .endpoint(endpoint)
                .region(region)
                .credentials(accessKey, secretKey)
                .build();

        // Auto-create bucket on startup if it doesn't exist
        try {
            boolean exists = client.bucketExists(BucketExistsArgs.builder()
                    .bucket(bucketName)
                    .build());
            if (!exists) {
                client.makeBucket(MakeBucketArgs.builder()
                        .bucket(bucketName)
                        .build());
                log.info("Created MinIO bucket: {}", bucketName);
            } else {
                log.info("MinIO bucket already exists: {}", bucketName);
            }
        } catch (Exception e) {
            log.error("Failed to initialize MinIO bucket: {}", e.getMessage());
            throw new RuntimeException("MinIO bucket initialization failed", e);
        }

        return client;
    }

    /**
     * Presign-only client. Built against {@code minio.external-endpoint} — the host the
     * <b>browser</b> reaches (e.g. {@code http://localhost:9000}), not the in-cluster
     * {@code http://minio:9000}. The endpoint here is intentionally NOT reachable from inside the
     * backend container, so presigning must stay fully local: an explicit {@code region} is set so
     * the SDK signs without a GetBucketLocation lookup. Only the signed host must match what the
     * browser will PUT/GET to.
     */
    @Bean(PRESIGN_CLIENT)
    public MinioClient minioPresignClient() {
        return MinioClient.builder()
                .endpoint(externalEndpoint)
                .region(region)
                .credentials(accessKey, secretKey)
                .build();
    }
}
