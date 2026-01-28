import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {Link, useNavigate} from 'react-router-dom';
import AuthLayout from './AuthLayout.tsx';
import FormInput from '../../components/FormInput.tsx';
import styles from './Auth.module.css';
import type {Language} from "../../types/language.types.ts";
import {useEffect, useState} from "react";
import {languageService} from "../../services/language.service.ts";
import {authService} from "../../services/auth.service.ts";
import type {AxiosError} from "axios";
import type {ErrorResponse} from "../../types/api.types.ts";

const FONT_SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Large' },
];

const registerSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters"),
  email: z.email("Please enter a valid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).+$/,
      "Password must include uppercase, lowercase, number, and special character"
    ),
  preferredCaptionLanguageCode: z.string().optional(),
  preferredSignLanguageCode: z.string().optional(),
  fontSize: z.string(),
});

type RegisterFormData = z.infer<typeof registerSchema>;

export default function Register() {
  const navigate = useNavigate();

  // State for languages fetched from API
  const [spokenLanguages, setSpokenLanguages] = useState<Language[]>([]);
  const [signLanguages, setSignLanguages] = useState<Language[]>([]);

  // Loading and error states
  const [loadingLanguages, setLoadingLanguages] = useState(true);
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
      preferredSignLanguageCode: "",
      fontSize: "small"
    }
  });

  // Fetch languages from backend on component mount
  useEffect(() => {
    const fetchLanguages = async () => {
      try {
        setLoadingLanguages(true);

        // Fetch both spoken and sign languages in parallel
        const [spoken, sign] = await Promise.all([
          languageService.getSpokenLanguages(),
          languageService.getSignLanguages(),
        ]);

        setSpokenLanguages(spoken);
        setSignLanguages(sign);

      } catch (error) {
        console.error('Failed to fetch languages:', error);
        setApiError('Failed to load languages. Please refresh the page.');
      } finally {
        setLoadingLanguages(false);
      }
    };

    fetchLanguages();
  }, []);

  const onSubmit = async (data: RegisterFormData) => {
    setApiError('');
    setSubmitting(true);

    try {
      // Prepare registration data for backend
      const registerData = {
        username: data.username,
        email: data.email,
        password: data.password,
        preferredSignLanguageCode: data.preferredSignLanguageCode || undefined,
        preferredCaptionLanguageCode: data.preferredCaptionLanguageCode || undefined,
      };

      // Call backend API
      const response = await authService.register(registerData);

      console.log("Registration successful:", response);

      // Store font size preference in localStorage
      localStorage.setItem('fontSize', data.fontSize);

      // Redirect to home/dashboard
      navigate('/home');

    } catch (error) {
      const axiosError = error as AxiosError<ErrorResponse>;

      if (axiosError.response?.data) {
        const errorData = axiosError.response.data;

        // Handle validation errors from backend
        if (errorData.validationErrors && errorData.validationErrors.length > 0) {
          errorData.validationErrors.forEach((validationError) => {
            setError(validationError.field as keyof RegisterFormData, {
              message: validationError.message,
            });
          });
        } else {
          // General error message
          setApiError(errorData.message || 'Registration failed. Please try again.');
        }
      } else {
        setApiError('Network error. Please check your connection and try again.');
      }

      console.error("Registration error:", error);
    } finally {
      setSubmitting(false);
    }
  };

  // Convert Language[] to options format for FormInput
  const spokenLanguageOptions = spokenLanguages.map(lang => ({
    value: lang.code,
    label: lang.name,
  }));

  const signLanguageOptions = signLanguages.map(lang => ({
    value: lang.code,
    label: lang.name,
  }));

  return (
    <AuthLayout title="Create Account">
      {/* Loading State */}
      {loadingLanguages && (
        <div className={styles['loading-overlay']}>
          <div className={styles['spinner']}></div>
          <p>Loading languages...</p>
        </div>
      )}

      {/* API Error Message */}
      {apiError && (
        <div className={styles['error-banner']}>
          {apiError}
        </div>
      )}

      <form
        className={styles['auth-form']}
        onSubmit={handleSubmit(onSubmit)}
        noValidate
      >
        <FormInput
          id="username"
          label="Username"
          type="text"
          placeholder="Choose a username"
          error={errors.username?.message}
          registration={register("username")}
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
          id="preferredCaptionLanguageCode"
          label="Preferred Language (Optional)"
          type="select"
          options={[
            { value: '', label: 'Select a language' },
            ...spokenLanguageOptions
          ]}
          error={errors.preferredCaptionLanguageCode?.message}
          registration={register("preferredCaptionLanguageCode")}
          disabled={loadingLanguages}
        />

        <FormInput
          id="preferredSignLanguageCode"
          label="Sign Language (Optional)"
          type="select"
          options={[
            { value: '', label: 'Select a sign language' },
            ...signLanguageOptions
          ]}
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
          ) : (
            'Sign Up'
          )}
        </button>
      </form>

      <p className={styles['auth-footer']}>
        Already have an account? 
        <Link to="/login" className={styles['link-primary']}>Log In</Link>
      </p>
    </AuthLayout>
  );
}