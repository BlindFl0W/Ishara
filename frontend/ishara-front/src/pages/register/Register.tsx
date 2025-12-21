import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, HandMetal } from 'lucide-react'; // HandMetal as a placeholder for sign language icon
import '../../styles/Auth.css';

const registerSchema = z.object({
  fullName: z.string().min(4, "Name must be more than 4 characters"),
  email: z.email("Please enter a valid email address"),
  password: z
    .string()
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).+$/,
      "Password must include uppercase, lowercase, number, and special character"
    ),
  language: z.string(),
  signLanguage: z.string(),
  fontSize: z.string(),
});

type RegisterFormData = z.infer<typeof registerSchema>;

export function Register() {
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      language: "English",
      signLanguage: "asl",
      fontSize: "small"
    }
  });

  const onSubmit = (data: RegisterFormData) => {
    console.log("Register Data:", data);
    navigate('/home');
  };

  return (
    <div className="auth-page">
      <div className="logo" style={{ marginBottom: '24px' }}>
        <Link to="/" className="logo-link" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {/* Using Lucide icon instead of FontAwesome for consistency */}
          <HandMetal size={32} strokeWidth={2.5} style={{ color: '#818cf8' }} />
          <span>Ishara</span>
        </Link>
      </div>

      <div className="auth-container">
        <div className="auth-header">
          <h2>Create Account</h2>
        </div>

        <form 
          className="auth-form" 
          onSubmit={handleSubmit(onSubmit)} 
          noValidate
        >
          {/* Full Name */}
          <div className="form-group">
            <label htmlFor="fullName">Full Name</label>
            <div className="input-wrapper">
              <input
                id="fullName"
                type="text"
                placeholder="Enter Your Full Name"
                className={errors.fullName ? "input-error" : ""}
                {...register("fullName")}
              />
            </div>
            {errors.fullName && <span className="error-msg">{errors.fullName.message}</span>}
          </div>

          {/* Email */}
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

          {/* Password */}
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
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            {errors.password && <span className="error-msg">{errors.password.message}</span>}
          </div>

          {/* Select: Preferred Language */}
          <div className="form-group">
            <label htmlFor="language">Preferred Language</label>
            <div className="input-wrapper">
              <select id="language" {...register("language")}>
                <option value="English">English</option>
                <option value="Arabic">Arabic</option>
                <option value="German">German</option>
              </select>
            </div>
          </div>

          {/* Select: Sign Language */}
          <div className="form-group">
            <label htmlFor="signLanguage">Sign Language</label>
            <div className="input-wrapper">
              <select id="signLanguage" {...register("signLanguage")}>
                <option value="asl">ASL (American Sign Language)</option>
                <option value="arsl">ARSL (Arabic Sign Language)</option>
                <option value="gsl">GSL (German Sign Language)</option>
              </select>
            </div>
          </div>

          {/* Select: Font Size */}
          <div className="form-group">
            <label htmlFor="fontSize">Font Size</label>
            <div className="input-wrapper">
              <select id="fontSize" {...register("fontSize")}>
                <option value="small">Small</option>
                <option value="normal">Normal</option>
                <option value="large">Large</option>
              </select>
            </div>
          </div>

          <button type="submit" className="btn-submit">
            Sign Up
          </button>
        </form>

        <p className="auth-footer">
          Already have an account?
          <Link to="/login" className="link-primary">Login</Link>
        </p>
      </div>
    </div>
  );
}