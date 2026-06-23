package com.ss.isharaback.security;

import com.google.api.client.googleapis.auth.oauth2.GoogleIdToken;
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.api.client.json.gson.GsonFactory;
import com.ss.isharaback.exception.InvalidCredentialsException;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Collections;

@Component
@Slf4j
public class GoogleTokenVerifier {

    @Value("${google.oauth.client-id:}")
    private String clientId;

    private GoogleIdTokenVerifier verifier;

    @PostConstruct
    private void init() {
        if (clientId == null || clientId.isBlank()) {
            log.warn("GOOGLE_CLIENT_ID is not set — Google sign-in will be unavailable.");
            return;
        }
        // Issuer (accounts.google.com / https://accounts.google.com) is checked by default.
        verifier = new GoogleIdTokenVerifier.Builder(new NetHttpTransport(), GsonFactory.getDefaultInstance())
                .setAudience(Collections.singletonList(clientId))
                .build();
    }

    /**
     * Verify a Google ID token and return its payload. Throws InvalidCredentialsException
     * (HTTP 401) if the token is missing/invalid/expired or the email is not verified.
     */
    public GoogleIdToken.Payload verify(String idTokenString) {
        if (verifier == null) {
            throw new InvalidCredentialsException("Google sign-in is not configured on the server");
        }
        try {
            GoogleIdToken idToken = verifier.verify(idTokenString);
            if (idToken == null) {
                throw new InvalidCredentialsException("Invalid Google ID token");
            }
            GoogleIdToken.Payload payload = idToken.getPayload();
            if (payload.getEmailVerified() == null || !payload.getEmailVerified()) {
                throw new InvalidCredentialsException("Google account email is not verified");
            }
            return payload;
        } catch (InvalidCredentialsException ex) {
            throw ex;
        } catch (Exception ex) {
            log.error("Google ID token verification failed: {}", ex.getMessage());
            throw new InvalidCredentialsException("Could not verify Google ID token");
        }
    }
}
