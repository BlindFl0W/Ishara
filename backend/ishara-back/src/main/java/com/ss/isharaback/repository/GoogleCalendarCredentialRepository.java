package com.ss.isharaback.repository;

import com.ss.isharaback.model.GoogleCalendarCredential;
import com.ss.isharaback.model.User;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface GoogleCalendarCredentialRepository extends JpaRepository<GoogleCalendarCredential, Long> {
    Optional<GoogleCalendarCredential> findByUser(User user);
}
