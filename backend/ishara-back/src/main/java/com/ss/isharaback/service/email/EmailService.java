package com.ss.isharaback.service.email;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
@Slf4j
public class EmailService {

    private final JavaMailSender mailSender;

    @Value("${app.mail.from:no-reply@ishara.app}")
    private String fromEmail;

    @Value("${app.mail.from-name:Ishara}")
    private String fromName;

    @Value("${app.verification.code-ttl-minutes:10}")
    private int codeTtlMinutes;

    @Value("${app.password-reset.code-ttl-minutes:15}")
    private int passwordResetCodeTtlMinutes;

    public void sendVerificationCode(String toEmail, String code) {
        log.info("Sending verification email to: {}", toEmail);

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromEmail);
        message.setTo(toEmail);
        message.setSubject("Ishara - Email Verification Code");
        message.setText("Welcome to Ishara!\n\n" +
                "Your verification code is: " + code + "\n\n" +
                "This code will expire in " + codeTtlMinutes + " minutes.\n\n" +
                "If you did not request this, please ignore this email.");

        mailSender.send(message);
        log.info("Verification email sent successfully to: {}", toEmail);
    }

    public void sendPasswordResetCode(String toEmail, String code) {
        log.info("Sending password reset email to: {}", toEmail);

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromEmail);
        message.setTo(toEmail);
        message.setSubject("Ishara - Password Reset Code");
        message.setText("We received a request to reset your password.\n\n" +
                "Your password reset code is: " + code + "\n\n" +
                "This code will expire in " + passwordResetCodeTtlMinutes + " minutes.\n\n" +
                "If you did not request this, please ignore this email and your password will remain unchanged.");

        mailSender.send(message);
        log.info("Password reset email sent successfully to: {}", toEmail);
    }

    /** Notify a meeting attendee that their AI summary is ready, with a link to view it. */
    public void sendSummaryReady(String toEmail, String meetingTitle, String summaryLink) {
        log.info("Sending summary-ready email to: {}", toEmail);

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(fromEmail);
        message.setTo(toEmail);
        message.setSubject("Ishara - Your meeting summary is ready");
        message.setText("The AI summary for your meeting \"" + meetingTitle + "\" is ready.\n\n" +
                "View it here: " + summaryLink + "\n\n" +
                "You can also download it as a PDF from the summary page.");

        mailSender.send(message);
        log.info("Summary-ready email sent successfully to: {}", toEmail);
    }
}
