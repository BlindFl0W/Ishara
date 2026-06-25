import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import FormInput from '../../components/FormInput.tsx';
import AuthLayout from '../../layouts/AuthLayout.tsx';
import styles from './Auth.module.css';
import { useEffect, useState } from "react";
import { authService } from "../../services/auth.service.ts";
import { useResendCooldown } from "../../hooks/useResendCooldown.ts";
import type { AxiosError } from "axios";
import type { ErrorResponse } from "../../types/api.types.ts";

const verifySchema = z.object({
  code: z
    .string()
    .length(6, "Verification code must be exactly 6 digits")
    .regex(/^\d+$/, "Verification code must contain only numbers"),
});

type VerifyFormData = z.infer<typeof verifySchema>;

const VerifyEmail = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const email = searchParams.get('email') || '';

  const [apiError, setApiError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  // Server-authoritative resend cooldown, persisted across reloads.
  const { cooldown, startCooldown, clearCooldown } = useResendCooldown(email);

  // Redirect if no email is provided in the query params
  useEffect(() => {
    if (!email) {
      navigate('/register', { replace: true });
    }
  }, [email, navigate]);

  const {
    register,
    handleSubmit,
    formState: { errors },
    watch,
  } = useForm<VerifyFormData>({
    resolver: zodResolver(verifySchema),
  });

  // Clear stale success/error messages when the user edits the code
  const codeValue = watch('code');
  useEffect(() => {
    setSuccessMsg('');
    setApiError('');
  }, [codeValue]);

  const onSubmit = async (data: VerifyFormData) => {
    if (!email) return;

    setApiError('');
    setSuccessMsg('');
    setSubmitting(true);

    try {
      await authService.verifyEmail({ email, code: data.code });
      clearCooldown();
      navigate('/home');
    } catch (error) {
      const axiosError = error as AxiosError<ErrorResponse>;
      setApiError(axiosError.response?.data?.message || 'Invalid or expired verification code');
      console.error("Verification error:", error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending || !email) return;

    setApiError('');
    setSuccessMsg('');
    setResending(true);

    // Optimistic: disable the button + start a provisional countdown immediately
    startCooldown(60);

    try {
      const { resendInSeconds } = await authService.resendVerification(email);
      startCooldown(resendInSeconds);   // sync to the server's value
      setSuccessMsg('A verification code has been sent if the account exists.');
    } catch (error) {
      const axiosError = error as AxiosError<ErrorResponse>;
      if (axiosError.response?.status === 429) {
        // Backend is still cooling down — sync the countdown to its Retry-After value
        const retryAfter = Number(axiosError.response.data?.details?.retryAfter) || 60;
        startCooldown(retryAfter);
        setApiError(`Please wait ${retryAfter}s before requesting another code.`);
      } else {
        clearCooldown();   // roll back the optimistic countdown on a genuine failure
        setApiError('Failed to resend code. Please try again.');
      }
      console.error("Resend error:", error);
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      title="Verify Your Email"
      subtitle={`We've sent a 6-digit verification code to ${email || 'your email'}`}
    >
      {apiError && <div className={styles['error-banner']}>{apiError}</div>}
      {successMsg && <div className={styles['success-banner']}>{successMsg}</div>}

      <form onSubmit={handleSubmit(onSubmit)} className={styles['auth-form']}>
        <FormInput
          id="code"
          label="Verification Code"
          type="text"
          placeholder="Enter 6-digit code"
          maxLength={6}
          error={errors.code?.message}
          registration={register("code")}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d*"
          autoFocus
        />

        <button
          type="submit"
          className={styles['btn-submit']}
          disabled={submitting}
        >
          {submitting ? 'Verifying...' : 'Verify Code'}
        </button>
      </form>

      <div className={styles['auth-footer']}>
        Didn't receive a code?{' '}
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || resending}
          className={styles['link-button']}
        >
          {resending ? 'Sending...' : cooldown > 0 ? `Resend Code (${cooldown}s)` : 'Resend Code'}
        </button>
      </div>

      <Link to="/login" className={styles['back-link']}>
        Back to Login
      </Link>
    </AuthLayout>
  );
};

export default VerifyEmail;
