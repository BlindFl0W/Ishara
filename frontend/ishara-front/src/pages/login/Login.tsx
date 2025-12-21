import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import '../../styles/Auth.css';

const loginSchema = z.object({
  email: z.email("Please enter a valid email address"),
  password: z
    .string()
    .min(1, "Password is required"),
});

type LoginFormData = z.infer<typeof loginSchema>;

export function Login() {
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = (data: LoginFormData) => {
    console.log("Login Data:", data);
    // Simulate API call
    navigate('/home');
  };

  return (
    <div className="auth-page">
      {/* Logo Section */}
      <div className="logo" style={{ marginBottom: '24px' }}>
        <Link to="/" className="logo-link">Ishara</Link>
      </div>

      <div className="auth-container">
        <div className="auth-header">
          <h2>Login</h2>
        </div>

        <form
          className="auth-form"
          onSubmit={handleSubmit(onSubmit)}
          noValidate
        >
          {/* Email Field */}
          <div className="form-group">
            <label htmlFor="email">E-mail</label>
            <div className="input-wrapper">
              <input
                id="email"
                type="email"
                placeholder="Enter Your E-mail"
                className={errors.email ? "input-error" : ""}
                {...register("email")}
              />
            </div>
            {errors.email && <span className="error-msg">{errors.email.message}</span>}
          </div>

          {/* Password Field */}
          <div className="form-group">
            <label htmlFor="password">Password</label>
            <div className="input-wrapper has-icon-right">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="Enter Your Password"
                className={errors.password ? "input-error" : ""}
                {...register("password")}
              />
              <button
                type="button"
                className="input-icon-right"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1} // Prevents tabbing to the eye icon
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            {errors.password && <span className="error-msg">{errors.password.message}</span>}
          </div>

          <Link to="/forgot-password" className="forgot-link">
            Forgot Password?
          </Link>

          <button type="submit" className="btn-submit">
            Log in
          </button>
        </form>

        <p className="auth-footer">
          Don't have an account?
          <Link to="/register" className="link-primary">Sign Up</Link>
        </p>
      </div>
    </div>
  );
}