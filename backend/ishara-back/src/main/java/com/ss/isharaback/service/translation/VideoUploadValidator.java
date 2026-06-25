package com.ss.isharaback.service.translation;

import com.ss.isharaback.exception.InvalidFileException;
import com.ss.isharaback.dto.storage.StoredObject;
import org.springframework.stereotype.Component;

import java.util.Set;

/**
 * Owns all file-validation policy for the upload flow.
 * Extracted from {@code MinioStorageService} so the storage gateway has no validation concern.
 * <p>
 * Two public entry-points:
 * <ul>
 *   <li>{@link #validateUploadMetadata} — checked at init-time (before any bytes are stored).</li>
 *   <li>{@link #validateStoredObject}   — checked at commit-time against the committed object.</li>
 * </ul>
 */
@Component
public class VideoUploadValidator {

    public static final Set<String> ALLOWED_EXTENSIONS = Set.of("mp4", "webm", "mov", "avi");
    public static final Set<String> ALLOWED_MIME_TYPES = Set.of(
            "video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"
    );
    public static final long MAX_FILE_SIZE = 500L * 1024 * 1024; // 500 MB

    /**
     * Validates upload metadata known at init time (before the video bytes are stored).
     * Checks: non-empty size, size cap, allowed extension, allowed declared content type.
     *
     * @throws InvalidFileException on any validation failure
     */
    public void validateUploadMetadata(String filename, long sizeBytes, String contentType) {
        if (sizeBytes <= 0) {
            throw new InvalidFileException("Video file is empty");
        }
        if (sizeBytes > MAX_FILE_SIZE) {
            throw new InvalidFileException("Video file exceeds maximum size of 500MB");
        }
        String extension = parseExtension(filename);
        if (!ALLOWED_EXTENSIONS.contains(extension)) {
            throw new InvalidFileException("Unsupported video format: ." + extension
                    + ". Allowed: " + ALLOWED_EXTENSIONS);
        }
        if (contentType == null || !ALLOWED_MIME_TYPES.contains(contentType)) {
            throw new InvalidFileException("Invalid content type: " + contentType);
        }
    }

    /**
     * Confirms a committed object's size and content type are within allowed bounds.
     *
     * @throws InvalidFileException on any validation failure
     */
    public void validateStoredObject(StoredObject object) {
        if (object.size() <= 0) {
            throw new InvalidFileException("Uploaded video is empty");
        }
        if (object.size() > MAX_FILE_SIZE) {
            throw new InvalidFileException("Uploaded video exceeds maximum size of 500MB");
        }
        if (object.contentType() != null && !ALLOWED_MIME_TYPES.contains(object.contentType())) {
            throw new InvalidFileException("Uploaded object is not a supported video type: "
                    + object.contentType());
        }
    }

    /**
     * Parses the lowercase file extension from a filename, defaulting to {@code "mp4"}.
     */
    public String parseExtension(String filename) {
        if (filename == null || !filename.contains(".")) {
            return "mp4";
        }
        return filename.substring(filename.lastIndexOf('.') + 1).toLowerCase();
    }
}
