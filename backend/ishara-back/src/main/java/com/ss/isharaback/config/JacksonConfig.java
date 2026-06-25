package com.ss.isharaback.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Exposes a Jackson 2 {@link ObjectMapper} for the application's own JSON work
 * (LiveKit token metadata, room-metadata parsing).
 * <p>
 * Spring Boot 4 auto-configures a <b>Jackson 3</b> mapper
 * ({@code tools.jackson.databind.ObjectMapper}) for HTTP message conversion, but
 * several of our service classes use the Jackson 2 API
 * ({@code com.fasterxml.jackson.databind.ObjectMapper}, available on the
 * classpath via {@code jjwt-jackson}). Because no Jackson 2 mapper bean exists by
 * default, injecting that type would fail at startup. This bean fills that gap.
 * <p>
 * The bean method is deliberately named {@code jackson2ObjectMapper} (not
 * {@code objectMapper}) so it never collides with Boot's auto-configured Jackson 3
 * bean name; injection resolves by type, so consumers need no qualifier.
 */
@Configuration
public class JacksonConfig {

    @Bean
    public ObjectMapper jackson2ObjectMapper() {
        // findAndRegisterModules picks up any Jackson 2 datatype modules on the
        // classpath (e.g. java.time support) without a hard dependency on them.
        return new ObjectMapper().findAndRegisterModules();
    }
}
