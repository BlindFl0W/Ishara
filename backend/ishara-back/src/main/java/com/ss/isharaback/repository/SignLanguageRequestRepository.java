package com.ss.isharaback.repository;

import com.ss.isharaback.model.SignLanguageRequest;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SignLanguageRequestRepository extends JpaRepository<SignLanguageRequest, Long> {
    List<SignLanguageRequest> findByMeetingId(Long meetingId);
}
