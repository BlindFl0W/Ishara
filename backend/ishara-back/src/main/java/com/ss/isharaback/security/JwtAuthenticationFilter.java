package com.ss.isharaback.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import jakarta.annotation.Nonnull;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Date;

@Component
@RequiredArgsConstructor
@Slf4j
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtTokenProvider jwtTokenProvider;
    private final UserDetailsService userDetailsService;
    private final StringRedisTemplate stringRedisTemplate;

    @Override
    protected void doFilterInternal(
            @Nonnull HttpServletRequest request,
            @Nonnull HttpServletResponse response,
            @Nonnull FilterChain filterChain
    ) throws ServletException, IOException {

        try {
            String jwt = extractJwtFromRequest(request);

            if (StringUtils.hasText(jwt) && jwtTokenProvider.validateToken(jwt)) {
                String jti = jwtTokenProvider.extractJti(jwt);
                String username = jwtTokenProvider.extractUsername(jwt);
                if (jti != null && Boolean.TRUE.equals(stringRedisTemplate.hasKey("revoked:jti:" + jti))) {
                    log.warn("Attempt to use a revoked JWT");
                } else if (isTokenFamilyRevoked(jwt, username)) {
                    log.warn("Attempt to use a token from a revoked family for {}", username);
                } else {
                    UserDetails userDetails = userDetailsService.loadUserByUsername(username);

                    if (jwtTokenProvider.validateToken(jwt, userDetails)) {
                        UsernamePasswordAuthenticationToken authentication =
                                new UsernamePasswordAuthenticationToken(
                                        userDetails,
                                        null,
                                        userDetails.getAuthorities()
                                );

                        authentication.setDetails(
                                new WebAuthenticationDetailsSource().buildDetails(request)
                        );

                        SecurityContextHolder.getContext().setAuthentication(authentication);
                    }
                }
            }
        } catch (Exception ex) {
            log.error("Could not set user authentication in security context", ex);
        }

        filterChain.doFilter(request, response);
    }

    /**
     * Returns true if this token's family has been revoked. This happens in two cases:
     * 1. The user changed their password (pwdChangedAt).
     * 2. Refresh token theft was detected (sessionsInvalidBefore).
     * Both cases invalidate all pre-existing sessions. Keyed by username so it needs no DB lookup.
     */
    private boolean isTokenFamilyRevoked(String jwt, String username) {
        Date issuedAt = jwtTokenProvider.extractIssuedAt(jwt);
        if (issuedAt == null) return false;
        
        String pwdChangedAtRaw = stringRedisTemplate.opsForValue().get("pwdChangedAt:" + username);
        if (pwdChangedAtRaw != null && issuedAt.getTime() < Long.parseLong(pwdChangedAtRaw)) {
            return true;
        }
        
        String sessionsInvalidBefore = stringRedisTemplate.opsForValue().get("sessionsInvalidBefore:" + username);
        if (sessionsInvalidBefore != null && issuedAt.getTime() < Long.parseLong(sessionsInvalidBefore)) {
            return true;
        }
        
        return false;
    }

    /**
     * Extract JWT token from Authorization header
     */
    private String extractJwtFromRequest(HttpServletRequest request) {
        String bearerToken = request.getHeader("Authorization");

        if (StringUtils.hasText(bearerToken) && bearerToken.startsWith("Bearer ")) {
            return bearerToken.substring(7);
        }

        return null;
    }
}
