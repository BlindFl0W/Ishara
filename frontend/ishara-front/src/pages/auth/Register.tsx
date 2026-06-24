import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from '../../layouts/AuthLayout.tsx';
import FormInput from '../../components/FormInput.tsx';
import styles from './Auth.module.css';
import { useState } from "react";
import { authService } from "../../services/auth.service.ts";
import type { AxiosError } from "axios";
import type { ErrorResponse } from "../../types/api.types.ts";
import LoadingSpinner from "../../components/LoadingSpinner.tsx";
import { useLanguages } from "../../contexts/LanguageContext.tsx";
import GoogleSignInButton from "../../components/GoogleSignInButton.tsx";

const FONT_SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Large' },
];

const registerSchema = z.object({
  name: z.string().min(3, "Username must be at least 3 characters"),
  email: z.email("Please enter a valid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).+$/,
      "Password must include uppercase, lowercase, number, and special character"
    ),
  preferredCaptionLanguageCode: z.string().min(1, "Caption language is required"),
  preferredSpokenLanguageCode: z.string().min(1, "Spoken language is required"),
  preferredSignLanguageCode: z.string().optional(),
  fontSize: z.string(),
});

type RegisterFormData = z.infer<typeof registerSchema>;

export default function Register() {
  const navigate = useNavigate();
  const { signLanguages, captionLanguages, spokenLanguages, isLoading: loadingLanguages } = useLanguages();

  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string>('');

  const {
    register,
    handleSubmit,
    formState: { errors },
    setError,
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      preferredCaptionLanguageCode: "",
      preferredSpokenLanguageCode: "",
      preferredSignLanguageCode: "",
      fontSize: "small"
    }
  });

  const onSubmit = async (data: RegisterFormData) => {
    setApiError('');
    setSubmitting(true);

    try {
      const registerData = {
        name: data.name,
        email: data.email,
        password: data.password,
        preferredSignLanguageCode: data.preferredSignLanguageCode || undefined,
        preferredCaptionLanguageCode: data.preferredCaptionLanguageCode,
        preferredSpokenLanguageCode: data.preferredSpokenLanguageCode,
      };

      const response = await authService.register(registerData);
      console.log("Registration successful:", response);
      localStorage.setItem('fontSize', data.fontSize);
      localStorage.setItem('otpResendAt:' + data.email, String(Date.now() + (response.resendInSeconds ?? 60) * 1000));
      navigate(`/verify-email?email=${encodeURIComponent(data.email)}`);

    } catch (error) {
      const axiosError = error as AxiosError<ErrorResponse>;

      if (axiosError.response?.data) {
        const errorData = axiosError.response.data;
        if (errorData.validationErrors && errorData.validationErrors.length > 0) {
          errorData.validationErrors.forEach((validationError) => {
            setError(validationError.field as keyof RegisterFormData, {
              message: validationError.message,
            });
          });
        } else {
          setApiError(errorData.message || 'Registration failed. Please try again.');
        }
      } else {
        setApiError('Network error. Please check your connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const captionLanguageOptions = captionLanguages.map(l => ({ value: l.code, label: l.name }));
  const spokenLanguageOptions = spokenLanguages.map(l => ({ value: l.code, label: l.name }));
  const signLanguageOptions = signLanguages.map(l => ({ value: l.code, label: l.name }));

  return (
    <AuthLayout title="Create Account">
      {loadingLanguages && <LoadingSpinner />}

      {apiError && (
        <div className={styles['error-banner']}>{apiError}</div>
      )}

      <form className={styles['auth-form']} onSubmit={handleSubmit(onSubmit)} noValidate>
        <FormInput
          id="name"
          label="Name"
          type="text"
          placeholder="Choose a name"
          error={errors.name?.message}
          registration={register("name")}
        />

        <FormInput
          id="email"
          label="E-mail"
          type="email"
          placeholder="Enter Your E-mail"
          error={errors.email?.message}
          registration={register("email")}
        />

        <FormInput
          id="password"
          label="Password"
          type="password"
          placeholder="Create a Password"
          error={errors.password?.message}
          registration={register("password")}
        />

        <FormInput
          id="preferredSpokenLanguageCode"
          label="Spoken Language"
          type="select"
          options={[{ value: '', label: 'Select the language you speak' }, ...spokenLanguageOptions]}
          error={errors.preferredSpokenLanguageCode?.message}
          registration={register("preferredSpokenLanguageCode")}
          disabled={loadingLanguages}
        />

        <FormInput
          id="preferredCaptionLanguageCode"
          label="Caption Language"
          type="select"
          options={[{ value: '', label: 'Select a caption language' }, ...captionLanguageOptions]}
          error={errors.preferredCaptionLanguageCode?.message}
          registration={register("preferredCaptionLanguageCode")}
          disabled={loadingLanguages}
        />

        <FormInput
          id="preferredSignLanguageCode"
          label="Sign Language (Optional)"
          type="select"
          options={[{ value: '', label: 'Select a sign language' }, ...signLanguageOptions]}
          error={errors.preferredSignLanguageCode?.message}
          registration={register("preferredSignLanguageCode")}
          disabled={loadingLanguages}
        />

        <FormInput
          id="fontSize"
          label="Font Size"
          type="select"
          options={FONT_SIZES}
          error={errors.fontSize?.message}
          registration={register("fontSize")}
        />

        <button
          type="submit"
          className={styles['btn-submit']}
          disabled={submitting || loadingLanguages}
        >
          {submitting ? (
            <span className={styles['btn-loading']}>
              <span className={styles['spinner-small']}></span>
              Creating account...
            </span>
          ) : 'Sign Up'}
        </button>
      </form>

      <div className={styles.divider}>or</div>
      <div className={styles['google-btn-wrapper']}>
        <GoogleSignInButton onError={setApiError} />
      </div>

      <p className={styles['auth-footer']}>
        Already have an account?
        <Link to="/login" className={styles['link-primary']}>Log In</Link>
      </p>
    </AuthLayout>
  );
}