import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import { KeyRound, Mail, ArrowLeft } from 'lucide-react';
import '../../styles/Auth.css';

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
    <div className="auth-page">
      <div className="logo" style={{ marginBottom: '24px' }}>
        <Link to="/" className="logo-link">Ishara</Link>
      </div>

      <div className="auth-container" style={{ alignItems: 'center', textAlign: 'center' }}>
        
        {/* Icon Circle */}
        <div className="icon-circle">
          <KeyRound size={28} />
        </div>

        <div className="auth-header" style={{ marginBottom: '20px' }}>
          <h2>Forgot Password?</h2>
          <p className="auth-subtext">No worries, we'll send you reset instructions.</p>
        </div>

        <form 
          className="auth-form" 
          onSubmit={handleSubmit(onSubmit)}
          noValidate
        >
          <div className="form-group">
            <label htmlFor="email">E-mail</label>
            <div className="input-wrapper has-icon-left">
              <Mail className="input-icon-left" size={20} />
              <input
                id="email"
                type="email"
                placeholder="Enter your email"
                className={errors.email ? "input-error" : ""}
                {...register("email")}
              />
            </div>
            {errors.email && <span className="error-msg">{errors.email.message}</span>}
          </div>

          <button type="submit" className="btn-submit">
            Reset Password
          </button>
        </form>

        <Link to="/login" className="back-link">
          <ArrowLeft size={16} />
          Back to Login
        </Link>
      </div>
    </div>
  );
}