package com.ss.isharaback.repository;

import com.ss.isharaback.model.Language;
import com.ss.isharaback.model.enums.LanguageType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface LanguageRepository extends JpaRepository<Language, String> {
    List<Language> findByType(LanguageType type);
}
