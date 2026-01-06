import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import { KeyRound, Mail, ArrowLeft } from 'lucide-react';
import { Logo } from '../../components/Logo.tsx';
import { FormInput } from '../../components/FormInput';
import styles from './Auth.module.css';

const forgotPasswordSchema = z.object({
  email: z.email("Please enter a valid email address"),
});

type ForgotFormData = z.infer<typeof forgotPasswordSchema>;

export function ForgotPassword() {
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
    <div className={styles['auth-page']}>
      <Logo to='/' style={{ marginBottom: '24px', flexDirection: 'column' }} />

      <div className={styles['auth-container']} style={{ alignItems: 'center', textAlign: 'center' }}>

        {/* Icon Circle */}
        <div className={styles['icon-circle']}>
          <KeyRound size={28} />
        </div>

        <div className={styles['auth-header']} >
          <h2>Forgot Password?</h2>
          <p className="auth-subtext">No worries, we'll send you reset instructions.</p>
        </div>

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
      </div>
    </div>
  );
}