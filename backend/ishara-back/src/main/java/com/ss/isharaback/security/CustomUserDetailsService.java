package com.ss.isharaback.security;

import com.ss.isharaback.model.User;
import com.ss.isharaback.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.Collections;

@Service
@RequiredArgsConstructor
public class CustomUserDetailsService implements UserDetailsService {

    private final UserRepository userRepository;

    @Override
    @Transactional(readOnly = true)
    public UserDetails loadUserByUsername(String email) throws UsernameNotFoundException {
        User user = userRepository.findByEmail(email)
                .orElseThrow(() ->
                        new UsernameNotFoundException("User not found with email: " + email)
                );

        // BCryptPasswordEncoder.matches(...) returns false for this non-BCrypt sentinel,
        // so Google-only accounts (no password) can never log in via email/password.
        String passwordHash = user.getPasswordHash() != null
                ? user.getPasswordHash()
                : "GOOGLE_OAUTH_NO_PASSWORD";

        return new org.springframework.security.core.userdetails.User(
                user.getEmail(),
                passwordHash,
                getAuthorities(user)
        );
    }

    /**
     * Get user authorities/roles
     * Can be extended to support multiple roles from a database
     */
    private Collection<? extends GrantedAuthority> getAuthorities(User user) {
        // For now, all users have ROLE_USER
        // You can extend this to read roles from a database
        return Collections.singletonList(new SimpleGrantedAuthority("ROLE_USER"));
    }
}
