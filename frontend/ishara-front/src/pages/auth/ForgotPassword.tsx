import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import { Mail, ArrowLeft } from 'lucide-react';
import AuthLayout from "../../layouts/AuthLayout.tsx";
import FormInput from '../../components/FormInput';
import styles from './Auth.module.css';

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

  const onSubmit = (data: ForgotFormData) => {
    // Logic to send reset email
    alert(`If ${data.email} exists, a reset link has been sent!`);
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
          <FormInput
            id="email"
            label="E-mail"
            type="email"
            placeholder="Enter Your E-mail"
            error={errors.email?.message}
            icon={Mail}
            registration={register("email")}
          />

          <button type="submit" className={styles['btn-submit']}>
            Reset Password
          </button>
        </form>

        <Link to="/login" className={styles['back-link']}>
          <ArrowLeft size={16} />
          Back to Login
        </Link>
    </AuthLayout>
  );
}