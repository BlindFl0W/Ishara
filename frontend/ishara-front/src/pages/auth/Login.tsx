import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import FormInput from '../../components/FormInput.tsx';
import AuthLayout from '../../layouts/AuthLayout.tsx';
import styles from './Auth.module.css';
import {useState} from "react";
import {authService} from "../../services/auth.service.ts";
import type {AxiosError} from "axios";
import type {ErrorResponse} from "../../types/api.types.ts";
import GoogleSignInButton from "../../components/GoogleSignInButton.tsx";

const loginSchema = z.object({
  email: z.email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

type LoginFormData = z.infer<typeof loginSchema>;

export default function Login() {
  const navigate = useNavigate();

  // Loading and error states
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string>('');

  const {
    register,
    handleSubmit,
    formState: { errors },
    setError,
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginFormData) => {
    setApiError('');
    setSubmitting(true);

    try {
      // Call backend API
      const response = await authService.login({
        email: data.email,
        password: data.password,
      });

      console.log("Login successful:", response);

      // Tokens are automatically stored in authService
      // Redirect to home/dashboard
      navigate('/home');

    } catch (error) {
      const axiosError = error as AxiosError<ErrorResponse>;

      if (axiosError.response?.status === 403) {
        navigate(`/verify-email?email=${encodeURIComponent(data.email)}`);
        return;
      }

      if (axiosError.response?.data) {
        const errorData = axiosError.response.data;

        // Handle validation errors from backend
        if (errorData.validationErrors && errorData.validationErrors.length > 0) {
          errorData.validationErrors.forEach((validationError) => {
            setError(validationError.field as keyof LoginFormData, {
              message: validationError.message,
            });
          });
        } else {
          // Display general error message
          setApiError(errorData.message || 'Invalid email or password');
        }
      } else if (axiosError.code === 'ERR_NETWORK') {
        setApiError('Cannot connect to server. Please check if the backend is running.');
      } else {
        setApiError('Login failed. Please try again.');
      }

      console.error("Login error:", error);
    } finally {
      setSubmitting(false);
    }
  };

  // Clear apiError when user starts typing in any input
  const handleInputChange = () => {
    if (apiError) {
      setApiError('');
    }
  };

  return (
    <AuthLayout title="Login">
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
          id="email"
          label="E-mail"
          type="email"
          placeholder="Enter Your E-mail"
          error={errors.email?.message}
          registration={register("email", { onChange: handleInputChange })}
        />

        <FormInput
          id="password"
          label="Password"
          type="password"
          placeholder="Enter Your Password"
          error={errors.password?.message}
          registration={register("password", { onChange: handleInputChange })}
        />

        <Link to="/forgot-password" className={styles['forgot-link']}>
          Forgot Password?
        </Link>

        <button
          type="submit"
          className={styles['btn-submit']}
          disabled={submitting}
        >
          {submitting ? (
            <span className={styles['btn-loading']}>
              <span className={styles['spinner-small']}></span>
              Logging in...
            </span>
          ) : (
            'Log in'
          )}
        </button>
      </form>

      <div className={styles.divider}>or</div>
      <div className={styles['google-btn-wrapper']}>
        <GoogleSignInButton onError={setApiError} />
      </div>

      <p className={styles['auth-footer']}>
        Don't have an account? 
        <Link to="/register" className={styles['link-primary']}>Sign Up</Link>
      </p>
    </AuthLayout>
  );
}