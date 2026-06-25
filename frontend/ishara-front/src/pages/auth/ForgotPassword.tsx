import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, ArrowLeft } from 'lucide-react';
import AuthLayout from "../../layouts/AuthLayout.tsx";
import FormInput from '../../components/FormInput';
import styles from './Auth.module.css';
import { authService } from '../../services/auth.service';
import { useState } from 'react';
import type { ErrorResponse } from '../../types/api.types.ts';
import type { AxiosError } from 'axios';

const forgotPasswordSchema = z.object({
  email: z.email("Please enter a valid email address"),
});

type ForgotFormData = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPassword() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotFormData>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const onSubmit = async (data: ForgotFormData) => {
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const response = await authService.forgotPassword(data.email);
      // Persist the resend deadline (keyed to match useResendCooldown's 'pwdReset' namespace)
      // so the ResetPassword page shows the countdown immediately after navigation.
      localStorage.setItem(`pwdResetResendAt:${data.email}`, String(Date.now() + response.resendInSeconds * 1000));

      navigate(`/reset-password?email=${encodeURIComponent(data.email)}`);
    } catch (error) {
      const axiosError = error as AxiosError<ErrorResponse>;
      if (axiosError.response?.status === 429) {
        // Already cooling down — sync the deadline from Retry-After, then continue to the reset page.
        const retryAfter = Number(axiosError.response.data?.details?.retryAfter) || 60;
        localStorage.setItem(`pwdResetResendAt:${data.email}`, String(Date.now() + retryAfter * 1000));
        navigate(`/reset-password?email=${encodeURIComponent(data.email)}`);
      } else {
        setErrorMsg(axiosError.response?.data?.message || 'Failed to send reset link');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Forgot Password?"
      subtitle="No worries, we'll send you reset instructions."
      isForgotPassword={true}
    >
      <form
        className={styles['auth-form']}
        onSubmit={handleSubmit(onSubmit)}
        noValidate
      >
        {errorMsg && <div className={styles['error-banner']}>{errorMsg}</div>}
        <FormInput
          id="email"
          label="E-mail"
          type="email"
          placeholder="Enter Your E-mail"
          error={errors.email?.message}
          icon={Mail}
          registration={register("email")}
        />

        <button type="submit" className={styles['btn-submit']} disabled={isSubmitting}>
          {isSubmitting ? 'Sending...' : 'Reset Password'}
        </button>
      </form>

      <Link to="/login" className={styles['back-link']}>
        <ArrowLeft size={16} />
        Back to Login
      </Link>
    </AuthLayout>
  );
}