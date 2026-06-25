import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, ArrowLeft } from 'lucide-react';
import AuthLayout from "../../layouts/AuthLayout.tsx";
import FormInput from '../../components/FormInput';
import styles from './Auth.module.css';
import { authService } from '../../services/auth.service';
import { useResendCooldown } from '../../hooks/useResendCooldown';
import { useState, useEffect } from 'react';
import type {AxiosError} from "axios";
import type {ErrorResponse} from "../../types/api.types.ts";

const resetPasswordSchema = z.object({
  code: z
    .string()
    .length(6, "Code must be exactly 6 digits")
    .regex(/^\d+$/, "Code must contain only numbers"),
  newPassword: z.string().min(8, "Password must be at least 8 characters"),
  confirmPassword: z.string(),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: "Passwords don't match",
  path: ["confirmPassword"],
});

type ResetFormData = z.infer<typeof resetPasswordSchema>;

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const email = searchParams.get('email') || '';
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [resending, setResending] = useState(false);

  const { cooldown, startCooldown, clearCooldown } = useResendCooldown(email, 'pwdReset');

  useEffect(() => {
    if (!email) {
      navigate('/forgot-password');
    }
  }, [email, navigate]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetFormData>({
    resolver: zodResolver(resetPasswordSchema),
  });

  const onSubmit = async (data: ResetFormData) => {
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      await authService.resetPassword({
        email,
        code: data.code,
        newPassword: data.newPassword
      });
      setSuccessMsg('Password reset successful! You can now log in.');
      setTimeout(() => {
        navigate('/login');
      }, 2000);
    } catch (err) {
      const axiosError = err as AxiosError<ErrorResponse>;
      setErrorMsg(axiosError.response?.data?.message || 'Failed to reset password');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setErrorMsg('');
    setResending(true);
    startCooldown(60); // optimistic: disable immediately, sync to the server value below

    try {
      const response = await authService.forgotPassword(email);
      startCooldown(response.resendInSeconds);
    } catch (err) {
      const axiosError = err as AxiosError<ErrorResponse>;
      if (axiosError.response?.status === 429) {
        const retryAfter = Number(axiosError.response.data?.details?.retryAfter) || 60;
        startCooldown(retryAfter);
        setErrorMsg(`Please wait ${retryAfter}s before requesting another code.`);
      } else {
        clearCooldown(); // roll back the optimistic countdown on a genuine failure
        setErrorMsg(axiosError.response?.data?.message || 'Failed to resend code');
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      title="Reset Password"
      subtitle={`Enter the code sent to ${email}`}
    >
      {errorMsg && <div className={styles['error-banner']}>{errorMsg}</div>}
      {successMsg && <div className={styles['success-banner']}>{successMsg}</div>}
      <form
        className={styles['auth-form']}
        onSubmit={handleSubmit(onSubmit)}
        noValidate
      >

        <FormInput
          id="code"
          label="Verification Code"
          type="text"
          placeholder="Enter 6-digit code"
          error={errors.code?.message}
          registration={register("code")}
        />

        <FormInput
          id="newPassword"
          label="New Password"
          type="password"
          placeholder="Enter new password"
          error={errors.newPassword?.message}
          icon={Lock}
          registration={register("newPassword")}
        />

        <FormInput
          id="confirmPassword"
          label="Confirm Password"
          type="password"
          placeholder="Confirm new password"
          error={errors.confirmPassword?.message}
          icon={Lock}
          registration={register("confirmPassword")}
        />

        <button type="submit" className={styles['btn-submit']} disabled={isSubmitting || !!successMsg}>
          {isSubmitting ? 'Resetting...' : 'Reset Password'}
        </button>
      </form>

      <div className={styles['auth-footer']}>
        Didn't receive the code?{' '}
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
        <ArrowLeft size={16} />
        Back to Login
      </Link>
    </AuthLayout>
  );
}
